import test from 'node:test';
import assert from 'node:assert/strict';
import {
  selectionBoost,
  contextMatch,
  validateReview,
  reviewedTop,
} from '../skills/information-discovery/src/social-quality.mjs';
import { recommend, quickRun, quickHTML } from '../skills/information-discovery/src/social-quick.mjs';
import { previewNeeded, bindEvidence } from '../skills/information-discovery/scripts/social-quick-browser.mjs';

const us = '美国博士申请经验',
  plan = [{ keyword: us }],
  title = '26Fall CS PhD申请记录';
const pick = (n) => ({
  title: title + n,
  kind: 'article',
  url: 'https://zhuanlan.zhihu.com/p/' + n,
  prior: 5,
  route: 0,
});
const read = (n) => ({
  url: pick(n).url,
  observedAt: new Date().toISOString(),
  bodyChars: 400,
  figures: 0,
  tags: [0, 2, 4, 8, 9, 13],
  commentSignals: 1,
  thread: {
    pages: [1],
    folds: 0,
    remaining: 0,
    reported: 1,
    texts: 1,
    empty: 0,
    mediaOnly: 0,
    clipped: 0,
    stop: 'stable',
    nested: [],
  },
});
const rows = [read(1), read(2)],
  picks = [pick(1), pick(2)];
const review = (v, kind = 'firsthand', page = 0, reply = null) => [
  v.url,
  v.observedAt,
  [kind, 3, '核对文书和面试的具体流程', page, '准备申请材料', reply],
];
test('neutral title recovered from multiple body signals without trusting residence or other countries', () => {
  assert.equal(recommend(plan, picks, rows, true).length, 0);
  assert.equal(recommend(plan, picks, rows).length, 2);
  assert.equal(contextMatch(us, '留美记录：博士申请', read(1)), false);
  for (const tags of [
    [0, 2, 4, 8, 9, 10, 13],
    [0, 2, 4, 8, 9, 12, 13],
    [8, 9, 13],
    [0, 2, 4, 8, 13],
  ])
    assert.equal(contextMatch(us, title, { ...read(1), tags }), false);
  assert.ok(
    selectionBoost('德国博士申请经验', '岗位制博士申请攻略🇩🇪') >
      selectionBoost('德国博士申请经验', '留德记录'),
  );
  assert.equal(selectionBoost('面试技巧', '岗位制博士申请攻略'), 0);
});
test('preview short notes and explicit image references in long posts', () => {
  const long = '文字'.repeat(200);
  for (const text of ['#申请', long + '经验我放在图里了', long + '结果见p2', long + '见第三张图'])
    assert.ok(previewNeeded(text, 5));
  assert.equal(previewNeeded(long, 1), false);
  assert.equal(previewNeeded('看图', 0), false);
});
test('short note requires image evidence and respects image count and preview limit', () => {
  const v = { ...read(1), figures: 7, bodyChars: 55 };
  assert.deepEqual(recommend(plan, [pick(1)], [v]), []);
  assert.throws(() => validateReview([review(v)], [v]), /image_required/);
  assert.throws(() => validateReview([review(v, 'firsthand', 7)], [v]), /invalid_evidence/);
  assert.equal(validateReview([review(v, 'firsthand', 6)], [v]).length, 1);
  assert.throws(
    () => validateReview([review({ ...v, figures: null })], [{ ...v, figures: null }]),
    /image_required/,
  );
});
test('rejects stale, skipped, malformed, or out-of-range comment evidence', () => {
  const v = read(1),
    a = review(v);
  assert.throws(() => validateReview([a], [{ skip: 'blocked' }]), /stale/);
  assert.throws(() => validateReview([a], [{ ...v, observedAt: 'later' }]), /stale/);
  assert.throws(() => validateReview([a], [read(2)]), /stale/);
  assert.throws(() => validateReview([], [v]), /wrong_batch/);
  assert.throws(() => validateReview(new Array(1), [v]), /stale/);
  for (const reply of [
    [2, 'addition', '评论原句', '新增说明'],
    [1, 'addition', 'test@example.com', '新增说明'],
    [1, 'like', '评论原句', '新增说明'],
  ])
    assert.throws(() => validateReview([review(v, 'firsthand', 0, reply)], [v]), /invalid_comment/);
});
test('one useful reply outranks an otherwise equal case with a correction, without changing facts', () => {
  const entries = rows.map((v, i) =>
    review(v, 'firsthand', 0, [1, i ? 'addition' : 'correction', '评论原文', '流程有变化']),
  );
  const copy = structuredClone(rows);
  assert.equal(reviewedTop(plan, picks, rows, entries)[0].index, 1);
  assert.deepEqual(rows, copy);
});
test('rejects previews without detail and excludes off-topic, promotional, uncertain and duplicate entries', () => {
  for (const kind of ['off_topic', 'promotion', 'uncertain'])
    assert.equal(reviewedTop(plan, picks, rows, [null, review(rows[1], kind)]).length, 0);
  const a = review(rows[0]);
  a[2][1] = 0;
  assert.equal(reviewedTop(plan, picks, rows, [a, null]).length, 0);
  assert.equal(
    reviewedTop(
      plan,
      [picks[0], { ...picks[1], title: picks[0].title + '！' }],
      rows,
      rows.map((v) => review(v)),
    ).length,
    1,
  );
});
test('review is a separate step, handles partial results and escapes each excerpt in HTML', async () => {
  const steps = [];
  const run = await quickRun([us], {
    review: true,
    exchange: (type, q, validate) => {
      steps.push(type);
      if (type === 'search')
        return validate([
          [],
          [
            ['article', '1', title],
            ['article', '2', title + '二'],
          ],
        ]);
      if (type === 'read') return validate(q.id === '1' ? read(1) : { skip: 'blocked' });
      assert.equal(q[1], null);
      return validate([
        [
          q[0].url,
          q[0].at,
          ['firsthand', 2, '写好文书', 0, '<script>abc', [1, 'addition', '<script>xyz', '这是一条评论']],
        ],
        null,
      ]);
    },
  });
  assert.deepEqual(steps, ['search', 'read', 'read', 'review']);
  assert.equal(run.recommendations.length, 1);
  assert.equal(run.baseline.length, 1);
  const html = quickHTML(run);
  assert.ok(
    !html.includes('<script>') && html.includes('&lt;script&gt;abc') && html.includes('评论补充'),
  );
});

test('driver binds each quote to its own body, captured image page or numbered comment', () => {
  const req = [{ url: rows[0].url, at: rows[0].observedAt }];
  const packets = [{ ...req[0], body: '准备申请材料和简历', texts: ['评论里的原话'], photos: [true] }];
  const item = review(rows[0], 'firsthand', 0, [1, 'addition', '评论里的原话', '核对申请步骤'])[2];
  const check = () => bindEvidence([item], req, packets);
  assert.equal(check()[0][2][1], 3);
  item[5][2] = '来自别处';
  assert.throws(check, /invalid quote/);
  item[5] = null;
  item[4] = '不存在的引文';
  assert.throws(check, /invalid quote/);
  item[3] = 2;
  assert.throws(check, /invalid quote/);
  item[3] = 1;
  assert.equal(check()[0][2][3], 1);
  packets[0].at = 'another time';
  assert.throws(check, /invalid quote/);
});
