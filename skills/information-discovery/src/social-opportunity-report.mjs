// Offline rendering only. The caller verifies each source's provenance and ranks the opportunities.
const esc = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;')
  .replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const countries = new Map([['US','美国'],['DE','德国']]);
const types = new Map([
  ['funded_phd',['全奖博士','学费与津贴','grant']],
  ['paid_phd',['带薪博士','工资与合同','job']],
  ['research',['科研岗位','薪酬与期限','research']]
]);
const number = i => String(i + 1).padStart(2,'0');
const country = item => countries.get(item.country) || '地区待查';
const kind = item => types.get(item.kind) || ['类型待查','资助信息','other'];

function sourceLink({url,label}) {
  if (typeof url !== 'string' || !/^https:\/\//i.test(url) || /[\s\x00-\x1f\x7f<>"\\]/.test(url)) return '';
  let parsed;
  try { parsed = new URL(url); } catch { return ''; }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port ||
      !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(parsed.hostname) || parsed.hostname.endsWith('.localhost')) return '';
  return `<a class="source" href="${esc(parsed.href)}" target="_blank" rel="noopener noreferrer">
    <b>${esc(label || '查看原文')} <span aria-hidden="true">↗</span></b><small>${esc(parsed.hostname)}</small></a>`;
}

function timeInfo(item) {
  const value = item.deadline;
  const stamp = typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && Date.parse(value);
  const dated = Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0,10) === value;
  const days = dated && Number.isSafeInteger(item.daysLeft) ? item.daysLeft : null;
  const time = dated ? `<time datetime="${value}">${value}</time>` : '未列固定日期';
  const delta = days === null ? '详见说明' : days < 0 ? '已过标注日期' : days === 0 ? '核查当日' : `距核查日 ${days} 天`;
  const urgent = days !== null && days <= 14;
  return {order:dated ? stamp : Infinity, time, delta, urgent};
}

function indexRow({item,i,when}) {
  return `<li><a class="slot${when.urgent ? ' soon' : ''}" href="#item-${i}">
    <span class="when">${when.time}<small>${when.delta}</small></span>
    <span class="inst">${esc(item.institution)}<small>${esc(item.title)}</small></span>
    <span class="place">${country(item)} · ${kind(item)[0]}</span><span class="rank">#${number(i)}</span>
  </a></li>`;
}

function card({item,i,when}) {
  const [type,pay,style] = kind(item);
  const sources = (item.sources || []).map(sourceLink).join('');
  const fields = [[pay,item.funding],['申请条件',item.requirements],['申请方式',item.apply]];
  return `<article id="item-${i}" aria-labelledby="title-${i}">
    <div class="kicker"><span class="num">${number(i)}</span><span class="pill ${style}">${type}</span>
    <span>${country(item)} · ${esc(item.institution)}</span></div>
    <h3 id="title-${i}">${esc(item.title)}</h3>
    ${item.reason ? `<p class="why">${esc(item.reason)}</p>` : ''}
    <div class="deadline${when.urgent ? ' soon' : ''}"><b>截止　${when.time}</b>
      <span>${when.delta}</span>${item.deadlineNote ? `<p>${esc(item.deadlineNote)}</p>` : ''}</div>
    <dl class="facts">${fields.map(([k,v])=>`<div><dt>${k}</dt><dd>${esc(v || '请查官方公告')}</dd></div>`).join('')}</dl>
    ${item.caution ? `<p class="note"><b>留意</b>　${esc(item.caution)}</p>` : ''}
    <div class="row"><h4>官方来源</h4><a href="#dates">回到时间表 ↑</a></div>
    <div class="links">${sources || '<span>暂无可打开的官方链接，请先核实。</span>'}</div>
  </article>`;
}

function notes(id,title,rows,empty) {
  return `<section id="${id}"><h2>${title} <small>${rows.length} 项</small></h2>
  ${rows.length ? `<ul class="notes">${rows.map(row=>`<li><b>${esc(row.title)}</b><span>${esc(row.reason)}</span></li>`).join('')}</ul>` : `<p class="hint">${empty}</p>`}</section>`;
}

