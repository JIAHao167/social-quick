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
export const titleKey = (s) => s.normalize('NFKC').toLowerCase()
  .replace(/(?<![a-z])c\+\+/g, 'cplusplus').replace(/(?<![a-z])c#/g, 'csharp')
  .replace(/[^\p{L}\p{N}]/gu, '');
function similar(a, b, threshold) {
  if (a === b) return !!a;
  const length = Math.min(a.length, b.length);
  if (length < 10 || Math.max(a.length, b.length) > length * 1.35) return false;
  if (String(a.match(/\d+/g)) !== String(b.match(/\d+/g))) return false;
  if (a.includes(b) || b.includes(a)) return true;
  const pairs = (s) => new Set(Array.from({ length: s.length - 1 }, (_, i) => s.slice(i, i + 2)));
  const x = pairs(a), y = pairs(b);
  const shared = [...x].filter((part) => y.has(part)).length;
  return 2 * shared >= threshold * (x.size + y.size);
}
export const similarTitles = (a, b) => similar(titleKey(a), titleKey(b), 0.82);

function repeatsEvidence(a, b, entries) {
  if (!similarTitles(a.title, b.title)) return false;
  const [left, right] = [a, b].map((p) => entries[p.index][2][4]);
  // Protect contrary experiences even if the two headlines are identical.
  const negative = /不|没|无|未|否|无法|\b(?:not|no|never|cannot)\b/i;
  if (negative.test(left) !== negative.test(right)) return false;
  const x = titleKey(left), y = titleKey(right);
  if (Math.min(x.length, y.length) < 10) return titleKey(a.title) === titleKey(b.title);
  return similar(x, y, 0.9);
}

function commentEffect(reply) {
  if (!reply) return 0;
  const [, type, text] = reply;
  // Preserve corrections even when terse. A quoted question or reaction
  // alone should not promote an item, regardless of the number of replies.
  if (type === 'correction') return -4;
  if (
    /^(?:请问|求问|蹲|同问|求分享)|[?？]\s*$/.test(text.trim()) ||
    /^(?:太棒了|谢谢|感谢|收藏|分享|支持|学习|博主|作者|干货|点赞|了)+$/.test(titleKey(text))
  ) return 0;
  return type === 'addition' ? 2 : 1;
}

export function reviewedTop(plan, picks, reads, input, limit = 10) {
  const entries = validateReview(input, reads);
  const options = [];
  entries.forEach((entry, i) => {
    if (!entry) return;
    const [kind, depth, reason, page, quote, reply] = entry[2];
    if (!['firsthand', 'guide'].includes(kind) || depth < 1) return;
    const pick = picks[i],
      keyword = plan[pick.route].keyword;
    // Raw engagement and keyword counts do not decide reviewed rankings.
    const personal = kind === 'firsthand';
    // Older receipts have no rankingVersion. Leave their ranking and shape
    // unchanged so the independent offline checker can still replay them.
    const current = pick.rankingVersion === 2;
    const facets = pick.intent ? aspects(pick.intent, quote, current ? 6 : 5) : [];
    const comment = current
      ? commentEffect(reply)
      : reply ? { addition: 2, caveat: 1, correction: -4 }[reply[1]] : 0;
    const duration = current && facets.includes('使用周期') && /长期|长测|耐用|用后|使用周期/.test(keyword);
    const value =
      (pick.intent
        ? evidenceValue(pick.intent, depth, personal, quote, current ? 6 : 5)
        : depth * 8 + 6 * personal) + comment;
    options.push({
      ...pick,
      ...(pick.intent ? { facets } : {}),
      ...(current ? { ranking: { depth, comment, duration, promotionSignal: !!reads[i].tags?.includes(11) } } : {}),
      keyword,
      index: i,
      personal,
      depth,
      reason,
      page,
      value,
      discussion: comment ? { kind: reply[1], note: reply[3] } : null,
    });
  });
  const result = [],
    seen = new Set();
  while (options.length && result.length < limit) {
    const covered = (o) => result.filter((x) => x.keyword === o.keyword).length;
    const leastCovered = Math.min(...options.map(covered));
    const score = (o) => {
      const newFacets = o.facets?.filter((f) => !result.some((x) => x.facets?.includes(f))) || [];
      const routeCount = result.filter((x) => x.route === o.route).length;
      if (!o.ranking) return o.value + newFacets.length - 2 * covered(o) - routeCount;
      const similarTitle = result.some((x) => similarTitles(x.title, o.title));
      // Balance active questions even after every route has several results.
      const repetition = Math.min(8, 2 * (covered(o) - leastCovered) + Math.min(2, routeCount));
      const durationBonus = o.ranking.duration && newFacets.includes('使用周期');
      Object.assign(o.ranking, { newFacets, similarTitle, repetition });
      return o.value + Math.min(2, newFacets.length) + Number(durationBonus) - repetition -
        2 * Number(similarTitle) - 2 * Number(o.ranking.promotionSignal);
    };
    const scores = new Map(options.map((o) => [o, score(o)]));
    options.sort((a, b) =>
      (a.ranking && b.ranking ? Number(b.depth > 1) - Number(a.depth > 1) : 0) ||
      scores.get(b) - scores.get(a) || b.prior - a.prior || a.index - b.index,
    );
    const a = options.shift(),
      key = a.ranking ? titleKey(a.title) : a.title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const duplicate = a.ranking
      ? result.some((b) => a.url === b.url || repeatsEvidence(a, b, entries))
      : seen.has(key);
    if (key && !duplicate) {
      if (a.ranking) a.ranking.adjustedScore = scores.get(a);
      result.push(a);
      seen.add(key);
    }
  }
  return result;
}
