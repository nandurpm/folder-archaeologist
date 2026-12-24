import { mkdir,writeFile,lstat,rename,rm,realpath } from "node:fs/promises";
import { join,relative } from "node:path";
import { randomUUID } from "node:crypto";
import { separateOutput } from "./paths.mjs";

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** index).toFixed(index === 0 ? 0 : 2)} ${units[index]}`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[character]);
}

function escapeCsv(value) {
  let text = String(value ?? "");
  if(typeof value==="string"&&(/^[\s\u0000]*[=+\-@]/.test(text)||/^[\t\r\n]/.test(text)))text="'"+text;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(report) {
  const header = ["path", "directory", "extension", "bytes", "modifiedAt", "createdAt", "ageBucket", "hash"];
  return [header.join(","), ...report.files.map(file => header.map(column => escapeCsv(file[column])).join(","))].join("\n");
}

function table(title, headers, rows) {
  return `<section><h2>${escapeHtml(title)}</h2><div class="table-wrap"><table><thead><tr>${headers.map(header => `<th>${escapeHtml(header)}</th>`).join("")}</tr></thead><tbody>${rows.join("") || `<tr><td colspan="${headers.length}">None</td></tr>`}</tbody></table></div></section>`;
}

function interactiveFiles(report) {
  const types = [...new Set(report.files.map(file => file.extension))].sort((a, b) => a.localeCompare(b));
  const options = types.map(type => `<option value="${escapeHtml(type)}">${escapeHtml(type)}</option>`).join("");
  return `<section id="interactive-files"><div class="explorer-heading"><div><h2>Explore scanned files</h2><p>Filter the embedded report locally. These controls do not rescan, upload, or modify the analyzed folder.</p></div><span id="file-result-count" aria-live="polite"></span></div><div class="file-controls"><label>File type<select id="file-type-filter"><option value="all">All file types</option>${options}</select></label><label>Sort files<select id="file-sort"><option value="size-desc">Largest first</option><option value="size-asc">Smallest first</option><option value="created-desc">Newest created first</option><option value="created-asc">Oldest created first</option><option value="type-asc">Type A–Z</option></select></label><div class="file-page"><button type="button" id="file-prev">Previous</button> <button type="button" id="file-next">Next</button></div></div><div class="table-wrap"><table><thead><tr><th>Path</th><th>Type</th><th>Storage</th><th>Created</th></tr></thead><tbody id="interactive-file-rows"></tbody></table></div></section>`;
}

function fileTypePie(report) {
  const palette = ["#0f766e", "#0284c7", "#7c3aed", "#db2777", "#d97706", "#65a30d", "#64748b", "#dc2626"];
  const items = report.fileTypes.filter(item => item.bytes > 0);
  const total = items.reduce((sum, item) => sum + item.bytes, 0);
  if (!total) return `<section><h2>File-type storage distribution</h2><p>No file bytes are available for a chart.</p></section>`;
  const point = angle => ({ x: 100 + 94 * Math.cos((angle - 90) * Math.PI / 180), y: 100 + 94 * Math.sin((angle - 90) * Math.PI / 180) });
  let angle = 0;
  const slices = items.map((item, index) => {
    const start = angle;
    angle += (item.bytes / total) * 360;
    const title = `${item.type}: ${item.count} file${item.count === 1 ? "" : "s"}, ${formatBytes(item.bytes)}`;
    if (angle - start >= 359.999) return `<circle cx="100" cy="100" r="94" fill="${palette[index % palette.length]}" tabindex="0" aria-label="${escapeHtml(title)}"><title>${escapeHtml(title)}</title></circle>`;
    const from = point(start), to = point(angle);
    return `<path d="M 100 100 L ${from.x.toFixed(3)} ${from.y.toFixed(3)} A 94 94 0 ${angle - start > 180 ? 1 : 0} 1 ${to.x.toFixed(3)} ${to.y.toFixed(3)} Z" fill="${palette[index % palette.length]}" tabindex="0" aria-label="${escapeHtml(title)}" style="cursor:help;transition:opacity .15s"><title>${escapeHtml(title)}</title></path>`;
  });
  const legend = items.map((item, index) => `<li style="display:flex;align-items:center;gap:7px;font-size:.82rem"><i style="width:10px;height:10px;border-radius:50%;background:${palette[index % palette.length]};flex:none"></i><span>${escapeHtml(item.type)}</span><b style="margin-left:auto;color:#466273;font-size:.76rem">${formatBytes(item.bytes)} · ${((item.bytes / total) * 100).toFixed(1)}%</b></li>`).join("");
  const description = items.map(item => `${item.type} ${formatBytes(item.bytes)}`).join(", ");
  return `<section style="display:flex;justify-content:space-between;align-items:center;gap:24px;flex-wrap:wrap"><div style="flex:1;min-width:260px"><h2 style="margin:0">File-type storage distribution</h2><p style="margin:.4rem 0;color:#516978;font-size:.9rem">Hover or focus a chart slice for its exact file count and storage total. This chart is derived from the local report only.</p><ul style="display:grid;grid-template-columns:repeat(auto-fit,minmax(155px,1fr));gap:7px 16px;margin:14px 0 0;padding:0;list-style:none">${legend}</ul></div><svg role="img" aria-label="File-type storage distribution: ${escapeHtml(description)}" viewBox="0 0 200 200" style="width:190px;aspect-ratio:1;flex:none;filter:drop-shadow(0 0 0 1px #fff)">${slices.join("")}<circle cx="100" cy="100" r="55" fill="#fff"></circle><text x="100" y="96" text-anchor="middle" fill="#0f476b" font-size="15" font-weight="800">${formatBytes(total)}</text><text x="100" y="114" text-anchor="middle" fill="#64748b" font-size="11">total</text></svg></section>`;
}

function interactiveScript() {
  return `<script>(function(){const report=JSON.parse(document.getElementById("report-data").textContent);const type=document.getElementById("file-type-filter"),sort=document.getElementById("file-sort"),rows=document.getElementById("interactive-file-rows"),count=document.getElementById("file-result-count"),prev=document.getElementById("file-prev"),next=document.getElementById("file-next");let page=0;const pageSize=250;const bytes=n=>{if(!n)return"0 B";const u=["B","KB","MB","GB","TB"],i=Math.min(Math.floor(Math.log(n)/Math.log(1024)),u.length-1);return(n/1024**i).toFixed(i?2:0)+" "+u[i]};const compare=(a,b)=>{if(sort.value==="size-asc")return a.bytes-b.bytes||a.path.localeCompare(b.path);if(sort.value==="created-desc")return b.createdAt.localeCompare(a.createdAt)||a.path.localeCompare(b.path);if(sort.value==="created-asc")return a.createdAt.localeCompare(b.createdAt)||a.path.localeCompare(b.path);if(sort.value==="type-asc")return a.extension.localeCompare(b.extension)||a.path.localeCompare(b.path);return b.bytes-a.bytes||a.path.localeCompare(b.path)};function cell(value){const el=document.createElement("td");el.textContent=value;return el}function render(){const files=report.files.filter(file=>type.value==="all"||file.extension===type.value).sort(compare);page=Math.max(0,Math.min(page,Math.ceil(files.length/pageSize)-1));const first=page*pageSize,last=Math.min(first+pageSize,files.length);count.textContent="Showing "+(files.length?first+1:0)+"–"+last+" of "+files.length+" matching files ("+report.files.length+" total)";prev.disabled=page===0;next.disabled=last>=files.length;rows.replaceChildren(...files.slice(first,last).map(file=>{const row=document.createElement("tr");row.append(cell(file.path),cell(file.extension),cell(bytes(file.bytes)),cell(new Date(file.createdAt).toLocaleString()));return row}));if(!files.length){const row=document.createElement("tr"),cell=document.createElement("td");cell.colSpan=4;cell.textContent="No scanned files match this filter.";row.append(cell);rows.append(row)}}type.addEventListener("change",()=>{page=0;render()});sort.addEventListener("change",()=>{page=0;render()});prev.addEventListener("click",()=>{page--;render()});next.addEventListener("click",()=>{page++;render()});render()})();</script>`;
}

export function toHtml(report) {
  const safe = JSON.stringify(report).replace(/</g, "\\u003c");
  const total = Math.max(report.summary.totalBytes, 1);
  const typeBars = report.fileTypes.slice(0, 10).map(item => `<div class="bar-row"><span>${escapeHtml(item.type)}</span><div class="bar"><i style="width:${Math.max(1, Math.round((item.bytes / total) * 100))}%"></i></div><b>${formatBytes(item.bytes)}</b></div>`).join("");
  const typeRows = report.fileTypes.map(item => `<tr><td>${escapeHtml(item.type)}</td><td>${item.count}</td><td>${formatBytes(item.bytes)}</td></tr>`);
  const largestRows = report.largestFiles.map(item => `<tr><td>${escapeHtml(item.path)}</td><td>${formatBytes(item.bytes)}</td><td>${escapeHtml(item.modifiedAt)}</td></tr>`);
  const directoryRows = report.directories.slice(0, 20).map(item => `<tr><td>${escapeHtml(item.path)}</td><td>${item.descendantFileCount}</td><td>${formatBytes(item.size)}</td></tr>`);
  const duplicateRows = report.duplicates.map(group => `<tr><td><code>${escapeHtml(group.hash.slice(0, 16))}…</code></td><td>${group.count}${group.hardLinkAliasCount?' ('+group.hardLinkAliasCount+' hard-link aliases)':''}</td><td>${formatBytes(group.bytesPerFile)}</td><td>${group.paths.map(escapeHtml).join("<br>")}</td></tr>`);
  const ageRows = report.ageDistribution.map(item => `<tr><td>${escapeHtml(item.label)}</td><td>${item.count}</td><td>${formatBytes(item.bytes)}</td></tr>`);
  const emptyRows = report.emptyDirectories.map(path => `<tr><td>${escapeHtml(path)}</td></tr>`);
  const sections = [
    `<div class="grid"><section><h2>Storage by file type</h2>${typeBars || "<p>No files were found.</p>"}</section><section><h2>Safety and scope</h2><p><strong>Mode:</strong> ${escapeHtml(report.safety.mode)}</p><p>${escapeHtml(report.safety.statement)}</p><p><strong>Symlinks:</strong> ${report.safety.followsSymbolicLinks ? "followed" : "not followed"}</p></section></div>`,
    fileTypePie(report),
    interactiveFiles(report),
    table("File-type distribution", ["Type", "Files", "Storage"], typeRows),
    table("Largest files", ["Path", "Storage", "Modified"], largestRows),
    table("Largest directories", ["Directory", "Files below", "Storage"], directoryRows),
    table("Duplicate groups", ["SHA-256", "Files", "Each", "Paths"], duplicateRows),
    table("File age distribution", ["Age", "Files", "Storage"], ageRows),
    table("Empty directories", ["Path"], emptyRows),
  ].join("");
  const style = `:root{font-family:Inter,ui-sans-serif,system-ui,sans-serif;color:#172033;background:#f2f5f9}body{margin:0;line-height:1.5}.wrap{max-width:1180px;margin:auto;padding:32px 20px 56px}header{background:linear-gradient(135deg,#10243f,#184d6b);color:white;border-radius:20px;padding:32px;box-shadow:0 16px 34px #142a4222}h1{margin:0;font-size:clamp(2rem,5vw,3.5rem)}header p{max-width:800px;color:#dce9f3}.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(155px,1fr));gap:12px;margin:22px 0}.stat,section{background:white;border:1px solid #dce5ee;border-radius:14px;padding:17px;box-shadow:0 5px 14px #1720330a}.stat b{display:block;font-size:1.35rem;color:#0f476b}.grid{display:grid;grid-template-columns:1fr 1fr;gap:18px}.bar-row{display:grid;grid-template-columns:110px 1fr 95px;gap:8px;align-items:center;margin:10px 0;font-size:.88rem}.bar{height:10px;background:#e5edf5;border-radius:99px;overflow:hidden}.bar i{display:block;height:100%;background:#17a37b;border-radius:99px}.table-wrap{overflow:auto}table{border-collapse:collapse;width:100%;font-size:.9rem}th,td{text-align:left;border-bottom:1px solid #e6edf3;padding:9px;vertical-align:top}th{color:#466273;background:#f8fafc}code{font-size:.8rem}footer{color:#5d7180;font-size:.85rem;margin-top:24px}.explorer-heading{display:flex;justify-content:space-between;gap:16px;align-items:flex-start}.explorer-heading h2{margin:0}.explorer-heading p{margin:.35rem 0 0;color:#516978;font-size:.9rem}.explorer-heading span{padding:.3rem .55rem;border-radius:99px;background:#e8f3f7;color:#0f5366;white-space:nowrap;font-size:.8rem;font-weight:700}.file-controls{display:flex;flex-wrap:wrap;gap:12px;margin:16px 0}.file-controls label{display:grid;gap:5px;color:#38505f;font-size:.78rem;font-weight:700}.file-controls select{min-width:185px;padding:8px 9px;border:1px solid #cbd9e3;border-radius:8px;background:#fff;color:#172033;font:inherit}@media(max-width:760px){.grid{grid-template-columns:1fr}.bar-row{grid-template-columns:80px 1fr 72px}.explorer-heading{display:grid}.file-controls label,.file-controls select{width:100%}}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Folder Archaeologist Report</title><style>${style}</style></head><body><main class="wrap"><header><h1>Folder Archaeologist</h1><p>Read-only local scan report for <strong>${escapeHtml(report.root)}</strong>. The report reads metadata and, when enabled, streams file contents only to calculate hashes. It never deletes, renames, moves, or modifies scanned files.</p><small>Generated ${escapeHtml(report.generatedAt)}${report.demo?" — bundled synthetic files and simulated timestamps (not personal data).":""}</small></header><div class="stats"><div class="stat"><span>Files</span><b>${report.summary.fileCount}</b></div><div class="stat"><span>Directories</span><b>${report.summary.directoryCount}</b></div><div class="stat"><span>Logical bytes</span><b>${formatBytes(report.summary.totalBytes)}</b></div><div class="stat"><span>Duplicate groups</span><b>${report.summary.duplicateGroupCount}</b></div><div class="stat"><span>Empty directories</span><b>${report.summary.emptyDirectoryCount}</b></div><div class="stat"><span>Skipped / unreadable</span><b>${report.summary.skippedEntryCount} / ${report.summary.errorCount}</b></div></div>${sections}<footer>Structured source data is embedded for local review only. No cleanup action is performed by this tool.</footer></main><script type="application/json" id="report-data">${safe}</script>${interactiveScript()}</body></html>`;
}

