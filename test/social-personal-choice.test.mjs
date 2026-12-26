import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exclusionList, runPersonal, replay, selectCards, leadsToVerify } from '../skills/information-discovery/src/social-personal.mjs';
import { personalHTML, stats } from '../skills/information-discovery/src/social-personal-report.mjs';
import { discoverySession } from '../skills/information-discovery/scripts/social-personal-browser.mjs';

const args = ['bachelor', 'transport', 'AU,UK', 'unknown', 'phd', 'v3:firstpaper'];
const start = '2025-01-01T00:00:00.000Z';
const at = '2025-01-01T00:01:00.000Z';
const article = 'https://zhuanlan.zhihu.com/p/';
const answer = 'https://www.zhihu.com/question/8/answer/';
const note = 'https://www.xiaohongshu.com/explore/';
const oldID = 'ab'.repeat(12), newID = 'cd'.repeat(12);
const old = [article + '71', article + '72', answer + '9', note + oldID];
const zhihu = [
  ['71', '澳洲交通博士本科申请经验'],
  ['72', '澳洲本科物流博士面试复盘'],
  ['8/9', '澳洲运输博士录取总结'],
  ['8/10', '一个弯路和两次尝试'],
  ['8/10', '重复出现的同一条回答'],
  ['73', '论文代写'],
  ['74', '博士申请经历'],
  ['75', '第二个方案'],
  ['76', '复查记录'],
];
const notes = [[oldID, '英国申请复盘'], [newID, '英国交通博士申请经验']];

test('v3 applies the same abuse filter before assigning suggestions and host choices', () => {
  const profile = { version: 3, stage: 'bachelor', fields: ['transport'], regions: ['AU'], ra: false, goals: [] };
  const route = { platform: 'zhihu', region: 'AU' };
  const cards = [
    ['4/1', '澳洲博士申请复盘代写'], ['4/2', '澳洲交通论文买卖'],
    ['4/3', '澳洲交通博士录取代投论文'], ['9', '博士申请经历'],
  ];
  for (const browse of [false, true])
    assert.deepEqual(selectCards(profile, route, cards, [], browse).map(item => item.index), [3]);
});

function receipt({ url }) {
  if (url === article + '74') return { skip: 'unavailable' };
  const picture = url === note + newID;
  return {
    url, at, chars: picture ? 60 : 500, figures: picture ? 2 : 0, photos: picture ? 1 : 0,
    direct: true, useful: true, ra: false,
    reported: picture ? 2 : null, nodes: picture ? 2 : 9, texts: picture ? 1 : 7,
    paging: picture
      ? { initial: 2, more: 0, expands: 0, stop: 'total' }
      : { initial: 3, more: 1, expands: 2, stop: 'stalled' },
  };
}

function review(entry) {
  if (!entry) return null;
  const picture = entry.url === note + newID;
  return [entry.url, entry.at, [
    'firsthand', picture ? 'UK' : 'AU', 3, 'bachelor', 3, 'research', 2024, picture ? 1 : 0,
    picture ? '列出投稿前的检查项' : '先复现客流预测的基线',
    '可据此确定本科项目的下一步', '仅供项目准备参考',
    picture ? null : [7, 'addition', '附上预处理步骤', '补充了复现条件'],
    'historical', 3, picture ? 'transfer' : 'direct', picture ? 'paper' : 'experiment',
  ]];
}

// Each site has its own raw indices. A follow-up returns both a failed and a successful pick.
function simulate(edit = () => {}) {
  return runPersonal(args, (type, request, validate) => {
    let value;
    if (type === 'focus') {
      value = { route: request.canFinish ? null : request.available[0].route };
    } else if (type === 'search') {
      const cards = request.purpose !== 'base' ? [zhihu[3], zhihu[6]]
        : request.platform === 'zhihu' ? zhihu : notes;
      value = { status: 'ok', cards: structuredClone(cards) };
    } else if (type === 'choose') {
      value = request.route === 0 ? [6, 3] : [1];
    } else if (type === 'read') {
      value = request.picks.map(receipt);
    } else {
      assert.equal(type, 'review');
      value = request.map(review);
    }
    edit(type, value, request);
    return validate(value);
  }, start, 2, 2, [...old, old[0]]);
}

