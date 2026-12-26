import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDigest,previewDigest} from '../skills/information-discovery/src/social-digest-store.mjs';

const feed='https://news.mit.edu/rss/topic/students';
const localPlan={title:'海上研究',keywords:['海上'],frequency:'daily',at:'09:00'};
const remote={...localPlan,kinds:[],feeds:[feed]};
const item=(n,kind='articles')=>({kind,url:'https://example.org/notes/'+n,title:'海上观测 '+n,
  body:'航线记录',quote:null,author:null,source:'研究站',deadline:null,quality:0.8,
  coverage:'摘要',publishedAt:null,capturedAt:'2026-06-01T00:00:00Z'});
function setup(t,overrides={}) {
  const dir=mkdtempSync(join(tmpdir(),'sq-subscriptions-'));
  const ctx={time:Date.parse('2026-06-02T00:59:59Z'),dir,items:[item(1),item(2)],calls:0};
  const options={directory:dir,sourceRoot:dir,clock:()=>ctx.time,
    local:()=>({items:ctx.items,issues:[]}),fetchFeed:async()=>{ctx.calls++;return [item(1,'feed')];},...overrides};
  const open=new Set();
  ctx.start=()=>{const s=openDigest(options);open.add(s);return s;};
  ctx.db=ctx.start();
  ctx.activate=(p=localPlan)=>{
    const s=ctx.db.propose(p);
    return ctx.db.change(s.id,'activate',s.approval);
  };
  t.after(()=>{for(const db of open) db.close();rmSync(dir,{recursive:true,force:true});});
  return ctx;
}