const styles = `
:root{--ink:#123c36;--muted:#526860;--paper:#f7f6ef;--line:#cbd8ce;--clay:#8f3c21;--wash:#e9f1e9}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.7 system-ui,"Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
main{width:min(94%,1000px);margin:28px auto 48px}
a{color:#09594e;text-underline-offset:4px;text-decoration-thickness:1px}
a:hover{color:var(--clay)}
a:focus-visible{outline:3px solid #b56330;outline-offset:4px}
h1,h2,h3,h4,p,dl,dd,ol,ul{margin:0}
ol,ul{list-style:none;padding:0}
nav,nav div,.row,.kicker,.deadline,.links{display:flex;gap:10px 16px;flex-wrap:wrap;align-items:center}
nav,.row{justify-content:space-between}
nav{padding:14px 0;border-top:4px solid var(--ink);font-size:14px;font-weight:600}
nav strong{letter-spacing:.13em}
header{background:var(--ink);color:#fffef6;border-radius:16px;padding:clamp(20px,4vw,40px)}
header .row,.stats dt{font-size:14px;color:#d8e9df}
h1{font-size:clamp(25px,4vw,39px);line-height:1.28;margin:14px 0 20px}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;padding-top:16px;border-top:1px solid #60847b}
.stats dd,.num{font:34px/1.24 Georgia,serif;font-variant-numeric:lining-nums}
.stats div:last-child dd{color:#ffcf8a}
section,article{scroll-margin-top:14px}
section{margin-top:32px}
h2{font-size:23px;line-height:1.45}
h2 small{color:var(--clay);font-weight:500;margin-left:8px}
small,.hint,.rank,footer,.row a,.links span{font-size:14px;color:var(--muted)}
.hint{margin:6px 0 16px}
ol{border-bottom:1px solid var(--line)}
.slot{display:grid;grid-template-columns:140px 1fr 150px 42px;gap:12px;align-items:center;padding:13px 8px;border-top:1px solid var(--line);text-decoration:none;color:var(--ink);break-inside:avoid}
.slot:hover{background:#fffdf8}
.when,.inst{font-weight:650}
.slot small,.source small{display:block;font-weight:400}
.inst{line-height:1.55}
.place,.rank{text-align:right;font-size:14px}
.rank,.when,.deadline{font-variant-numeric:tabular-nums}
.soon .when,.soon .when small,.deadline.soon{color:var(--clay)}
article{padding:clamp(16px,3vw,30px);background:#fffef9;border:1px solid var(--line);border-radius:14px;margin:16px 0;break-inside:avoid}
article:target{border-color:#468a7a;box-shadow:inset 5px 0 #468a7a}
.kicker{font-size:15px;font-weight:650;line-height:1.45}
.num{font-style:italic;color:#507568}
.pill{padding:3px 10px;border-radius:4px;font-size:14px}
.grant{color:#174e36;background:#dbeedf}
.job{color:#29476e;background:#e2edf5}
.research{color:#694874;background:#efe7f1}
h3{margin:10px 0;font-size:clamp(20px,2.9vw,25px);line-height:1.4}
.why{margin-bottom:16px}
.deadline{background:var(--wash);padding:12px 16px;gap:4px 16px;border-radius:6px}
.deadline.soon{background:#f9ebda}
.deadline p{width:100%;font-size:15px}
.facts div{display:grid;grid-template-columns:110px 1fr;gap:12px;border-bottom:1px solid var(--line);padding:14px 0}
.facts dt{font-weight:650}
.facts dd{white-space:pre-line}
.note{font-size:15px;color:#70472c;margin-top:14px}
article .row{margin:20px 0 10px}
.links{gap:8px}
.source{padding:8px 14px;border:1px solid #b9cebf;border-radius:6px;font-size:15px;text-decoration:none;line-height:1.5}
.source:hover{background:var(--paper)}
.source small{font-size:13px}
.notes li{display:grid;grid-template-columns:1fr 2fr;gap:16px;border-top:1px solid var(--line);padding:12px 0;break-inside:avoid}
.notes{margin-top:12px}
footer{margin-top:24px;padding-top:14px;border-top:2px solid var(--ink)}
@media(max-width:680px){
  main{width:92%;margin:12px auto 28px}
  nav div{gap:8px 12px}
  .stats{grid-template-columns:1fr 1fr}
  .stats dd,.num{font-size:29px}
  .slot{grid-template-columns:1fr auto;gap:4px 10px;padding:14px 0}
  .when small{display:inline-block;margin-left:8px}
  .rank{grid-area:1/2}.inst,.place{grid-column:1/-1;text-align:left}
  .place{color:var(--muted);font-size:13px}
  .kicker{gap:4px 12px}.kicker span:last-child{width:100%}
  .facts div,.notes li{grid-template-columns:1fr;gap:4px}
  .deadline{padding:10px}
  .links a{flex:1 1 170px}
}
@media print{
  main{width:100%;margin:0}nav,article .row a{display:none}
  body,header{background:white}header{padding:12px 0}
  header,header .row,.stats dt,.stats div:last-child dd{color:var(--ink)}
  h2,.hint{break-after:avoid}
  .source::after{display:block;content:attr(href);font-size:11px}
}`;

