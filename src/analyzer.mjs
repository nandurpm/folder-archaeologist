/*
 * ============================================================
 * FILE: analyzer.mjs
 * PURPOSE: Scans directory metadata, detects structural patterns, and produces Folder Archaeologist's non-destructive organization findings.
 * ============================================================
 */

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { basename, extname, relative, resolve, sep } from "node:path";

export const AGE_BUCKETS = [
  { id: "last-24-hours", label: "Last 24 hours", maxDays: 1 },
  { id: "last-7-days", label: "2–7 days", maxDays: 7 },
  { id: "last-30-days", label: "8–30 days", maxDays: 30 },
  { id: "last-year", label: "31 days–1 year", maxDays: 365 },
  { id: "older", label: "Older than 1 year", maxDays: Infinity }
];

const DEFAULT_EXCLUSIONS = [".git", "node_modules"];

function posixPath(value) {
  return value.split(sep).join("/");
}

function globToRegExp(pattern) {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, ":::GLOBSTAR:::")
    .replace(/\*/g, "[^/]*")
    .replace(/:::GLOBSTAR:::/g, ".*")
    .replace(/\?/g, "[^/]");
  return new RegExp(`^${escaped}$`, "i");
}

export function createExclusionMatcher(patterns = []) {
  const normalized = [...DEFAULT_EXCLUSIONS, ...patterns]
    .filter(Boolean)
    .map(value => String(value).trim())
    .filter(Boolean);
  const regexes = normalized.map(pattern => ({ pattern, regex: globToRegExp(pattern) }));
  return (relativePath, isDirectory = false) => {
    const portable = posixPath(relativePath);
    const leaf = basename(portable);
    return regexes.some(({ pattern, regex }) => regex.test(portable) || regex.test(leaf) || (isDirectory && (portable === pattern || portable.startsWith(`${pattern}/`))));
  };
}

export function classifyAge(timestamp, now = Date.now()) {
  const elapsedDays = Math.max(0, now - new Date(timestamp).getTime()) / 86_400_000;
  return AGE_BUCKETS.find(bucket => elapsedDays <= bucket.maxDays)?.id ?? "older";
}

export function fileType(fileName) {
  const extension = extname(fileName).toLowerCase();
  return extension ? extension.slice(1) : "[no extension]";
}

export async function hashFile(filePath, algorithm = "sha256") {
  const hash = createHash(algorithm);
  await new Promise((resolvePromise, reject) => {
    const stream = createReadStream(filePath);
    stream.on("data", chunk => hash.update(chunk));
    stream.once("end", resolvePromise);
    stream.once("error", reject);
  });
  return hash.digest("hex");
}

function newDirectory(relativePath) {
  return { path: relativePath || ".", size: 0, directFileCount: 0, descendantFileCount: 0 };
}

function ancestors(relativeDirectory) {
  const parts = relativeDirectory ? relativeDirectory.split("/") : [];
  const result = [""];
  for (let index = 1; index <= parts.length; index += 1) result.push(parts.slice(0, index).join("/"));
  return result;
}

function namingPatterns(files) {
  const patterns = new Map();
  const classifiers = [
    ["date-prefixed", name => /^\d{4}[-_]?\d{2}[-_]?\d{2}/.test(name)],
    ["copy-marker", name => /(?:copy|duplicate|\(\d+\))/i.test(name)],
    ["numeric-suffix", name => /(?:[_-]\d+|\(\d+\))(?=\.[^.]+$|$)/.test(name)],
    ["all-uppercase", name => /^[A-Z0-9_. -]+$/.test(name)]
  ];
  for (const file of files) {
    const name = file.name;
    for (const [id, matches] of classifiers) if (matches(name)) patterns.set(id, (patterns.get(id) ?? 0) + 1);
  }
  return [...patterns.entries()].map(([pattern, count]) => ({ pattern, count })).sort((a, b) => b.count - a.count || a.pattern.localeCompare(b.pattern));
}

function increment(map, key, bytes = 0) {
  const current = map.get(key) ?? { count: 0, bytes: 0 };
  current.count += 1;
  current.bytes += bytes;
  map.set(key, current);
}

/**
 * Recursively reads metadata from a local folder. It never writes to, deletes,
 * renames, moves, or follows symlinks inside the folder being examined.
 */
