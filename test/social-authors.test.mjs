import test from 'node:test';
import assert from 'node:assert/strict';
import {rankAuthors,publicationSpan,snapshotId,validateAuthors} from '../skills/information-discovery/src/social-authors.mjs';
import {authorHTML} from '../skills/information-discovery/src/social-author-report.mjs';
import {authorReceipt} from '../skills/information-discovery/scripts/social-author-browser.mjs';
import {topics} from '../skills/information-discovery/src/social-quick.mjs';
const at='2026-12-26T01:00:00.000Z',id=i=>String(i).padStart(24,'0'),owner='https://www.xiaohongshu.com/user/profile/'+id(8);
function sample(){
 const works=['2025-01-01','2025-01-02','2025-04-01'].map((date,i)=>({url:'https://www.xiaohongshu.com/explore/'+id(i),title:'测试作品'+i,owner,date,at,chars:280,quote:'证据片段'+i,page:null}));
 return {plan:topics('测试主题'),lists:[[['note',id(0),'测试作品0']],[]],observedAt:at,profiles:[{url:owner,route:0,position:1,listed:4,name:'示例',works}]};
}
function review(x){
 return {snapshot:snapshotId(x),ratings:[{author:owner,focus:'测试',reason:'测试理由',caution:'限于抽样',kind:'firsthand',assessments:x.profiles[0].works.map(w=>({url:w.url,quality:2,practical:3}))}]};
}
const run=x=>rankAuthors(x,review(x));
test('three qualifying items exactly 90 days apart',()=>{
 const x=sample();assert.equal(run(x).recommendations[0].tier,'worth_following');
 x.profiles[0].works[2].date='2025-03-31';assert.equal(run(x).recommendations[0].tier,'worth_reading');
});
test('conservative month/day, no inferred year or edited dates',()=>{
 const span=(...values)=>publicationSpan(values.map(date=>({date,at})));
 assert.deepEqual(span('12-31','01-01'),{exactDays:null,minimumDays:1});
 assert.equal(span('01-13','07-12').minimumDays,180);
 assert.equal(span('06-01','12-13').minimumDays,170);
 assert.deepEqual(span('02-30','编辑于 2020-01-01','12-13','昨天','2030-01-01',null),{exactDays:null,minimumDays:null});
});
test('reject mismatched author and off-site URLs',()=>{
 const x=sample();x.profiles[0].works[0].owner+='a';assert.throws(()=>run(x),/wrong_author/);
 const y=sample();y.profiles[0].url+='?xsec_token=test';assert.throws(()=>run(y),/invalid_profile/);
});
test('seed must occur among reads',()=>{
 const x=sample();x.lists[0][0][1]=id(9);assert.throws(()=>validateAuthors(x),/wrong_seed/);
});
test('do not count identical evidence twice or repeat profiles',()=>{
 const x=sample();x.profiles[0].works[1].quote='证据片段0';x.profiles.push(structuredClone(x.profiles[0]));
 assert.equal(run(x).profiles,1);assert.equal(run(x).recommendations[0].works.length,2);
 const r=review(x);r.ratings[0].assessments.push(r.ratings[0].assessments[0]);
 assert.throws(()=>rankAuthors(x,r),/invalid_assessment/);
});
test('single article and promotional cases never pad the ranking',()=>{
 const x=sample(),r=review(x);r.ratings[0].assessments[1].practical=1;r.ratings[0].assessments[2].quality=1;
 assert.equal(rankAuthors(x,r).singles.length,1);assert.equal(rankAuthors(x,r).recommendations.length,0);
 r.ratings[0].kind='promotion';assert.equal(rankAuthors(x,r).singles.length,0);
});
test('receipts bind quote to original body or actually inspected page',()=>{
 const x=sample(),a=x.profiles[0],w=a.works[0];a.rows=[];a.works=[{...w,body:'原文短语',viewed:[2]}];
 const bind=q=>authorReceipt(x.lists,[a],{[w.url]:q});
 assert.throws(()=>bind(['不存在']),/check_quote/);assert.throws(()=>bind(['图页短语',3]),/check_quote/);
 assert.equal(bind(['图页短语',2]).profiles[0].works[0].page,2);
 assert.equal(bind(['原文短语']).profiles[0].works[0].quote,'原文短语');
});
test('short caption cannot qualify on its own',()=>{
 const x=sample(),w=x.profiles[0].works[1];w.chars=52;
 assert.throws(()=>run(x),/missing_evidence/);w.page=2;assert.equal(run(x).candidates,1);
});
test('review cannot be replayed on changed data',()=>{
 const x=sample(),r=review(x);x.profiles[0].works[0].quote='新的短语';assert.throws(()=>rankAuthors(x,r),/wrong_snapshot/);
});
test('escaped deterministic output and bounded limit',()=>{
 const x=sample();x.profiles[0].name='<script>test</script>';const html=authorHTML(run(x));
 assert.ok(!html.includes('<script>'));assert.equal(html,authorHTML(run(x)));
 assert.throws(()=>rankAuthors(x,review(x),11),/invalid_limit/);
});
test('same nickname on distinct sites does not pool evidence',()=>{
 const x=sample(),url='https://www.zhihu.com/people/example';x.lists[1].push(['article','123','文章']);
 x.profiles.push({...x.profiles[0],route:1,url,works:[{...x.profiles[0].works[0],owner:url,url:'https://zhuanlan.zhihu.com/p/123'}]});
 assert.equal(run(x).profiles,2);assert.equal(run(x).recommendations[0].works.length,3);
});
