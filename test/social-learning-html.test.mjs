import test from 'node:test';
import assert from 'node:assert/strict';
import { feedbackHTML } from '../skills/information-discovery/src/social-learning-html.mjs';

const noteURL = 'https://www.xiaohongshu.com/explore/' + 'b'.repeat(24);
test('conditional entries and comment corrections keep their warnings', () => {
  const html=feedbackHTML({...view(),items:[entry(1,1,{fit:'uncertain',availability:'unknown',
    discussion:{kind:'correction',note:'有误<script>'}})]});
  assert.match(html,/适用条件待核/);
  assert.match(html,/招募情况未知/);
  assert.match(html,/评论提出纠正/);
  assert.match(html,/有误&lt;script&gt;/);
});
function entry(before, after, overrides = {}) {
  return {
    key: before.toString(16).padStart(64, '0'), title: '资料 ' + before, url: noteURL,
    reason: '步骤具体', caution: '日期待查', quote: '研究方法', page: 2, comment: '补充说明',
    mark: null, before, after, delta: 0, reasons: [], ...overrides,
  };
}
function view() {
  return {
    enabled: true, revision: 16, ref: 'f33dcafe', counts: { save: 1, approve: 1, skip: 1 },
    items: [
      entry(2, null, { mark: 'skip', url: 'https://zhuanlan.zhihu.com/p/33' }),
      entry(1, 2, { mark: 'approve', url: 'https://www.zhihu.com/question/12/answer/21' }),
      entry(4, null), entry(3, 1, { mark: 'save', delta: 1, reasons: ['偏好实操细节'] }),
    ],
  };
}

test('feedback HTML preserves original identifiers, shows the current order and separates omitted items', () => {
  const data = view(), before = structuredClone(data);
  const html = feedbackHTML(data);
  assert.deepEqual(data, before);
  assert.deepEqual([...html.matchAll(/href="#post-(\d+)"/g)].map(m => m[1]), ['1', '2', '3', '4']);
  assert.deepEqual([...html.matchAll(/article id="post-(\d+)"/g)].map(m => m[1]), ['3', '1', '2', '4']);
  assert.match(html, /第 1 位[\s\S]*?原编号 3[\s\S]*?上升 2 位/);
  assert.match(html, /偏好实操细节/);
  assert.match(html, /图 2　“研究方法”/);
  assert.match(html, /评论　“补充说明”/);
  assert.match(html, /其他候选与已跳过内容[\s\S]*?post-2[\s\S]*?已跳过/);
  assert.match(html, /只读快照[\s\S]*?f33dcafe[\s\S]*?原编号/);
  assert.doesNotMatch(html, /<(?:form|button|input|script)\b/);
  assert.ok(data.items.every(i => !html.includes(i.key)));
});

test('one local POST form per item binds a single action to a verified key and revision', () => {
  const data = view();
  const html = feedbackHTML(data, 'abc-123');
  assert.match(html, /name="referrer" content="same-origin"/);
  assert.match(html, /form-action 'self'/);
  const cards = [...html.matchAll(/<article id="post-(\d+)">([\s\S]*?)<\/article>/g)];
  assert.equal(cards.length, 4);
  assert.equal(html.match(/<form /g).length, cards.length);
  for (const [, id, content] of cards) {
    const row = data.items.find(i => i.before === +id);
    assert.match(content, /<form method="post" action="\/"/);
    const fields = [...content.matchAll(/<input type="hidden" name="(\w+)" value="([^"]+)">/g)];
    assert.deepEqual(Object.fromEntries(fields.map(m => m.slice(1))), {
      nonce: 'abc-123', revision: '16', key: row.key,
    });
    const actions = [...content.matchAll(/<button type="submit" name="action" value="(\w+)"([^>]*)>/g)];
    assert.deepEqual(actions.map(m => m[1]), ['save', 'approve', 'skip', 'clear']);
    assert.deepEqual(actions.filter(m => m[2].includes('aria-pressed="true"')).map(m => m[1]),
      row.mark ? [row.mark] : []);
    assert.equal(actions[3][2].includes('disabled'), row.mark === null);
  }
  assert.doesNotMatch(html, /<(?:script|iframe)\b/i);
});

