import test from 'node:test';
import assert from 'node:assert/strict';
import {opportunityHTML} from '../skills/information-discovery/src/social-opportunity-report.mjs';

function fixture() {
  const base = {
    id:'item-01',country:'US',kind:'funded_phd',institution:'示例学校',title:'课程甲',
    deadline:'2027-02-01',deadlineNote:'以原时区为准',daysLeft:37,funding:'学费减免与津贴',
    requirements:'学位要求',apply:'线上申请',reason:'说明详尽',caution:'核查续资要求',priority:6,
    sources:[{label:'项目官网',url:'https://dept.example.org/phd?term=2027&lang=en'}]
  };
  return {
    topic:'申请机会',asOf:'2026-12-26',checked:4,
    recommendations:[base,
      {...base,id:'item-02',country:'DE',title:'研究乙',kind:'paid_phd',funding:'合同工资',daysLeft:14,deadline:'2027-01-09'},
      {...base,id:'item-03',country:'DE',title:'岗位丙',kind:'research',funding:'月薪',daysLeft:14,deadline:'2027-01-09'}],
    changes:[{title:'项目变动',reason:'申请条件调整'}],excluded:[{title:'候选丁',reason:'无法确认资助'}]
  };
}

test('deadline navigation retains original ranked cards, stable ties and source URLs',()=>{
  const r=fixture(),copy=structuredClone(r);
  const html=opportunityHTML(r);
  assert.deepEqual(r,copy);
  assert.equal(html,opportunityHTML(r));
  assert.deepEqual([...html.matchAll(/href="#item-(\d+)"/g)].map(m=>m[1]),['1','2','0']);
  assert.deepEqual([...html.matchAll(/<article id="item-(\d+)"/g)].map(m=>m[1]),['0','1','2']);
  for(const label of ['2026-12-26','学费与津贴','工资与合同','薪酬与期限','全奖博士','带薪博士','科研岗位',
    '学位要求','线上申请','核查续资要求','申请条件调整','无法确认资助','以原时区为准',
    '14 天内截止</dt><dd>2','https://dept.example.org/phd?term=2027&amp;lang=en','rel="noopener noreferrer"']) {
    assert.ok(html.includes(label),label);
  }
  for(const m of html.matchAll(/href="#([^"]+)"/g)) assert.ok(html.includes('id="'+m[1]+'"'));
});

test('missing or invalid dates do not invent deadlines or urgency',()=>{
  const r=fixture();
  Object.assign(r.recommendations[0],{deadline:null,daysLeft:null,deadlineNote:'滚动审核'});
  Object.assign(r.recommendations[1],{deadline:'2027-02-29',daysLeft:0});
  Object.assign(r.recommendations[2],{deadline:'2026-12-26',daysLeft:0});
  const html=opportunityHTML(r);
  assert.match(html,/14 天内截止<\/dt><dd>1/);
  assert.match(html,/核查当日/);
  assert.match(html,/滚动审核/);
  assert.equal(html.split('href="#item-')[1].charAt(0),'2');
  assert.doesNotMatch(html,/2027-02-29|1970-01-01|null|NaN/);
});

test('untrusted values cannot create active content or links with unsafe schemes or credentials',()=>{
  const r=fixture(),bad='"><script>danger()</script><img onerror=x>';
  const w=r.recommendations[0];
  r.recommendations=[w];
  Object.assign(w,{id:bad,institution:bad,title:bad,apply:bad,reason:bad,deadlineNote:bad,caution:bad,requirements:bad});
  r.topic=bad;r.excluded[0].reason=bad;r.changes[0].title=bad;
  w.sources=['javascript:alert(1)','http://dept.example.org','file:///C:/file','https://good.edu@evil.net/',
    'https://127.0.0.1','data:text/html,x','//example.org/','https://example.org/'+bad].map(url=>({url,label:'拒绝'}));
  const html=opportunityHTML(r);
  assert.doesNotMatch(html,/<script|<img|href="(?!#)|拒绝/);
  assert.match(html,/暂无可打开的官方链接/);
  assert.match(html,/&lt;script&gt;/);
  w.sources=[{url:'https://example.org/',label:bad}];
  assert.doesNotMatch(opportunityHTML(r),/<script|<img/);
});

test('empty results still expose review scope without invented opportunities or changes',()=>{
  const html=opportunityHTML({topic:'空缺',asOf:'2026-12-26',checked:0,recommendations:[]});
  assert.match(html,/本轮没有可列入时间表/);
  assert.match(html,/本轮没有可报告的变化/);
  assert.doesNotMatch(html,/<article|undefined|NaN/);
});