test('v3 filters history before suggesting, keeps raw indices and allows a neutral headline', async () => {
  const choices = [];
  const run = await simulate((type, value, req) => {
    if (type === 'choose') choices.push([req.limit, req.pool.map(c => [c.index, c.suggested])]);
  });
  assert.deepEqual(choices, [
    [3, [[3, false], [6, true], [7, false], [8, false]]],
    [1, [[1, true]]],
  ]);
  assert.deepEqual(run.excluded, old);
  const searches = run.events.filter(e => e.type === 'search');
  assert.deepEqual(searches.map(e => [e.prior, e.eligible]), [[3, 4], [1, 1], [0, 0]]);
  assert.deepEqual(searches[0].picks.map(c => c.url), [article + '74', answer + '10']);
  assert.equal(searches[0].picks[1].title, zhihu[3][1]);
  assert.deepEqual(searches[2].picks, []);
  assert.deepEqual(await replay(JSON.parse(JSON.stringify(run))), run);
});

test('v3 rejects excess, duplicate, excluded, filtered, fractional and cross-route choices', async () => {
  for (const indices of [[3, 6, 7, 8], [3, 3], [0], [4], [5], [-1], [9], [3.5], ['3'], [null]]) {
    await assert.rejects(simulate((type, value) => {
      if (type === 'choose') value.splice(0, value.length, ...indices);
    }), /choose/);
  }
  await assert.rejects(simulate((type, value, req) => {
    if (type === 'choose' && req.route !== 0) value[0] = 3;
  }), /choose/);
  await assert.rejects(simulate((type, value) => {
    if (type === 'read') value[1].url = note + newID;
  }), /origin/);
});

test('v3 validates site-specific IDs even on cards that would never be suggested', async () => {
  for (const [platform, id] of [
    ['zhihu', newID], ['zhihu', '8/0'], ['zhihu', '8/10/1'], ['zhihu', '8/10?x'],
    ['zhihu', 74], ['xiaohongshu', '8/10'], ['xiaohongshu', '74'], ['xiaohongshu', newID + '0'],
  ]) {
    await assert.rejects(simulate((type, value, req) => {
      if (type === 'search' && req.platform === platform) value.cards.push([id, '普通标题']);
    }), /card/);
  }
});

test('v3 allows an empty host choice and bypasses choose entirely for an excluded pool', async () => {
  let choices = 0;
  const run = await runPersonal(args, (type, req, validate) => {
    if (type === 'search') {
      const cards = req.route === 0 ? zhihu : [req.platform === 'zhihu' ? zhihu[0] : notes[0]];
      return validate({ status: 'ok', cards });
    }
    if (type === 'focus') return validate({ route: req.available[0].route });
    assert.equal(type, 'choose');
    choices++;
    return validate([]);
  }, start, 2, 2, old);
  assert.equal(choices, 1);
  assert.equal(stats(run).attempted, 0);
  assert.deepEqual(run.reviews, []);
  assert.deepEqual(run.recommendations, []);
  assert.deepEqual(await replay(run), run);
});

// Simulate the task page and one search tab without opening a browser or a socket.
async function pendingChoice(route = 0, patch = {}) {
  const home = 'http://127.0.0.1:3210/';
  const menu = [{ platform: 'zhihu', region: 'AU', keyword: '交通博士', purpose: 'base' }];
  const pick = { index: 1, title: zhihu[3][1], url: answer + '10', suggested: false };
  const rows = [{ href: old[0], innerText: zhihu[0][1] }, { href: pick.url, innerText: pick.title }];
  const requests = [
    { step: 'search', sequence: 1, request: { route: 0, ...menu[0] } },
    { step: 'choose', sequence: 2, request: { route, limit: 1, pool: [{ ...pick, ...patch }] } },
  ];
  const sent = [];
  let field, address;
  const locator = {
    filter() { return this; }, first() { return this; }, or() { return this; },
    waitFor: async () => {}, count: async () => 0, evaluateAll: async fn => fn(rows),
  };
  const tab = {
    goto: async url => { address = url; }, url: async () => address,
    title: async () => menu[0].keyword, close: async () => {},
    playwright: { locator: () => locator, getByText: () => locator },
  };
  const ui = {
    url: async () => home,
    playwright: {
      locator: name => ({
        ...locator, count: async () => Number(name === 'details' && sent.length === requests.length),
        innerText: async () => JSON.stringify(requests[sent.length]),
      }),
      getByRole: () => ({ fill: async v => { field = v; }, click: async () => { sent.push(JSON.parse(field)); } }),
      getByText: () => locator,
    },
  };
  const session = await discoverySession({ tabs: { new: async () => tab } }, ui, home,
    { version: 3, fields: ['transport'], menu });
  assert.equal((await session.advance())[0], 'choose');
  assert.deepEqual(sent, [{ status: 'ok', cards: [zhihu[0], zhihu[3]] }]);
  return { session, sent, pick };
}

