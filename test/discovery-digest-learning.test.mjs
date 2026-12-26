import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDigest} from '../skills/information-discovery/src/social-digest-store.mjs';
import {selectDigest,digestProfile} from '../skills/information-discovery/src/social-digest.mjs';
import {applyFeedback,feedbackKey} from '../skills/information-discovery/src/discovery-feedback.mjs';

const clockStart=Date.parse('2026-01-05T00:01:00.000Z');
const at=new Date(clockStart-60000).toISOString();
const route={source:'arxiv',query:'robotics',categories:['cs.RO']};
const profile={title:'Academic',academic:[route,{source:'github',query:'robotics'}],
  keywords:['robot'],exclude:['blocked'],frequency:'daily',at:'08:02',limit:3};
const common={capturedAt:at,kind:'feed',publishedAt:at,body:'robot',quality:0.6,author:null};
function paper(n,title,quality=0.6){
  const id='2601.'+String(n).padStart(5,'0');
  return {...common,quality,source:'arXiv',url:'https://arxiv.org/abs/'+id+'v1',title:'Robot '+title,
    academic:{type:'paper',id,version:1,updatedAt:at}};
}
function repo(name,topics=[],quality=0.6){
  const repo='demo/robot-'+name;
  return {...common,quality,source:'GitHub',url:'https://github.com/'+repo,title:repo,
    academic:{type:'repository',repo,topics,pushedAt:at}};
}
const items=[paper(1,'hardware',0.71),paper(2,'control',0.68),paper(3,'manipulation'),paper(4,'manipulation blocked',1),
  repo('alpha',[],0.7),repo('bravo',['robot-manipulation'])];
