import {replayEdition} from './discovery-brand.mjs';
import {writeFileSync,readFileSync,existsSync,linkSync} from 'node:fs';
import {join} from 'node:path';
import {snapshotId,assert,watchPlan} from './social-watch.mjs';
import {rankWatch,watchTemplate} from './social-watch-rank.mjs';
import {watchHTML} from './social-watch-report.mjs';

const marker=(path,parent)=>join(path,'next-'+parent+'.json');
const json=o=>JSON.stringify(o,null,2);
export function history(seed,path,stop){
 let state=seed;
 for(;;){
  const parent=snapshotId(state),file=marker(path,parent);
  if(stop===parent||!existsSync(file))return state;
  const commit=JSON.parse(readFileSync(file,'utf8'));
  assert(commit.parent===parent&&commit.digest===snapshotId(commit.state)&&commit.state.source===seed.source&&
   commit.state.observedAt>state.observedAt&&/^visit-[\w-]{6}$/.test(commit.visit),'broken_chain');
  assert(commit.state.authors.length===seed.authors.length&&commit.state.authors.every((a,i)=>a.url===seed.authors[i].url),'changed_scope');
  state=commit.state;
 }
}
export function processWatch({action,seed,path,visit,read}){
 const dir=join(path,visit);
 const plan=read(dir,'plan'),data=read(dir,'visit');
 const check=action==='--check';
 const state=history(seed,path,check?plan.baseline:undefined);
 assert(snapshotId(watchPlan(state,plan.days))===snapshotId(plan),'stale_watch');
 if(action==='--template'){
  writeFileSync(join(dir,'reviews.json'),json(watchTemplate(plan,data)),{flag:'wx',mode:0o600});
  return;
 }
 const review=read(dir,'reviews');
 const {state:next,report}=rankWatch(state,plan,data,review);
 const entry={visit,parent:plan.baseline,digest:snapshotId(next),input:snapshotId({plan,data,review}),state:next};
 const outputs={'report.json':json(report),'reading-list.html':watchHTML(report),'commit.json':json(entry)};
 for(const [name,body] of Object.entries(outputs)){
  const file=join(dir,name);
  if(check||existsSync(file)){const prior=readFileSync(file,'utf8');assert(prior===replayEdition(name,body,prior),'replay_mismatch');}
  else writeFileSync(file,body,{flag:'wx',mode:0o600});
 }
 // Publish a complete checkpoint exclusively. Concurrent visits cannot advance the same parent twice.
 const dest=marker(path,entry.parent);
 if(check)assert(readFileSync(dest,'utf8')===json(entry),'wrong_checkpoint');
 else linkSync(join(dir,'commit.json'),dest);
 console.log(check?'Replay OK':'Saved',JSON.stringify(report.stats),report.recommendations.length,report.supplements.length);
}
