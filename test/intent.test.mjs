import test from 'node:test';
import assert from 'node:assert/strict';
import {
  intentFor,
  topicPrior,
  aspects,
  evidenceValue,
} from '../skills/information-discovery/src/social-intent.mjs';
import { choose, topics, recommend } from '../skills/information-discovery/src/social-quick.mjs';
import { reviewedTop } from '../skills/information-discovery/src/social-quality.mjs';
const job = '数据分析师面试经验',
  paper = '文献综述写作方法',
  product = '人体工学椅长期使用体验';
test('route by request, preserve doctoral and general searches', () => {
  assert.deepEqual(
    [job, paper, product, '美国博士申请面试经验', '宠物出行', '用户访谈研究方法'].map(intentFor),
    ['career', 'research', 'product', null, 'generic', 'product'],
  );
});
test('career shortlist understands aliases and excludes other roles', () => {
  assert.ok(topicPrior(job, '数据分析一面 SQL 复盘') > 0);
  assert.ok(topicPrior(job, '数分面经') > 0);
  for (const t of ['数据研发面经', '产品经理面试项目复盘', '数据分析课程报名', '数据分析入门'])
    assert.equal(topicPrior(job, t), 0);
});
test('method guides need topic evidence and do not require first-person testimony', () => {
  assert.ok(topicPrior(paper, '研究综述：检索、筛选与分类示例') > topicPrior(paper, '文献综述'));
  assert.equal(topicPrior(paper, '写作方法与技巧分享'), 0);
  assert.ok(
    evidenceValue('research', 3, false, '检索与分类') > evidenceValue('research', 2, true, '作者自述'),
  );
});
test('ownership over months outranks hours of sitting, model years and campaign headlines', () => {
  const a = topicPrior(product, '工学椅用了半年后的异响和售后');
  for (const t of ['工学椅每天久坐8小时', '2026年工学椅横评：久坐怎么选', '工学椅用了2025年款'])
    assert.ok(a > topicPrior(product, t));
  assert.equal(topicPrior(product, '鼠标长期使用体验'), 0);
  assert.equal(topicPrior(product, '2026年工学椅'), topicPrior(product, '工学椅'));
});
test('specialist terms and new generic subjects can be used together', () => {
  assert.ok(topicPrior('无线耳机长期使用体验', '无线耳机半年使用感受'));
  assert.ok(topicPrior('宠物出行', '宠物出行实战分享'));
  assert.equal(topicPrior('宠物出行', '旅行经验分享'), 0);
  assert.ok(aspects('product', '异响，售后维修').includes('不足与售后'));
});
test('small limit respects both sites and leaves separate histories', () => {
  const plan = topics(job),
    lists = [
      [1, 2, 3].map((i) => ['note', String(i).repeat(24), '数分面经' + i]),
      [['article', '1', '数据分析面试复盘']],
    ];
  const { picks, count } = choose(plan, lists, 2);
  assert.equal(count, 4);
  assert.deepEqual(
    picks.map((p) => p.route),
    [0, 1],
  );
  for (const n of [0, -1, 17, 3.5]) assert.throws(() => choose(plan, lists, n), /invalid_limit/);
});
test('unrelated doctoral body signals and raw comment counts do not inflate a product shortlist', () => {
  const plan = topics(product),
    { picks } = choose(plan, [[], [['article', '1', '工学椅用了半年']]]);
  const v = { figures: 0, bodyChars: 450, tags: [], commentSignals: 0 };
  const value = (x) => recommend(plan, picks, [x])[0].value;
  assert.equal(value(v), value({ ...v, tags: [0, 1, 2, 3, 4, 5, 6, 7], commentSignals: 90 }));
});
test('evidence-based reranking excludes promotions and rewards distinct aspects', () => {
  const plan = topics(product),
    { picks } = choose(plan, [[], [1, 2, 3, 4].map((n) => ['article', String(n), '工学椅使用记录' + n])]);
  const reads = picks.map((p) => ({ url: p.url, observedAt: 'current', bodyChars: 500, figures: 0 }));
  const quotes = ['用了半年', '用了半年', '申请售后', '椅子对比'];
  const entries = reads.map((r, i) => [
    r.url,
    r.observedAt,
    [i === 3 ? 'promotion' : 'firsthand', 3, '对照使用记录', 0, quotes[i], null],
  ]);
  const top = reviewedTop(plan, picks, reads, entries);
  assert.deepEqual(
    top.map((x) => x.index),
    [0, 2, 1],
  );
});

test('version 4 baselines retain old duration tags, without propagating them to new searches', () => {
  assert.deepEqual(aspects('product', '每天久坐', 4), ['使用周期']);
  assert.deepEqual(aspects('product', '每天久坐'), ['需求和场景']);
  assert.deepEqual(aspects('product', '2026年'), []);
});