test('preview is offline and does not create a subscription ledger',t=>{
  const {dir}=setup(t),source=join(dir,'absent');
  const p=previewDigest(source,remote);
  assert.equal(p.report.mode,'preview');
  assert.equal(p.report.status,'partial');
  assert.equal(p.terms.costCny,0);
  assert.equal(existsSync(source),false);
});
test('approval is revision and state bound. Edits pause delivery and cancellation is terminal',async t=>{
  const c=setup(t),d=c.db, draft=d.propose(localPlan);
  assert.equal(draft.state,'pending_authorization');
  await assert.rejects(d.run(draft.id),/not_active/);
  const p=d.change(draft.id,'edit',{...localPlan,limit:4});
  assert.throws(()=>d.change(p.id,'activate',draft.approval),/approval_mismatch/);
  const active=d.change(p.id,'activate',p.approval);
  assert.equal(active.nextAt,'2026-06-02T01:00:00.000Z');
  const paused=d.change(p.id,'pause');
  c.time+=60000;
  assert.deepEqual(await d.tick(),[]);
  assert.throws(()=>d.change(p.id,'resume',p.approval),/approval_mismatch/);
  assert.equal(d.change(p.id,'resume',paused.approval).nextAt,'2026-06-03T01:00:00.000Z');
  d.change(p.id,'cancel');
  assert.throws(()=>d.change(p.id,'edit',localPlan),/already_cancelled/);
  assert.equal(d.history(p.id).changes.length,6);
});
test('durable inbox, once per due slot, one catch-up, overflow and duplicate suppression after reopen',async t=>{
  const c=setup(t),p=c.activate({...localPlan,limit:1});
  assert.deepEqual(await c.db.tick(),[]);
  c.time+=1000;
  const [r]=await c.db.tick();
  assert.equal(r.report.counts.remaining,1);
  const d=c.start();
  assert.deepEqual(d.inbox(r.run).report,r.report);
  assert.match(d.inbox(r.run).html,/海上观测/);
  assert.deepEqual(await d.tick(),[]);
  c.time+=7*86400000;
  const [next]=await d.tick();
  assert.equal(next.report.picks.length,1);
  assert.notEqual(next.report.picks[0].url,r.report.picks[0].url);
  assert.deepEqual(await c.db.tick(),[]);
  assert.equal((await d.run(p.id)).report.picks.length,0);
  assert.equal(d.history(p.id).runs.length,3);
});
test('simultaneous ticks and manual calls have one winner, scheduled feeds are shared across topics',async t=>{
  let release,calls=0;
  const c=setup(t,{fetchFeed:()=>new Promise(resolve=>{calls++;release=resolve;})});
  const a=c.activate(remote),other=c.start();
  c.time+=1000;
  const pending=c.db.tick();
  assert.deepEqual(await other.tick(),[]);
  await assert.rejects(other.run(a.id),/busy/);
  release([item(1,'feed')]);
  assert.equal((await pending).length,1);
  c.activate({...remote,title:'航行'});
  c.time+=86400000;
  const together=other.tick();
  release([item(1,'feed')]);
  const results=await together;
  assert.deepEqual(results.map(r=>r.state),['ok','ok']);
  assert.equal(calls,2);
  assert.deepEqual(results.map(r=>r.report.picks.length).sort(),[0,1]);
});
test('pause in flight invalidates publication and later sources while preserving request debit',async t=>{
  let release,calls=0;
  const c=setup(t,{fetchFeed:()=>new Promise(resolve=>{calls++;release=resolve;})});
  const p=c.activate({...remote,feeds:[feed,'https://rss.arxiv.org/atom/cs']});
  const running=c.db.run(p.id);
  const d=c.start();
  d.change(p.id,'pause');
  release([item(3,'feed')]);
  const result=await running;
  assert.equal(result.state,'superseded');
  assert.throws(()=>d.inbox(result.run),/no_report/);
  assert.equal(calls,1);
  assert.equal(d.show(p.id).requestsThisMonth,1);
});
test('monthly cap survives edits and resets at Shanghai month boundary, failures are not retried',async t=>{
  let calls=0;
  const c=setup(t,{fetchFeed:async()=>{calls++;throw Error('sensitive diagnostic');}});
  const d=c.db,p=c.activate({...remote,monthlyRequests:1});
  const result=await d.run(p.id);
  assert.equal(result.state,'failed');
  assert.doesNotMatch(JSON.stringify(result),/sensitive/);
  const changed=d.change(p.id,'edit',{...remote,monthlyRequests:1,limit:3});
  d.change(p.id,'activate',changed.approval);
  c.time=Date.parse('2026-06-30T15:59:59Z');
  assert.match((await d.run(p.id)).report.issues[0],/额度/);
  assert.equal(calls,1);
  c.time+=1000;
  await d.run(p.id);
  assert.equal(calls,2);
  assert.equal(d.show(p.id).requestsThisMonth,1);
});
test('no repeat request during cooldown, partial collection still delivers matching local records',async t=>{
  const c=setup(t),p=c.activate(remote);
  await c.db.run(p.id);
  const b=c.activate({...localPlan,feeds:[feed]});
  const r=await c.db.run(b.id);
  assert.equal(r.state,'partial');
  assert.equal(r.report.picks.length,2);
  assert.equal(c.calls,1);
  assert.equal(c.db.show(b.id).requestsThisMonth,0);
});
test('retains unselected feed items when the next page changes',async t=>{
  let first=true;
  const c=setup(t,{fetchFeed:async()=>first?[item(1,'feed'),item(2,'feed')]:[]});
  const p=c.activate({...remote,limit:1});
  const a=await c.db.run(p.id);
  first=false;c.time+=60001;
  const b=await c.db.run(p.id);
  assert.equal(b.report.picks.length,1);
  assert.notEqual(b.report.picks[0].url,a.report.picks[0].url);
});
test('feedback is subscription scoped and hides later versions until removed',async t=>{
  const c=setup(t),p=c.activate(),d=c.db;
  const a=await d.run(p.id);
  d.feedback(a.run,1);
  c.items=[{...item(1),body:'新增数据',capturedAt:'2026-06-02T00:00:00Z'}];
  assert.equal((await d.run(p.id)).report.picks.length,0);
  const b=c.activate();
  assert.equal((await d.run(b.id)).report.picks.length,1);
  d.feedback(a.run,1,false);
  assert.equal((await d.run(p.id)).report.picks[0].change,'updated');
  assert.deepEqual(d.inbox(a.run).report,a.report);
});
test('worker status expires and stale jobs cannot overwrite a newer run',async t=>{
  let release;
  const c=setup(t,{fetchFeed:()=>new Promise(resolve=>{release=resolve;})}),d=c.db,p=c.activate(remote);
  assert.equal(d.list().recentWorkerHeartbeat,false);
  d.heartbeat();
  assert.equal(c.start().list().recentWorkerHeartbeat,true);
  const old=d.run(p.id);
  c.time+=301000;
  const latest=c.start();
  assert.equal(latest.list().recentWorkerHeartbeat,false);
  const oldRelease=release;
  const job=latest.run(p.id);
  release([item(1,'feed')]);
  assert.equal((await job).state,'ok');
  oldRelease([item(2,'feed')]);
  assert.equal((await old).state,'interrupted');
});

