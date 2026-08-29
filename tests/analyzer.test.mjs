/*
 * ============================================================
 * FILE: analyzer.test.mjs
 * PURPOSE: Exercises Folder Archaeologist's domain behavior, validation, persistence, reporting, and safety boundaries with the Node.js test runner.
 * ============================================================
 */

import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { classifyAge, scanDirectory } from "../src/analyzer.mjs";
import { toCsv, toHtml, writeReports } from "../src/reports.mjs";

async function withFixture(run) {
  const root = await mkdtemp(join(tmpdir(), "folder-archaeologist-"));
  await mkdir(join(root, "nested", "empty"), { recursive: true });
  await mkdir(join(root, "skip-me"), { recursive: true });
  await writeFile(join(root, "2024-04-03-log.txt"), "same bytes");
  await writeFile(join(root, "nested", "copy (1).txt"), "same bytes");
  await writeFile(join(root, "nested", "image.JPG"), "image fixture");
  await writeFile(join(root, "skip-me", "hidden.tmp"), "skip");
  try { return await run(root); } finally { await rm(root, { recursive: true, force: true }); }
}

test("metadata parsing records portable paths, file types, and a hash", async () => withFixture(async root => {
  const report = await scanDirectory(root, { now: "2025-01-01T00:00:00.000Z" });
  const file = report.files.find(item => item.path === "nested/image.JPG");
  assert.equal(file.extension, "jpg");
  assert.match(file.modifiedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(file.hash.length, 64);
  assert.equal(report.safety.mode, "read-only");
}));

test("duplicate grouping uses hashes rather than filename similarity", async () => withFixture(async root => {
  const report = await scanDirectory(root);
  assert.equal(report.duplicates.length, 1);
  assert.deepEqual(report.duplicates[0].paths, ["2024-04-03-log.txt", "nested/copy (1).txt"]);
}));

test("directory aggregation includes descendant sizes and empty directories", async () => withFixture(async root => {
  const report = await scanDirectory(root, { hash: false });
  const nested = report.directories.find(item => item.path === "nested");
  assert.equal(nested.descendantFileCount, 2);
  assert.ok(nested.size > 0);
  assert.ok(report.emptyDirectories.includes("nested/empty"));
}));

test("configured exclusions omit matching folders and files", async () => withFixture(async root => {
  const report = await scanDirectory(root, { exclude: ["skip-me", "*.JPG"], hash: false });
  assert.equal(report.files.some(file => file.path.includes("skip-me") || file.extension === "jpg"), false);
  assert.ok(report.summary.skippedEntryCount >= 2);
}));

test("age classification uses stable boundaries", () => {
  const now = new Date("2025-01-10T00:00:00.000Z").getTime();
  assert.equal(classifyAge(now - 12 * 60 * 60 * 1000, now), "last-24-hours");
  assert.equal(classifyAge(now - 5 * 86_400_000, now), "last-7-days");
  assert.equal(classifyAge(now - 400 * 86_400_000, now), "older");
});

test("JSON, CSV, and self-contained HTML reports are generated", async () => withFixture(async root => {
  const report = await scanDirectory(root, { hash: false });
  assert.match(toCsv(report), /path,directory,extension/);
  const html = toHtml(report);
  assert.match(html, /Folder Archaeologist/);
  assert.match(html, /File-type storage distribution/);
  assert.match(html, /<svg role="img"/);
  assert.match(html, /<title>txt: 2 files, 20 B<\/title>/);
  assert.match(html, /tabindex="0"/);
  assert.match(html, /id="file-type-filter"/);
  assert.match(html, /id="file-sort"/);
  assert.match(html, /Showing "\+files\.length/);
  const output = join(root, "generated-reports");
  const paths = await writeReports(report, output);
  assert.match(await readFile(paths.json, "utf8"), /schemaVersion/);
  assert.match(await readFile(paths.csv, "utf8"), /nested\/image.JPG/);
  assert.match(await readFile(paths.html, "utf8"), /Read-only local scan report/);
}));
