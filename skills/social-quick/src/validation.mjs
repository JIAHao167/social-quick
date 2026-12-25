// Keep the install dependency-free. Validate the finite form messages before saving.
const int = (n, max = 60000) => Number.isSafeInteger(n) && n >= 0 && n <= max;
const exact = (obj, keys) =>
  obj &&
  typeof obj === 'object' &&
  !Array.isArray(obj) &&
  Object.keys(obj).length === keys.length &&
  keys.every((k) => Object.hasOwn(obj, k));
const safe = (s) =>
  typeof s === 'string' &&
  s.trim().length > 0 &&
  s.length <= 500 &&
  !/[\u0000-\u001f]|https?:|xsec_token|cookie\s*[:=]|access_secret|bearer\s|\b1[3-9]\d{9}\b/i.test(s);

export function planFor(keys) {
  if (
    !Array.isArray(keys) ||
    !keys.length ||
    keys.length > 4 ||
    keys.some((s) => !safe(s) || s.length > 100 || /(?:site|cache|related):/i.test(s)) ||
    new Set(keys.map((s) => s.trim())).size !== keys.length
  )
    throw Error('invalid_topics');
  return ['xiaohongshu', 'zhihu'].flatMap((platform) =>
    keys.map((k) => ({ platform, keyword: k.trim() })),
  );
}
export function validCard(c) {
  return (
    Array.isArray(c) &&
    c.length === 3 &&
    ['note', 'article', 'answer'].includes(c[0]) &&
    typeof c[1] === 'string' &&
    c[1].length <= 24 &&
    safe(c[2])
  );
}
export function validateFacts(v) {
  if (
    !exact(v, ['url', 'observedAt', 'bodyChars', 'figures', 'tags', 'commentSignals', 'thread']) ||
    typeof v.url !== 'string' ||
    typeof v.observedAt !== 'string' ||
    !Number.isFinite(Date.parse(v.observedAt)) ||
    new Date(v.observedAt).toISOString() !== v.observedAt ||
    !int(v.bodyChars) ||
    !(v.figures === null || int(v.figures)) ||
    !Array.isArray(v.tags) ||
    v.tags.length > 14 ||
    v.tags.some((k) => !int(k, 13)) ||
    !int(v.commentSignals, 300) ||
    !v.thread
  )
    throw Error('invalid_facts');
}
function validateThread(t) {
  const keys = [
    'pages',
    'folds',
    'remaining',
    'stop',
    'reported',
    'texts',
    'empty',
    'nested',
    'clipped',
    'mediaOnly',
  ];
  const a = t?.alternate;
  if (a !== undefined) keys.push('alternate');
  if (
    !exact(t, keys) ||
    !Array.isArray(t.pages) ||
    !t.pages.length ||
    t.pages.length > 96 ||
    t.pages.some((n) => !int(n, 300)) ||
    !int(t.folds, 65) ||
    !(t.remaining === null || int(t.remaining)) ||
    !(t.reported === null || int(t.reported, Number.MAX_SAFE_INTEGER)) ||
    !['end', 'stable', 'budget', 'replaced', 'unavailable'].includes(t.stop) ||
    ![t.texts, t.empty, t.clipped, t.mediaOnly].every((n) => int(n, 300)) ||
    !Array.isArray(t.nested) ||
    t.nested.length > 20 ||
    t.nested.some((row) => !Array.isArray(row) || row.length !== 3 || row.some((n) => !int(n))) ||
    (a !== undefined &&
      (!exact(a, ['texts', 'extra', 'absent']) || Object.values(a).some((n) => !int(n, 300))))
  )
    throw Error('invalid_thread');
}

export function threadStatus(t) {
  validateThread(t);
  const n = t.pages.at(-1);
  if (
    n > 300 ||
    (t.alternate &&
      (t.alternate.extra > t.alternate.texts ||
        t.alternate.absent > t.texts ||
        t.alternate.texts - t.alternate.extra !== t.texts - t.alternate.absent)) ||
    t.pages.some((p, i) => i && p <= t.pages[i - 1]) ||
    t.folds > t.pages.length - 1 ||
    t.empty + t.texts !== n ||
    t.mediaOnly > t.empty ||
    t.clipped > t.texts ||
    t.nested.some(([expected, seen, overlap]) => seen > expected + 1 || overlap > seen || !overlap) ||
    t.nested.reduce((sum, [, seen, overlap]) => sum + seen - overlap, 0) > n - t.pages[0]
  )
    throw Error('inconsistent_thread');
  const gap = t.reported === null ? null : t.reported - n;
  const reasons = [];
  if (gap === null) reasons.push('unknown_total');
  else if (gap !== 0) reasons.push(gap < 0 ? 'counter_conflict' : 'missing_nodes');
  if (t.alternate?.extra) reasons.push('different_order_samples');
  if (t.remaining !== 0) reasons.push('unchecked_replies');
  if (t.clipped) reasons.push('clipped');
  if (t.empty) reasons.push('non_text_nodes');
  if (t.stop !== 'end') reasons.push(t.stop);
  return {
    gap,
    reasons,
    textCountMatches: gap === 0 && t.texts === n && !t.clipped && t.remaining === 0,
    completeVisibleText: n > 0 && !reasons.length,
  };
}
