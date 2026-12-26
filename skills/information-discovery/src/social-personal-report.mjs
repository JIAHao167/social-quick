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
