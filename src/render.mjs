import { createServer } from "node:http";
import { makeDemoReport } from "./demo.mjs";
import { toHtml,toCsv } from "./reports.mjs";
const port=Number(process.env.PORT||4080);
if(!Number.isInteger(port)||port<0||port>65535)throw Error("Invalid port.");
const host=process.env.RENDER==="true"?"0.0.0.0":"127.0.0.1";
const report=await makeDemoReport();
const fullViewportCss='<style id="render-full-viewport">html,body{width:100%;min-height:100%;margin:0}body{min-height:100vh}main,.wrap,.app,.container{max-width:none;box-sizing:border-box}@media(max-width:640px){body{min-width:0;overflow-x:hidden}}</style>';
const html=toHtml(report).replace('</head>',fullViewportCss+'</head>');
const assets=new Map([['/',['text/html; charset=utf-8',html]],['/folder-archaeologist-report.html',['text/html; charset=utf-8',html]],['/folder-archaeologist-report.json',['application/json; charset=utf-8',JSON.stringify(report,null,2)+'\n']],['/folder-archaeologist-files.csv',['text/csv; charset=utf-8',toCsv(report)+'\n']]]);
const server=createServer((req,res)=>{
  if(!["GET","HEAD"].includes(req.method)){res.writeHead(405,{Allow:"GET, HEAD"});res.end();return;}
  const asset=assets.get(new URL(req.url||"/","http://localhost").pathname);
  if(!asset){res.writeHead(404);res.end("Report asset not found");return;}
  const [type,body]=asset;res.writeHead(200,{"Content-Type":type,"Content-Length":Buffer.byteLength(body),"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});res.end(req.method==="HEAD"?undefined:body);
});
server.listen(port,host,()=>console.log(JSON.stringify({port:server.address().port,host,mode:"synthetic-demo-report-host"})));
