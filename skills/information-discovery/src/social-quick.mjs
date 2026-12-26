import { intentFor, topicPrior, hint, aspects, displayIntent } from './social-intent.mjs';
import {
  selectionBoost,
  contextMatch,
  needsImages,
  reviewedTop,
  similarTitles,
  titleKey,
  validateReview,
} from './social-quality.mjs';
import { planFor, threadStatus, validCard, validateFacts } from './validation.mjs';
export function topics(topic) {
  const input = topic.trim();
  const m = /^(美国|德国)\s*(?:和|与|、|，|,|\/)\s*(美国|德国)\s*(.+)$/.exec(input);
  const keys = m && m[1] !== m[2] ? [m[1] + m[3], m[2] + m[3]] : [input];
  return planFor(keys);
}
// Residence (e.g. 留德) or applying in Europe does not establish the destination.
function countryTitle(keyword, title) {
  if (keyword.includes('德国')) return /德国|德博|🇩🇪/.test(title);
  if (keyword.includes('美国')) return /美国|北美|美博|美phd|🇺🇸/i.test(title);
  return true;
}
const base = { article: 'https://zhuanlan.zhihu.com/p/', note: 'https://www.xiaohongshu.com/explore/' };
const phd = /博士|ph\.?d|申博|申美博|美博|德博|读博/i;
const geo = (k) =>
  k.includes('美国')
    ? /美国|北美|美博|美phd|美研|美本|🇺🇸/i
    : k.includes('德国')
      ? /德国|留德|赴德|德博|🇩🇪/
      : null;