export function opportunityHTML(r) {
  const {topic,asOf,checked,recommendations,changes = [],excluded = []} = r;
  const rows = recommendations.map((item,i) => ({item,i,when:timeInfo(item)}));
  // Keep the upstream ranking intact, even with equal dates or undated calls.
  const calendar = [...rows].sort((a,b) => a.when.order - b.when.order || a.i - b.i);
  const counts = [...countries].map(([code,label]) => [label+'入选',rows.filter(r=>r.item.country===code).length]);
  const urgent = rows.filter(row=>row.when.urgent && row.item.daysLeft>=0).length;
  const metrics = [['本轮核查',checked], ...counts,['14 天内截止',urgent]];
  return `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>机会监测 · ${esc(topic)}</title><style>${styles}</style></head>
<body><main id="top">
<nav aria-label="报告导航"><strong>INFORMATION DISCOVERY</strong><div><a href="#dates">截止时间</a><a href="#picks">申请清单</a><a href="#changes">状态变化</a><a href="#excluded">未入选</a></div></nav>
<header>
<div class="row"><b>博士与科研机会 · ${rows.length} 项入选</b><span>核查日　${esc(asOf)}</span></div>
<h1>${esc(topic)}</h1>
<dl class="stats">${metrics.map(([label,n])=>`<div><dt>${label}</dt><dd>${esc(n)}</dd></div>`).join('')}</dl>
</header>
<section id="dates"><h2>截止时间表</h2>
<p class="hint">按标注日期从早到晚排列，点击可跳到对应项目。天数从核查日算起，具体时刻、时区及优先申请轮次请看各项说明。</p>
${rows.length ? `<ol>${calendar.map(indexRow).join('')}</ol>` : '<p>本轮没有可列入时间表的推荐项目。</p>'}
</section>
<section id="picks"><h2>申请清单 <small>${rows.length} 项</small></h2>
<p class="hint">按资助期限、准入范围、条件清晰度及准备时间排序，优先覆盖两国及独立科研岗。未提供申请人背景，个人资格待核。全奖博士请核对学费覆盖范围、津贴及续资条件。带薪博士与科研岗位请核对合同期限、工时比例和薪酬，另行确认博士注册要求。</p>
${rows.map(card).join('')}
</section>
${notes('changes','状态变化',changes,r.previous||!checked?'本轮没有可报告的变化。':'这是首轮记录，将作为后续核查的比较基准。')}
${notes('excluded','未入选',excluded,'本轮未记录排除项。')}
<div class="links">${(r.records??[]).filter(x=>!x.hold&&!recommendations.some(w=>w.id===x.id)).map(x=>sourceLink({...x.sources[0],label:'备选 · '+x.institution+' · '+x.title+' · '+x.deadline})).join('')}</div>
<footer>本页保留核查日的信息。请在提交前复核官方公告、资助条件和申请入口。入选顺序不代表个人录取概率。　<a href="#top">返回顶部 ↑</a></footer>
</main></body></html>`;
}
