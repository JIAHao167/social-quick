import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDigest} from '../skills/information-discovery/src/social-digest-store.mjs';

const paper='2502.02010',extra='2502.02011';
const iso=ms=>new Date(ms).toISOString();
const submittedAt='2025-02-22T00:00:00.000Z';
const excerpt='New robot control with matched trials on several test platforms.';
const title=id=>id===paper?'Improving robot control':'Robot grasp simulation';
const abs=id=>'https://arxiv.org/abs/'+id;
const cite=(url,location,quote)=>({url,location,quote,passage:'Excerpt: '+quote+'.'});

// Host reads are distinct from the scheduled index capture. The fake transport
// never follows links or fetches a README, even on validation failures.
function packet(ctx,id=paper,version=2){
  const observedAt=iso(ctx.now),url='https://arxiv.org/html/'+id+'v'+version;
  const repo='https://github.com/example/control';
  return {queries:[],web:[{id,title:title(id),excerpt,version,submittedAt,observedAt}],
    reviews:[{id,url,observedAt,format:'html',task:'control',fit:'Matched tasks',
      method:cite(url,'Section 2','Modulate force'),result:cite(url,'Table 2','From 52% to 70% on task A'),
      comparison:'Task A increased from 52% to 70%.',contribution:'Force control',
      limitation:'A single lab',firstStep:'Try task A',minimum:'simulation',
      code:{repo:'example/control',from:abs(id),targets:[repo],role:'implementation',
        link:cite(abs(id),'Header','Training code'),entry:'eval.py',scope:'Simulation tests',
        readme:cite(repo,'README','Run eval.py locally')}}]};
}
function fixture(t){
  const directory=mkdtempSync(join(tmpdir(),'scheduled-review-'));
  const ctx={now:Date.parse('2025-02-22T01:00:00Z'),reads:0,lookups:0,papers:[paper],version:2};
  const handles=[];
  ctx.open=()=>{
    const store=openDigest({directory,sourceRoot:directory,clock:()=>ctx.now,
      fetchResearch:async()=>{
        ctx.reads++;
        return ctx.papers.map(id=>({title:title(id),url:abs(id)+'v'+ctx.version,body:excerpt,
          kind:'feed',source:'arXiv',author:null,coverage:'index',quality:0.7,
          publishedAt:submittedAt,capturedAt:iso(ctx.now),
          academic:{id,type:'paper',provider:'arxiv',version:ctx.version,updatedAt:submittedAt}}));
      },
      fetchCode:async()=>{ctx.lookups++;throw Error('unexpected automatic lookup');}
    });
    handles.push(store);
    return store;
  };
  t.after(()=>{
    for(const store of handles)store.close();
    rmSync(directory,{recursive:true,force:true});
  });
  ctx.db=ctx.open();
  ctx.activate=(schedule={frequency:'once',runAt:iso(ctx.now)},deep={webQueries:1,preferences:{prefer:['simulation']}})=>{
    const profile={title:'Robots',keywords:['robot'],academic:[{source:'arxiv',category:'cs.RO'}],
      limit:1,codeChecks:1,maxAgeDays:3,deep,...schedule};
    const draft=ctx.db.propose(profile);
    return ctx.db.change(draft.id,'activate',draft.approval);
  };
  return ctx;
}
test('only the scheduled deep host claims the slot; a second handle can finish once',async t=>{
  const ctx=fixture(t),{db}=ctx,other=ctx.open(),{id,rev}=ctx.activate();
  assert.deepEqual(await db.tick(),[]);
  assert.equal(ctx.reads,0);
  const start=await db.deepStart(id,rev);
  assert.equal(start.stage,'needs_review');
  assert.deepEqual(start.candidates.map(x=>x.id),[paper]);
  assert.deepEqual(other.deepPool(start.run).candidates,start.candidates);
  assert.equal(ctx.reads,1);
  assert.equal(ctx.lookups,0);
  assert.equal(db.unread().length,0);
  const out=other.deepFinish(start.run,packet(ctx));
  assert.equal(out.id,id);
  assert.equal(out.run,start.run);
  assert.equal(out.state,'ok');
  assert.equal(out.report.picks[0].id,paper);
  assert.equal(out.report.picks[0].code.linked,true);
  assert.equal(out.report.picks[0].coverage,'fulltext_sections');
  assert.equal(db.show(id).state,'completed');
  assert.equal(db.show(id).nextAt,null);
  assert.equal(db.history(id).runs.length,1);
  assert.equal(db.unread().length,1);
  assert.throws(()=>db.deepFinish(start.run,packet(ctx)));
  assert.deepEqual(db.inbox(start.run).report,out.report);
});
test('stale, forged or over-budget evidence cannot publish; correction uses the same snapshot',async t=>{
  const ctx=fixture(t),{db}=ctx,{id,rev}=ctx.activate();
  const {run}=await db.deepStart(id,rev);
  for(const change of [
    x=>x.web[0].observedAt=iso(ctx.now-1),
    x=>x.reviews[0].observedAt=iso(ctx.now-1),
    x=>x.web.push(packet(ctx,extra).web[0]),
    x=>x.reviews.push(packet(ctx,extra).reviews[0]),
    x=>x.queries=['robot simulation','robot transfer'],
    x=>x.reviews[0].result.quote='another experiment',
    x=>x.web[0].title='Different robot paper'
  ]){
    const input=packet(ctx);change(input);
    assert.throws(()=>db.deepFinish(run,input));
  }
  assert.equal(db.unread().length,0);
  assert.equal(db.deepFinish(run,packet(ctx)).report.picks[0].id,paper);
  assert.equal(ctx.reads,1);
});
test('host-only additions require a declared query and may retain missing implementation evidence',async t=>{
  const ctx=fixture(t),{db}=ctx,{id,rev}=ctx.activate();
  const {run}=await db.deepStart(id,rev);
  const host=packet(ctx,extra);
  host.reviews[0].code={reason:'Release pending'};
  assert.throws(()=>db.deepFinish(run,host));
  host.queries=['robot grasp simulation'];
  const out=db.deepFinish(run,host);
  assert.equal(out.report.picks[0].id,extra);
  assert.equal(out.report.picks[0].code.linked,false);
  assert.equal(out.state,'partial');
  assert.equal(ctx.reads,1);
});
test('expired, paused and superseded jobs cannot write an inbox item',async t=>{
  for(const scenario of ['expired','paused','edited']){
    const ctx=fixture(t),{db}=ctx;
    const active=ctx.activate({frequency:'daily',at:'09:01'});
    ctx.now=Date.parse(active.nextAt);
    const {run}=await db.deepStart(active.id,active.rev);
    if(scenario==='expired')ctx.now+=31*60000;
    if(scenario==='paused')db.change(active.id,'pause');
    if(scenario==='edited')db.change(active.id,'edit',{...active.profile,title:'Changed plan'});
    assert.throws(()=>db.deepFinish(run,packet(ctx)),scenario);
    assert.equal(db.unread().length,0,scenario);
    assert.throws(()=>db.inbox(run));
  }
});
test('feedback follows original ranks, persists per subscription, and never edits historical evidence',async t=>{
  const ctx=fixture(t),{db}=ctx;
  async function finish(){
    const {id,rev}=ctx.activate(),{run}=await db.deepStart(id,rev);
    db.deepFinish(run,packet(ctx));
    return run;
  }
  const first=await finish(),snapshot=db.inbox(first).report;
  ctx.now+=61000;
  const second=await finish(),other=ctx.open();
  assert.throws(()=>db.rate(first,0,'like'));
  assert.throws(()=>db.rate(first,2,'hide'));
  assert.throws(()=>db.rate(first,1,'opened'));
  db.rate(first,1,'like');
  assert.equal(other.personalized(first).picks[0].personalization.action,'like');
  assert.equal(other.personalized(second).picks[0].personalization.action,null);
  db.rate(first,1,'hide');
  assert.equal(other.personalized(first).picks.length,0);
  assert.equal(other.personalized(second).picks.length,1);
  other.rate(first,1,'undo');
  assert.equal(db.personalized(first).picks[0].id,paper);
  assert.equal(db.personalized(first).picks[0].personalization.action,null);
  assert.deepEqual(db.inbox(first).report,snapshot);
  assert.equal(ctx.reads,2);
});
test('the same arXiv revision does not reappear on the next day',async t=>{
  const ctx=fixture(t),{db}=ctx,active=ctx.activate({frequency:'daily',at:'09:01'});
  ctx.now=Date.parse(active.nextAt);
  const first=await db.deepStart(active.id,active.rev);
  db.deepFinish(first.run,packet(ctx));
  ctx.now=Date.parse(db.show(active.id).nextAt);
  ctx.papers.push(extra);
  const second=await db.deepStart(active.id,active.rev);
  assert.deepEqual(second.candidates.map(x=>x.id),[extra]);
  assert.throws(()=>db.deepFinish(second.run,packet(ctx)));
  const next=db.deepFinish(second.run,packet(ctx,extra));
  assert.deepEqual(next.report.picks.map(x=>x.id),[extra]);
  assert.equal(db.history(active.id).runs.length,2);
});
test('an outdated revision cannot claim and concurrent starts read a due slot only once',async t=>{
  const ctx=fixture(t),{db}=ctx,other=ctx.open(),{id,rev}=ctx.activate();
  await assert.rejects(other.deepStart(id,rev+1),/plan_changed/);
  assert.equal(ctx.reads,0);
  const jobs=await Promise.all([db.deepStart(id,rev),other.deepStart(id,rev)]);
  assert.deepEqual(jobs.map(x=>x.stage).sort(),['needs_review','not_due_or_already_claimed']);
  const {run}=jobs.find(x=>x.stage==='needs_review');
  assert.equal(ctx.reads,1);
  assert.equal(db.history(id).runs.length,1);
  assert.throws(()=>other.deepFinish(run,packet(ctx,paper,1)),/older_paper_version/);
  const out=db.deepFinish(run,packet(ctx));
  assert.equal(out.report.deliveryRun,run);
  assert.throws(()=>other.deepPool(run),/inactive_deep_run/);
});
test('personalization reorders ties, original ranks remain addressable, and editing clears old votes',async t=>{
  const ctx=fixture(t),{db}=ctx;
  ctx.papers.push(extra);
  const a=ctx.activate({frequency:'daily',at:'09:01',limit:2,codeChecks:2},{webQueries:0});
  ctx.now=Date.parse(a.nextAt);
  const {run}=await db.deepStart(a.id,a.rev);
  const host=packet(ctx),second=packet(ctx,extra);
  host.web.push(...second.web);
  host.reviews.push(...second.reviews);
  const {report}=db.deepFinish(run,host);
  assert.deepEqual(report.picks.map(x=>x.id),[paper,extra]);
  db.preferences(a.id,{prefer:['grasp']});
  const view=db.personalized(run).picks;
  assert.deepEqual(view.map(x=>[x.id,x.originalRank]),[[extra,2],[paper,1]]);
  assert.equal(view[0].points,report.picks[1].points);
  const after=db.rate(run,1,'hide');
  assert.deepEqual(after.picks.map(x=>x.id),[extra]);
  assert.equal(after.feedbackCount,1);
  assert.deepEqual(db.inbox(run).report,report);
  db.change(a.id,'edit',{...a.profile,title:'Different research'});
  assert.equal(db.preferences(a.id).feedbackCount,0);
  assert.throws(()=>db.rate(run,1,'undo'),/feedback_scope_changed/);
  assert.deepEqual(db.inbox(run).report,report);
});
test('a direct omission applies to web additions and an empty host result never invents a paper',async t=>{
  const ctx=fixture(t),{db}=ctx,a=ctx.activate(undefined,{webQueries:1,omit:[paper]});
  const {run,candidates}=await db.deepStart(a.id,a.rev);
  assert.deepEqual(candidates,[]);
  const host=packet(ctx);
  host.queries=['simulator'];
  assert.throws(()=>db.deepFinish(run,host),/already_seen_or_hidden/);
  const {report,state}=db.deepFinish(run,{issues:['no_new_papers']});
  assert.equal(state,'partial');
  assert.deepEqual(report.picks,[]);
  assert.equal(db.show(a.id).state,'completed');
});
test('pausing a deep review restores the evidence order while feedback ranks still refer to the delivered edition',async t=>{
  const ctx=fixture(t),{db}=ctx;
  ctx.papers=[paper,extra];
  const {id,rev}=ctx.activate({frequency:'once',runAt:iso(ctx.now),limit:2,codeChecks:2},{webQueries:0});
  db.learn(id,{rev,revision:0,changes:[{title:title(extra),url:abs(extra),action:'save'}]});
  const {run}=await db.deepStart(id,rev);
  const entries=[packet(ctx),packet(ctx,extra)];
  const out=db.deepFinish(run,{web:entries.flatMap(e=>e.web),reviews:entries.flatMap(e=>e.reviews)});
  assert.deepEqual(out.report.picks.map(p=>p.id),[extra,paper]);
  db.learning(id,'pause');
  assert.deepEqual(db.personalized(run).picks.map(p=>[p.id,p.originalRank]),[[paper,2],[extra,1]]);
  db.learning(id,'resume');
  assert.deepEqual(db.rate(run,1,'undo').picks.map(p=>p.id),[paper,extra]);
  assert.deepEqual(db.inbox(run).report,out.report);
});


