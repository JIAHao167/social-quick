import test from 'node:test';
import assert from 'node:assert/strict';
import { rankPersonal } from '../skills/information-discovery/src/social-personal-rank.mjs';
import { personalHTML } from '../skills/information-discovery/src/social-personal-report.mjs';

const profile = Object.freeze({
  version: 2,
  fields: ['vision'],
  stage: 'master',
  goals: ['taught', 'firstpaper', 'general'],
  regions: ['DE', 'AU'],
  year: 2031,
  ra: true,
  campus: 'campus',
});
const entry = (id, changes = {}) => Object.freeze({
  url: 'https://zhuanlan.zhihu.com/p/' + id,
  title: '计算机视觉申请记录 ' + id,
  platform: 'zhihu',
  kind: 'firsthand',
  region: 'DE',
  field: 3,
  stage: 'master',
  depth: 3,
  action: 3,
  availability: 'na',
  use: 'application',
  year: null,
  quote: '研究方向的第 ' + id + ' 个问题',
  reason: '准备复现实验',
  caution: '仅供历史参考',
  read: { nodes: 1, reported: null, texts: 1, photos: 0 },
  ...changes,
});

test('actionable, comparable evidence outranks an exact field with a weaker path', () => {
  const near = entry(1, { field: 2 });
  const direct = entry(2, { stage: 'bachelor' });
  const vague = entry(3, { action: 1 });
  assert.deepEqual(rankPersonal(profile, [vague, direct, near]), [near, direct, vague]);
  assert.equal(rankPersonal({ ...profile, stage: 'bachelor' }, [near, direct])[0], direct);
  const research = entry(4, { use: 'research' });
  assert.equal(rankPersonal(profile, [entry(1), research])[0], research);
  assert.equal(rankPersonal({ ...profile, goals: [] }, [entry(1), research])[0].use, 'application');
});

test('specific research opportunities beat broad anecdotes even when the author matches the degree', () => {
  const broad = entry(1, { region: 'GENERAL', use: 'research', depth: 2, field: 2 });
  const opening = entry(2, { kind: 'lab', stage: 'unknown', depth: 2,
    use: 'ra', availability: 'recruiting', action: 2 });
  const account = entry(3, { region: 'AU', stage: 'unknown', depth: 2, action: 2 });
  assert.equal(rankPersonal(profile, [broad, opening], 2, 1)[0], broad);
  assert.deepEqual(rankPersonal(profile, [broad, opening, account]), [opening, account, broad]);
  assert.equal(broad.action, 3);
  const strong = entry(4, { region: 'GENERAL', use: 'research' });
  assert.equal(rankPersonal(profile, [account, strong])[0], strong);
});

test('closed and historical positions are excluded without losing older transferable accounts', () => {
  const older = entry(1, { availability: 'historical', year: 2019 });
  const lead = { kind: 'lab', use: 'ra', stage: 'unknown' };
  const current = entry(2, { ...lead, availability: 'recruiting' });
  const pending = entry(3, { ...lead, availability: 'unknown' });
  const rejected = [
    entry(4, { ...lead, availability: 'historical' }),
    entry(5, { ...lead, availability: 'closed' }),
    entry(6, { availability: 'closed' }),
    entry(7, { action: 9 }),
    entry(8, { availability: 'verified' }),
  ];
  assert.deepEqual(rankPersonal(profile, rejected), []);
  assert.deepEqual(rankPersonal(profile, [pending, current]), [current, pending]);
  assert.deepEqual(rankPersonal({ ...profile, ra: false }, [older, current]), [older]);
});

test('local and transferable evidence need explicit scope and cannot substitute for a target', () => {
  const local = entry(1, { region: 'LOCAL', kind: 'lab', use: 'ra', availability: 'recruiting' });
  const general = entry(2, { region: 'GENERAL', use: 'research' });
  const out = [
    entry(3, { region: 'US' }),
    entry(4, { region: 'GENERAL', kind: 'lab' }),
    entry(5, { region: 'GENERAL', use: 'ra' }),
    entry(6, { region: 'LOCAL', use: 'interview' }),
  ];
  assert.deepEqual(rankPersonal(profile, [...out, local, general]), [local, general]);
  assert.deepEqual(rankPersonal({ ...profile, goals: [], campus: null }, [local, general]), []);
  assert.deepEqual(rankPersonal({ ...profile, ra: false }, [local, general]), [general]);
});

test('two answers to the same question survive when distinct, duplicate links do not', () => {
  const answer = 'https://www.zhihu.com/question/15/answer/';
  const title = '如何准备德国博士面试？';
  const first = entry(1, { url: answer + '17', title });
  const copy = entry(2, { url: first.url + '?from=feed', title, depth: 2 });
  const alternative = entry(3, { url: answer + '18', title, quote: '不要求笔试' });
  const missing = entry(4, { region: 'AU', use: 'interview' });
  const rows = Object.freeze([copy, first, alternative, missing]);
  assert.deepEqual(rankPersonal(profile, rows), [first, missing, alternative]);
  assert.deepEqual(rankPersonal(profile, rows, 2), [first, missing]);
});

function report(entries) {
  return personalHTML({
    version: 2,
    args: ['master', 'vision', 'DE,AU', '2031', 'ra'],
    started: '2025-01-01T00:00:00.000Z',
    menu: [{ purpose: 'ra', platform: 'zhihu', keyword: '德国 计算机视觉 实习' }],
    events: [
      { type: 'focus', route: 0 },
      { type: 'search', route: 0, status: 'ok', cards: [['15/17', '德国博士实习']] },
      { type: 'read', route: 0, read: { ...entries[0].read } },
    ],
    recommendations: entries,
  });
}

test('report separates answers, archives and redacted note links with an encoded title fallback', () => {
  const title = '视觉 A&B + 复盘';
  const zh = entry(1, {
    url: 'https://www.zhihu.com/question/15/answer/17',
    reply: [1, 'caveat', '仅限在校生', '需确认注册状态'],
  });
  const note = entry(2, {
    platform: 'xiaohongshu',
    url: 'https://www.xiaohongshu.com/explore/' + 'a'.repeat(24) + '?xsec_token=private',
    title,
    region: 'LOCAL',
    use: 'ra',
    kind: 'lab',
    availability: 'recruiting',
    quote: '条款 <example> 必看',
  });
  const html = report([zh, note, entry(3)]);
  assert.ok(html.includes('知乎回答') && html.includes('知乎专栏') && html.includes('小红书笔记'));
  assert.ok(html.includes('https://www.xiaohongshu.com/search_result?keyword=' + encodeURIComponent(title)));
  assert.ok(html.includes('需确认注册状态') && html.includes('现有名额待核'));
  assert.ok(html.includes('按缺口补搜') && html.includes('澳大利亚') && html.includes('总量未知'));
  assert.ok(html.includes('&lt;example&gt;'));
  assert.doesNotMatch(html, /xsec_token|private|<example>/);
});

test('no direct navigation to untrusted schemes and no search for a token-like title', () => {
  const html = report([
    entry(1, { url: 'javascript:alert(1)' }),
    entry(2, { platform: 'xiaohongshu', title: '链接 xsec_token=testvalue' }),
  ]);
  assert.doesNotMatch(html, /javascript:|xsec_token|testvalue|search_result/);
});
