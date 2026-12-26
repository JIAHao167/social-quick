import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fitTemplate,rankFit,evaluateFit} from '../skills/information-discovery/src/social-fit.mjs';
import {hash} from '../skills/information-discovery/src/social-opportunities.mjs';
const date='2026-12-26';
function fixture(){
 const s={label:'院系',authority:'official',url:'https://uni.edu/phd',fragments:[['requirements','GRE']]};
 s.snapshot=hash({url:s.url,fragments:s.fragments});
 const report={topic:'测试',verification:'official_page_review',version:'social-opportunities-v1',asOf:date,recommendations:[{
  id:'us-test',institution:'测试学校',title:'工程方向',country:'US',kind:'funded_phd',deadline:'2027-01-10',status:'call',hold:'',sources:[s],
  requirements:'本科，须提交 GRE，IELTS 7',apply:'3 位推荐人',caution:'参照原文',deadlineNote:'时区未知'}]};
 const review=fitTemplate(report);
 review.rules['us-test']={minDegree:'bachelor',minRefs:3,minIelts:7,intakeYear:2027,minGpa4:null,minMasterGpa4:null,test:'gre',prompt:'确认英语及申请条件。',anchors:['本科','须提交 GRE','IELTS 7','3 位推荐人']};
 return [report,review,date];
}
const base={id:'a',kind:'funded_phd',country:'US',deadline:'2027-01-10',intakeYear:2027,minDegree:'bachelor',prompt:'其他条件待核'};
const a={direction:'direct',experience:'direct',conditions:'met'};
const one=(rule={},p={},answer=a,asOf=date)=>evaluateFit([{...base,...rule}],{degree:'bachelor',...p},{a:answer},asOf,date)[0];
test('blank applicant preserves order and cannot claim a match',()=>{
 const [r,b,d]=fixture(),h=hash(r);const result=rankFit(r,b,d);
 assert.equal(result.mode,'intake_only');assert.equal(result.rows[0].tier,'待核实');assert.equal(hash(r),h);
});
test('reject snapshot, roster, evidence, field or unsolicited personal data drift',()=>{
 for(const change of [(r,b)=>b.snapshot='forged',(r,b)=>b.rules['us-test'].minRefs=2,
 (r,b)=>b.rules['us-test'].minIelts=6.5,(r,b)=>b.rules['us-test'].anchors.push('not in record'),
 (r,b)=>b.profile.degree='master',(r,b)=>b.profile.email='test@example.org',
 (r,b)=>b.facts.push('test@example.org'),(r,b)=>b.answers.extra={},(r,b)=>r.recommendations[0].sources[0].url='javascript:1']){
  const args=fixture();change(...args);assert.throws(()=>rankFit(...args));
 }
});
test('archived opportunities only show planning alignment for a different intake',()=>{
 const [r,b,d]=fixture();
 Object.assign(b.profile,{degree:'bachelor',targetYear:2030,ielts:6.5});
 b.facts=['本人自述的学历和年份','英语总分及技能'];b.from={degree:1,targetYear:1,ielts:2};
 b.answers['us-test']={...a,refs:[1,2],directionNote:'方向相关',experienceNote:'做过同类研究',conditionNote:'其他要求已确认'};
 const result=rankFit(r,b,d); const x=result.rows[0];
 assert.equal(result.probability,null);assert.equal(x.tier,'匹配');assert.equal(x.eligible,'目标年度未核实');
 assert.ok(x.unknowns.some(t=>t.includes('差 0.5')));assert.ok(x.unknowns.some(t=>t.includes('GRE')));
 b.answers['us-test'].refs=[3];assert.throws(()=>rankFit(r,b,d));
});
test('degree and GRE are hard conditions, GMAT alternative only when stated',()=>{
 assert.equal(one({minDegree:'master'},{targetYear:2030}).tier,'暂不建议');
 assert.equal(one({test:'gre'},{gre:false,gmat:true}).tier,'暂不建议');
 assert.equal(one({test:'either'},{gre:false,gmat:true}).tier,'匹配');
 assert.equal(one({test:'either'},{gre:false}).tier,'待核实');
 assert.equal(one({test:'gre'},{gre:null}).tier,'待核实');
});
test('unknown grades, English, letters and old dates are never passes',()=>{
 for(const rule of [{minGpa4:3},{minIelts:7},{minRefs:2},{deadline:date}])assert.equal(one(rule).tier,'待核实');
 assert.equal(one({minGpa4:3},{gpa4:2.9}).tier,'暂不建议');
 assert.equal(one({minIelts:6.5},{ielts:6.5}).tier,'匹配');
 assert.equal(one({},{},a,'2026-12-27').tier,'待核实');
});
test('independent roles require willingness and never carry automatic admission',()=>{
 assert.equal(one({kind:'research'},{researchJob:false}).tier,'暂不建议');
 assert.equal(one({kind:'research'}).tier,'待核实');
 assert.equal(one({kind:'research'},{researchJob:true}).tier,'匹配');
 assert.equal(one({country:'DE'},{country:'US'}).tier,'暂不建议');
});
test('ranking is stable, covers all input, no forced fallback',()=>{
 const input=[{...base,id:'x'},base,{...base,id:'y'}];
 const rows=evaluateFit(input,{degree:'bachelor'},{x:{...a,experience:'adjacent'},a,y:a},date,date);
 assert.deepEqual(rows.map(i=>i.originalRank),[2,3,1]);
 assert.deepEqual(rows.map(i=>i.tier),['匹配','匹配','冲刺']);
});

test('enrolled masters is projected, earlier jobs remain unresolved and graduate grades are independent',()=>{
 const p={currentDegree:'bachelor',degree:'master',targetYear:2030,completionMonth:'2030-05',gpa4:3.8};
 const x=one({minDegree:'master',minMasterGpa4:3},p);
 assert.equal(x.tier,'匹配');assert.equal(x.eligible,'目标年度未核实');
 assert.ok(x.unknowns.some(t=>t.includes('早于毕业')));assert.ok(x.unknowns.some(t=>t.includes('硕士成绩')));
 assert.equal(one({minDegree:'master',kind:'research'},{...p,researchJob:true}).tier,'待核实');
 assert.equal(one({minDegree:'master'},{...p,completionMonth:'2031-07'}).tier,'暂不建议');
});
