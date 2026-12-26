import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import assert from 'node:assert/strict';
import { acceptRead, recommend, quickHTML } from '../src/social-quick.mjs';
import { planFor } from '../src/validation.mjs';

import { intentFor } from '../src/social-intent.mjs';
import { reviewedTop } from '../src/social-quality.mjs';
const file = process.argv[2],
  dir = dirname(file),
  read = (f) => JSON.parse(readFileSync(f, 'utf8'));
const raw = read(file),
  { session, plan, lists } = raw,
  { began, finished, picks, reads, events } = session;
assert.equal(session.mode, 'quick_browser');
assert.deepEqual(plan, planFor(plan.filter((v) => v.platform === 'xiaohongshu').map((v) => v.keyword)));
assert.equal(lists.length, plan.length);
assert.equal(new Set(lists.flat()).size, raw.uniqueCandidates);
assert.ok(picks.length <= 16);
assert.equal(picks.length, reads.length);
assert.equal(new Set(picks.map((v) => v.url)).size, picks.length);
const reviewed = session.decisions != null;
if (reviewed) assert.ok([3, 4, 5].includes(session.version));
if ([4, 5].includes(session.version)) {
  assert.ok(
    Number.isInteger(session.limit) &&
      session.limit >= 1 &&
      session.limit <= 16 &&
      picks.length <= session.limit,
  );
  assert.ok(Object.hasOwn(session, 'decisions'));
}
if (session.version === 3) assert.ok(Object.hasOwn(session, 'decisions'));
assert.equal(events.length, reads.length + 1 + Number(reviewed));
for (const [i, e] of events.entries()) {
  assert.equal(e.sequence, i + 1);
  assert.deepEqual(e, read(join(dir, 'step-' + e.sequence + '.json')));
  assert.ok(e.at >= (events[i - 1]?.at ?? began) && e.at <= finished);
  if (!i) {
    assert.equal(e.type, 'search');
    assert.deepEqual(e.picks, picks);
    assert.deepEqual(e.lists, lists);
    continue;
  }
  if (reviewed && i === events.length - 1) {
    assert.equal(e.type, 'review');
    assert.deepEqual(e.receipt, session.decisions);
    continue;
  }
  assert.equal(e.type, 'read');
  const v = reads[i - 1],
    a = picks[i - 1],
    x = plan[a.route].platform === 'xiaohongshu';
  if ([4, 5].includes(session.version)) assert.equal(a.intent ?? null, intentFor(plan[a.route].keyword));
  assert.equal(a.kind, x ? 'note' : 'article');
  assert.ok((x ? /^[a-f0-9]{24}$/ : /^[1-9]\d{0,20}$/).test(a.id));
  assert.equal(
    a.url,
    (x ? 'https://www.xiaohongshu.com/explore/' : 'https://zhuanlan.zhihu.com/p/') + a.id,
  );
  assert.ok(lists[a.route].includes(a.kind + ':' + a.id));
  assert.deepEqual(e.receipt, v);
  const { status, ...fields } = v;
  assert.deepEqual(acceptRead(a, fields, began), v);
  if (!v.skip) assert.ok(v.observedAt <= e.at);
}
const baseline = recommend(
  plan,
  picks,
  reads,
  ![3, 4, 5].includes(session.version) && !process.argv.includes('--rerank'),
  session.version,
);
if (reviewed) assert.deepEqual(baseline, raw.baseline);
const recommendations = reviewed ? reviewedTop(plan, picks, reads, session.decisions) : baseline;
const rerank = process.argv.includes('--rerank');
if (!rerank) assert.deepEqual(recommendations, raw.recommendations);
else {
  const out = { ...raw, recommendations, replayed: true };
  writeFileSync(join(dir, 'shortlist-v2.json'), JSON.stringify(out, null, 2), { flag: 'wx' });
  writeFileSync(join(dir, 'top10.html'), quickHTML(out), { flag: 'wx' });
}
const chosen = recommendations.map((a) => reads[a.index]);
console.log(
  JSON.stringify({
    steps: events.length,
    candidates: raw.uniqueCandidates,
    reads: reads.filter((v) => !v.skip).length,
    top: recommendations.map((a) => [a.title, a.url]),
    nodes: chosen.reduce((n, v) => n + v.thread.pages.at(-1), 0),
    text: chosen.reduce((n, v) => n + v.thread.texts, 0),
    rerank,
  }),
);
