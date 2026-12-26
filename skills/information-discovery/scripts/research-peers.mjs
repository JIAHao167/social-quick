import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { compileSources } from '../src/research-sources.mjs';
import { planSources } from '../src/research-routes.mjs';
import { sourcesHTML } from '../src/research-sources-html.mjs';
import { peerPlan } from '../src/research-background.mjs';
import { compareCases, emptyPeerInput } from '../src/research-peers.mjs';
import { peersHTML } from '../src/research-peers-html.mjs';

const [cmd,dir,...args]=process.argv.slice(2);
const text=path=>readFileSync(path,'utf8').replace(/^\uFEFF/,'');
const load=name=>text(join(dir,name));
const json=o=>JSON.stringify(o,null,2)+'\n';
const digest=(a,b)=>createHash('sha256').update(a+'\0'+b).digest('hex');
const save=(folder,name,data)=>writeFileSync(join(folder,name),data,{flag:'wx',mode:0o600});
const today=new Date().toISOString().slice(0,10);
const print=data=>console.log(JSON.stringify(data));

// Snapshot only the verified shortlist. Later replays never follow any path
// from a saved JSON file and never access the browser or the feedback DB.
function baseline() {
  const saved=load('plan.json'),raw=load('input.json');
  const {context,plan}=JSON.parse(saved);
  if (json(plan)!==json(planSources(context.scope,context.args,context.focus))) throw Error('changed_plan');
  const original=load('report.json');
  const base={...compileSources(context,JSON.parse(raw),JSON.parse(original).asOf),inputHash:digest(saved,raw)};
  if (json(base)!==original || sourcesHTML(base)!==load('reading-list.html')) throw Error('changed_baseline');
  const {items,scope,profile,inputHash,asOf}=base;
  return {items,scope,profile,inputHash,asOf};
}

if (dir && args.length===1 && ['--plan','--start'].includes(cmd)) {
  const base=baseline(), profile=JSON.parse(text(args[0]));
  const plan=peerPlan(base,profile);
  const empty=emptyPeerInput(), {next}=compareCases(base,profile,empty,today);
  if(cmd==='--plan') print({routes:plan.routes,next});
  else {
    const root=resolve('social-quick-results');
    mkdirSync(root,{recursive:true,mode:0o700});
    const dest=mkdtempSync(join(root,'peers-'));
    save(dest,'plan.json',json({base,plan}));
    save(dest,'input.json',json(empty));
    print({dir:dest,baseline:base.items.length,next});
  }
} else if (dir && args.length===0 && ['--gaps','--finish','--check'].includes(cmd)) {
  const saved=load('plan.json'),raw=load('input.json');
  const {base,plan}=JSON.parse(saved);
  if(json(plan)!==json(peerPlan(base,plan.background))) throw Error('changed_plan');
  const day=cmd==='--check'?JSON.parse(load('report.json')).asOf:today;
  const result={...compareCases(base,plan.background,JSON.parse(raw),day),inputHash:digest(saved,raw)};
  const {stats,gaps,next}=result;
  if(cmd==='--gaps') print({stats,gaps,next});
  else {
    const html=peersHTML(result);
    if(cmd==='--finish') {
      if(['reading-list.html','report.json'].some(name=>existsSync(join(dir,name)))) throw Error('already_finished');
      save(dir,'report.json',json(result));
      save(dir,'reading-list.html',html);
    } else if(json(result)!==load('report.json') || html!==load('reading-list.html')) throw Error('changed_peer_result');
    print({stats,gaps,selected:result.items.map(r=>[r.before,r.match.level,r.title])});
  }
} else throw Error('Use --plan|--start SOURCES_DIR BACKGROUND_JSON_FILE or --gaps|--finish|--check PEER_DIR');
