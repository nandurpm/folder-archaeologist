import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { readdir,lstat,realpath,open } from "node:fs/promises";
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
  let source="";
  for(let i=0;i<pattern.length;i++){
    const ch=pattern[i];
    if(ch==="*"&&pattern[i+1]==="*"){
      i++;if(pattern[i+1]==="/"){i++;source+="(?:.*/)?";}else source+=".*";
    }else if(ch==="*")source+="[^/]*";
    else if(ch==="?")source+="[^/]";
    else source+=".+^${}()|[]\\".includes(ch)?"\\"+ch:ch;
  }
  return new RegExp("^"+source+"$","i");
}
export function createExclusionMatcher(patterns = []) {
  const normalized = [...DEFAULT_EXCLUSIONS, ...patterns]
    .filter(Boolean)
    .map(value => String(value).trim().replace(/\\/g,"/"))
    .filter(Boolean);
  const regexes = normalized.map(pattern => ({ pattern, regex: globToRegExp(pattern) }));
  return (relativePath, isDirectory = false) => {
    const portable = posixPath(relativePath);
    const leaf = basename(portable);
    return regexes.some(({ pattern, regex }) => regex.test(portable) || regex.test(leaf) || (isDirectory && (portable === pattern || portable.startsWith(`${pattern}/`))));
  };
}

export function classifyAge(timestamp, now = Date.now()) {
  const instant=new Date(timestamp).getTime();
  if(!Number.isFinite(instant)||!Number.isFinite(now))throw Error("Invalid age timestamp.");
  const elapsedDays = Math.max(0, now - instant) / 86_400_000;
  return AGE_BUCKETS.find(bucket => elapsedDays <= bucket.maxDays)?.id ?? "older";
}

export function fileType(fileName) {
  const extension = extname(fileName).toLowerCase();
  return extension ? extension.slice(1) : "[no extension]";
}

