import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { peersHTML } from '../skills/information-discovery/src/research-peers-html.mjs';

const details = [
  {label:'就读院校',state:'match',note:'原文确认该校硕士',quote:'在本校读研'},
  {label:'研究方向',state:'adjacent',note:'同为语言模型',quote:'文本理解'},
  {label:'本科方向',state:'different',note:'专业不同',quote:'应用数学'},
  {label:'论文',state:'unknown',note:'文中未提及',quote:null},
];
const item = {title:'博士申请经历',url:'https://sample.example.org/post',source:'个人博客',region:'DE',
  match:{level:'school',summary:'同校硕士项目待核',details},before:6,reason:'学会选择导师',
  quote:'第一次组会',coverage:'原文部分段落',readAt:'2026-06-01T01:30:00.000Z',caution:'入学年份不明'};
const support = [{title:'院系介绍',url:'https://sample.example.org/school',category:'campus',
  region:'LOCAL',reason:'核实项目',quote:'学制两年',caution:'无个人结果',readAt:'2026-06-02T00:00:00.000Z'}];
const report = {asOf:'2026-06-03',profileLabel:'研究型硕士',gaps:['缺少同项目案例'],
  stats:{baseline:6,selected:3,added:1,exactSchool:2,exactProgram:0,similar:1,searches:4},support,
  items:[item, {...item,region:'UK',before:2,url:'https://www.zhihu.com/question/12/answer/13'},
    {...item,match:{...item.match,level:'similar',details:[]},before:null,url:'https://sample.example.org/other'}]};

test('peer report keeps old and new ranks, states, quotes, reading dates and gaps apart from context',()=>{
  const html=peersHTML(report);
  for(const value of [...report.gaps,report.profileLabel,item.match.summary,item.quote,item.coverage,'2026-06-01','2026-06-02',
    '不同','未知','相近','一致','原榜第 6 名','新增','class="rank">03<',support[0].quote,
    ...details.flatMap(d=>[d.label,d.note,d.quote].filter(Boolean))]) assert.ok(html.includes(value),value);
  for(const row of [...report.items,...support]) assert.ok(html.includes('href="'+row.url+'"'));
  assert.ok(html.indexOf(support[0].title)>html.lastIndexOf('</article>'));
  assert.equal(html.match(/<article /g).length,3);
  assert.doesNotMatch(html,/“null”|undefined/);
});

test('region and match level filter only ranked cases offline and retain numbering',()=>{
  const html=peersHTML(report);
  assert.equal(html.match(/<option value="DE">/g).length,1);
  assert.doesNotMatch(html,/<option value="LOCAL">/);
  const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
  assert.ok(html.includes("'sha256-"+createHash('sha256').update(script).digest('base64')+"'"));
  const cards=[...html.matchAll(/<article data-region="([^"]+)" data-level="([^"]+)">/g)]
    .map(([,region,level])=>({dataset:{region,level}}));
  const fields={region:{value:''},level:{value:''},count:{}};
  runInNewContext(script,{document:{getElementById:id=>fields[id],querySelectorAll:s=>s==='article'?cards:[]}});
  const shown=()=>cards.flatMap((c,i)=>c.hidden?[]:[i+1]);
  assert.deepEqual(shown(),[1,2,3]);
  fields.level.value='similar'; fields.level.onchange();
  assert.deepEqual(shown(),[3]);
  fields.region.value='UK'; fields.region.onchange();
  assert.deepEqual(shown(),[]);
  assert.match(fields.count.textContent,/暂无结果/);
  fields.level.value=''; fields.level.onchange();
  assert.deepEqual(shown(),[2]);
});

test('raw evidence, private fields and noncanonical source links cannot become executable content',()=>{
  const injection='"><script>alert(1)</script>';
  const urls=['javascript:alert(1)','http://site.org/item','https://site.org/post?privateKey=1',
    'https://user:privateKey@site.org/article','https://127.0.0.1/item','https://www.zhihu.com/search',
    'https://site.org/item#privateKey','https://sample.example.org/token=privateKey'];
  const html=peersHTML({...report,profile:{privateKey:'privateKey'},profileLabel:injection,gaps:[injection],
    support:[{...support[0],url:urls[0],title:injection,quote:injection}],items:urls.map(url=>({...item,
      url,region:injection,title:injection,match:{summary:injection,level:injection,
        details:[{label:injection,note:injection,quote:injection,state:injection}]}}))});
  assert.match(html,/&lt;script&gt;/);
  assert.doesNotMatch(html,/privateKey|<script>alert|href=|localStorage|sessionStorage|fetch\(/);
  assert.equal(html.match(/<script>/g).length,1);
});

test('support can be read on its own without becoming ranked or showing empty filters',()=>{
  const html=peersHTML({...report,items:[],stats:{...report.stats,selected:0}});
  assert.ok(html.includes(support[0].title));
  assert.ok(html.includes(report.gaps[0]));
  assert.doesNotMatch(html,/<(?:article|script|select)\b/);
});
