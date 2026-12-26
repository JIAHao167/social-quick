import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {digestProfile,nextDigest} from '../skills/information-discovery/src/social-digest.mjs';
import {openDigest} from '../skills/information-discovery/src/social-digest-store.mjs';

const runAt='2026-12-26T04:21:00.000Z', due=Date.parse(runAt), end=due+1800000;
const plan={title:'单次巡检',keywords:['面试'],browserTopic:'面试经验',frequency:'once',runAt};
function setup(t) {
  const directory=mkdtempSync(join(tmpdir(),'digest-once-'));
  const ctx={now:due-1000,reads:0};
  const options={directory,sourceRoot:directory,clock:()=>ctx.now,fetchFeed:async()=>assert.fail('unexpected fetch'),
    local:()=>{
      ctx.reads++;
      if (ctx.throwOnRead) throw Error('private error');
      return {issues:[],items:[{kind:'articles',freshBrowser:true,title:'面试经验',body:'访谈整理',source:'样本',
        author:null,quote:null,quality:0.7,url:'https://example.org/interview',coverage:'本轮正文摘录',
        capturedAt:new Date(ctx.now).toISOString(),publishedAt:null,deadline:null}]};
    }};
  const handles=[];
  ctx.open=()=>{const db=openDigest(options);handles.push(db);return db;};
  t.after(()=>{for (const db of handles) db.close();rmSync(directory,{recursive:true,force:true});});
  ctx.db=ctx.open();
  const draft=ctx.db.propose(plan);
  ctx.id=draft.id;
  assert.equal(ctx.db.change(ctx.id,'activate',draft.approval).nextAt,runAt);
  return ctx;
}

test('only reviewed browser plans accept an unambiguous canonical UTC one-shot schedule',()=>{
  const profile=digestProfile(plan);
  assert.deepEqual(digestProfile(profile),profile);
  assert.equal(nextDigest(profile,due-1000),runAt);
  assert.equal(nextDigest(profile,end),null);
  const {browserTopic,...local}=plan;
  assert.throws(()=>digestProfile(local),/invalid_schedule/);
  for (const change of [{runAt:undefined},{runAt:'2026-12-26T04:21:00'},{runAt:'2026-02-30T00:00:00.000Z'},
    {frequency:'daily'},{at:'09:00'},{weekday:1},{feeds:['https://news.mit.edu/rss/topic/students']}])
    assert.throws(()=>digestProfile({...plan,...change}),/invalid_schedule|invalid_browser_scope/);
});

test('two workers compete for a single slot, publication commits once and remains readable',async t=>{
  const c=setup(t),{db,id}=c,other=c.open();
  assert.equal(db.browserClaim(id).ready,false);
  c.now=due;
  assert.deepEqual(await db.tick(),[]);
  const job=db.browserClaim(id);
  assert.equal(job.ready,true);
  assert.equal(job.expiresAt,new Date(end).toISOString());
  assert.equal(other.show(id).nextAt,null);
  assert.equal(other.browserClaim(id).ready,false);
  assert.throws(()=>other.change(id,'edit',plan),/already_claimed/);
  c.now+=3000;
  const receipt=other.browserFinish(job.run,'search-abc123');
  assert.equal(receipt.state,'ok');
  assert.equal(receipt.report.nextAt,null);
  assert.equal(receipt.report.picks.length,1);
  assert.equal(db.show(id).state,'completed');
  assert.equal(db.history(id).runs.length,1);
  assert.deepEqual(db.inbox(job.run).report,receipt.report);
  assert.throws(()=>db.browserFinish(job.run,'search-abc123'),/browser_slot_closed/);
  assert.throws(()=>db.change(id,'edit',plan),/already_completed/);
  assert.throws(()=>db.change(id,'resume'),/already_completed/);
  assert.equal(c.open().browserClaim(id).ready,false);
  assert.equal(c.reads,1);
});

test('blocked login leaves one failed receipt without rescheduling',t=>{
  const c=setup(t),{db,id}=c;
  c.now=due;
  const {run}=db.browserClaim(id);
  assert.equal(db.browserFinish(run,'blocked').state,'failed');
  assert.equal(db.show(id).state,'completed');
  assert.equal(db.inbox(run).report.status,'failed');
  assert.equal(db.unread().length,1);
  assert.equal(db.browserClaim(id).ready,false);
  assert.equal(c.reads,0);
});

test('an unreadable one-time browser result consumes the slot without disclosing exceptions',t=>{
  const c=setup(t),{db,id}=c;
  c.now=due;
  c.throwOnRead=true;
  const job=db.browserClaim(id);
  const r=db.browserFinish(job.run,'search-abc123');
  assert.equal(r.state,'failed');
  assert.doesNotMatch(JSON.stringify(r),/private error/);
  assert.equal(db.show(id).state,'completed');
  assert.equal(db.browserClaim(id).ready,false);
});

test('a paused pending plan can resume once, but pausing an occupied slot is terminal',t=>{
  const c=setup(t),{db,id}=c;
  const paused=db.change(id,'pause');
  c.now=due;
  assert.equal(db.browserClaim(id).ready,false);
  db.change(id,'resume',paused.approval);
  const job=db.browserClaim(id);
  assert.equal(job.ready,true);
  assert.equal(db.change(id,'pause').state,'completed');
  assert.throws(()=>db.change(id,'resume',paused.approval),/already_completed/);
  assert.throws(()=>db.browserFinish(job.run,'blocked'),/browser_slot_closed/);
  assert.equal(db.browserClaim(id).ready,false);
});

test('a late browser worker never receives a fresh window or a second claim after interruption',t=>{
  const c=setup(t),{db,id}=c;
  c.now=end-1;
  const job=db.browserClaim(id);
  assert.equal(job.expiresAt,new Date(end).toISOString());
  c.now=end;
  const other=c.open();
  assert.throws(()=>other.browserFinish(job.run,'search-abc123'),/browser_slot_closed/);
  assert.equal(db.show(id).state,'completed');
  assert.equal(db.history(id).runs[0].state,'interrupted');
  assert.equal(db.browserClaim(id).ready,false);
  assert.throws(()=>db.inbox(job.run),/no_report/);
  assert.equal(c.reads,0);
});

test('a missed one-shot closes without a claim and a stale approval cannot reactivate it',t=>{
  const c=setup(t),{db,id}=c;
  const pending=db.propose(plan);
  c.now=end;
  assert.equal(db.browserClaim(id).ready,false);
  assert.equal(db.show(id).state,'completed');
  assert.equal(db.history(id).runs.length,0);
  assert.throws(()=>db.change(pending.id,'activate',pending.approval),/expired_schedule/);
  c.now=due;
  assert.equal(db.browserClaim(id).ready,false);
});
