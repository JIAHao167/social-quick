import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { createHash } from 'node:crypto';
import { sourcesHTML } from '../skills/information-discovery/src/research-sources-html.mjs';

const item = {
  title:'研究实习复盘', url:'https://blog.example.org/road-to-phd', source:'个人博客',
  region:'DE', origin:'public', kind:'firsthand', stage:'master', field:3, year:null,
  quote:'从基线复现开始', reason:'实验过程具体', caution:'背景不同', coverage:'公开部分',
  readAt:'2026-06-01T14:18:13Z',
};
const data = {
  asOf:'2026-06-03', profile:{fields:['transport'], regions:['DE','UK'],stage:'master',ra:true},
  scope:'mixed', stats:{social:2,public:1,duplicates:0,selected:3}, gaps:['缺交通领域的访谈'],
  items:[item, {...item, region:'UK',source:'知乎',origin:'social',url:'https://www.zhihu.com/question/1/answer/123'},
    {...item,source:'小红书',origin:'social',url:'https://www.xiaohongshu.com/explore/'+'b'.repeat(24)}],
};

test('reading list retains independent evidence dates and supports combined local filters', () => {
  const html = sourcesHTML(data);
  for (const row of data.items) assert.ok(html.includes('href="' + row.url + '"'));
  for (const text of [data.asOf, '2026-06-01', '年份待核', item.coverage, item.caution, item.quote, data.gaps[0]])
    assert.ok(html.includes(text));
  assert.equal(html.match(/<option value="DE">/g).length, 1);
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  assert.ok(html.includes("'sha256-" + createHash('sha256').update(script).digest('base64') + "'"));
  const cards = [...html.matchAll(/<article data-region="([^"]+)" data-source="([^"]+)">/g)]
    .map(([,region,source]) => ({dataset:{region,source}}));
  const controls = { region:{value:''}, source:{value:''}, count:{} };
  runInNewContext(script, { document:{getElementById:id=>controls[id],querySelectorAll:()=>cards} });
  const shown = () => cards.map((c,i)=>c.hidden ? null : i).filter(i=>i!=null);
  assert.deepEqual(shown(), [0,1,2]);
  controls.region.value='DE';
  controls.region.onchange();
  assert.deepEqual(shown(), [0,2]);
  controls.source.value='知乎';
  controls.source.onchange();
  assert.deepEqual(shown(), []);
  assert.match(controls.count.textContent, /无结果/);
  controls.region.value='';
  controls.region.onchange();
  assert.deepEqual(shown(), [1]);
});

test('untrusted text stays inert, unsafe or private URLs never become clickable', () => {
  const bad = '"><script>alert(1)</script>';
  const urls = ['javascript:alert(1)', 'https://127.0.0.1/a', 'https://name:pw@site.org/a',
    'https://site.org/a?key=secret', 'https://site.org/a#secret','https://site.org/q'];
  const html = sourcesHTML({...data, gaps:[bad], items:urls.map((url,i)=>({
    ...item,url,origin:i===5?'social':'public',title:bad,source:bad,coverage:bad,reason:bad,quote:bad,
  }))});
  assert.doesNotMatch(html, /href=|secret|<script>alert/);
  assert.match(html, /&lt;script&gt;/);
  assert.equal(html.match(/<script>/g).length,1);
});

test('empty reports keep missing coverage visible without dead controls', () => {
  const html = sourcesHTML({...data, items:[], stats:{...data.stats,selected:0}});
  assert.ok(html.includes(data.gaps[0]));
  assert.doesNotMatch(html, /<(?:select|article|script)\b/);
});
