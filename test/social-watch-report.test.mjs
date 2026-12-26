import test from 'node:test';
import assert from 'node:assert/strict';
import {watchHTML} from '../skills/information-discovery/src/social-watch-report.mjs';

const author = 'https://www.xiaohongshu.com/user/profile/' + 'b'.repeat(24);
const url = 'https://www.xiaohongshu.com/explore/' + '1'.repeat(24);
function fixture() {
  return {
    terms:['主题甲','主题乙'],observedAt:'2026-01-01T17:01:00.000Z',baselineAt:'2025-12-31T17:00:00.000Z',days:90,
    stats:{listed:7,read:2,unseen:6,newPublished:0,seenBefore:1},
    authors:[{name:'甲',url:author,status:'partial',listed:7,read:2,unseen:6,reason:'只看到前七条'}],
    recommendations:[{name:'甲',author,url,title:'投稿经验',date:'12-25',
      time:{day:'2025-12-25',kind:'inferred',window:'recent',after:null},
      novelty:'discovered',reason:'操作步骤',caution:'请查当年规定',quote:'正文短语',page:null,focus:'准备材料'}],
    supplements:[{name:'甲',author,url:url.replace(/1$/, '2'),title:'材料准备',date:'编辑于 12-26',
      time:{day:'2025-12-26',kind:'edited',window:'uncertain',after:null},
      novelty:'known',reason:'示例',caution:'时间未知',quote:'图中文字',page:3,focus:'具体细节'}]
  };
}

test('distinguish unseen, previously read, edited and estimated dates; use local day', () => {
  const r = fixture(), html = watchHTML(r);
  assert.equal(watchHTML(r),html);
  for(const part of ['2026-01-02 01:01:00','2026-01-01 01:00:00','首次发现','推定 2025-12-25',
    '本轮未能确认','本轮选读中有 1 篇此前已读','仅有编辑时间','图文第 3 页','部分可见','只看到前七条','此前已见']) {
    assert.ok(html.includes(part),part);
  }
  assert.ok(html.indexOf('稿经验') < html.indexOf('id="more"'));
  assert.ok(html.indexOf('id="more"') < html.indexOf('图中文字'));
  assert.ok(html.includes('href="' + author + '"'));
  assert.ok(html.includes('href="' + url + '"'));
  assert.doesNotMatch(html, /class="tag new"/);
});

test('confirmed publications retain canonical Zhihu links', () => {
  const r = fixture(), w = r.recommendations[0];
  r.supplements = [];
  r.stats.newPublished = 1;
  w.author = r.authors[0].url = 'https://www.zhihu.com/people/example-1';
  w.url='https://zhuanlan.zhihu.com/p/123';
  w.date='发布于 2026-01-02';
  w.time={day:'2026-01-02',kind:'published',window:'recent',after:true};
  w.novelty='new';
  const html=watchHTML(r);
  assert.match(html,/class="tag new">上次检查后发布/);
  assert.ok(html.includes('href="'+w.url+'"'));
  assert.ok(html.includes('href="'+w.author+'"'));
  assert.doesNotMatch(html,/补充选读|href="#more"/);
});

test('incomplete histories and empty recommendations do not imply inactivity', () => {
  const r = fixture();
  r.recommendations = r.supplements = [];
  r.authors[0].status = 'blocked';
  const html = watchHTML(r);
  assert.match(html,/访问受限/);
  assert.match(html,/无法判断作者是否更新/);
  assert.match(html,/本轮没有符合近期精选条件的作品/);
  assert.doesNotMatch(html,/<article>/);
});

test('no arbitrary remote navigation or active content from records', () => {
  const r = fixture(), bad = '"><img src=x onerror=alert(1)>';
  r.terms = [bad];
  const w = r.recommendations[0];
  Object.assign(w,{name:bad,quote:bad,caution:bad,focus:bad,reason:bad,title:bad,date:bad,page:bad});
  r.authors[0].reason=bad;
  r.authors[0].name='b'.repeat(24);
  r.stats.listed=bad;
  r.supplements=[];
  for(const href of ['javascript:alert(1)','https://www.zhihu.com.evil.test/people/bot',
    'https://www.zhihu.com@evil.test/people/x',url+'?tracking=1',author+'#bad',url+bad,'https://example.org']) {
    w.author = w.url = r.authors[0].url = href;
    const html=watchHTML(r);
    assert.doesNotMatch(html, /<img|<script|href="(?!#)|bbbbbbbbbbbbbbbbbbbbbbbb/);
    assert.match(html,/&lt;img/);
  }
});