test('v3 browser rechecks the pending route and original card before submitting choices', async () => {
  const { session, sent, pick } = await pendingChoice();
  assert.deepEqual(session.choices, [pick]);
  for (const input of [1, [0], ['1'], [1, 1]]) await assert.rejects(session.choose(input), /choose/);
  assert.equal(sent.length, 1);
  assert.equal(await session.choose([]), 'done');
  assert.deepEqual(sent[1], []);
  assert.deepEqual(session.choices, []);
  await assert.rejects(session.choose([1]), /choose/);
  for (const [route, patch] of [[1, {}], [0, { url: note + newID }], [0, { title: '另一个标题' }]]) {
    const altered = await pendingChoice(route, patch);
    await assert.rejects(altered.session.choose([1]), /scope|pick/);
    assert.equal(altered.sent.length, 1);
  }
});

test('v3 binds 16 review fields to read evidence and keeps conflicts out of recommendations', async () => {
  const run = await simulate();
  assert.equal(run.reviews[0], null);
  assert.deepEqual(run.reviews.slice(1).map(r => r[2].length), [16, 16]);
  assert.deepEqual(run.recommendations.map(r => [r.url, r.fit, r.outcome]), [
    [answer + '10', 'direct', 'experiment'], [note + newID, 'transfer', 'paper'],
  ]);
  const conflict = await simulate((type, rows) => {
    if (type === 'review') rows[1][2][14] = 'conflict';
  });
  assert.deepEqual(conflict.recommendations.map(r => r.url), [note + newID]);
  assert.deepEqual(await replay(conflict), conflict);
  for (const [change, error] of [
    [r => r[1][2].splice(14), /verdict/],
    [r => r[2][2].push('extra'), /verdict/],
    [r => { r[1][2][14] = 'guaranteed'; }, /applicability/],
    [r => { r[1][2][15] = 'published'; }, /applicability/],
    [r => { r[1][2][11][0] = 8; }, /invalid_comment/],
    [r => { r[2][2][7] = 2; }, /page/],
    [r => { r[1][1] = start; }, /stale/],
    [r => { r[0] = r[1]; }, /stale/],
  ]) {
    await assert.rejects(simulate((type, rows) => {
      if (type === 'review') change(rows);
    }), error);
  }
});

test('v3 validates growth, per-action limits and claimed totals before review', async () => {
  for (const patch of [
    null, { initial: -1 }, { initial: 10 }, { initial: 0 }, { more: 0.5 }, { expands: '2' },
    { more: 0, expands: 0 }, { more: 5 }, { stop: 'total' }, { stop: 'complete' },
    { more: 33 }, { expands: 56 },
  ]) {
    await assert.rejects(simulate((type, rows, req) => {
      if (type !== 'read' || req.route !== 0) return;
      const row = rows[1];
      if (patch?.more === 33 || patch?.expands === 56) row.nodes = 100;
      row.paging = patch && { ...row.paging, ...patch };
    }), /paging/);
  }
  await assert.rejects(simulate((type, rows, req) => {
    if (type === 'read' && req.route !== 0) rows[0].reported = 3;
  }), /paging/);
});

test('v3 accepts exact paging limits and distinguishes zero comments from an unknown total', async () => {
  const run = await simulate((type, rows, req) => {
    if (type !== 'read') return;
    if (req.route === 0) {
      rows[1].nodes = 300;
      rows[1].paging = { initial: 3, more: 32, expands: 55, stop: 'limit' };
    } else {
      Object.assign(rows[0], { reported: 0, nodes: 0, texts: 0 });
      rows[0].paging.initial = 0;
    }
  });
  const s = stats(run);
  assert.deepEqual([s.initial, s.final, s.unknown, s.expandedReplies], [3, 300, 1, 55]);
  assert.match(personalHTML(run), /可见评论节点 0 \/ 0/);
  assert.deepEqual(await replay(run), run);
});

test('v3 report distinguishes skipped posts, host selections, comment growth and unknown totals', async () => {
  const run = await simulate();
  const s = stats(run);
  assert.deepEqual([s.attempted, s.opened, s.skipped, s.hostPicks, s.priorCards], [3, 2, 1, 1, 4]);
  assert.deepEqual([s.initial, s.final, s.continued, s.expandedReplies], [5, 11, 1, 2]);
  assert.deepEqual([s.unknown, s.nodesWithTotal, s.reported, s.texts], [1, 2, 2, 8]);
  const html = personalHTML(run);
  assert.match(html, /规则建议外选读 1 篇，其中 1 篇入榜/);
  assert.match(html, /首屏 5 增至 11/);
  assert.match(html, /直接适用 · 实验 · Codex 补选/);
  assert.match(html, /初始 3，翻页增长 1 次，展开回复 2 次，未继续增长/);
  assert.match(html, /9 \/ 总量未知/);
  assert.match(html, /与页面计数一致/);
  assert.match(html, /配图第 1 页/);
  assert.match(html, /附上预处理步骤/);
  assert.ok(old.every(url => !html.includes(url)));
});

