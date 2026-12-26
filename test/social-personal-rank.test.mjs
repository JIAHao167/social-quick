import test from 'node:test';
import assert from 'node:assert/strict';
import { rankPersonal } from '../skills/information-discovery/src/social-personal-rank.mjs';

const profile = Object.freeze({
  fields: Object.freeze(['建筑遗产保护']),
  stage: 'master',
  regions: Object.freeze(['意大利', '西班牙']),
  year: 2030,
  ra: false,
});
const review = (id, changes = {}) =>
  Object.freeze({
    url: `https://example.org/p/${id}`,
    title: `建筑测绘作品集准备记录 ${id}`,
    platform: 'zhihu',
    kind: 'firsthand',
    region: '意大利',
    field: 3,
    stage: 'master',
    depth: 3,
    use: 'application',
    year: 2030,
    quote: `我在作品集中附上了第 ${id} 号建筑的测绘图。`,
    comment: null,
    reason: '展示了从现场测绘到作品集排版的步骤。',
    caution: '具体图纸规格按目标院校要求核对。',
    ...changes,
  });

test('out-of-scope, shallow and empty reviews never fill spare slots', () => {
  const valid = review(1, { field: 1, depth: 2, kind: 'guide' });
  const excluded = [
    review(2, { region: '意大利语' }),
    review(3, { depth: 1 }),
    review(4, { field: 0 }),
    review(5, { title: ' ' }),
    review(6, { quote: '' }),
    review(7, { url: '' }),
    null,
  ];
  assert.deepEqual(rankPersonal(profile, excluded), []);
  assert.deepEqual(rankPersonal(profile, [...excluded, valid]), [valid]);
  assert.deepEqual(rankPersonal({ ...profile, regions: [] }, [valid]), []);
});

test('reviewed subject fit, applicant stage and depth outweigh engagement and title keywords', () => {
  const general = review(1, { field: 1, title: '建筑遗产保护', likes: 900000 });
  const adjacent = review(2, { field: 2 });
  const unknown = review(3, { stage: 'unknown' });
  const mismatch = review(4, { stage: 'bachelor' });
  const brief = review(5, { depth: 2 });
  const detailed = review(6, { title: '从草图到图册', likes: 0 });
  const rows = Object.freeze([general, adjacent, mismatch, unknown, brief, detailed]);
  assert.deepEqual(rankPersonal(profile, rows), [detailed, brief, unknown, mismatch, adjacent, general]);
  assert.equal(rankPersonal({ ...profile, stage: 'bachelor' }, rows, 1)[0], mismatch);
});

test('RA interest and a second subject work without topic-specific rules', () => {
  const sky = { ...profile, fields: ['射电天文'], stage: 'bachelor', regions: ['智利'] };
  const common = { stage: 'bachelor', region: '智利', kind: 'lab' };
  const preparation = review(1, {
    ...common,
    use: 'research',
    title: '天文台观测计划',
    quote: '要列出每个目标的观测时长。',
  });
  const ra = review(2, {
    ...common,
    use: 'ra',
    title: '观测站科研助理',
    quote: '面谈时要演示数据处理脚本。',
  });
  assert.deepEqual(rankPersonal(sky, [preparation, ra]), [preparation]);
  assert.deepEqual(rankPersonal({ ...sky, ra: true }, [preparation, ra]), [ra, preparation]);
});

test('a known target year favors closer cohorts and a missing year stays neutral', () => {
  const old = review(1, { year: 2017 });
  const undated = review(2, { year: null });
  const recent = review(3, { year: 2029 });
  const rows = [old, undated, recent];
  assert.deepEqual(rankPersonal(profile, rows), [recent, old, undated]);
  assert.deepEqual(rankPersonal({ ...profile, year: null }, rows), rows);
});

test('new regions, uses and platforms each diversify ties without a quota', () => {
  const first = review(1),
    second = review(2);
  for (const change of [{ region: '西班牙' }, { use: 'funding' }, { platform: 'xiaohongshu' }]) {
    const distinct = review(3, change);
    assert.deepEqual(rankPersonal(profile, [first, second, distinct], 2), [first, distinct]);
  }
  const weaker = review(4, { depth: 2, region: '西班牙', use: 'interview', platform: 'xiaohongshu' });
  assert.deepEqual(rankPersonal(profile, [first, weaker, second], 2), [first, second]);
});

test('reposts and tracking links yield one strong representative while contrary evidence survives', () => {
  const title = '我的建筑保护硕士申请经历分享';
  const original = review(1, { title, quote: '面试允许展示个人的测绘草图。' });
  const tracking = review(2, { depth: 2, url: original.url + '/?from=feed#section' });
  const copy = review(3, {
    title: title + '！续',
    quote: '面试允许展示个人的测绘草图',
    platform: 'xiaohongshu',
    depth: 2,
  });
  const contrary = review(4, { title, quote: '面试不允许展示个人的测绘草图。' });
  const independent = review(5, { field: 2 });
  assert.deepEqual(rankPersonal(profile, [tracking, copy, original, contrary, independent], 3), [
    original,
    contrary,
    independent,
  ]);
});

test('ties preserve input order and identity, with a default ten and a caller-specified limit', () => {
  const rows = Object.freeze(Array.from({ length: 12 }, (_, i) => review(12 - i)));
  const top = rankPersonal(profile, rows);
  assert.equal(top.length, 10);
  top.forEach((item, i) => assert.equal(item, rows[i]));
  assert.deepEqual(rankPersonal(profile, rows), top);
  assert.deepEqual(rankPersonal(profile, rows, 12), rows);
  assert.deepEqual(rankPersonal(profile, rows, 0), []);
});
