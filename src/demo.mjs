import { fileURLToPath } from "node:url";
import { scanDirectory,classifyAge,AGE_BUCKETS } from "./analyzer.mjs";

// Only the checked-in synthetic archive is eligible for this hosted demo.
export async function makeDemoReport(){
  const now=Date.parse("2026-01-01T00:00:00.000Z");
  const report=await scanDirectory(fileURLToPath(new URL("../fixtures/demo-archive",import.meta.url)),{now,hash:true});
  if(report.summary.errorCount!==0)throw Error("Bundled demo fixture could not be read.");
  report.root="Bundled synthetic demo archive";
  report.demo=true;
  const ages=[.5,4,21,120,500],day=86400000;
  const ageDistribution=AGE_BUCKETS.map(bucket=>({id:bucket.id,label:bucket.label,count:0,bytes:0}));
  report.files.forEach((file,index)=>{
    const modified=now-ages[index%ages.length]*day;
    file.modifiedAt=new Date(modified).toISOString();
    file.createdAt=new Date(modified-day).toISOString();
    file.ageBucket=classifyAge(modified,now);
    const bucket=ageDistribution.find(item=>item.id===file.ageBucket);bucket.count++;bucket.bytes+=file.bytes;
  });
  report.ageDistribution=ageDistribution;
  const ordered=[...report.files].sort((a,b)=>a.modifiedAt.localeCompare(b.modifiedAt)||a.path.localeCompare(b.path));
  report.oldestFiles=ordered.slice(0,15);
  report.newestFiles=ordered.slice(-15).reverse();
  report.largestFiles=[...report.files].sort((a,b)=>b.bytes-a.bytes||a.path.localeCompare(b.path)).slice(0,15);
  return report;
}