test('v3 replay rejects altered history, raw choices, paging evidence and derived recommendations', async () => {
  const run = await simulate();
  for (const change of [
    r => r.excluded.pop(),
    r => { r.events[0].picks[1].index = 4; },
    r => { r.events[0].picks[1].suggested = true; },
    r => { r.events[0].prior = 0; },
    r => { r.events.find(e => e.read?.paging).read.paging.initial = 4; },
    r => { r.reviews[1][2][15] = 'letter'; },
    r => r.recommendations.reverse(),
  ]) {
    // Persisted recommendations contain separate copies of the read receipts.
    const changed = JSON.parse(JSON.stringify(run));
    change(changed);
    await assert.rejects(replay(changed), /choose|replay/);
  }
});

test('v3 keeps conditional leads separate from the list and rejects conflicts and closed posts', async () => {
  const inputs = ['master', 'transport', 'AU,UK', '2029', 'ra', 'v3'];
  let n = 0;
  const run = await runPersonal(inputs, (type, req, validate) => {
    if (type === 'focus') return validate({route: req.canFinish && n >= 15 ? null :
      (req.available.find(r => r.purpose === 'ra') ?? req.available[0]).route});
    if (type === 'search') {
      const cards = Array.from({length: 3}, () => {
        const id = String(++n);
        return [req.platform === 'zhihu' ? id : id.padStart(24,'a'), '交通博士招生 ' + id];
      });
      return validate({status:'ok',cards});
    }
    if (type === 'choose') return validate([0,1,2]);
    if (type === 'read') return validate(req.picks.map(receipt));
    return validate(req.map(({url}, i) => [url, at, ['lab','AU',3,'unknown',3,'ra',null,0,
      '考察交通网络样本' + String.fromCharCode(65 + i), '核对仿真平台和驻场安排', '当前名额待核实', null,
      i === 11 ? 'closed' : i === 12 ? 'historical' : 'recruiting', 3,
      i < 10 ? 'direct' : i === 13 ? 'conflict' : 'uncertain','experiment']]));
  }, start);
  const before = JSON.stringify(run);
  assert.equal(run.recommendations.length, 10);
  assert.deepEqual(leadsToVerify(await replay(run)).map(l => l.url), [run.reviews[10][0], run.reviews[14][0]]);
  assert.equal(JSON.stringify(run), before);
  assert.deepEqual(leadsToVerify(await simulate()), []);
});

test('v3 CLI validates --exclude locally, discloses only its size and verifies the saved report', async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'social-choice-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const script = fileURLToPath(new URL('../skills/information-discovery/scripts/social-personal.mjs', import.meta.url));
  const cli = (...argv) => spawnSync(process.execPath, [script, ...argv], {
    cwd, encoding: 'utf8', windowsHide: true, timeout: 10000,
  });
  const file = 'old links.json';
  const write = (name, data) => writeFileSync(join(cwd, name), data, 'utf8');
  write(file, '\uFEFF' + JSON.stringify([...old, old[0]]));
  const result = cli('--plan', ...args, '--exclude', file);
  assert.equal(result.status, 0, result.stderr);
  const plan = JSON.parse(result.stdout);
  assert.equal(plan.version, 3);
  assert.equal(plan.excludeCount, 4);
  assert.ok(old.every(url => !result.stdout.includes(url)));
  assert.match(cli('--plan', ...args.slice(0, 5), 'v2', '--exclude', file).stderr, /Error: exclude/);
  write(file, JSON.stringify([old[0] + '?tracking=1']));
  assert.match(cli('--plan', ...args, '--exclude', file).stderr, /Error: exclude/);
  for (const invalid of [[article + '0'], [note + '8/10'], [answer + '../9'], old[0], Array(1001).fill(old[0])])
    assert.throws(() => exclusionList(invalid), /exclude/);

  const run = await simulate();
  assert.deepEqual(plan.menu, run.menu);
  write('run.json', JSON.stringify(run));
  write('reading-list.html', personalHTML(run));
  const check = cli('--check', '.');
  assert.equal(check.status, 0, check.stderr);
  assert.deepEqual(JSON.parse(check.stdout).stats, stats(run));
  assert.deepEqual(JSON.parse(check.stdout).leadsToVerify, []);
  write('reading-list.html', 'changed');
  assert.match(cli('--check', '.').stderr, /Error: report_changed/);
});
