import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {mkdirSync,writeFileSync,mkdtempSync,readFileSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {seedWatch,watchPlan,receiveVisit,snapshotId} from '../src/social-watch.mjs';

const [source,action,option]=process.argv.slice(2);
if(!source)throw Error('provide_author_directory');
const read=(dir,name)=>JSON.parse(readFileSync(join(dir,name+'.json'),'utf8'));
const seed=seedWatch(read(source,'authors'),read(source,'reviews'),read(source,'ranking'));
const path=join(dirname(resolve(source)),'social-watch-'+seed.source.slice(0,16));
import {history,processWatch} from '../src/social-watch-run.mjs';
const current=()=>history(seed,path);
if(action==='--status'){
 const s=current();console.log(JSON.stringify({baseline:s.observedAt,authors:s.authors.length,read:s.authors.reduce((n,a)=>n+a.read.length,0),delivered:s.authors.reduce((n,a)=>n+a.delivered.length,0)}));
}else if(action==='--visit'){
 const plan=watchPlan(current(),Number(option??90));
 mkdirSync(path,{recursive:true});
const started=Date.now();
const dest=mkdtempSync(join(path,'visit-'));
const save=(name,body)=>writeFileSync(join(dest,name),body,{flag:'wx',mode:0o600});
const events=[];
let step,busy=false,complete=null,problem='';
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function render(){
 const label={search:'作者追踪',read:'原文与讨论',review:'宿主评价'};
 return complete??`<!doctype html><meta charset=utf-8><title>双站实时验收</title>
 <style>body{max-width:760px;margin:8vh auto;padding:20px;background:#fafaf5;color:#153c39;font:16px/1.65 system-ui}pre{white-space:pre-wrap;overflow-wrap:anywhere}textarea{width:100%;display:block;margin:18px 0;padding:10px}button{padding:10px 24px;background:#164e4a;color:white;border:none;border-radius:8px}</style>
 <h1>${label[step.type]} · ${events.length+1}</h1>
 <p>仅本机 · 当前 GPT 宿主 · 不含账户凭据</p>
 <pre>${escape(JSON.stringify({step:step.type,sequence:events.length+1,request:step.request}))}</pre>
 <strong>${escape(problem)}</strong>
 <form method=post><input type=hidden name=nonce value="${step.nonce}"><label>本步回执<textarea rows=5 name=data autocomplete=off required></textarea></label><button>校验并继续</button></form>`;
}
const server=createServer(async(req,res)=>{
 const host='127.0.0.1:'+server.address().port;
 res.setHeader('Content-Type','text/html; charset=utf-8');
 res.setHeader('Referrer-Policy','same-origin');
 res.setHeader('Cache-Control','no-store');
 res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
 if(req.headers.host!==host||req.url!=='/'||!step||complete){res.writeHead(404);return res.end();}
 if(req.method==='GET')return res.end(render());
 if(req.method!=='POST'||req.headers.origin!=='http://'+host||req.headers['content-type']?.split(';')[0].trim()!=='application/x-www-form-urlencoded'||busy){res.writeHead(403);return res.end();}
 busy=true;
 try{
  let len=0;const chunks=[];
  for await(const chunk of req){len+=chunk.length;if(len>900000)throw Error('capacity');chunks.push(chunk);}
  const form=new URLSearchParams(Buffer.concat(chunks).toString());
  if(step.nonce!==form.get('nonce')){res.writeHead(409);return res.end('Expired step');}
  const result=await step.validate(JSON.parse(form.get('data')));
  const event={type:step.type,sequence:events.length+1,at:new Date().toISOString(),count:result.profiles.length};
  save('step-'+event.sequence+'.json',JSON.stringify(event));
  events.push(event);
  problem='';
  step.resolve(result);
  await new Promise(resolve=>setImmediate(resolve));
 }catch(e){
  problem='校验失败 '+(/^[a-z_]+$/.test(e.message)?e.message:'检查本步数据');
 }finally{busy=false;}
 res.end(render());
 if(complete)server.close();
});
server.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port+'/',dest));
const timer=setTimeout(()=>{server.close();step?.reject(Error('expired'));},1800000);
try{
 const input=await new Promise((resolve,reject)=>{step={type:'search',request:plan,nonce:randomUUID(),resolve,reject,validate:v=>receiveVisit(plan,v,started)}});
 save('plan.json',JSON.stringify(plan,null,2));
 save('visit.json',JSON.stringify(input,null,2));
 complete='<ol><li>已保存 '+input.profiles.length+' 个追踪主页</li></ol>';console.log("Snapshot",snapshotId(input))
}finally{clearTimeout(timer)}
}else if(['--template','--finish','--check'].includes(action)){
 if(!/^visit-[\w-]{6}$/.test(option))throw Error('invalid_visit');
 processWatch({action,seed,path,visit:option,read});
}else throw Error('use --visit, --status, --template, --finish or --check');
