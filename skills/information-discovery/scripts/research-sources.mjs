import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { replay } from '../src/social-personal.mjs';
import { personalHTML } from '../src/social-personal-report.mjs';
import { learningBatch, feedbackView, feedbackFile } from '../src/social-learning.mjs';
import { feedbackState } from '../src/social-learning-store.mjs';
import { planSources } from '../src/research-routes.mjs';
import { compileSources, socialSnapshot } from '../src/research-sources.mjs';
import { sourcesHTML } from '../src/research-sources-html.mjs';

// No HTTP client. The current host opens originals and records short evidence.
// Use the same read-only v3 preferences as social-learning, never store new marks.
const [command, first, ...args] = process.argv.slice(2);
const focus=(command==='--plan'||command==='--start') && args.at(-2)==='--focus'
  ? args.splice(-2)[1].split(',') : [];
const usage = 'Use --plan mixed|public|social PROFILE, --start mixed|social V3_DIR, --start public PROFILE [--prior FILE] [--focus funding,mentor,interview,paper], or --gaps|--finish|--check DIRECTORY';
const today = new Date().toISOString().slice(0,10);
const load = path => readFileSync(path,'utf8').replace(/^\uFEFF/,'');
const read = path => JSON.parse(load(path));
const write = (path,text) => writeFileSync(path,text,{flag:'wx',mode:0o600});
const pretty = value => JSON.stringify(value,null,2)+'\n';
const digest = text => createHash('sha256').update(text).digest('hex');
const print = value => console.log(JSON.stringify(value));
const empty = {attempts:[],articles:[]};

if (command==='--plan') {
  const plan=planSources(first,args,focus);
  print({...plan,next:compileSources({scope:first,args,focus,social:[],prior:[]},empty,today).next});
} else if (command==='--start') {
  if (first==='social' && args.at(-2)==='--prior') throw Error('social_scope');
  const prior=args.at(-2)==='--prior' ? read(args.splice(-2)[1]) : [];
  let profileArgs=args, social=[];
  if (first==='mixed'||first==='social') {
    if (args.length!==1) throw Error(usage);
    const run=await replay(read(join(args[0],'run.json')));
    if (run.version!==3 || personalHTML(run)!==load(join(args[0],'reading-list.html')))
      throw Error('invalid_archive');
    profileArgs=run.args;
    const batch=learningBatch(run);
    social=socialSnapshot(batch,feedbackView(batch,feedbackState(feedbackFile(),batch.topic)));
  }
  const context={scope:first,args:profileArgs,focus,social,prior};
  const initial=compileSources(context,empty,today);
  const root=resolve('social-quick-results');
  mkdirSync(root,{recursive:true,mode:0o700});
  const dir=mkdtempSync(join(root,'sources-'));
  write(join(dir,'plan.json'),pretty({context,plan:planSources(first,profileArgs,focus)}));
  write(join(dir,'input.json'),pretty(empty));
  print({dir,social:social.length,prior:prior.length,next:initial.next});
} else if (['--check','--finish','--gaps'].includes(command) && first && !args.length) {
  const path = name=>join(first,name);
  const saved=load(path('plan.json')), raw=load(path('input.json'));
  const {context,plan}=JSON.parse(saved);
  if (pretty(plan)!==pretty(planSources(context.scope,context.args,context.focus))) throw Error('changed_plan');
  const checking=command==='--check';
  const asOf=checking ? read(path('report.json')).asOf : today;
  const report={...compileSources(context,JSON.parse(raw),asOf),inputHash:digest(saved+'\0'+raw)};
  if (command==='--gaps') print({stats:report.stats,gaps:report.gaps,next:report.next});
  else {
    const html=sourcesHTML(report);
    if (checking) {
      if (load(path('report.json'))!==pretty(report) || load(path('reading-list.html'))!==html)
        throw Error('changed_evidence_or_report');
    } else {
      if (existsSync(path('report.json')) || existsSync(path('reading-list.html'))) throw Error('already_finished');
      write(path('report.json'),pretty(report));
      write(path('reading-list.html'),html);
    }
    print({stats:report.stats,gaps:report.gaps,selected:report.items.map(a=>a.title)});
  }
} else throw Error(usage);
