import test from 'node:test';
import assert from 'node:assert/strict';
import {
  topics,
  choose,
  acceptRead,
  quickRun,
  quickHTML,
  recommend,
} from '../skills/information-discovery/src/social-quick.mjs';
import { dispatchQuick } from '../skills/information-discovery/scripts/social-quick-browser.mjs';

const key = '美国、德国博士申请经验',
  plan = topics(key);
const hit = ['article', '123', '我的美国博士申请记录'];
const cards = [
  [],
  [],
  [hit, hit, ['answer', '42', '美国博士申请']],
  [
    ['article', '12', '留德记录 申请博士'],
    ['article', '321', '德国博士申请经验'],
  ],
];
const { picks } = choose(plan, cards);
const fact = (pick) => ({
  url: pick.url,
  observedAt: new Date().toISOString(),
  bodyChars: 400,
  figures: 1,
  tags: [1, 2, 8, 13],
  commentSignals: 2,
  thread: {
    pages: [11, 60],
    folds: 0,
    remaining: 0,
    reported: 63,
    texts: 60,
    empty: 0,
    mediaOnly: 0,
    clipped: 0,
    stop: 'stable',
    nested: [],
    alternate: { texts: 60, absent: 0, extra: 0 },
  },
});
test('split paired destinations and preserve an ordinary topic', () => {
  assert.deepEqual(
    plan.map((p) => p.keyword),
    ['美国博士申请经验', '德国博士申请经验', '美国博士申请经验', '德国博士申请经验'],
  );
  assert.equal(topics('睡眠研究').length, 2);
  assert.throws(() => topics('https://example.com'));
});
test('exclude answer links, invalid IDs and duplicates from selected reading', () => {
  assert.equal(picks.length, 3);
  assert.equal(
    choose(plan, [[], [], [['article', '123?key', '我的美国博士申请记录']], []]).picks.length,
    0,
  );
});
test('no destination inferred from residence, even with Germany in body', () => {
  const reads = picks.map((p) => ({ ...fact(p), tags: [8, 10, 13] }));
  const top = recommend(plan, picks, reads);
  assert.equal(top.length, 2);
  assert.ok(top.every((p) => !p.title.includes('留德')));
});
test('partial availability and one failed page do not interrupt remaining recommendations', async () => {
  const run = await quickRun([key], {
    exchange: async (type, q, validate) =>
      validate(type === 'search' ? cards : q.id === '123' ? { skip: 'mismatch' } : fact(q)),
  });
  assert.equal(run.recommendations.length, 1);
  assert.equal(run.recommendations[0].id, '321');
  const html = quickHTML(run);
  assert.ok(html.includes('仍差 3 条') && html.includes('60 / 63'));
});
test('unavailable sites return an empty reading list without demo data', async () => {
  const run = await quickRun([key], { exchange: (type, q, validate) => validate([[], [], [], []]) });
  assert.equal(run.recommendations.length, 0);
});
test('read receipt must match source and cannot add comments from the alternate order', () => {
  const row = fact(picks[0]),
    start = '2001-01-01T00:00:00.000Z';
  assert.equal(acceptRead(picks[0], row, start).status.gap, 3);
  assert.throws(() => acceptRead(picks[1], row, start));
  assert.throws(() => acceptRead(picks[0], { ...row, commentSignals: 120 }, start));
  row.thread.alternate.extra = 1;
  assert.throws(() => acceptRead(picks[0], row, start));
});
test('driver will not connect to a nonlocal form', async () => {
  await assert.rejects(() => dispatchQuick(null, null, 'https://example.org/', [key]), /origin/);
});
test('topic ranking remains available for nonacademic search', () => {
  const a = choose(topics('人体工学椅'), [[], [['article', '182', '人体工学椅体验']]]);
  assert.equal(a.picks.length, 1);
});
