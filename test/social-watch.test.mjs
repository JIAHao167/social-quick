import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,mkdirSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {watchPlan,validateVisit,receiveVisit,snapshotId} from '../skills/information-discovery/src/social-watch.mjs';
import {watchTemplate,rankWatch} from '../skills/information-discovery/src/social-watch-rank.mjs';
import {history,processWatch} from '../skills/information-discovery/src/social-watch-run.mjs';
import {watchReceipt,watchPicks} from '../skills/information-discovery/scripts/social-watch-browser.mjs';

const owner='https://www.xiaohongshu.com/user/profile/'+'a'.repeat(24);
const link=n=>'https://www.xiaohongshu.com/explore/'+String(n).padStart(24,'0');
const stamp=n=>'2026-12-'+n+'T01:00:00.000Z';
function sample(){
 const state={version:1,source:'fixture',terms:['申博'],observedAt:stamp(20),authors:[
  {name:'示例',url:owner,keyword:'申博',baselineAt:stamp(20),seen:[link(1)],read:[link(1)],delivered:[]}]};
 const plan=watchPlan(state),visit={baseline:plan.baseline,observedAt:stamp(24),profiles:[{url:owner,status:'ok',
  listed:[link(1),link(2),link(3)],works:[
   {url:link(2),owner,title:'面试',date:'2026-12-23',at:stamp(23),chars:380,quote:'科研思路',page:null}]}]};
 return {state,plan,visit};
}
function score({state,plan,visit},edit=()=>{}){
 const review=watchTemplate(plan,visit);
 review.authors.forEach(a=>{a.reason='已核对';a.reviews.forEach((r,i)=>Object.assign(r,{kind:'guide',focus:'面试'+i,reason:'核对细节',caution:'受限于抽样',quality:3,practical:2,relevance:3}))});
 edit(review);
 return rankWatch(state,plan,visit,review);
}
function advance(next,day){
 const plan=watchPlan(next),{visit}=sample();
 visit.baseline=plan.baseline;visit.observedAt=stamp(day);visit.profiles[0].works[0].at=stamp(day);
 return {state:next,plan,visit};
}
test('new publication distinct from new URLs and unread items',()=>{
 const {state,report}=score(sample());
 assert.deepEqual(report.stats,{listed:3,read:1,unseen:2,newPublished:1,seenBefore:0});
 assert.equal(report.recommendations[0].novelty,'new');
 assert.equal(state.authors[0].read.length,2);assert.equal(state.authors[0].seen.length,3);
});
test('second visit cannot deliver the same work again',()=>{
 const next=advance(score(sample()).state,25);
 const r=score(next).report;
 assert.equal(r.stats.newPublished,0);assert.equal(r.stats.unseen,0);
 assert.equal(r.outcomes[0].decision,'already_delivered');assert.equal(r.recommendations.length,0);
});
test('incomplete date never creates a new publication',()=>{
 for(const date of ['12-23','编辑于 12-23','2026-12-20',null,'2027-02-01','编辑于 2025-02-01']){
  const f=sample();f.visit.profiles[0].works[0].date=date;
  const r=score(f).report;
  assert.equal(r.stats.newPublished,0);assert.equal(r.supplements.length,Number(date==='编辑于 12-23'));
  assert.equal(r.recommendations.length,Number(date==='12-23'||date==='2026-12-20'));
 }
});
test('blocked visit preserves prior author data, recovery uses the report baseline',()=>{
 const f=sample();f.visit.profiles[0]={url:owner,status:'blocked',works:[],listed:[]};
 const blocked=score(f).state;
 assert.deepEqual(blocked.authors,f.state.authors);
 const recovered=score(advance(blocked,26)).report;
 assert.equal(recovered.stats.newPublished,0);assert.equal(recovered.recommendations[0].novelty,'discovered');
});
test('ownership, exact batch fields and duplicates are enforced',()=>{
 for(const edit of [a=>a.works[0].owner+='x',a=>a.works[0].url=link(4),a=>a.listed.push(link(1)),
  a=>a.works[0].body='private',a=>a.listed[0]+='?xsec_token=test',a=>a.status='blocked']){
  const {plan,visit}=sample();edit(visit.profiles[0]);assert.throws(()=>validateVisit(plan,visit));
 }
});
test('clock skew blocked at intake, offline replay independent of now',()=>{
 const {plan,visit}=sample();
 assert.throws(()=>receiveVisit(plan,visit,Date.parse(stamp(22)),Date.parse(stamp(23))),/clock_skew/);
 assert.ok(receiveVisit(plan,visit,Date.parse(stamp(22)),Date.parse(stamp(24))));
 assert.ok(validateVisit(plan,visit));
});
test('unbound review, weak relevance, unverified short body',()=>{
 assert.throws(()=>score(sample(),r=>r.snapshot='wrong'),/wrong_review/);
 assert.equal(score(sample(),r=>r.authors[0].reviews[0].relevance=1).report.recommendations.length,0);
 const f=sample();f.visit.profiles[0].works[0].chars=30;
 assert.throws(()=>score(f),/missing_support/);
});
test('automatic picks prefer unseen topic matches to old pins, never repeat sent posts',()=>{
 const a=sample().state.authors[0];
 a.rows=['申博面试','生活','申请文书','博士申请','导师面试'].map((title,i)=>({title,link:link(i+1),pin:i===0}));
 a.delivered=[link(4)];a.seen.push(link(3));
 assert.deepEqual(watchPicks(a,1),[4]);assert.deepEqual(watchPicks(a,3),[2,4]);
});
test('browser receipt checks body or actual image page, omits unrelated text',()=>{
 const {visit,plan}=sample(),a=visit.profiles[0];
 a.rows=a.listed.map(link=>({link}));const w=a.works[0];
 w.body='科研思路'.repeat(60)+'其余全文';w.viewed=[2];
 const send=(s,page=null)=>watchReceipt(plan,[a],{[w.url]:[s,page]});
 assert.throws(()=>send('未读文本'),/wrong_quote/);assert.throws(()=>send('内容',1),/wrong_quote/);
 assert.equal(send('图中短句',2).profiles[0].works[0].page,2);
 assert.ok(!JSON.stringify(send('科研思路')).includes('其余全文'));
});
test('append-only history, stale visit rejection and replay after second run',t=>{
 const path=mkdtempSync(join(tmpdir(),'social-watch-')),seed=sample().state;
 t.after(()=>rmSync(path,{recursive:true,force:true}));
 const read=(dir,k)=>JSON.parse(readFileSync(join(dir,k+'.json'),'utf8'));
 const run=(visit,action)=>processWatch({action,seed,path,visit,read});
 const prepare=(key,f)=>{
  const dir=join(path,key);mkdirSync(dir);
  const save=(n,r)=>writeFileSync(join(dir,n+'.json'),JSON.stringify(r));
  save('plan',f.plan);save('visit',f.visit);run(key,'--template');
  score(f,r=>save('reviews',r));
 };
 prepare('visit-aaaaaa',sample());prepare('visit-bbbbbb',sample());run('visit-aaaaaa','--finish');
 assert.throws(()=>run('visit-bbbbbb','--finish'),/stale_watch/);
 const first=history(seed,path);
 prepare('visit-cccccc',advance(first,25));run('visit-cccccc','--finish');
 run('visit-aaaaaa','--check');run('visit-cccccc','--check');
 assert.equal(history(seed,path).observedAt,stamp(25));
 assert.equal(snapshotId(history(seed,path,snapshotId(first))),snapshotId(first));
});

test('skip lifestyle or masters content for a PhD watch only',()=>{
 const a=sample().state.authors[0];
 a.rows=['美国PhD生存Plog','硕士申请面试','德国博士申请材料','科研面试'].map((title,i)=>({title,link:link(i+2)}));
 assert.deepEqual(watchPicks(a),[2,3]);
 a.keyword='硕士申请';assert.ok(watchPicks(a).includes(1));
});