function matches(key, s) {
  const words = key.toLowerCase().match(/[a-z0-9]+|[\u4e00-\u9fa5]+/g) ?? [];
  const grams = new Set(
    words.flatMap((w) =>
      /^[a-z0-9]+$/.test(w) || w.length < 2
        ? [w]
        : Array.from({ length: w.length - 1 }, (_, i) => w.slice(i, i + 2)),
    ),
  );
  return [...grams].filter((g) => s.toLowerCase().includes(g)).length;
}
export function choose(plan, rows, limit = 16) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 16) throw Error('invalid_limit');
  if (!Array.isArray(rows) || rows.length !== plan.length) throw Error('wrong_routes');
  const seen = new Set(),
    selected = new Set(),
    picks = [],
    lists = [],
    pools = [];
  rows.forEach((row, i) => {
    const { platform, keyword } = plan[i],
      x = platform === 'xiaohongshu',
      group = [],
      pool = [];
    if (!Array.isArray(row) || row.length > 30) throw Error('wrong_cards');
    const cards = row;
    for (const [j, candidate] of cards.entries()) {
      if (!validCard(candidate)) continue;
      const [kind, id, title] = candidate;
      if (
        x ? kind !== 'note' || !/^[a-f0-9]{24}$/.test(id) : kind === 'note' || !/^[1-9]\d{0,20}$/.test(id)
      )
        continue;
      const key = kind + ':' + id;
      if (group.includes(key)) continue;
      group.push(key);
      seen.add(key);
      const intent = intentFor(keyword),
        doc = !intent && phd.test(keyword),
        g = geo(keyword),
        country = g?.test(title);
      if (
        kind === 'answer' ||
        /诚心请教|求助|求定位|求推荐|招生帖|拒签|招聘广告|招生简章|避雷中介/.test(title)
      )
        continue;
      if (
        doc &&
        ((!phd.test(title) && !country) || /暑研|申请硕士|本科申请|申请本科|劝你不要/.test(title))
      )
        continue;
      if (g && !country && /德国|美国|北美|英国|澳洲|香港|🇺🇸|🇩🇪/.test(title)) continue;
      const overlap = matches(keyword, title);
      const prior = intent
        ? topicPrior(keyword, title, intent)
        : selectionBoost(keyword, title) +
          Math.min(4, overlap) +
          3 * !!country +
          2 * (doc && phd.test(title)) +
          4 * /经历|经验分享|复盘|记录|总结|我的|亲历|全过程|DIY/i.test(title) +
          2 * /面试|时间线|timeline|[二三]次|2[56]fall/i.test(title) -
          3 * /中介|指南|必知|必看|攻略|建议|如何|怎么|稳妥|机构/.test(title);
      if ((!intent && !doc && !overlap) || prior < 1) continue;
      pool.push({
        rankingVersion: 2,
        ...(intent ? { intent } : {}),
        route: i,
        position: j + 1,
        kind,
        id,
        title,
        url: base[kind] + id,
        prior,
      });
    }
    pools.push(pool.sort((a, b) => b.prior - a.prior || a.position - b.position));
    lists.push(group);
  });
  // Defer probable reposts until distinct candidates have had a chance on
  // each route. Keep them readable if there is capacity to compare evidence.
  const unseen = (v) => !selected.has(v.url) && !picks.some((p) => similarTitles(p.title, v.title));
  for (let k = 0; k < limit; k++) {
    const pool = pools[k % plan.length],
      a = pool.find(unseen);
    if (a) {
      picks.push(a);
      selected.add(a.url);
    }
  }
  const candidates = pools.flat().sort((a, b) => b.prior - a.prior);
  for (const includeSimilar of [false, true]) {
    for (const a of candidates) {
      if (picks.length >= limit) break;
      if (!selected.has(a.url) && (includeSimilar || unseen(a))) {
        selected.add(a.url);
        picks.push(a);
      }
    }
  }
  return { picks, lists, count: seen.size };
}
export function acceptRead(pick, data, began) {
  if (
    data?.skip &&
    Object.keys(data).length === 1 &&
    ['unavailable', 'blocked', 'mismatch'].includes(data.skip)
  )
    return { skip: data.skip };
  validateFacts(data);
  const v = data;
  if (
    v.url !== pick.url ||
    Date.parse(v.observedAt) < Date.parse(began) ||
    Date.parse(v.observedAt) > Date.now() + 30000 ||
    v.commentSignals > v.thread.texts ||
    new Set(v.tags).size !== v.tags.length
  )
    throw Error('wrong_read');
  const status = threadStatus(v.thread);
  return { ...v, status };
}
const labels = [
  '套磁与导师联系',
  '研究计划',
  '面试过程',
  '经费或奖学金',
  '申请材料',
  '申请时间线',
  '录取或拒信',
  '科研背景',
];
export function recommend(plan, picks, reads, legacy = false, version = 5) {
  const candidates = [],
    titles = new Set();
  reads.forEach((v, i) => {
    if (v.skip || !v.bodyChars) return;
    const pick = picks[i],
      keyword = plan[pick.route].keyword,
      has = (k) => v.tags.includes(k),
      doc = !pick.intent && phd.test(keyword);
    const focus = geo(keyword),
      onTopic = !focus || focus.test(pick.title) || (keyword.includes('美国') ? has(9) : has(10));
    const norm = pick.title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const contextual = !pick.intent && !legacy && contextMatch(keyword, pick.title, v);
    if (!legacy && needsImages(v)) return;
    if (
      !norm ||
      !onTopic ||
      (doc && !countryTitle(keyword, pick.title) && !contextual) ||
      (pick.rankingVersion !== 2 && titles.has(norm)) ||
      (doc && ((!phd.test(pick.title) && !has(13)) || has(12)))
    )
      return;
    titles.add(norm);
    const themes = pick.intent
      ? aspects(pick.intent, pick.title, pick.rankingVersion === 2 ? 6 : version)
      : v.tags.filter((k) => k < 8).map((k) => labels[k]);
    const value = pick.intent
      ? pick.prior + 2 * has(8) + Math.min(3, Math.floor(v.bodyChars / 400)) - 5 * has(11)
      : (contextual ? 3 : 0) +
        pick.prior +
        Math.min(5, themes.length) * 2 +
        Math.min(4, Math.floor(Math.log2(1 + v.bodyChars / 150))) +
        4 * has(8) +
        Math.min(3, v.commentSignals) -
        4 * has(11) -
        3 * (v.bodyChars < 100);
    candidates.push({
      ...pick,
      ...(contextual ? { contextual: true } : {}),
      keyword,
      themes,
      promotion: has(11),
      personal: has(8),
      value,
      index: i,
    });
  });
  const result = [],
    uses = new Map();
  while (candidates.length && result.length < 10) {
    const priority = (c) =>
      c.value - 2 * (uses.get(c.route) ?? 0) - 2 * result.filter((r) => r.keyword === c.keyword).length -
      (c.rankingVersion === 2 && result.some((p) => similarTitles(p.title, c.title)) ? 4 : 0);
    const scores = new Map(candidates.map((c) => [c, priority(c)]));
    candidates.sort((a, b) => scores.get(b) - scores.get(a) || a.index - b.index);
    const next = candidates.shift();
    if (next.rankingVersion === 2 && result.some((r) => titleKey(r.title) === titleKey(next.title))) continue;
    result.push(next);
    uses.set(next.route, 1 + (uses.get(next.route) ?? 0));
  }
  return result;
}
export async function quickRun(keys, { exchange, review = false, limit = 16 }) {
  const plan = keys.length === 1 ? topics(keys[0]) : planFor(keys);
  const began = new Date().toISOString();
  const { picks, count, lists } = await exchange('search', plan, (input) => choose(plan, input, limit));
  const reads = [];
  for (const pick of picks) reads.push(await exchange('read', pick, (v) => acceptRead(pick, v, began)));
  const baseline = recommend(plan, picks, reads);
  const decisions =
    review && reads.some((r) => !r.skip)
      ? await exchange(
          'review',
          reads.map((r, i) =>
            r.skip
              ? null
              : {
                  url: r.url,
                  at: r.observedAt,
                  title: picks[i].title,
                  keyword: plan[picks[i].route].keyword,
                },
          ),
          (v) => validateReview(v, reads),
        )
      : null;
  const recommendations = decisions ? reviewedTop(plan, picks, reads, decisions) : baseline;
  return {
    plan,
    uniqueCandidates: count,
    lists,
    recommendations,
    ...(decisions ? { baseline } : {}),
    session: {
      mode: 'quick_browser',
      version: 5,
      limit,
      decisions,
      began,
      finished: new Date().toISOString(),
      picks,
      reads,
    },
  };
}
const esc = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
export function readingPrompt(a) {
  if (a.reason) return a.reason;
  if (a.intent) return hint(a.intent);
  if (!phd.test(a.keyword))
    return a.personal ? '含个人经历线索，请核对适用场景。' : '建议先核对正文日期和适用条件。';
  const t = a.title;
  if (/三次|多次|二战/.test(t)) return '对比每轮申请，哪些准备发生了变化？';
  if (/面试/.test(t)) return '面试如何展示项目贡献，如何向导师提问？';
  if (/英语|语言/.test(t)) return '申请者怎样应对语言障碍，哪些条件还要向院系确认？';
  if (/极限|10月/.test(t)) return '准备时间不足时，哪些环节先做，哪些可以并行？';
  if (/时间线|timeline/i.test(t)) return '从截止日倒推考试、推荐信和提交日期。';
  if (/全奖/.test(t)) return '经费覆盖哪些开支，持续多久，有哪些附加条件？';
  if (/全过程/.test(t)) return '按时间区分初次联系、面试和正式录取，留意备选方案。';
  if (/DIY/i.test(t)) return '自行联系导师前做了哪些准备？图中细节请点开核对。';
  if (a.themes.includes('研究计划')) return '研究计划如何随导师反馈调整，材料准备有哪些先后顺序？';
  if (a.themes.includes('面试过程') && a.themes.includes('申请材料') && a.keyword.includes('德国'))
    return '面试前如何用简历和研究经历说明自己与课题组的匹配度？';
  if (a.themes.includes('面试过程') && a.themes.includes('申请时间线') && /攻略/.test(t))
    return '从联系导师到准备面试，各阶段需要什么材料？';
  if (a.themes.includes('科研背景')) return '对照自身科研背景，哪些经历与目标项目直接相关？';
  return '先核对个人背景、适用条件和原文日期。';
}
function rankingNotes(item) {
  const r = item.ranking;
  if (!r) return '';
  const details = [
    ['', '初步线索', '单项细节', '含多步做法'][r.depth],
    r.newFacets.length && '新增角度 ' + r.newFacets.join('、'),
    r.duration && '引文含使用时长线索',
    r.similarTitle && '标题相近，建议交叉核对',
    r.comment > 0 && '有评论依据',
    r.comment < 0 && '有纠错，已降低排序权重',
    r.promotionSignal && '含潜在推广信号，请独立核实',
  ];
  return '<p><small>排序依据　' + esc(details.filter(Boolean).join(' · ')) + '</small></p>';
}
export function quickHTML(run) {
  const {
    session: { reads, picks },
    plan,
    recommendations: top,
  } = run;
  const title = [...new Set(plan.map((p) => p.keyword))].map(esc).join(' · ');
  const rows = reads.filter((v) => !v.skip);
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>${title} · 值得读</title><style>
 body{margin:auto;padding:30px 5%;max-width:860px;background:#f4f4ef;color:#183732;font:16px/1.65 system-ui,"Microsoft YaHei",sans-serif}
 header{border-top:5px solid #086454;padding:20px 0}h1{font-size:clamp(22px,4vw,32px);line-height:1.4}
 ol{list-style:none;padding:0}li{background:white;border:1px solid #dbe0da;padding:18px 20px;border-radius:12px;margin:12px 0;display:grid;grid-template-columns:46px auto}b{font:26px Georgia;color:#086454}
 small,footer{font-size:14px;color:#526665}a{display:block;color:#183732;font-size:19px;font-weight:bold;text-underline-offset:5px}
 p{margin:8px 0}strong{color:#92471b}summary{cursor:pointer}details{border-top:1px solid #dbe0da;padding-top:10px}
 </style><header><small>信息发现　/　双站速读　·　${esc(run.session.finished.slice(0, 10))}</small>
 <h1>${title}</h1>去重 ${run.uniqueCandidates} 条，尝试选读 ${picks.length} 篇，取得正文文字 ${rows.filter((r) => r.bodyChars).length} 篇，推荐 ${top.length} 篇。
 <p>${run.session.decisions ? 'GPT 根据原文、选读图页及可见评论复核。按经验、具体做法和讨论价值排序，未逐字核实全部图文。' : '网页文字快速筛选，未核读图片。正文过短、主要依靠图片的内容留待复核。'}${run.replayed ? '本清单使用同一批实测数据按修订后的规则重新排序。' : ''}</p></header>
 <ol>${top
   .map((a, i) => {
     const v = reads[a.index],
       t = v.thread,
       g = v.status.gap;
     const evidence = run.session.decisions?.[a.index]?.[2];
     return (
       '<li><b>' +
       String(i + 1).padStart(2, '0') +
       '</b><div><small>' +
       (a.intent ? esc(displayIntent(a.intent)) + ' · ' : '') +
       esc(a.keyword) +
       '　·　' +
       (a.kind === 'note' ? '小红书' : '知乎') +
       '</small><a rel="noreferrer noopener" target="_blank" href="' +
       esc(a.url) +
       '">' +
       esc(a.title) +
       '</a><p>' +
       esc(readingPrompt(a)) +
       '</p>' +
       (a.reason
         ? '<small>' +
           (a.personal ? '亲历' : '指南') +
           ' · ' +
           (a.page ? '引用图 ' + a.page + ' / ' + v.figures : '引用正文') +
           '</small>'
         : '') +
       (evidence
         ? '<details><summary>核对依据</summary><small>' +
           (a.page ? '图 ' + a.page : '正文') +
           ' · ' +
           esc(evidence[4]) +
           (evidence[5]
             ? '<br>本次可见文字评论第 ' + evidence[5][0] + ' 条 · ' + esc(evidence[5][2])
             : '') +
           '</small></details>'
         : '') +
       (a.ranking
         ? rankingNotes(a)
         : a.facets?.length ? '<p><small>' + esc(a.facets.join(' · ')) + '</small></p>' : '') +
       (a.contextual ? '<small>正文有目的地线索，待确认。</small>' : '') +
       (a.discussion
         ? '<p><strong>' +
           { correction: '评论纠错', caveat: '评论提醒', addition: '评论补充' }[a.discussion.kind] +
           '</strong>　' +
           esc(a.discussion.note) +
           '</p>'
         : '') +
       '<br>' +
       (a.promotion ? '<strong>含推广信号，请交叉核实。</strong>' : '') +
       '<small>评论和回复 ' +
       t.pages.at(-1) +
       ' / ' +
       (t.reported ?? '未知') +
       '，其中文字 ' +
       t.texts +
       ' 条。' +
       (g > 0 ? '仍差 ' + g + ' 条。' : g < 0 ? '展开后超过标注。' : g === null ? '总量未知。' : '') +
       (t.remaining ? '尚有未展开回复。' : '') +
       (t.alternate ? '已核对最新排序。' : '') +
       '</small></div></li>'
     );
   })
   .join(
     '',
   )}</ol><footer>个人经验仅作线索，项目要求请另行核实。评论数字仅限页面可见范围。小红书直达受限时可按标题站内查找。</footer></html>`;
}