export function validateFormats(formats){
  if(!Array.isArray(formats)||!formats.length||formats.some(format=>typeof format!=="string"||!["json","csv","html"].includes(format.toLowerCase())))throw Error("Formats must be selected from json,csv,html.");
  return new Set(formats.map(format=>format.toLowerCase()));
}
export async function writeReports(report,outputDirectory,formats=["json","csv","html"]){
  const selected=validateFormats(formats);
  const target=await separateOutput(report.root,outputDirectory);
  await mkdir(target,{recursive:true,mode:0o700});
  if(relative(target,await realpath(target))!=="")throw Error("Output directory changed.");
  const definitions={json:["folder-archaeologist-report.json",()=>JSON.stringify(report,null,2)+"\n"],csv:["folder-archaeologist-files.csv",()=>toCsv(report)+"\n"],html:["folder-archaeologist-report.html",()=>toHtml(report)]};
  const outputs={};
  // Check all destination files before writing any reports.
  for(const format of selected){
    const output=join(target,definitions[format][0]);
    const existing=await lstat(output).catch(error=>{if(error.code==="ENOENT")return null;throw error;});
    if(existing&&(!existing.isFile()||existing.isSymbolicLink()||existing.nlink>1))throw Error("Refusing linked or non-regular report output.");
    outputs[format]=output;
  }
  for(const format of selected){
    const output=outputs[format],temporary=output+".tmp-"+randomUUID();
    try{await writeFile(temporary,definitions[format][1](),{flag:"wx",mode:0o600});await rename(temporary,output);}
    finally{await rm(temporary,{force:true});}
  }
  return outputs;
}
