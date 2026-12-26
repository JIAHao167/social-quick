import {replayEdition} from '../src/discovery-brand.mjs';
import {existsSync,readFileSync,writeFileSync,mkdirSync,mkdtempSync,linkSync} from 'node:fs';
import {resolve,join,dirname,basename} from 'node:path';
import {rankOpportunities,discoveryPlan,requireValue,beijing,hash,deadlineCalendar} from '../src/social-opportunities.mjs';
import {opportunityHTML} from '../src/social-opportunity-report.mjs';

const [action,arg,other]=process.argv.slice(2);
const storage=resolve('social-quick-results');
const read=file=>JSON.parse(readFileSync(file,'utf8'));
const json=obj=>JSON.stringify(obj,null,2);
const create=(file,str)=>writeFileSync(file,str,{flag:'wx',mode:0o600});
const today=beijing(Date.now());
function latest(root,stop){
 let previous=null;
 for(;;){
  const parent=previous?hash(previous):null;
  const next=join(root,'next-'+(parent||'first')+'.json');
  if(parent===stop||!existsSync(next))return previous;
  const pointer=read(next);
  requireValue(/^scan-[a-zA-Z0-9_-]{6}$/.test(pointer.name),'invalid_scan');
  const r=read(join(root,pointer.name,'report.json'));
  requireValue(r.previous===parent&&hash(r)===pointer.digest,'changed_snapshot');
  previous=r;
 }
}
if(action==='--start'||action==='--next'){
 let root,plan;
 if(action==='--start'){
  plan=discoveryPlan(arg,other?read(join(other,'visit.json')):null);
  mkdirSync(storage,{recursive:true});
  root=mkdtempSync(join(storage,'opportunities-'));
  create(join(root,'discovery.json'),json(plan));
 }else{
  root=resolve(arg);plan=read(join(root,'discovery.json'));
 }
 const previous=latest(root);
 const dir=mkdtempSync(join(root,'scan-'));
 const items=(previous?.records??[]).map(r=>({id:r.id,institution:r.institution,title:r.title,country:r.country,kind:r.kind,
  status:'unknown',explanation:'待重新核对，不能推断关闭。',sources:[],recheck:r.sources.length?r.sources.map(s=>s.url):r.recheck??[]}));
 const batch={asOf:today,topic:plan.topic,parent:previous?hash(previous):null,items};
 create(join(dir,'input.json'),json(batch));console.log(dir);
}else if(action==='--due'){
 const r=latest(resolve(arg));requireValue(r,'no_report');
 console.log(json({asOf:today,lastCheck:r.asOf,checkAgain:r.asOf!==today,deadlines:r.recommendations
  .map(({id,title,deadline})=>({id,title,deadline,days:(Date.parse(deadline)-Date.parse(today))/86400000}))
  .sort((a,b)=>a.days-b.days)}));
}else if(action==='--finish'||action==='--check'){
 const dir=resolve(arg),root=dirname(dir),test=action==='--check';
 requireValue(/^scan-[a-zA-Z0-9_-]{6}$/.test(basename(dir)),'invalid_scan');
 const batch=read(join(dir,'input.json'));
 requireValue(batch.topic===read(join(root,'discovery.json')).topic&&(test||batch.asOf===today),'wrong_topic_or_date');
 const prev=latest(root,batch.parent);
 const result=rankOpportunities(batch,prev);
 const pointer=join(root,'next-'+(batch.parent||'first')+'.json');
 const label={name:basename(dir),digest:hash(result)};
 if(!test)requireValue(!existsSync(pointer),'stale_batch');
 const files={'report.json':json(result),'opportunities.html':opportunityHTML(result),'deadlines.ics':deadlineCalendar(result),'receipt.json':json(label)};
 for(const [name,value] of Object.entries(files)){
  const file=join(dir,name);
  if(test||existsSync(file)){const prior=readFileSync(file,'utf8');requireValue(prior===replayEdition(name,value,prior),'replay_mismatch');}
  else create(file,value);
 }
 if(!test)linkSync(join(dir,'receipt.json'),pointer);
 requireValue(readFileSync(pointer,'utf8')===json(label),'mismatched_pointer');
 console.log(test?'Replay OK':'Saved',result.checked,result.recommendations.length,result.changes.length);
}else throw Error('use --start TOPIC [WATCH_VISIT_DIR], --next ROOT, --finish SCAN, --check SCAN, --due ROOT');
