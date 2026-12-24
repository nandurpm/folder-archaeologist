import { lstat,realpath } from "node:fs/promises";
import { basename,dirname,isAbsolute,relative,resolve,sep } from "node:path";
export function isWithin(root,target){
  const rel=relative(root,target);
  return rel===""||(!isAbsolute(rel)&&rel!==".."&&!rel.startsWith(".."+sep));
}
export async function canonicalDestination(input){
  const absolute=resolve(input);
  try{await lstat(absolute);return await realpath(absolute);}
  catch(error){
    if(error.code!=="ENOENT")throw error;
    // Reject dangling symlinks instead of treating them as missing directories.
    const existing=await lstat(absolute).catch(err=>{if(err.code==="ENOENT")return null;throw err;});
    if(existing)throw Error("Output path contains a dangling link.");
    const parent=dirname(absolute);if(parent===absolute)throw error;
    return resolve(await canonicalDestination(parent),basename(absolute));
  }
}
export async function separateOutput(root,output){
  const source=await realpath(resolve(root)),target=await canonicalDestination(output);
  if(isWithin(source,target))throw Error("Report output must be outside the scanned folder.");
  return target;
}
