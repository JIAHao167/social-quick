import { aspects, evidenceValue } from './social-intent.mjs';
// Qualitative checks complement the broad candidate search. A location mention
// by itself is not evidence of where an applicant applied.
const validText = (s, max) =>
  typeof s === 'string' &&
  s.trim().length >= 3 &&
  s.length <= max &&
  !/https?:|xsec_token|cookie\s*[:=]|access_secret|bearer\s|\b1[3-9]\d{9}\b|[\w.+-]+@[\w.-]+\.\w+|[\u0000-\u001f]/i.test(
    s,
  );
const phd = /博士|ph\.?d|申博|美博|德博/i;
export function selectionBoost(keyword, title) {
  if (!phd.test(keyword)) return 0;
  const job = /岗位制|招聘制|项目制/.test(title) && phd.test(title);
  const personal =
    /亲历|上岸|复盘|面试篇|申请记录|个人经历|全过程|博士申请经验|申请经历|从.+到.+博士/i.test(title);
  const incidental = /留德记录|申请欧洲|欧洲全奖|留学感受|注册流程/.test(title);
  return 5 * job + 3 * personal - 4 * incidental;
}
export function contextMatch(keyword, title, v) {
  const us = keyword.includes('美国'),
    de = keyword.includes('德国');
  if (us === de || !phd.test(keyword)) return false;
  if (/留德|留美|欧陆|欧洲|回国|访学|暑研|硕士申请|加拿大|英国|澳洲|香港|美国|德国|🇩🇪|🇺🇸/.test(title))
    return false;
  const has = (k) => v.tags.includes(k);
  return (
    has(us ? 9 : 10) &&
    !has(us ? 10 : 9) &&
    !has(12) &&
    has(8) &&
    has(13) &&
    phd.test(title) &&
    /申请|录取|上岸|复盘|经历/.test(title) &&
    v.bodyChars >= 300 &&
    [0, 1, 2, 3, 4, 5, 6, 7].filter(has).length >= 3
  );
}
export function needsImages(v) {
  return (v.figures > 0 || v.figures === null) && v.bodyChars < 180;
}
export function validateReview(data, reads) {
  if (!Array.isArray(data) || data.length !== reads.length) throw Error('wrong_batch');
  return Array.from(data, (entry, i) => {
    const row = reads[i];
    if (entry === null) return null;
    if (
      row.skip ||
      !Array.isArray(entry) ||
      entry.length !== 3 ||
      entry[0] !== row.url ||
      entry[1] !== row.observedAt
    )
      throw Error('stale_evidence');
    const item = entry[2];
    if (!Array.isArray(item) || item.length !== 6) throw Error('wrong_review');
    const [kind, depth, reason, page, quote, reply] = item;
    if (
      !['firsthand', 'guide', 'promotion', 'off_topic', 'uncertain'].includes(kind) ||
      !Number.isInteger(depth) ||
      depth < 0 ||
      depth > 3 ||
      !validText(reason, 200) ||
      !Number.isSafeInteger(page) ||
      page < 0 ||
      page > Math.min(row.figures || 0, 6) ||
      !validText(quote, 80) ||
      (!page && quote.length > row.bodyChars)
    )
      throw Error('invalid_evidence');
    if ((kind === 'firsthand' || kind === 'guide') && needsImages(row) && page === 0)
      throw Error('image_required');
    if (reply !== null) {
      if (
        !Array.isArray(reply) ||
        reply.length !== 4 ||
        !Number.isInteger(reply[0]) ||
        reply[0] < 1 ||
        reply[0] > row.thread.texts ||
        !['correction', 'addition', 'caveat'].includes(reply[1]) ||
        !validText(reply[2], 60) ||
        !validText(reply[3], 150)
      )
        throw Error('invalid_comment');
    }
    return entry;
  });
}
export function reviewedTop(plan, picks, reads, input) {
  const entries = validateReview(input, reads);
  const options = [];
  entries.forEach((entry, i) => {
    if (!entry) return;
    const [kind, depth, reason, page, , reply] = entry[2];
    if (!['firsthand', 'guide'].includes(kind) || depth < 1) return;
    const pick = picks[i],
      keyword = plan[pick.route].keyword;
    // Raw engagement and keyword counts do not decide reviewed rankings.
    const personal = kind === 'firsthand';
    const facets = pick.intent ? aspects(pick.intent, entry[2][4]) : [];
    const value =
      (pick.intent
        ? evidenceValue(pick.intent, depth, personal, entry[2][4])
        : depth * 8 + 6 * personal) + (reply ? { addition: 2, caveat: 1, correction: -4 }[reply[1]] : 0);
    options.push({
      ...pick,
      ...(pick.intent ? { facets } : {}),
      keyword,
      index: i,
      personal,
      depth,
      reason,
      page,
      value,
      discussion: reply ? { kind: reply[1], note: reply[3] } : null,
    });
  });
  const result = [],
    seen = new Set();
  while (options.length && result.length < 10) {
    const score = (o) =>
      o.value +
      (o.facets?.filter((f) => !result.some((x) => x.facets?.includes(f))).length || 0) -
      2 * result.filter((x) => x.keyword === o.keyword).length -
      result.filter((x) => x.route === o.route).length;
    options.sort((a, b) => score(b) - score(a) || b.prior - a.prior || a.index - b.index);
    const a = options.shift(),
      key = a.title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    if (key && !seen.has(key)) {
      result.push(a);
      seen.add(key);
    }
  }
  return result;
}
