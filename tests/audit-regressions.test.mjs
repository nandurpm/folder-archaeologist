import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp,mkdir,writeFile,readFile,rm,link,symlink,lstat,readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn,spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { Script,runInNewContext } from 'node:vm';
import { scanDirectory,hashFile,createExclusionMatcher,classifyAge } from '../src/analyzer.mjs';
import { writeReports,toCsv,toHtml } from '../src/reports.mjs';
import { makeDemoReport } from '../src/demo.mjs';
async function fixture(run){
  const base=await mkdtemp(join(tmpdir(),'archaeologist-audit-'));
  try{
    const source=join(base,'source'),out=join(base,'out'),outside=join(base,'outside');
    await mkdir(source);await mkdir(out);await mkdir(outside);await writeFile(join(source,'sample.txt'),'synthetic content');await writeFile(join(outside,'other.txt'),'synthetic outside');
    return await run({base,source,out,outside});
  }finally{await rm(base,{recursive:true,force:true});}
}
test('reject output in scanned tree before scanning and preserve original files',()=>fixture(async({source})=>{
  const report=await scanDirectory(source,{hash:false});
  await assert.rejects(writeReports(report,join(source,'reports')),/outside the scanned folder/);
  const result=spawnSync(process.execPath,['src/cli.mjs','scan',source,'--out',join(source,'reports')],{encoding:'utf8'});
  assert.notEqual(result.status,0);assert.match(result.stderr,/outside the scanned folder/);assert.doesNotMatch(result.stderr,/scan started/);
  assert.deepEqual(await readdir(source),['sample.txt']);assert.equal(await readFile(join(source,'sample.txt'),'utf8'),'synthetic content');
}));
test('linked output aliases and linked scanned root are rejected',()=>fixture(async({base,source,out,outside})=>{
  const alias=join(base,'alias');
  await symlink(source,alias,process.platform==='win32'?'junction':'dir');
  const report=await scanDirectory(source,{hash:false});
  await assert.rejects(writeReports(report,join(alias,'nested')),/outside the scanned folder/);
  await assert.rejects(scanDirectory(alias),/non-link directory/);
  const insideLink=join(source,'outside-link');await symlink(outside,insideLink,process.platform==='win32'?'junction':'dir');
  const current=await scanDirectory(source);
  assert.deepEqual(current.files.map(file=>file.path),['sample.txt']);
  assert.ok(current.summary.skippedEntryCount>=1);
}));
test('report destination hard link cannot overwrite a scanned file',()=>fixture(async({source,out})=>{
  const report=await scanDirectory(source),file=join(source,'sample.txt');
  await link(file,join(out,'folder-archaeologist-files.csv'));
  await assert.rejects(writeReports(report,out),/linked or non-regular/);
  assert.equal(await readFile(file,'utf8'),'synthetic content');
  assert.deepEqual(await readdir(out),['folder-archaeologist-files.csv']);
}));
test('hash validates snapshot and reports hard-link aliases separately from independent content copies',()=>fixture(async({source})=>{
  const file=join(source,'sample.txt'),alias=join(source,'alias.txt');
  await link(file,alias);await writeFile(join(source,'copy.txt'),'synthetic content');
  const report=await scanDirectory(source);
  assert.equal(report.duplicates.length,1);
  assert.equal(report.duplicates[0].count,3);
  assert.equal(report.duplicates[0].distinctFileCount,2);
  assert.equal(report.duplicates[0].hardLinkAliasCount,1);
  const prior=await lstat(file);await writeFile(file,'synthetic changed bytes');
  await assert.rejects(hashFile(file,'sha256',prior),/changed/);
}));
test('globstar matches zero or more directories and special characters stay literal',()=>{
  const matcher=createExclusionMatcher(['**/*.tmp','a[1].txt','x+y.txt']);
  assert.equal(matcher('test.tmp'),true);assert.equal(matcher('nested/test.tmp'),true);
  assert.equal(matcher('a[1].txt'),true);assert.equal(matcher('a1.txt'),false);
  assert.equal(matcher('x+y.txt'),true);assert.equal(matcher('xy.txt'),false);
  assert.throws(()=>classifyAge('not-a-date'),/Invalid age/);
});
test('CSV neutralizes formula prefixes and preserves embedded carriage returns',()=>{
  const csv=toCsv({files:[{path:'=1+1',directory:'line\rbreak',extension:'txt',bytes:1}]});
  assert.match(csv,/'=1\+1,"line\rbreak",txt,1/);
});
test('synthetic demo is deterministic, excludes the real checkout path and identifies timestamps',async()=>{
  const a=await makeDemoReport(),b=await makeDemoReport();
  assert.deepEqual(a,b);assert.equal(a.root,'Bundled synthetic demo archive');assert.equal(a.demo,true);
  assert.equal(a.summary.errorCount,0);assert.match(toHtml(a),/simulated timestamps/);
});
test('embedded explorer paginates without losing filtered rows',async()=>{
  const report=await makeDemoReport(),template=report.files[0];
  report.files=Array.from({length:260},(_,i)=>({...template,path:'synthetic-'+i,bytes:i,extension:i<5?'txt':'jpg'}));
  const html=toHtml(report),script=html.match(/<script>([\s\S]*?)<\/script>/)[1];new Script(script);
  class Element{constructor(){this.children=[];this.handlers={};this.value='';this.textContent='';}append(...nodes){this.children.push(...nodes);}replaceChildren(...nodes){this.children=nodes;}addEventListener(name,handler){this.handlers[name]=handler;}click(){this.handlers.click?.();}}
  const els=new Map(),get=id=>{if(!els.has(id))els.set(id,new Element());return els.get(id);};
  get('report-data').textContent=JSON.stringify(report);get('file-type-filter').value='all';get('file-sort').value='size-desc';
  runInNewContext(script,{document:{getElementById:get,createElement:()=>new Element()},JSON,Date,Math});
  assert.equal(get('interactive-file-rows').children.length,250);
  get('file-next').click();assert.equal(get('interactive-file-rows').children.length,10);
  get('file-type-filter').value='txt';get('file-type-filter').handlers.change();
  assert.equal(get('interactive-file-rows').children.length,5);assert.equal(get('file-prev').disabled,true);
});
test('local preview serves only known output files and rejects mutations',()=>fixture(async({source,out})=>{
  await writeReports(await scanDirectory(source,{hash:false}),out);await writeFile(join(out,'neighbor.txt'),'synthetic neighbor');
  const child=spawn(process.execPath,['src/cli.mjs','serve',out,'--port','0'],{stdio:['ignore','pipe','pipe']});
  try{
    const [ready]=await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('Server stopped before ready');})]);
    const url=ready.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];const response=await fetch(url);
    assert.equal(response.status,200);assert.equal(response.headers.get('x-content-type-options'),'nosniff');
    assert.equal((await fetch(url+'/neighbor.txt')).status,404);assert.equal((await fetch(url,{method:'POST'})).status,405);
  }finally{if(child.exitCode===null){child.kill();await once(child,'exit');}}
}));
