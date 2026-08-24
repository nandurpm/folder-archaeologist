import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / (1024 ** index)).toFixed(index === 0 ? 0 : 2)} ${units[index]}`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[character]));
}

function escapeCsv(value) {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(report) {
  const header = ["path", "directory", "extension", "bytes", "modifiedAt", "createdAt", "ageBucket", "hash"];
  const rows = report.files.map(file => header.map(column => escapeCsv(file[column])).join(","));
  return [header.join(","), ...rows].join("\n");
}

function table(title, headers, rows) {
  return `<section><h2>${escapeHtml(title)}</h2><div class="table-wrap"><table><thead><tr>${headers.map(header => `<th>${escapeHtml(header)}</th>`).join("")}</tr></thead><tbody>${rows.join("") || `<tr><td colspan="${headers.length}">None</td></tr>`}</tbody></table></div></section>`;
}

export function toHtml(report) {
  const safe = JSON.stringify(report).replace(/</g, "\\u003c");
  const total = Math.max(report.summary.totalBytes, 1);
  const typeBars = report.fileTypes.slice(0, 10).map(item => `<div class="bar-row"><span>${escapeHtml(item.type)}</span><div class="bar"><i style="width:${Math.max(1, Math.round((item.bytes / total) * 100))}%"></i></div><b>${formatBytes(item.bytes)}</b></div>`).join("");
  const typeRows = report.fileTypes.map(item => `<tr><td>${escapeHtml(item.type)}</td><td>${item.count}</td><td>${formatBytes(item.bytes)}</td></tr>`);
  const largestRows = report.largestFiles.map(item => `<tr><td>${escapeHtml(item.path)}</td><td>${formatBytes(item.bytes)}</td><td>${escapeHtml(item.modifiedAt)}</td></tr>`);
  const directoryRows = report.directories.slice(0, 20).map(item => `<tr><td>${escapeHtml(item.path)}</td><td>${item.descendantFileCount}</td><td>${formatBytes(item.size)}</td></tr>`);
  const duplicateRows = report.duplicates.map(group => `<tr><td><code>${escapeHtml(group.hash.slice(0, 16))}…</code></td><td>${group.count}</td><td>${formatBytes(group.bytesPerFile)}</td><td>${group.paths.map(escapeHtml).join("<br>")}</td></tr>`);
  const ageRows = report.ageDistribution.map(item => `<tr><td>${escapeHtml(item.label)}</td><td>${item.count}</td><td>${formatBytes(item.bytes)}</td></tr>`);
  const emptyRows = report.emptyDirectories.map(path => `<tr><td>${escapeHtml(path)}</td></tr>`);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Folder Archaeologist Report</title><style>:root{font-family:Inter,ui-sans-serif,system-ui,sans-serif;color:#172033;background:#f2f5f9}body{margin:0;line-height:1.5}.wrap{max-width:1180px;margin:auto;padding:32px 20px 56px}header{background:linear-gradient(135deg,#10243f,#184d6b);color:white;border-radius:20px;padding:32px;box-shadow:0 16px 34px #142a4222}h1{margin:0;font-size:clamp(2rem,5vw,3.5rem)}header p{max-width:800px;color:#dce9f3}.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(155px,1fr));gap:12px;margin:22px 0}.stat,section{background:white;border:1px solid #dce5ee;border-radius:14px;padding:17px;box-shadow:0 5px 14px #1720330a}.stat b{display:block;font-size:1.35rem;color:#0f476b}.grid{display:grid;grid-template-columns:1fr 1fr;gap:18px}.bar-row{display:grid;grid-template-columns:110px 1fr 95px;gap:8px;align-items:center;margin:10px 0;font-size:.88rem}.bar{height:10px;background:#e5edf5;border-radius:99px;overflow:hidden}.bar i{display:block;height:100%;background:#17a37b;border-radius:99px}.table-wrap{overflow:auto}table{border-collapse:collapse;width:100%;font-size:.9rem}th,td{text-align:left;border-bottom:1px solid #e6edf3;padding:9px;vertical-align:top}th{color:#466273;background:#f8fafc}code{font-size:.8rem}footer{color:#5d7180;font-size:.85rem;margin-top:24px}@media(max-width:760px){.grid{grid-template-columns:1fr}.bar-row{grid-template-columns:80px 1fr 72px}}</style></head><body><main class="wrap"><header><h1>Folder Archaeologist</h1><p>Read-only local scan report for <strong>${escapeHtml(report.root)}</strong>. The report reads metadata and, when enabled, streams file contents only to calculate hashes. It never deletes, renames, moves, or modifies scanned files.</p><small>Generated ${escapeHtml(report.generatedAt)}</small></header><div class="stats"><div class="stat"><span>Files</span><b>${report.summary.fileCount}</b></div><div class="stat"><span>Directories</span><b>${report.summary.directoryCount}</b></div><div class="stat"><span>Storage</span><b>${formatBytes(report.summary.totalBytes)}</b></div><div class="stat"><span>Duplicate groups</span><b>${report.summary.duplicateGroupCount}</b></div><div class="stat"><span>Empty directories</span><b>${report.summary.emptyDirectoryCount}</b></div><div class="stat"><span>Skipped / unreadable</span><b>${report.summary.skippedEntryCount} / ${report.summary.errorCount}</b></div></div><div class="grid"><section><h2>Storage by file type</h2>${typeBars || "<p>No files were found.</p>"}</section><section><h2>Safety and scope</h2><p><strong>Mode:</strong> ${escapeHtml(report.safety.mode)}</p><p>${escapeHtml(report.safety.statement)}</p><p><strong>Symlinks:</strong> ${report.safety.followsSymbolicLinks ? "followed" : "not followed"}</p></section></div>${table("File-type distribution", ["Type", "Files", "Storage"], typeRows)}${table("Largest files", ["Path", "Storage", "Modified"], largestRows)}${table("Largest directories", ["Directory", "Files below", "Storage"], directoryRows)}${table("Duplicate groups", ["SHA-256", "Files", "Each", "Paths"], duplicateRows)}${table("File age distribution", ["Age", "Files", "Storage"], ageRows)}${table("Empty directories", ["Path"], emptyRows)}<footer>Structured source data is embedded for local review only. No cleanup action is performed by this tool.</footer></main><script type="application/json" id="report-data">${safe}</script></body></html>`;
}

export async function writeReports(report, outputDirectory, formats = ["json", "csv", "html"]) {
  const target = resolve(outputDirectory);
  await mkdir(target, { recursive: true });
  const selected = new Set(formats.map(item => item.toLowerCase()));
  const outputs = {};
  if (selected.has("json")) { outputs.json = join(target, "folder-archaeologist-report.json"); await writeFile(outputs.json, `${JSON.stringify(report, null, 2)}\n`); }
  if (selected.has("csv")) { outputs.csv = join(target, "folder-archaeologist-files.csv"); await writeFile(outputs.csv, `${toCsv(report)}\n`); }
  if (selected.has("html")) { outputs.html = join(target, "folder-archaeologist-report.html"); await writeFile(outputs.html, toHtml(report)); }
  return outputs;
}
