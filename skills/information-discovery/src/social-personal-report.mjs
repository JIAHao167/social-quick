const esc = (v) =>
  String(v)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
export function stats(run) {
  const searches = run.events.filter((e) => e.type === 'search');
  const reads = run.events.filter((e) => e.type === 'read').map((e) => e.read),
    ok = reads.filter((r) => !r.skip);
  const known = ok.filter((r) => r.reported !== null);
  return {
    searches: searches.length,
    expanded: searches.filter((e) => run.menu[e.route].purpose !== 'base').length,
    candidates: new Set(searches.flatMap((e) => e.cards.map((c) => run.menu[e.route].platform + c[0])))
      .size,
    attempted: reads.length,
    opened: ok.length,
    skipped: reads.length - ok.length,
    reported: known.reduce((s, r) => s + r.reported, 0),
    nodesWithTotal: known.reduce((s, r) => s + r.nodes, 0),
    unknown: ok.length - known.length,
    texts: ok.reduce((s, r) => s + r.texts, 0),
    selected: run.recommendations.length,
    ...(run.version === 3 ? {
      initial: ok.reduce((s,r) => s + r.paging.initial, 0),
      final: ok.reduce((s,r) => s + r.nodes, 0),
      continued: ok.filter(r => r.nodes > r.paging.initial).length,
      expandedReplies: ok.reduce((s,r) => s + r.paging.expands, 0),
      priorCards: searches.reduce((s,r) => s + r.prior, 0),
      hostPicks: searches.flatMap(r => r.picks).filter(p => !p.suggested).length,
    } : {}),
  };
}
const site = (k) => (k === 'zhihu' ? '知乎' : '小红书');
const labels = {
  firsthand: '个人经历',
  guide: '方法参考',
  lab: '课题组信息',
  research: '研究准备',
  application: '申请',
  interview: '面试',
  funding: '资助',
  ra: '科研实习',
};
export function personalHTML(run) {
  const s = stats(run);
  if (run.version >= 2) return personalV2(run, s);
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>博士申请 · 个性化阅读单</title>
 <style>body{font:16px/1.75 system-ui;color:#1b3440;background:#f6f6f1;margin:3% auto;width:min(94%,900px)}header{background:#133f44;color:white;padding:24px 30px;border-radius:18px}h1,h2{margin:6px 0;line-height:1.4}h2{font-size:20px}a{color:#076558;text-underline-offset:4px}p{margin:8px 0}article,details{background:white;border:1px solid #d4dfdd;border-radius:14px;padding:20px;margin:16px 0;break-inside:avoid}small{color:#466973}b{color:#93481b}blockquote{padding:6px 14px;margin:12px 0;border-left:3px solid #74baa8;background:#f0f7f5}summary{cursor:pointer}</style>
 <header><div>INFORMATION DISCOVERY　/　${esc(run.started.slice(0, 10))}</div><h1>博士申请 · ${s.selected} 篇优先阅读</h1><div>${esc(run.args[1])}　·　${esc(run.args[2])}　·　${esc(run.args[3])}</div></header>
 <p>依据方向、学位阶段、可用细节和研究机会排序。个人经验、历史政策及实验室招募均需按当季核实。图片只引用标注页，评论可能未读全。</p>
 ${run.recommendations
   .map(
     (
       a,
       i,
     ) => `<article><small>${i + 1}　/　${site(a.platform)} · ${esc(a.region)} · ${a.year ?? '年份待核'} · ${labels[a.kind]} · ${labels[a.use]}</small>
 <h2><a href="${esc(a.url)}">${esc(a.title)}</a></h2>
 <p>${esc(a.reason)}</p><blockquote>${a.page ? '图 ' + a.page : '正文'}　“${esc(a.quote)}”</blockquote>
 ${a.reply ? '<p>评论 “' + esc(a.comment) + '”　' + esc(a.reply[3]) + '</p>' : ''}
 <b>适用范围</b>　${esc(a.caution)}<br><small>评论节点 ${a.read.nodes} / ${a.read.reported ?? '未知'}　文字 ${a.read.texts} 条　方向匹配 ${a.field}/3　细节 ${a.depth}/3</small></article>`,
   )
   .join('')}
 <details open><summary>检索与覆盖</summary><p>${s.searches} 路中补检 ${s.expanded} 路，去重 ${s.candidates} 条，尝试 ${s.attempted} 篇，打开 ${s.opened} 篇，跳过 ${s.skipped} 篇。已知总数的评论节点 ${s.nodesWithTotal}/${s.reported}，另有 ${s.unknown} 篇总数未知。</p>
 ${run.events
   .filter((e) => e.type === 'search')
   .map((e) => {
     const r = run.menu[e.route];
     return (
       '<div>' +
       site(r.platform) +
       ' · ' +
       esc(r.keyword) +
       ' · ' +
       e.cards.length +
       ' 条 · ' +
       esc(e.status) +
       '</div>'
     );
   })
   .join('')}</details></html>`;
}

const regionLabels = {
  US: '美国', CA: '加拿大', AE: '阿联酋', SA: '沙特', DE: '德国',
  UK: '英国', HK: '香港', SG: '新加坡', AU: '澳大利亚',
  LOCAL: '本校', GENERAL: '通用经验',
};
const stageLabels = {
  master: '硕后申博', bachelor: '本科直博', other: '其他路径', unknown: '阶段未明',
};
const availabilityLabels = {
  recruiting: '原帖招募，现有名额待核',
  unknown: '招募情况未知',
  historical: '历史经验',
  na: '',
};
const statusLabels = { ok: '有结果', empty: '未命中', unavailable: '页面不可用', blocked: '访问受限' };
function sourceLink(a) {
  const url = a.url.split(/[?#]/, 1)[0];
  const note = a.platform === 'xiaohongshu';
  const safe = note
    ? /^https:\/\/www\.xiaohongshu\.com\/explore\/[a-f0-9]{24}$/
    : /^https:\/\/(?:zhuanlan\.zhihu\.com\/p\/[1-9]\d{0,19}|www\.zhihu\.com\/question\/[1-9]\d{0,19}\/answer\/[1-9]\d{0,19})$/;
  const title = a.title.trim().normalize('NFKC');
  // Only the public headline can become a fallback query. Do not propagate
  // tracking parameters, profile information or tokens from the note URL.
  if (/(?:https?:|www\.|(?:xsec|access|refresh|auth|session)[_ .-]?(?:token|secret)|cookie|bearer|@|\d{11,}|[\u0000-\u001f])/i.test(title))
    return '<h2>标题包含敏感字段，未生成链接</h2>';
  const heading = safe.test(url)
    ? `<a href="${esc(url)}" rel="noreferrer">${esc(a.title)}</a>`
    : esc(a.title);
  const retry = note && title.length > 0 && title.length <= 240
    ? `<a class="retry" rel="noreferrer" href="https://www.xiaohongshu.com/search_result?keyword=${encodeURIComponent(a.title.toWellFormed())}">直链失效？按原题在小红书搜索</a>`
    : '';
  return `<h2>${heading}</h2>${retry}`;
}
const fitLabel = {direct:'直接适用', transfer:'可迁移', uncertain:'条件待核'};
const goalLabel = {experiment:'实验', paper:'论文', letter:'推荐关系', process:'申请流程', none:'间接参考'};
const stopLabel = {end:'页面已到底', total:'与页面计数一致', stalled:'未继续增长或列表有变动',
  limit:'达到读取上限', unavailable:'无可加载内容或控件不可用', unknown:'停止原因不明'};
function itemHTML(a, i, viaHost = false) {
  const source = a.platform === 'xiaohongshu' ? '小红书笔记'
    : a.url.includes('/answer/') ? '知乎回答' : '知乎专栏';
  const { read } = a;
  const scope = a.kind === 'lab' ? '' : stageLabels[a.stage];
  const badges = [regionLabels[a.region], labels[a.use], labels[a.kind], scope,
    a.year ? `${a.year} 年` : '年份待核', availabilityLabels[a.availability],
    fitLabel[a.fit], goalLabel[a.outcome], viaHost ? 'Codex 补选' : ''].filter(Boolean);
  const p = read.paging;
  const paging = p ? `初始 ${p.initial}，翻页增长 ${p.more} 次，展开回复 ${p.expands} 次，${stopLabel[p.stop]}<br>` : '';
  const quote = a.page ? `配图第 ${a.page} 页` : '正文';
  const reply = a.reply ? `<p><b>评论补充</b>　“${esc(a.reply[2])}”　${esc(a.reply[3])}</p>` : '';
  return `<article>
   <small>${i + 1}　/　${source}　 ·　 ${badges.map(esc).join(' · ')}</small>
   ${sourceLink(a)}
   <p>${esc(a.reason)}</p>
   <blockquote><b>${quote}</b>　“${esc(a.quote)}”</blockquote>
   ${reply}
   <p><strong>适用范围</strong>　${esc(a.caution)}</p>
   <footer>行动价值 ${a.action}/3　方向匹配 ${a.field}/3　细节 ${a.depth}/3<br>
   ${paging}可见评论节点 ${read.nodes} / ${read.reported ?? '总量未知'}　含文字 ${read.texts} 条${read.photos ? '　获取配图 ' + read.photos + ' 页' : ''}</footer>
   </article>`;
}
function personalV2(run, s) {
  const extra = new Set(run.events.filter(e => e.type === 'search' && run.version === 3)
    .flatMap(e => e.picks.filter(t => !t.suggested).map(t => t.url)));
  const scope = run.version === 3 ? `<p>历史清单 ${run.excluded.length} 条，命中并排除 ${s.priorCards} 张旧卡片。Codex 在规则建议外选读 ${s.hostPicks} 篇，其中 ${run.recommendations.filter(t => extra.has(t.url)).length} 篇入榜。</p>
  <p>评论节点从首屏 ${s.initial} 增至 ${s.final}，其中 ${s.continued} 篇有新增。展开 ${s.expandedReplies} 次回复。页面计数与回复口径可能不同，不能视为完整覆盖。</p>` : '';
  const focused = new Set(run.events.filter((e) => e.type === 'focus').map((e) => e.route));
  const routes = run.events.filter((e) => e.type === 'search').map((e) => {
    const r = run.menu[e.route];
    const mode = focused.has(e.route) ? '按缺口补搜' : r.purpose === 'base' ? '首轮' : '扩展';
    return `<li>${mode}　${site(r.platform)}　${esc(r.keyword)}　·　${statusLabels[e.status]} ${e.cards.length} 条</li>`;
  });
  const covered = new Set(run.recommendations.map((r) => r.region));
  const missed = run.args[2].split(',').filter((r) => !covered.has(r)).map((r) => regionLabels[r]);
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">
  <title>博士申请 · 个性化阅读单</title>
  <style>
  *{box-sizing:border-box}body{font:16px/1.75 system-ui;color:#193945;background:#eef3f4;margin:3% auto;width:min(94%,880px);overflow-wrap:anywhere}
  header,article,details{padding:clamp(16px,3vw,28px);border-radius:14px}header{background:#123f45;color:#fff}
  h1,h2{margin:7px 0;line-height:1.45}h1{font-size:26px}h2{font-size:20px}a{color:#09665e;text-underline-offset:4px}
  p{margin:10px 0}article,details{background:white;border:1px solid #cfddde;margin:16px 0;break-inside:avoid}
  small,footer,.retry{font-size:14px}small,footer{color:#425f6b}footer{border-top:1px solid #d7e5e4;padding-top:10px}
  strong{color:#8c441a}blockquote{margin:10px 0;padding:8px 14px;border-left:3px solid #56a69c;background:#eff8f6}
  summary{cursor:pointer;font-weight:bold}ol{padding-left:20px}
  </style></head><body>
  <header>INFORMATION DISCOVERY　/　${esc(run.started.slice(0, 10))} UTC
  <h1>博士申请 · ${s.selected} 篇优先阅读</h1>
  ${esc(run.args[1])}　·　${esc(run.args[2])}　·　${esc(run.args[3])}</header>
  <p>Codex 核读后按行动价值、阶段、研究方向和细节排序。招募状态来自原帖，实际空缺与条件需另行核实。评论仅覆盖已加载部分，配图只引用标注页。</p>
  ${missed.length ? '<p><strong>推荐中未覆盖</strong>　' + missed.map(esc).join('、') + '。本校与通用经验单列，不计作目的地。</p>' : ''}
  ${run.recommendations.map((a,i) => itemHTML(a,i,extra.has(a.url))).join('')}
  <details open><summary>检索与阅读范围</summary>
  <p>检索 ${s.searches} 次，其中扩展 ${s.expanded} 次，去重后 ${s.candidates} 条。尝试 ${s.attempted} 篇，打开 ${s.opened} 篇，跳过 ${s.skipped} 篇。</p>
  <p>已知总数的帖子加载 ${s.nodesWithTotal} 个评论节点，页面共标注 ${s.reported} 条。另有 ${s.unknown} 篇未显示总数。所有帖子共取得 ${s.texts} 条非空评论文本。</p>
  ${scope}<ol>${routes.join('')}</ol></details></body></html>`;
}
