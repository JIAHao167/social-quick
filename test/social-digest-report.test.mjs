import test from 'node:test';
import assert from 'node:assert/strict';
import { digestHTML } from '../skills/information-discovery/src/social-digest-report.mjs';

const local = Object.freeze({
  title: '野外观测记录', url: 'https://archive.example.org/notes/10', kind: 'articles',
  source: '本地资料库', author: '观测组', summary: '比较两类仪器的噪声。', quote: '实测三十天',
  reason: '提供了完整记录表。', change: 'first', publishedAt: null,
  capturedAt: '2026-10-13T16:31:47Z', deadline: null, coverage: '历史摘要'
});
const feed = Object.freeze({
  title: '观测工作坊', url: 'https://news.example.org/schedule?id=8&lang=zh', kind: 'feed',
  source: '站点 RSS', author: null, summary: '报名已开放。', quote: null,
  reason: '新增现场实习。', change: 'updated', publishedAt: '2026-11-27T08:00:00+08:00',
  capturedAt: '2026-11-28T00:00:00Z', deadline: '2026-12-02', coverage: '仅订阅源摘要'
});
const report = Object.freeze({
  title: '观测简报', asOf: '2026-11-28T00:00:00Z', timezone: 'Asia/Shanghai',
  mode: 'preview', status: 'ok', nextAt: '2026-11-29T00:00:00Z',
  counts: Object.freeze({scanned: 6, matched: 4, duplicates: 1, excluded: 1, remaining: 2}),
  issues: Object.freeze([]), picks: Object.freeze([local, feed])
});

test('digest preserves rank, reasons, coverage, counts and distinct first-seen semantics offline', () => {
  const html = digestHTML(report);
  assert.equal(html, digestHTML(report));
  assert.match(html, /<html lang="zh-CN">/);
  assert.match(html, /本页为预览/);
  assert.match(html, /首见 1 条/);
  assert.match(html, /记录有变 1 条/);
  assert.match(html, /本期推荐<\/dt><dd>2</);
  assert.match(html, /扫描<\/dt><dd>6</);
  assert.match(html, /剩余<\/dt><dd>2</);
  assert.match(html, /href="#pick-01"[\s\S]*href="#pick-02"/);
  assert.equal(html.match(/<article id=/g).length, 2);
  const [, a, b] = html.split('<article id=');
  assert.match(a, /本订阅首见[\s\S]*历史记录[\s\S]*野外观测记录/);
  assert.match(a, /发布时间未知/);
  assert.match(a, /推荐理由<\/strong>提供了完整记录表。/);
  assert.match(a, /记录摘录<\/small>实测三十天/);
  assert.match(a, /历史摘要/);
  assert.match(b, /记录有变[\s\S]*公开订阅源[\s\S]*观测工作坊/);
  assert.match(b, /仅订阅源摘要/);
  assert.doesNotMatch(b, /<blockquote>/);
  assert.match(b, /href="https:\/\/news\.example\.org\/schedule\?id=8&amp;lang=zh" target="_blank" rel="noopener noreferrer"/);
  assert.doesNotMatch(html, /<(?:script|img|iframe|link|form|object|embed)\b|@import|url\(/i);
});

test('digest formats zoned instants, keeps date-only precision, and labels unknowns', () => {
  const html = digestHTML({...report, mode:'scheduled'});
  assert.match(html, /定时运行/);
  assert.doesNotMatch(html, /本页为预览/);
  assert.match(html, /Asia\/Shanghai/);
  assert.match(html, /2026-10-14 00:31/);
  assert.match(html, /2026-11-27 08:00/);
  assert.match(html, /下次计划[^<]*<time [^>]*>2026-11-29 08:00/);
  const other = digestHTML({...report, mode:'manual', timezone:'America/New_York', nextAt:null});
  assert.match(other, /手动运行/);
  assert.match(other, /2026-11-27 19:00/);
  assert.match(other, /<time datetime="2026-12-02">2026-12-02<\/time>/);
  assert.doesNotMatch(other, /下次计划/);
  const missing = digestHTML({...report, timezone:'broken', picks:[{...local, capturedAt:null, deadline:'2026-02-30'}]});
  assert.match(missing, /UTC/);
  assert.match(missing, /原公告截止　待核实/);
  assert.match(missing, /采集时间未知/);
});

test('digest never presents failed or partial checks as an all-clear', () => {
  const out = status => digestHTML({...report, picks:[], status, issues: status === 'ok' ? [] : ['某来源超时']});
  assert.match(out('ok'), /本轮暂无新推荐/);
  assert.doesNotMatch(out('ok'), /<aside>/);
  assert.match(out('failed'), /某来源超时[\s\S]*无法判断是否有新内容/);
  assert.match(out('partial'), /未完成的来源仍可能有新内容/);
  assert.doesNotMatch(out('failed') + out('partial'), /本轮暂无新推荐/);
  const mixed = digestHTML({...report, status:'partial', issues:['部分失败']});
  assert.match(mixed, /部分失败[\s\S]*野外观测记录/);
});

test('digest escapes untrusted fields, blocks unsafe links and external assets', () => {
  const attack = '</style><script>bad()</script><img src=x>"&';
  const urls = ['javascript:alert(1)', 'file:///tmp/path', 'data:text/html,a', '//example.org',
    'https://local.test/"onfocus=', 'https://bad:pw@example.org', 'https://example.org/?xsec_token=secret',
    'https://127.0.0.1/path', 'https://example.org/?API%5FKEY=secret'];
  const html = digestHTML({...report, title:attack, status:attack, issues:[attack],
    picks:urls.map(url => ({...local, url, title:attack, quote:attack, summary:attack, reason:attack,
      author:attack, source:attack, coverage:attack, publishedAt:attack, kind:attack, change:attack}))});
  assert.match(html, /default-src 'none'/);
  assert.match(html, /&lt;script&gt;bad\(\)&lt;\/script&gt;/);
  assert.equal(html.match(/原文链接待核实/g).length, urls.length);
  assert.doesNotMatch(html, /<script|<img|href="(?!#)|xsec_token|bad:pw|API%5FKEY|javascript:/);
});