test('unread reports exclude quiet checks and stay available after explicit acknowledgment',async t=>{
  const c=setup(t),d=c.db,p=c.activate();
  const a=await d.run(p.id);
  await d.run(p.id);
  assert.deepEqual(d.unread().map(row=>row.run),[a.run]);
  assert.equal(d.unread()[0].picks,2);
  const other=c.start();
  other.markRead(a.run);
  other.markRead(a.run);
  assert.deepEqual(d.unread(),[]);
  assert.equal(other.inbox(a.run).report.picks.length,2);
});

const browser={...localPlan,browserTopic:'海上观测'};
test('browser jobs require reviewed in-window session, never start from the RSS worker or a manual run',async t=>{
  let selector;
  const c=setup(t,{local:(_root,_kinds,session)=>{
    selector=session;
    return {items:[{...item(1),freshBrowser:true,coverage:'本轮正文摘录'}],issues:[]};
  }});
  const d=c.db,p=c.activate(browser);
  assert.equal(p.terms.maxReadsPerSlot,16);
  assert.equal(d.browserClaim(p.id).ready,false);
  c.time+=1000;
  assert.deepEqual(await d.tick(),[]);
  await assert.rejects(d.run(p.id),/wrong_runner/);
  const claim=d.browserClaim(p.id);
  assert.equal(claim.ready,true);
  assert.equal(c.start().browserClaim(p.id).ready,false);
  assert.deepEqual(claim.plan.map(r=>r.platform),['xiaohongshu','zhihu']);
  c.time+=30000;
  const r=c.start().browserFinish(claim.run,'search-abcdef');
  assert.deepEqual(selector,{sessionName:'search-abcdef',started:'2026-06-02T01:00:00.000Z',
    finished:'2026-06-02T01:00:30.000Z',plan:claim.plan});
  assert.equal(r.report.picks[0].freshBrowser,true);
  assert.match(d.inbox(r.run).html,/本轮浏览器核读/);
  assert.throws(()=>d.browserFinish(claim.run,'search-abcdef'),/browser_slot_closed/);
});
test('browser login failures, invalid input, pause and expired slots never substitute archival results',t=>{
  const c=setup(t), d=c.db,p=c.activate(browser);
  assert.throws(()=>c.activate({...browser,feeds:[feed]}),/invalid_browser_scope/);
  assert.throws(()=>c.activate({...browser,browserTopic:'--help'}),/invalid_browser_scope/);
  c.time+=1000;
  for(const session of ['blocked','search-abcdef']) {
    const claim=d.browserClaim(p.id);
    const result=d.browserFinish(claim.run,session);
    assert.equal(result.state,'failed');
    assert.equal(result.report.picks.length,0);
    c.time+=86400000;
  }
  const expired=d.browserClaim(p.id);
  c.time+=1800001;
  assert.throws(()=>d.browserFinish(expired.run,'blocked'),/browser_slot_closed/);
  c.time+=86400000;
  const paused=d.browserClaim(p.id);
  d.change(p.id,'pause');
  assert.throws(()=>d.browserFinish(paused.run,'blocked'),/browser_slot_closed/);
  assert.equal(d.history(p.id).requests.length,0);
});

test('a scoped wakeup cannot advance an unrelated subscription',async t=>{
  const c=setup(t),a=c.activate(),b=c.activate({...localPlan,title:'其他任务'});
  c.time+=1000;
  assert.deepEqual((await c.db.tick({id:a.id})).map(r=>r.id),[a.id]);
  assert.equal(c.db.history(b.id).runs.length,0);
  assert.deepEqual((await c.db.tick()).map(r=>r.id),[b.id]);
});
