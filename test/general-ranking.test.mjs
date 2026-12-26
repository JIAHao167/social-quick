import test from 'node:test';
import assert from 'node:assert/strict';
import { topicPrior, aspects } from '../skills/information-discovery/src/social-intent.mjs';
import { reviewedTop, similarTitles } from '../skills/information-discovery/src/social-quality.mjs';
import { choose, topics, quickHTML, recommend } from '../skills/information-discovery/src/social-quick.mjs';

const title = '数据分析师面试复盘与指标异常排查流程';
const job = topics('数据分析师面试经验');
const note = (id, text) => ['note', String(id).repeat(24), text];
const article = (id, text) => ['article', String(id), text];

function run(rows, details, plan = job) {
  const { picks, count } = choose(plan, rows);
  const reads = picks.map((p) => ({
    url: p.url, observedAt: 'same', tags: details[p.id[0]].tags ?? [],
    bodyChars: 400, figures: 0, commentSignals: 0,
    thread: { pages: [1], texts: 1, reported: 1 }, status: { gap: 0 },
  }));
  const decisions = reads.map((r, i) => {
    const { depth = 2, quote, comment = null } = details[picks[i].id[0]];
    return [r.url, r.observedAt, ['firsthand', depth, '可用于交叉核对', 0, quote, comment]];
  });
  return {
    plan, session: { reads, picks, decisions, finished: '2026-12-26' },
    uniqueCandidates: count, recommendations: reviewedTop(plan, picks, reads, decisions),
  };
}

test('subject anchors and bilingual aliases prevent accidental substring matches', () => {
  assert.ok(topicPrior('数据分析师面试经验', 'Data Analyst interview 复盘'));
  assert.ok(topicPrior('Java 开发面经', '#Java 后端开发面试'));
  assert.equal(topicPrior('Java 开发面经', 'JavaScript 开发面试'), 0);
  assert.equal(topicPrior('AI 工具评测', 'paid 工具评测'), 0);
  assert.equal(topicPrior('Pixel 9 使用体验', 'Pixel 8 使用体验'), 0);
  assert.ok(topicPrior('机器人学习论文复现', '机器人学习论文 reproduction 记录'));
  assert.equal(topicPrior('机器人学习论文复现', '机器人学习论文推荐'), 0);
});

test('a product duration needs a usage context and the current product', () => {
  for (const text of ['工作三年', '每天久坐八小时', '2026年8月', '旧款用了两年', '长期使用感受'])
    assert.ok(!aspects('product', text).includes('使用周期'));
  assert.deepEqual(aspects('product', '工作三年', 5), ['使用周期']);
  assert.ok(aspects('product', '用了快5个月了').includes('使用周期'));
  const result = run(
    [[], [article(1, '工学椅长期使用体验'), article(2, '工学椅回访记录')]],
    { 1: { quote: '办公三年' }, 2: { quote: '用了快5个月了' } },
    topics('人体工学椅长期使用体验'),
  );
  assert.equal(result.recommendations[0].id, '2');
  assert.match(quickHTML(result), /引文含使用时长线索/);
});

test('defer likely reposts before opening pages and retain distinct numbered models', () => {
  assert.ok(similarTitles(title, title + '（完整版）'));
  assert.equal(similarTitles(title + ' 2025', title + ' 2026'), false);
  const rows = [[note(1, title)], [article(2, title + '完整版'), article(3, '数分一面题目')]];
  assert.deepEqual(choose(job, rows, 2).picks.map((p) => p.id[0]), ['1', '3']);
  assert.equal(choose(job, rows, 3).picks.length, 3);
  assert.equal(choose(job, rows, 2).count, 3);
});

test('matching long evidence merges near-reposts across sites, preserving stronger evidence', () => {
  const rows = [[note(1, title)], [article(2, title + '（完整版）'), article(3, title + '补充篇')]];
  const quote = '先统一统计口径，再按地区检查缺失数据';
  const result = run(rows, {
    1: { quote }, 2: { quote, depth: 3 }, 3: { quote: '实际现场追问了另外一次业务案例的思路' },
  });
  const top = result.recommendations;
  assert.deepEqual(top.map((p) => p.id), ['2', '3']);
  assert.ok(top[1].ranking.similarTitle);
  assert.match(quickHTML(result), /标题相近/);
});

test('opposing conclusions with a shared headline remain available for cross-checking', () => {
  const result = run([[note(1, title)], [article(2, title)]], {
    1: { quote: '在所有项目指标同比波动时我采用原有基线' },
    2: { quote: '在所有项目指标同比波动时我不采用原有基线' },
  });
  assert.equal(result.recommendations.length, 2);
  assert.ok(result.recommendations[1].ranking.similarTitle);
});

test('ignore reactions and questions as boosts while retaining correction and commercial warnings', () => {
  const rows = [[], [1, 2, 3, 4].map((n) => article(n, title + n))];
  const details = Object.fromEntries(['谢谢分享', '请问是哪一轮？', '指标需要分层统计', '口径已调整'].map(
    (excerpt, i) => [i + 1, {
      quote: '逐项排查数据', tags: i === 3 ? [11] : [],
      comment: [1, i === 3 ? 'correction' : 'addition', excerpt, '评论指出了细节'],
    }],
  ));
  const result = run(rows, details);
  assert.equal(result.recommendations[0].id, '3');
  assert.deepEqual(result.recommendations.map((p) => p.ranking.comment), [2, 0, 0, -4]);
  const html = quickHTML(result);
  assert.match(html, /潜在推广信号/);
  assert.match(html, /有纠错/);
  assert.equal((html.match(/评论补充/g) ?? []).length, 1);
});

test('do not promote a general lead merely to diversify, or change old receipt semantics', () => {
  const rows = [[note(8, '数分一面项目复盘')], [1, 2, 3, 4].map((n) => article(n, title + n))];
  const detailed = { quote: '逐项排查数据' };
  const { session: s, recommendations: top } = run(rows, {
    8: { quote: '项目面试', depth: 1 }, 1: detailed, 2: detailed, 3: detailed, 4: detailed,
  });
  assert.equal(top.at(-1).depth, 1);
  const legacy = s.picks.map(({ rankingVersion, ...pick }) => pick);
  const original = reviewedTop(job, legacy, s.reads, s.decisions);
  assert.ok(original.every((p) => !('ranking' in p)));
  assert.equal(original[0].value, 24);
});

test('text fallback selects a stronger record before eliminating exact duplicate titles', () => {
  const { picks } = choose(job, [[note(1, title)], [article(2, title + '！')]]);
  const weak = { tags: [], bodyChars: 180, figures: 0, commentSignals: 0 };
  const reads = [weak, { ...weak, bodyChars: 2000, tags: [8] }];
  assert.deepEqual(recommend(job, picks, reads).map((p) => p.index), [1]);
  const legacy = picks.map(({ rankingVersion, ...pick }) => pick);
  assert.deepEqual(recommend(job, legacy, reads).map((p) => p.index), [0]);
});