export async function scanDirectory(rootPath, options = {}) {
  const root = resolve(rootPath);
  const rootStats = await stat(root);
  if (!rootStats.isDirectory()) throw new Error(`Not a directory: ${root}`);

  const now = options.now ? new Date(options.now).getTime() : Date.now();
  const exclude = createExclusionMatcher(options.exclude ?? []);
  const hashEnabled = options.hash !== false;
  const onProgress = typeof options.onProgress === "function" ? options.onProgress : () => {};
  const files = [];
  const emptyDirectories = [];
  const directories = new Map([["", newDirectory("")]]);
  const typeDistribution = new Map();
  const ageDistribution = new Map(AGE_BUCKETS.map(bucket => [bucket.id, { label: bucket.label, count: 0, bytes: 0 }]));
  const hashes = new Map();
  const errors = [];
  let visitedDirectories = 0;
  let visitedFiles = 0;
  let skippedEntries = 0;

  const visit = async (absoluteDirectory, relativeDirectory) => {
    visitedDirectories += 1;
    directories.set(relativeDirectory, directories.get(relativeDirectory) ?? newDirectory(relativeDirectory));
    let entries;
    try { entries = await readdir(absoluteDirectory, { withFileTypes: true }); }
    catch (error) { errors.push({ path: relativeDirectory || ".", message: error instanceof Error ? error.message : "Unable to read directory" }); return; }
    if (entries.length === 0) emptyDirectories.push(relativeDirectory || ".");
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const childRelative = relativeDirectory ? `${relativeDirectory}/${entry.name}` : entry.name;
      const childAbsolute = resolve(absoluteDirectory, entry.name);
      if (exclude(childRelative, entry.isDirectory())) { skippedEntries += 1; continue; }
      if (entry.isSymbolicLink()) { skippedEntries += 1; continue; }
      if (entry.isDirectory()) { await visit(childAbsolute, childRelative); continue; }
      if (!entry.isFile()) { skippedEntries += 1; continue; }
      try {
        const info = await stat(childAbsolute);
        const ageBucket = classifyAge(info.mtimeMs, now);
        const record = {
          path: childRelative,
          name: entry.name,
          directory: relativeDirectory || ".",
          extension: fileType(entry.name),
          bytes: info.size,
          modifiedAt: new Date(info.mtimeMs).toISOString(),
          createdAt: new Date(info.birthtimeMs).toISOString(),
          ageBucket,
          hash: hashEnabled ? await hashFile(childAbsolute) : null
        };
        files.push(record);
        visitedFiles += 1;
        increment(typeDistribution, record.extension, record.bytes);
        const age = ageDistribution.get(ageBucket);
        age.count += 1;
        age.bytes += record.bytes;
        for (const parent of ancestors(relativeDirectory)) {
          const directory = directories.get(parent) ?? newDirectory(parent);
          directory.size += record.bytes;
          directory.descendantFileCount += 1;
          if (parent === relativeDirectory) directory.directFileCount += 1;
          directories.set(parent, directory);
        }
        if (record.hash) hashes.set(record.hash, [...(hashes.get(record.hash) ?? []), record.path]);
        if (visitedFiles % 25 === 0) onProgress({ visitedDirectories, visitedFiles, currentPath: childRelative });
      } catch (error) {
        errors.push({ path: childRelative, message: error instanceof Error ? error.message : "Unable to inspect file" });
      }
    }
    onProgress({ visitedDirectories, visitedFiles, currentPath: relativeDirectory || "." });
  };

  await visit(root, "");
  const sortedFiles = [...files].sort((a, b) => a.path.localeCompare(b.path));
  const byOldest = [...files].sort((a, b) => a.modifiedAt.localeCompare(b.modifiedAt) || a.path.localeCompare(b.path));
  const duplicates = [...hashes.entries()]
    .filter(([, paths]) => paths.length > 1)
    .map(([hash, paths]) => ({ hash, paths: paths.sort(), count: paths.length, bytesPerFile: files.find(file => file.hash === hash)?.bytes ?? 0 }))
    .sort((a, b) => b.bytesPerFile * b.count - a.bytesPerFile * a.count);

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    root,
    safety: {
      mode: "read-only",
      statement: "The scan reads file metadata and optionally streams file bytes for hashes. It does not delete, rename, move, or modify scanned files.",
      followsSymbolicLinks: false
    },
    options: { exclusions: options.exclude ?? [], hashing: hashEnabled },
    summary: {
      fileCount: files.length,
      directoryCount: directories.size,
      totalBytes: files.reduce((total, file) => total + file.bytes, 0),
      duplicateGroupCount: duplicates.length,
      duplicateFileCount: duplicates.reduce((total, group) => total + group.count, 0),
      emptyDirectoryCount: emptyDirectories.length,
      skippedEntryCount: skippedEntries,
      errorCount: errors.length
    },
    files: sortedFiles,
    fileTypes: [...typeDistribution.entries()].map(([type, value]) => ({ type, ...value })).sort((a, b) => b.bytes - a.bytes || a.type.localeCompare(b.type)),
    directories: [...directories.values()].map(item => ({ ...item, path: item.path || "." })).sort((a, b) => b.size - a.size || a.path.localeCompare(b.path)),
    oldestFiles: byOldest.slice(0, options.top ?? 15),
    newestFiles: byOldest.slice(-(options.top ?? 15)).reverse(),
    largestFiles: [...files].sort((a, b) => b.bytes - a.bytes || a.path.localeCompare(b.path)).slice(0, options.top ?? 15),
    duplicates,
    emptyDirectories: emptyDirectories.sort(),
    namingPatterns: namingPatterns(files),
    ageDistribution: AGE_BUCKETS.map(bucket => ({ id: bucket.id, ...ageDistribution.get(bucket.id) })),
    errors
  };
}