function sameFile(a,b){return a.isFile()&&b.isFile()&&a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeMs===b.mtimeMs&&a.ctimeMs===b.ctimeMs;}
async function unchangedPath(filePath,expected){
  if(relative(resolve(filePath),await realpath(filePath))!=="")throw Error("Path is linked or changed.");
  const actual=await lstat(filePath);
  if(!sameFile(expected,actual))throw Error("File changed during scan.");
}
export async function hashFile(filePath, algorithm = "sha256", expected = null) {
  const before=expected??await lstat(filePath);
  if(!before.isFile())throw Error("Hashing requires an ordinary non-link file.");
  await unchangedPath(filePath,before);
  const handle=await open(filePath,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  try{
    if(!sameFile(before,await handle.stat()))throw Error("File changed before hashing.");
    const hash=createHash(algorithm);
    for await(const chunk of handle.createReadStream({autoClose:false}))hash.update(chunk);
    if(!sameFile(before,await handle.stat()))throw Error("File changed during hashing.");
    await unchangedPath(filePath,before);
    return hash.digest("hex");
  }finally{await handle.close();}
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
  const requested=resolve(rootPath);
  const rootStats=await lstat(requested);
  if(!rootStats.isDirectory()||rootStats.isSymbolicLink())throw Error("Scan root must be an ordinary non-link directory.");
  const root=await realpath(requested),rootAfter=await lstat(requested);
  if(!rootAfter.isDirectory()||rootAfter.isSymbolicLink()||rootAfter.dev!==rootStats.dev||rootAfter.ino!==rootStats.ino)throw Error("Scan root changed.");

  const now = options.now===undefined ? Date.now() : new Date(options.now).getTime();
  if(!Number.isFinite(now))throw Error("Invalid scan time.");
  const top=options.top??15;if(!Number.isInteger(top)||top<1||top>500)throw Error("Invalid top count.");
  const exclude = createExclusionMatcher(options.exclude ?? []);
  const hashEnabled = options.hash !== false;
  const onProgress = typeof options.onProgress === "function" ? options.onProgress : () => {};
  const files = [];
  const emptyDirectories = [];
  const directories = new Map([["", newDirectory("")]]);
  const typeDistribution = new Map();
  const ageDistribution = new Map(AGE_BUCKETS.map(bucket => [bucket.id, { label: bucket.label, count: 0, bytes: 0 }]));
  const hashes = new Map();
  const identities=new Map();
  const errors = [];
  let visitedDirectories = 0;
  let visitedFiles = 0;
  let skippedEntries = 0;

  const visit = async (absoluteDirectory, relativeDirectory) => {
    visitedDirectories += 1;
    directories.set(relativeDirectory, directories.get(relativeDirectory) ?? newDirectory(relativeDirectory));
    let entries;
    try {
      if(relative(absoluteDirectory,await realpath(absoluteDirectory))!=="")throw Error("Directory path changed or is linked.");
      const before=await lstat(absoluteDirectory);if(!before.isDirectory()||before.isSymbolicLink())throw Error("Directory changed.");
      entries=await readdir(absoluteDirectory,{withFileTypes:true});
      const after=await lstat(absoluteDirectory);if(!after.isDirectory()||after.dev!==before.dev||after.ino!==before.ino||relative(absoluteDirectory,await realpath(absoluteDirectory))!=="")throw Error("Directory changed during scan.");
    }
    catch (error) { errors.push({ path: relativeDirectory || ".", message: error instanceof Error ? error.message : "Unable to read directory" }); return; }
    if (entries.length === 0) emptyDirectories.push(relativeDirectory || ".");
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const childRelative = relativeDirectory ? `${relativeDirectory}/${entry.name}` : entry.name;
      const childAbsolute = resolve(absoluteDirectory, entry.name);
      if (exclude(childRelative, entry.isDirectory())) { skippedEntries += 1; continue; }
      if (entry.isSymbolicLink()) { skippedEntries += 1; continue; }
      try {
        if(relative(childAbsolute,await realpath(childAbsolute))!==""){skippedEntries++;continue;}
        const info=await lstat(childAbsolute);
        if(info.isSymbolicLink()){skippedEntries++;continue;}
        if(info.isDirectory()){await visit(childAbsolute,childRelative);continue;}
        if(!info.isFile()){skippedEntries++;continue;}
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
          hash: null
        };
        if(hashEnabled){try{record.hash=await hashFile(childAbsolute,"sha256",info);}catch(error){errors.push({path:childRelative,message:"Hash unavailable: "+(error instanceof Error?error.message:"File changed or unreadable")});}}
        if(info.ino!==0)identities.set(record.path,String(info.dev)+":"+String(info.ino));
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
        if(record.hash){const key=record.hash+":"+record.bytes;const list=hashes.get(key)??[];list.push(record);hashes.set(key,list);}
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
  const duplicates = [...hashes.values()].filter(group=>group.length>1).map(group=>{
    const paths=group.map(file=>file.path).sort();
    const distinct=new Set(paths.map(path=>identities.get(path)??"path:"+path)).size;
    return {hash:group[0].hash,paths,count:paths.length,bytesPerFile:group[0].bytes,distinctFileCount:distinct,hardLinkAliasCount:paths.length-distinct};
  }).sort((a,b)=>b.bytesPerFile*b.count-a.bytesPerFile*a.count);


  return {
    schemaVersion: 1,
    generatedAt: new Date(now).toISOString(),
    root,
    safety: {
      mode: "read-only",
      statement: "The scan reads file metadata and optionally streams file bytes for hashes. It does not delete, rename, move, or modify scanned files. Do not scan a folder being actively modified by an untrusted process.",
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
    oldestFiles: byOldest.slice(0, top),
    newestFiles: byOldest.slice(-(top)).reverse(),
    largestFiles: [...files].sort((a, b) => b.bytes - a.bytes || a.path.localeCompare(b.path)).slice(0, top),
    duplicates,
    emptyDirectories: emptyDirectories.sort(),
    namingPatterns: namingPatterns(files),
    ageDistribution: AGE_BUCKETS.map(bucket => ({ id: bucket.id, ...ageDistribution.get(bucket.id) })),
    errors
  };
}
