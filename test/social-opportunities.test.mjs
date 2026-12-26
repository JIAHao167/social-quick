import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rankOpportunities,hash,deadlineCalendar,officialLink,discoveryPlan} from '../skills/information-discovery/src/social-opportunities.mjs';
import {bindSource,checkKnownPages} from '../skills/information-discovery/scripts/social-opportunity-sources.mjs';
const date='2026-12-26';
function fixture(i=1){
 const url='https://dept.example.edu/apply/'+i;
 const source={url,label:'院系',at:date+'T00:00:00Z',authority:'official',fragments:[
  ['deadline','January 2, 2027'],['funding','full tuition and stipend'],['requirements','MS degree'],['apply','apply online']
 ]};
 const page={url,at:source.at,lines:source.fragments.map(x=>x[1])};
 return {id:'item-'+i,kind:'funded_phd',country:'US',institution:'示例学院'+i,title:'应用方向'+i,status:'call',sources:[bindSource(source,page)],
  deadline:'2027-01-02',deadlineType:'final',deadlineNote:'未列时区',funding:'全学费、津贴',fundingConfirmed:true,
  requirements:'硕士',apply:'在线',reason:'研究方向清晰',caution:'金额待核',durationKnown:true,exactTime:false,broadEntry:true,conditionsClear:true};
}
const run=(items,previous=null,asOf=date)=>rankOpportunities({topic:'研究申请',asOf,parent:previous?hash(previous):null,items},previous);
test('split countries and preserve the approved source, including earlier leads',()=>{
 const leads=discoveryPlan('美国、德国博士申请',{profiles:[{url:'test',works:[{owner:'test',title:'PhD 招生',url:'https://www.xiaohongshu.com/explore/'+'a'.repeat(24)}]}]});
 assert.deepEqual(leads.terms,['美国博士申请','德国博士申请']);assert.equal(leads.leads.length,1);
});
test('date must have cited year and matching day, soft deadlines excluded',()=>{
 for(const deadline of ['January 2','January 20, 2027','January 2, 2026','other']){
  const w=fixture();w.sources[0].fragments[0][1]=deadline;assert.equal(run([w]).recommendations.length,0);
 }
 for(const date of ['2027-02-29',null,'2026-12-25','2026-12-26']){
  const w=fixture();w.deadline=date;w.sources[0].fragments[0][1]=date||'none';assert.equal(run([w]).recommendations.length,0);
 }
 assert.equal(run([{...fixture(),deadlineType:'priority'}]).recommendations.length,0);
});
test('reject ambiguous or missing funding, stale observations, old social leads',()=>{
 for(const modify of [w=>w.sources[0].at='2025-01-01T00:00:00Z',w=>w.sources[0].locations=[],
  w=>w.sources[0].authority='lead',w=>w.fundingConfirmed=false,w=>w.sources[0].fragments[1][1]='tuition',
  w=>w.sources[0].fragments[1][1]='no stipend, tuition only',w=>w.status='unknown',w=>w.fit='ineligible']){
  const w=fixture();modify(w);assert.equal(run([w]).recommendations.length,0);
 }
});
test('domain and credentials gating',()=>{
 for(const u of ['https://foo.edu.bad.com/','https://name@uni.de/','https://127.0.0.1/x','https://uni.de/?access_token=x','http://foo.edu/'])assert.equal(officialLink(u),false);
 assert.ok(officialLink('https://jobs.tum.de/vacancy?lang=en'));
});
test('bounded, reproducible variety with no duplicate call',()=>{
 const all=Array.from({length:16},(_,i)=>fixture(i));
 for(const [i,w] of all.entries()){
  if(i>=8)w.country='DE';
  if(i%8===7){w.kind='research';w.sources[0].fragments[1][1]='salary';w.broadEntry=false}
 }
 const copy=structuredClone(all[0]);copy.id='other';all.push(copy);
 const r=run(all);assert.equal(r.recommendations.length,10);
 assert.equal(r.recommendations.filter(w=>w.kind==='research').length,2);
 assert.equal(r.recommendations.filter(w=>w.country==='DE').length,5);
 assert.equal(r.records.at(-1).hold,'同一申请入口或项目，合并计数');
 assert.deepEqual(run(all),r);
});
test('web readings are URL-bound, missing text or unavailable is not closure',async()=>{
 const s=fixture().sources[0],page={url:s.url,at:s.at,lines:s.fragments.map(f=>f[1])};
 assert.throws(()=>bindSource(s,{...page,url:s.url+'0'}),/wrong_page/);
 for(const [status,doc] of [['quoted_text_found',page],['recheck_fields',{...page,lines:['changed']}],['unavailable',null]]){
  assert.equal((await checkKnownPages([s],async()=>doc))[0].status,status);
 }
 const previous=run([fixture()]);assert.match(run([],previous).changes[0].reason,/未判关闭/);
});
test('change detection is semantic, prior reports unchanged',()=>{
 const a=fixture(),prev=run([a]),digest=hash(prev),b=fixture();
 assert.deepEqual(run([b],prev).changes,[]);
 b.deadline='2027-01-23';b.sources[0].fragments[0][1]='2027-01-23';
 b.sources[0].fragments[1][1]='tuition plus stipend';
 const next=run([b],prev);assert.ok(next.changes.some(x=>x.reason.includes('截止标注变化')));
 assert.ok(next.changes.some(x=>x.reason.includes('经费')));
 assert.equal(hash(prev),digest);
 assert.throws(()=>rankOpportunities({topic:prev.topic,asOf:date,items:[b]},prev),/wrong_previous/);
});
test('calendar has date-only markers and no invitation, time or alarm',()=>{
 const w=fixture();w.title='多字节长标题'.repeat(14);
 const calendar=deadlineCalendar(run([w]));
 assert.match(calendar,/DTSTART;VALUE=DATE:20270102/);
 assert.doesNotMatch(calendar,/VALARM|ATTENDEE|METHOD:REQUEST|DTSTART:/);
 assert.ok(calendar.split('\r\n').every(l=>Buffer.byteLength(l)<=75));
});