test('paused and empty runs have no enabled actions and keep the cached vote visible', () => {
  const paused = feedbackHTML({ ...view(), enabled: false }, 'nonce-should-not-leak');
  assert.match(paused, /已暂停/);
  assert.match(paused, /已收藏/);
  assert.doesNotMatch(paused, /<form|nonce-should-not-leak|偏好实操细节/);
  assert.match(feedbackHTML({ ...view(), items: [] }), /暂无可推荐内容/);
  assert.doesNotMatch(feedbackHTML(view(), ''), /<form/);
});

test('recent mode shows a year-relative cutoff and distinguishes case years from publication dates', () => {
  const data = view();
  data.items[0].year = 2025;
  data.items[1].year = null;
  data.items[2].year = '<script>bad()</script>';
  const standard = feedbackHTML(data);
  assert.match(standard, /案例年份 2025 年 · 仅供参考，当季政策请以官网为准/);
  assert.doesNotMatch(standard, /较早案例|案例年份 null|<script>/);
  const recent = { ...data, freshness: 'recent', asOfYear: 2029 };
  const html = feedbackHTML(recent);
  assert.match(html, /2027 年及以前按较早案例处理/);
  assert.match(html, /案例年份与发布日期可能不同，当季政策请查官网/);
  assert.match(feedbackHTML({ ...recent, enabled: false }), /近期优先（已暂停）/);
  assert.doesNotMatch(feedbackHTML({ ...recent, asOfYear: null }), /较早案例|NaN/);
});

test('source links allow only permanent social pages plus an encoded public note headline', () => {
  const data = view();
  data.items[3].title = '题名 & 另一个问题?';
  const html = feedbackHTML(data);
  for (const {url} of data.items) assert.ok(html.includes('href="' + url + '"'));
  const query = encodeURIComponent(data.items[3].title);
  assert.ok(html.includes('href="https://www.xiaohongshu.com/search_result?keyword=' + query + '"'));
  const links = html.match(/<a rel="noreferrer noopener" target="_blank"/g);
  assert.equal(links.length, 6);
  for (const url of ['javascript:alert(1)', noteURL + '?token=x', noteURL + '#bad', noteURL + '\n',
    'https://www.zhihu.com@example.org/question/12/answer/21', 'https://www.zhihu.com/question/12',
    'https://zhuanlan.zhihu.com/p/1" onclick="bad']) {
    const blocked = feedbackHTML({ ...data, items: [entry(1,1,{url})] });
    assert.doesNotMatch(blocked, /href="(?!#)/);
  }
  for (const title of ['Access_token=secret-thing', '联系我＠hidden', '电话号码13800000000', 'cookie=x']) {
    const blocked = feedbackHTML({ ...data, items: [entry(1,1,{title})] });
    assert.ok(!blocked.includes(title));
    assert.doesNotMatch(blocked, /search_result/);
  }
});

test('all untrusted text stays inert, including form values and evidence', () => {
  const payload = '"><script>alert(0)</script><img src=x>';
  const html = feedbackHTML({ ...view(), ref: payload, items: [entry(1,1,{
    title: payload, reason: payload, caution: payload, quote: payload,
    page: payload, comment: payload, reasons: [payload],
  })] }, payload);
  assert.doesNotMatch(html, /<script|<img/);
  assert.ok(html.includes('&lt;script&gt;'));
  assert.throws(() => feedbackHTML({ ...view(), revision: payload }, 'n'), /invalid_feedback_view/);
  assert.throws(() => feedbackHTML({ ...view(), items: [entry(1,payload)] }), /invalid_feedback_view/);
  assert.throws(() => feedbackHTML({ ...view(), items: [entry(1,1,{key:payload})] }, 'n'), /invalid_feedback_key/);
});
