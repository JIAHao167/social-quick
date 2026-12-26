import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyDate} from '../skills/information-discovery/src/social-watch-dates.mjs';

const now = '2026-12-26T04:00:00.000Z';
const previous = '2026-12-25T18:00:00+08:00';
const read = text => classifyDate(text, now, previous);
const unknown = {day:null, kind:'unknown', window:'uncertain', after:null};

test('90 Beijing days includes today and starts on day 89 before today', () => {
  assert.deepEqual(read('发布于 2026-09-28'), {
    day:'2026-09-28', kind:'published', window:'recent', after:false
  });
  assert.equal(read('2026-09-27').window, 'old');
  assert.equal(read('2026-12-26').after, true);
  assert.equal(read('发布于 2026-12-25 19:00').after, null);
  assert.equal(classifyDate('今天', now, previous, 1).window, 'recent');
  assert.equal(classifyDate('昨天', now, previous, 1).window, 'old');
});

test('China midnight and year boundary are independent of machine timezone', () => {
  const at = '2026-12-31T16:00:00Z';
  const before = '2026-12-31T15:59:59.999Z';
  assert.deepEqual(classifyDate('今天', at, before), {
    day:'2027-01-01', kind:'relative', window:'recent', after:true
  });
  assert.equal(classifyDate('昨天 17:20', at, before).after, null);
  assert.equal(classifyDate('前天', at, before).after, false);
  assert.deepEqual(classifyDate('今天', at, before), classifyDate('今天','2027-01-01T00:00:00+08:00',before));
  assert.equal(classifyDate('刚刚', at, before).after, null);
  assert.equal(classifyDate('今天', at, at).after, null);
});

test('month and day only infer the nearest elapsed occurrence and never claim newness', () => {
  assert.deepEqual(read('12-26'), {
    day:'2026-12-26', kind:'inferred', window:'recent', after:null
  });
  assert.equal(read('12-27').day, '2025-12-27');
  assert.equal(read('02-29').day, '2024-02-29');
  assert.equal(read('发布于 09-28').window, 'recent');
  assert.equal(read('09-27').window, 'old');
  assert.equal(classifyDate('12-31','2027-01-01T00:00:00Z',previous).day, '2026-12-31');
});

test('editing labels never authenticate a recent publication', () => {
  for (const text of ['编辑于 12-26','编辑于7天前','编辑于 昨天','编辑于 2026-12-26']) {
    const result = read(text);
    assert.equal(result.kind, 'edited');
    assert.equal(result.after, null);
    assert.equal(result.window, 'uncertain');
  }
  assert.equal(read('编辑于 2025-12-26').window, 'old');
});

test('rolling labels use both bounds for thresholds', () => {
  assert.equal(read('89天前').window, 'uncertain');
  assert.equal(read('88天前').window, 'recent');
  assert.equal(read('90天前').window, 'old');
  assert.equal(read('12小时前').after, null);
  assert.equal(read('11小时前').after, true);
  assert.equal(read('14分钟前').after, true);
  assert.equal(read('1天前').after, null);
});

test('malformed or future labels and clocks cannot silently roll into a valid date', () => {
  for (const s of [null, undefined, {toString(){throw Error('unexpected coercion')}}, '2025-02-29',
    '02-30','12-32','00-01','2026-12-27','发布于 2026-12-26 12:01','今天 12:01',
    '12-25 injection','12-26\n','发布于编辑于 12-26','10'.repeat(50000)+'天前','-1天前']) {
    assert.deepEqual(read(s), unknown);
  }
  for (const bad of ['2026-02-30T00:00:00Z', '2026-09-26', 'today', null]) {
    assert.deepEqual(classifyDate('12-26',bad,previous), unknown);
    assert.equal(classifyDate('2026-12-26',now,bad).after,null);
  }
  assert.equal(classifyDate('2026-12-25',now,'2026-12-27T01:00:00Z').after,null);
  for (const days of [0,-1,2.5,Infinity,'90',null]) assert.deepEqual(classifyDate('今天',now,previous,days), unknown);
});
