#!/usr/bin/env node
import { readFile,realpath,lstat } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname,resolve } from "node:path";
import { scanDirectory } from "./analyzer.mjs";
import { formatBytes, validateFormats, writeReports } from "./reports.mjs";
import { separateOutput } from "./paths.mjs";

const USAGE = `Folder Archaeologist — read-only local folder analysis

Usage:
  folder-archaeologist scan <folder> [--out reports/scan] [--format json,csv,html] [--exclude PATTERN] [--no-hash] [--top 15]
  folder-archaeologist serve <report-directory> [--port 4040]
  folder-archaeologist --help

The scan never deletes, renames, moves, or modifies selected files. Hashing streams files in chunks and does not load complete files into memory.`;

function readOptions(args) {
  const positional = [];
  const values = new Map();
  const flags = new Set();
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index];
    if (token === "--") continue;
    if (!token.startsWith("--")) { positional.push(token); continue; }
    if (token === "--no-hash") { flags.add(token); continue; }
    const at=token.indexOf("="),name=at<0?token:token.slice(0,at),attached=at<0?undefined:token.slice(at+1);
    if(!["--out","--format","--exclude","--top","--port"].includes(name))throw Error("Unrecognized option: "+name);
    const value = attached ?? args[index + 1];
    if(!value||value.startsWith("--"))throw Error("Missing value for "+name);
    if (attached === undefined) index += 1;
    values.set(name, [...(values.get(name) ?? []), value]);
  }
  return { positional, values, flags };
}

function option(options, key, fallback) { return options.values.get(key)?.at(-1) ?? fallback; }

async function runScan(args) {
  const options = readOptions(args);
  const folder = options.positional[0];
  if (!folder) throw new Error("Provide a folder to scan. Example: folder-archaeologist scan ./Documents");
  const output = option(options, "--out", "reports/latest");
  const formats = option(options, "--format", "json,csv,html").split(",").map(value => value.trim()).filter(Boolean);
  const top = Number(option(options, "--top", "15"));
  if (!Number.isInteger(top) || top < 1 || top > 500) throw new Error("--top must be an integer from 1 to 500.");
  const exclusions = options.values.get("--exclude") ?? [];
  validateFormats(formats);await separateOutput(folder,output);
  process.stderr.write(`Read-only scan started for ${resolve(folder)}\n`);
  const report = await scanDirectory(folder, { exclude: exclusions, hash: !options.flags.has("--no-hash"), top, onProgress: progress => process.stderr.write(`\rDirectories: ${progress.visitedDirectories} | Files: ${progress.visitedFiles} | ${progress.currentPath.slice(0, 72)}   `) });
  process.stderr.write("\n");
  const outputs = await writeReports(report, output, formats);
  process.stdout.write(`${JSON.stringify({ root: report.root, summary: { ...report.summary, totalStorage: formatBytes(report.summary.totalBytes) }, outputs }, null, 2)}\n`);
}

async function runServer(args){
  const options=readOptions(args),root=await realpath(resolve(options.positional[0]??"reports/latest"));
  const port=Number(option(options,"--port",process.env.PORT??"4040"));
  if(!Number.isInteger(port)||port<0||port>65535)throw Error("Provide a valid port from 0 to 65535.");
  const assets=new Map();
  for(const [name,type] of [["folder-archaeologist-report.html","text/html; charset=utf-8"],["folder-archaeologist-report.json","application/json; charset=utf-8"],["folder-archaeologist-files.csv","text/csv; charset=utf-8"]]){
    try{const selected=resolve(root,name),info=await lstat(selected);if(!info.isFile()||info.isSymbolicLink()||info.nlink>1)throw Error("Refusing linked or non-regular report asset.");const file=await realpath(selected);if(dirname(file)!==root)throw Error("Report asset must be inside the report directory.");assets.set("/"+name,[type,await readFile(file)]);}
    catch(error){if(name.endsWith(".html")||error.code!=="ENOENT")throw error;}
  }
  const server=createServer((req,res)=>{
    if(!["GET","HEAD"].includes(req.method)){res.writeHead(405,{Allow:"GET, HEAD"});res.end();return;}
    const pathname=new URL(req.url||"/","http://localhost").pathname,asset=assets.get(pathname==="/"?"/folder-archaeologist-report.html":pathname);
    if(!asset){res.writeHead(404);res.end("Report file not found");return;}
    const [type,body]=asset;res.writeHead(200,{"Content-Type":type,"Content-Length":body.length,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});res.end(req.method==="HEAD"?undefined:body);
  });
  server.once("error",error=>{process.stderr.write("Unable to start the local report server: "+error.message+"\n");process.exitCode=1;});
  server.listen(port,"127.0.0.1",()=>process.stdout.write("Folder Archaeologist report server: http://127.0.0.1:"+server.address().port+"\n"));
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!command || command === "--help" || command === "-h" || command === "help") { process.stdout.write(`${USAGE}\n`); return; }
  if (command === "scan") return runScan(args);
  if (command === "serve") return runServer(args);
  throw new Error(`Unknown command: ${command}\n\n${USAGE}`);
}

main().catch(error => { process.stderr.write(`Error: ${error instanceof Error ? error.message : String(error)}\n`); process.exitCode = 1; });