function fixture(t){
  const directory=mkdtempSync(join(tmpdir(),'academic-feedback-'));
  const ctx={now:clockStart,calls:0,items};
  const handles=[];
  ctx.open=()=>{
    const db=openDigest({directory,sourceRoot:directory,clock:()=>ctx.now,fetchResearch:async spec=>{
      ctx.calls++;
      return structuredClone(ctx.items.filter(x=>x.source.toLowerCase()===spec.source));
    }});
    handles.push(db);
    return db;
  };
  t.after(()=>{for(const handle of handles)handle.close();rmSync(directory,{recursive:true,force:true});});
  ctx.db=ctx.open();
  ctx.plan=(config=profile)=>{
    const draft=ctx.db.propose(config);
    return ctx.db.change(draft.id,'activate',draft.approval);
  };
  return ctx;
}
const change=(item,action)=>({url:item.url,title:item.title,action,...(item.academic.topics?{topics:item.academic.topics}:{})});
const calibration=change(paper(91,'manipulation'),'save');
const urls=xs=>xs.map(p=>p.url);
test('full-pool learning is applied before truncation, after hard filters, with untouched controls',()=>{
  const input=structuredClone(items),config=digestProfile(profile);
  const state=applyFeedback({},paper(91,'manipulation'),'save');
  const raw=selectDigest(config,items,{now:clockStart});
  const after=selectDigest(config,items,{now:clockStart,learning:{state}});
  assert.deepEqual(items,input);
  assert.deepEqual(urls(after.report.baseline),urls(raw.report.picks));
  assert.deepEqual(after.report.learning,{feedbackCount:1,paused:false,adjusted:2,filtered:0});
  assert.ok(after.report.picks.some(x=>x.baseRank===null));
  assert.ok(after.report.picks.every(x=>!x.title.includes('blocked')));
  assert.ok(after.report.picks.some(x=>x.academic.type==='repository'&&x.personalization.delta>0));
  assert.ok(after.report.picks.some(x=>x.academic.type==='paper'&&x.personalization.delta>0));
  const paused=selectDigest(config,items,{now:clockStart,learning:{state,paused:true}});
  assert.deepEqual(urls(paused.report.picks),urls(raw.report.picks));
  assert.ok(after.backlog.every(x=>!x.personalization));
});
test('explicit samples transfer to a single scheduled slot, never to another subscription',async t=>{
  const ctx=fixture(t),{db}=ctx;
  const a=ctx.plan(),b=ctx.plan();
  const other=ctx.open();
  db.learn(a.id,{rev:a.rev,revision:0,changes:[calibration,change(items[0],'skip')]});
  assert.equal(other.learning(a.id).feedbackCount,2);
  assert.throws(()=>other.learn(a.id,{rev:a.rev,revision:0,changes:[calibration]}),/feedback_changed/);
  assert.equal(other.learning(b.id).feedbackCount,0);
  assert.equal(ctx.calls,0);
  ctx.now+=61000;
  const both=await other.tick();
  assert.equal(ctx.calls,2);
  const [learned,base]=[a,b].map(sub=>both.find(x=>x.id===sub.id));
  assert.deepEqual(urls(learned.report.baseline),urls(base.report.picks));
  assert.equal(base.report.learning,undefined);
  assert.equal(learned.report.learning.filtered,1);
  assert.equal(learned.report.picks.length,3);
  assert.ok(!urls(learned.report.picks).includes(items[0].url));
  assert.deepEqual(await db.tick(),[]);
  assert.equal(db.history(a.id).runs.length,1);
  const raw=db.inbox(learned.run),first=raw.report.picks[0];
  const replay=db.personalized(learned.run);
  assert.deepEqual(replay.picks.map(p=>p.baseRank),raw.report.picks.map(p=>p.baseRank));
  assert.ok(replay.picks.some(p=>p.baseRank===null));
  const skip=db.rate(learned.run,1,'skip');
  assert.ok(!skip.picks.some(x=>x.url===first.url));
  const undo=other.rate(learned.run,1,'undo');
  assert.ok(undo.picks.some(x=>x.url===first.url&&x.originalRank===1));
  assert.deepEqual(db.inbox(learned.run),raw);
  assert.equal(ctx.calls,2);
  db.change(a.id,'edit',{...profile,title:'New scope'});
  assert.equal(db.learning(a.id).feedbackCount,0);
  assert.throws(()=>other.rate(learned.run,1,'approve'),/feedback_scope_changed/);
});
test('delivered marks survive a restart and affect new candidates, with no extra requests on replay',async t=>{
  const ctx=fixture(t),a=ctx.plan();
  ctx.items=[repo('arm',['robot-manipulation'])];
  const first=await ctx.db.run(a.id);
  const original=ctx.db.inbox(first.run);
  ctx.db.rate(first.run,1,'save');
  ctx.db.rate(first.run,1,'approve');
  const db=ctx.open();
  assert.equal(db.learning(a.id).feedbackCount,1);
  ctx.items=items;
  ctx.now+=61000;
  const [second]=await db.tick({id:a.id,expectedRev:a.rev});
  assert.equal(second.report.learning.adjusted,2);
  assert.equal(second.report.picks.find(p=>p.url===items[2].url).personalization.delta,0.55);
  assert.deepEqual(db.inbox(first.run),original);
  assert.equal(db.learning(a.id,'pause').paused,true);
  assert.throws(()=>db.rate(first.run,1,'save'),/learning_paused/);
  assert.equal(db.personalized(first.run).picks[0].personalization.delta,0);
  assert.equal(db.learning(a.id,'resume').paused,false);
  assert.equal(db.personalized(first.run).picks[0].personalization.action,'approve');
  assert.equal(db.learning(a.id,'reset').feedbackCount,0);
  assert.equal(ctx.calls,4);
  assert.equal(feedbackKey(first.report.picks[0]),'github:demo/robot-arm');
});
test('calibration rejects stale, malformed, duplicated or out-of-scope samples atomically',t=>{
  const ctx=fixture(t),a=ctx.plan({...profile,academic:[route]}),db=ctx.db;
  const batch=(row,rev=a.rev)=>db.learn(a.id,{rev,revision:0,changes:[calibration,row]});
  assert.throws(()=>batch(calibration,a.rev-1),/plan_changed/);
  for(const bad of [calibration,change(items[4],'save'),{...calibration,url:'https://example.com'},
    {...change(items[1],'save'),title:'password=123'},change(items[2],'open'),{...change(items[2],'save'),notes:'private'}]){
    assert.throws(()=>batch(bad));
  }
  assert.equal(db.learning(a.id).feedbackCount,0);
  assert.throws(()=>db.learning(ctx.plan({title:'Other',keywords:['robot'],kinds:['articles']}).id),/wrong_runner/);
  db.change(a.id,'cancel');
  assert.throws(()=>batch(calibration),/wrong_runner/);
  assert.equal(ctx.calls,0);
});
