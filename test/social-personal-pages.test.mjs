import test from 'node:test';
import assert from 'node:assert/strict';
import { pageComments } from '../skills/information-discovery/scripts/social-personal-browser.mjs';

// Each action swaps a rendered snapshot. Unscoped Zhihu locators are deliberately absent.
function discussion({ x = false, rows = [], pages = [], folds = [], thread, end, reported = null, wall }) {
  const actions = [];
  let nested = false, branch = thread?.rows;
  const list = () => nested ? branch : rows;
  const queue = () => nested ? thread.pages : pages;
  const visible = (count, fields = {}) => ({
    filter() { return this; },
    first() { return this; },
    count: async () => Number(count()),
    ...fields,
  });
  const nodes = {
    nth: (i) => visible(() => i < list().length, { or() { return this; } }),
    evaluateAll: async (fn, arg) => fn(list().map((innerText) =>
      x ? { querySelector: () => ({ innerText }) } : { innerText }), arg),
  };
  const scroll = visible(() => true, {
    evaluate: async (fn) => fn({ scrollHeight: queue().length ? 200 : 100, clientHeight: 100, scrollTop: 0 }),
    press: async (key) => {
      actions.push(key);
      if (nested) branch = queue().shift();
      else rows = queue().shift();
    },
  });
  const fold = visible(() => folds.length, {
    click: async () => { actions.push('fold'); rows = folds.shift(); },
  });
  const branches = visible(() => !!thread, {
    nth: () => ({
      evaluate: async (fn) => fn({ parentElement: { querySelectorAll: () =>
        thread.group.map((innerText) => ({ innerText, getClientRects: () => [{}] })) } }),
      innerText: async () => '查看全部 ' + thread.total + ' 条回复',
      click: async () => { actions.push('open'); nested = true; },
    }),
  });
  const back = visible(() => nested, {
    click: async () => { actions.push('back'); nested = false; rows = thread.restore ?? rows; },
    waitFor: async () => assert.equal(nested, false),
  });
  const pane = {
    count: async () => 1,
    getByText: (name) => name.test('展开更多回复') ? fold : visible(() => !!end && !queue().length),
    getByRole: (_, {name}) => name.test('展开其他 2 条回复') ? fold : branches,
    locator: (s) => s === '.css-34podr' ? scroll : back,
  };
  const t = { playwright: { locator: (s) => {
    assert.equal(x, true);
    assert.equal(s, '#noteContainer .note-scroller');
    return scroll;
  } } };
  const guard = async () => { if (wall && actions.length) throw Error(wall); };
  const wait = async (l) => { if (!(await l.count())) throw Error('timeout'); };
  return { actions, run: () => pageComments({ t, x, pane, nodes, reported, guard, wait }) };
}

test('a note keeps empty nodes and duplicate replies when folds insert before old rows', async () => {
  const { run, actions } = discussion({
    x: true, rows: ['甲', ''], pages: [['甲', '', '乙']], folds: [['甲', '甲', '', '乙']], end: true,
  });
  assert.deepEqual(await run(), {
    lines: ['甲', '甲', '', '乙'], reported: null,
    paging: { initial: 2, more: 1, expands: 1, stop: 'end' },
  });
  assert.deepEqual(actions, ['End', 'fold']);
});

test('Zhihu inline and nested replies can exceed the label and only local previews are deducted', async () => {
  const { run, actions } = discussion({
    rows: ['甲', '同文'], folds: [['甲', '同文', '同文']], reported: 2,
    thread: { group: ['甲', '同文'], rows: ['甲', '同文', '同文'], pages: [['甲', '同文', '同文', '']], total: 3 },
  });
  assert.deepEqual(await run(), {
    lines: ['甲', '同文', '同文', '同文', ''], reported: 2,
    paging: { initial: 2, more: 1, expands: 2, stop: 'unknown' },
  });
  assert.deepEqual(actions, ['fold', 'open', 'End', 'back']);
});

test('do not merge replies from the wrong parent, a missing preview or a replaced main list', async () => {
  for (const patch of [{ rows: ['乙', '同文', '新'] }, { rows: ['甲', '替换', '新'] }, { restore: ['其他'] }]) {
    const rows = ['甲', '同文'];
    const thread = { group: rows, rows: ['甲', '同文', '新'], total: 2, ...patch };
    const result = await discussion({ rows, thread, reported: 2 }).run();
    assert.deepEqual(result.lines, rows);
    assert.equal(result.paging.stop, 'stalled');
    assert.equal(result.paging.expands, 0);
  }
});

test('verification and target drift abort even when they occur during paging', async () => {
  for (const wall of ['blocked', 'mismatch']) {
    const { run, actions } = discussion({ rows: ['甲'], pages: [['甲', '乙']], wall });
    await assert.rejects(run(), { message: wall });
    assert.deepEqual(actions, ['End']);
  }
});

test('a stalled or replaced list never counts a page and is not retried', async () => {
  for (const next of [['甲'], ['乙', '丙']]) {
    const { run, actions } = discussion({ rows: ['甲'], pages: [next, ['甲', '乙']] });
    const { lines, paging } = await run();
    assert.deepEqual(lines, ['甲']);
    assert.deepEqual(paging, { initial: 1, more: 0, expands: 0, stop: 'stalled' });
    assert.deepEqual(actions, ['End']);
  }
});

test('node and action budgets cannot be extended by a growing list', async () => {
  for (const start of [1, 299, 320]) {
    const rows = Array(start).fill('同文');
    const pages = Array.from({length: 18}, (_, i) => Array(start + i + 2).fill('同文'));
    const { lines, paging } = await discussion({ rows, pages }).run();
    assert.equal(paging.stop, 'limit');
    assert.equal(paging.more, start === 1 ? 16 : start === 299 ? 1 : 0);
    assert.equal(lines.length, start === 1 ? 18 : 300);
  }
});

test('unknown empty discussion differs from confirmed zero and a known total', async () => {
  for (const [rows, reported, expected] of [[[], null, 'unavailable'], [[], 0, 'total'], [['甲'], 1, 'total']]) {
    const { run, actions } = discussion({ rows, reported });
    assert.equal((await run()).paging.stop, expected);
    assert.deepEqual(actions, []);
  }
});
