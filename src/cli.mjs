#!/usr/bin/env node
/*
 * ============================================================
 * FILE: cli.mjs
 * PURPOSE: Implements Folder Archaeologist's command-line interface and coordinates validation, persistence, report generation, and local serving.
 * ============================================================
 */

import { createReadStream, existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { basename, extname, resolve } from "node:path";
import { scanDirectory } from "./analyzer.mjs";
import { formatBytes, writeReports } from "./reports.mjs";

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
    const [name, attached] = token.split("=", 2);
    const value = attached ?? args[index + 1];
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
  process.stderr.write(`Read-only scan started for ${resolve(folder)}\n`);
  const report = await scanDirectory(folder, { exclude: exclusions, hash: !options.flags.has("--no-hash"), top, onProgress: progress => process.stderr.write(`\rDirectories: ${progress.visitedDirectories} | Files: ${progress.visitedFiles} | ${progress.currentPath.slice(0, 72)}   `) });
  process.stderr.write("\n");
  const outputs = await writeReports(report, output, formats);
  process.stdout.write(`${JSON.stringify({ root: report.root, summary: { ...report.summary, totalStorage: formatBytes(report.summary.totalBytes) }, outputs }, null, 2)}\n`);
}

const contentTypes = { ".html": "text/html; charset=utf-8", ".json": "application/json; charset=utf-8", ".csv": "text/csv; charset=utf-8" };
async function runServer(args) {
  const options = readOptions(args);
  const reportDirectory = resolve(options.positional[0] ?? "reports/latest");
  const port = Number(option(options, "--port", process.env.PORT ?? "4040"));
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Provide a valid port from 1 to 65535.");
  const htmlPath = resolve(reportDirectory, "folder-archaeologist-report.html");
  if (!existsSync(htmlPath)) throw new Error(`No HTML report found at ${htmlPath}. Run a scan with HTML output first.`);
  const server = createServer(async (request, response) => {
    const requestPath = new URL(request.url, "http://localhost").pathname;
    const allowed = requestPath === "/" ? "folder-archaeologist-report.html" : basename(requestPath);
    const target = resolve(reportDirectory, allowed);
    if (!target.startsWith(`${reportDirectory}/`) && target !== reportDirectory) { response.writeHead(403); response.end("Forbidden"); return; }
    try {
      const info = await stat(target);
      if (!info.isFile()) throw new Error("Not a file");
      response.writeHead(200, { "Content-Type": contentTypes[extname(target)] ?? "application/octet-stream", "Cache-Control": "no-store" });
      createReadStream(target).pipe(response);
    } catch { response.writeHead(404); response.end("Report file not found"); }
  });
  server.once("error", error => {
    process.stderr.write(`Unable to start the local report server: ${error.message}\n`);
    process.exitCode = 1;
  });
  server.listen(port, "127.0.0.1", () => process.stdout.write(`Folder Archaeologist report server: http://127.0.0.1:${port}\n`));
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!command || command === "--help" || command === "-h" || command === "help") { process.stdout.write(`${USAGE}\n`); return; }
  if (command === "scan") return runScan(args);
  if (command === "serve") return runServer(args);
  throw new Error(`Unknown command: ${command}\n\n${USAGE}`);
}

main().catch(error => { process.stderr.write(`Error: ${error instanceof Error ? error.message : String(error)}\n`); process.exitCode = 1; });