test('portable host hands a deep edition to the thread once and keeps feedback out of the receipt',async t=>{
  const {execFileSync}=await import('node:child_process');
  const {userInfo}=await import('node:os');
  const {fileURLToPath}=await import('node:url');
  const {hash}=await import('../skills/information-discovery/src/social-digest.mjs');
  const cwd=mkdtempSync(join(tmpdir(),'edition-')),root=join(cwd,'social-quick-results');
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const u=userInfo(),directory=join(root,'subscriptions-'+hash([u.homedir,u.username,u.uid]).slice(0,16));
  const db=openDigest({sourceRoot:root,directory,fetchResearch:async()=>[]});
  let id,run;
  try{
    const draft=db.propose({title:'Robots',keywords:['robot'],academic:[{source:'arxiv',category:'cs.RO'}],
      limit:1,codeChecks:1,deep:{webQueries:1},frequency:'once',runAt:iso(Date.now()-500)});
    const plan=db.change(draft.id,'activate',draft.approval);
    id=draft.id;
    run=(await db.deepStart(id,plan.rev)).run;
    const host=packet({now:Date.now()});host.queries=['robot'];
    db.deepFinish(run,host);
  }finally{db.close();}
  function call(name,...args){
    const script=fileURLToPath(new URL('../skills/information-discovery/scripts/social-digest'+name+'.mjs',import.meta.url));
    return JSON.parse(execFileSync(process.execPath,[script,...args],{cwd,encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe']}));
  }
  assert.equal(call('-host','--notice',id).counts.reviewed,1);
  assert.equal(call('-host','--handoff',id,run).handoff.run,run);
  assert.equal(call('-host','--handoff',id,run).stage,'already_prepared');
  assert.equal(call('','--rate',run,'1','hide').picks.length,0);
  assert.equal(call('','--receipt',run).report.picks.length,1);
  assert.equal(call('','--rate',run,'1','undo').picks.length,1);
});
