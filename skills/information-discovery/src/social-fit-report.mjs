// Offline, presentational only. Keep the engine's ordering and hide hypothetical
// fit or rank movements until there is a real applicant profile.
const esc = s => String(s ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;')
  .replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const tiers = new Map([['匹配','fit'],['冲刺','reach'],['相对保底','back'],['待核实','check'],['暂不建议','pass']]);
const types = new Map([['funded_phd','全奖博士'],['paid_phd','带薪博士'],['research','独立科研岗']]);
const countries = new Map([['US','美国'],['DE','德国']]);
const pad = n => esc(String(n).padStart(2,'0'));

function source({url,label}) {
  if (typeof url !== 'string' || !/^https:\/\//.test(url) || /[\s\x00-\x1f\x7f<>"\\]/.test(url)) return '';
  let link;
  try { link = new URL(url); } catch { return ''; }
  if (link.username || link.password || link.port || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(link.hostname)) return '';
  return `<a class="source" rel="noopener noreferrer" target="_blank" href="${esc(link.href)}">
    <b>${esc(label || '官方公告')} ↗</b><small>${esc(link.hostname)}</small></a>`;
}

function item(r,i,hasProfile) {
  const tier = hasProfile && tiers.has(r.tier) ? r.tier : '待核实';
  const badge = `<b class="badge ${tiers.get(tier)}">${tier}</b>`;
  const rank = pad(hasProfile ? r.rank : r.originalRank);
  const delta = hasProfile ? r.originalRank - r.rank : null;
  const change = !Number.isInteger(delta) ? '' : delta > 0 ? '上升 '+delta : delta < 0 ? '下降 '+(-delta) : '不变';
  const where = [countries.get(r.country),types.get(r.kind)].filter(Boolean).join(' · ');
  const date = esc(r.deadline || '日期待查');
  const index = `<li><a href="#item-${i}" class="entry">
    <span class="position"><b>${rank}</b><small>${change}</small></span>
    <span class="title">${esc(r.institution)}<small>${esc(r.title)}</small></span>
    <span class="info">${where}<small>${esc(r.eligible)}</small><small>原公告截止　${date}</small></span>${badge}
  </a></li>`;
  const list = (title,values) => values?.length
    ? `<div><dt>${title}</dt><dd><ul>${values.map(v=>`<li>${esc(v)}</li>`).join('')}</ul></dd></div>` : '';
  const evidence = (hasProfile ? list('已有优势',r.strengths)+list('差距与限制',r.gaps) : '') + list('需要核实',r.unknowns);
  const facts = [['申请条件',r.requirements],['经费与期限',r.funding],['申请方式',r.apply],['特别留意',r.caution]];
  const links = (r.sources ?? []).map(source).join('');
  const card = `<article id="item-${i}" aria-labelledby="title-${i}">
    <div class="row"><span class="number">${rank}</span>${badge}<span>${where}</span>
      ${hasProfile ? `<small>原第 ${esc(r.originalRank)} 位</small>` : ''}</div>
    <h3 id="title-${i}">${esc(r.institution)} · ${esc(r.title)}</h3>
    <p class="deadline"><b>${esc(r.eligible)}　原公告截止　${date}</b>　${esc(r.deadlineNote)}</p>
    ${r.kind==='research' ? '<p class="standalone">独立聘用，须另行确认博士申请和注册条件。</p>' : ''}
    ${evidence ? `<dl class="evidence">${evidence}</dl>` : ''}
    ${r.next ? `<p class="action"><b>下一步</b>　${esc(r.next)}</p>` : ''}
    <dl class="facts">${facts.filter(([,v])=>v).map(([k,v])=>`<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
    <div class="row sources"><h4>官方来源</h4><a href="#overview">返回总览 ↑</a></div>
    <div class="row">${links || '请核对官方公告。'}</div>
  </article>`;
  return {tier,index,card};
}

const styles = `
:root{--ink:#143d38;--muted:#52675e;--line:#cbdbd1;--paper:#f6f5ed;--warm:#884024}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.7 system-ui,"Microsoft YaHei",sans-serif;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
main{width:min(93%,990px);margin:28px auto 48px}
a{color:#105c50;text-underline-offset:4px}
a:hover{color:var(--warm)}
a:focus-visible{outline:3px solid #ab5529;outline-offset:3px}
h1,h2,h3,h4,ol,ul,dl,dd,p{margin:0}
h1,h2,h3{line-height:1.4}
h1{font-size:clamp(25px,4vw,39px);margin:10px 0}
h2{font-size:23px}
h3{font-size:clamp(20px,3vw,25px);margin:10px 0}
small,.hint,footer,.sources a{font-size:14px;color:var(--muted);font-weight:400}
small{display:block}
nav,.row{display:flex;align-items:center;flex-wrap:wrap;gap:6px 14px}
nav{font-size:14px;padding:14px 0;border-top:4px solid var(--ink)}
nav strong{letter-spacing:.13em;margin-right:auto}
header{background:var(--ink);color:#fffef7;border-radius:16px;padding:clamp(20px,4vw,36px)}
header .row{font-size:14px;color:#d9eae3;justify-content:space-between}
header p{max-width:50em;color:#e4f0e9}
.stats{display:grid;grid-template-columns:repeat(5,1fr);border-top:1px solid #70978a;gap:10px;margin-top:20px;padding-top:14px}
.stats dt{font-size:14px}.stats dd,.number,.position b{font:32px/1.35 Georgia,serif;font-variant-numeric:lining-nums}
.stats dd{color:#f7d5a6}
section,article{scroll-margin-top:14px}
section{margin-top:30px}
.hint{margin:6px 0 14px}
ol{padding:0;list-style:none;border-bottom:1px solid var(--line)}
.entry{color:inherit;display:grid;grid-template-columns:72px 1fr 160px 88px;gap:14px;align-items:center;text-decoration:none;border-top:1px solid var(--line);padding:12px 10px;break-inside:avoid}
.entry:hover,.source:hover{background:#fffef9}
.title{font-weight:650}
.position b{font-size:24px}
.position small{font-size:13px}
.info{font-size:14px;text-align:right}
.entry .badge{justify-self:end}
.badge{border-radius:5px;font-size:14px;padding:3px 10px}
.fit{color:#12523a;background:#d8eedf}.reach{color:#7a3c14;background:#f9e7d2}
.back{color:#254b79;background:#dfebf5}.check{color:#594271;background:#eee6f6}.pass{color:#535854;background:#ecebe8}
article{border:1px solid var(--line);border-radius:14px;background:#fffef9;padding:clamp(16px,3vw,30px);break-inside:avoid;margin-top:16px}
article:target{border-color:#518475;box-shadow:inset 5px 0 #518475}
.number{font-style:italic;color:#507568}
.deadline,.standalone{font-size:15px;color:var(--warm)}
.standalone{font-weight:600}
article dl>div{display:grid;grid-template-columns:110px 1fr;gap:12px;border-bottom:1px solid var(--line);padding:12px 0}
article dt{font-weight:650}
ul{padding-left:1.15em}
ul li+li{margin-top:4px}
.evidence{margin-top:10px}
.evidence div:last-child{border:none}
.action{background:#e7f0e9;padding:12px 16px;border-radius:6px;margin:12px 0 4px}
.facts{font-size:15px;color:#3e574f}
.sources{margin:18px 0 10px;justify-content:space-between}
.source{padding:8px 12px;font-size:15px;line-height:1.5;text-decoration:none;border:1px solid #bdd1c2;border-radius:6px;max-width:100%}
.source small{font-size:13px}
footer{border-top:2px solid var(--ink);margin-top:26px;padding-top:14px}
@media(max-width:700px){
 main{margin:12px auto 28px}
 .stats{grid-template-columns:repeat(3,1fr)}
 .entry{grid-template-columns:44px 1fr;gap:4px 10px;padding:12px 0}
 .position{align-self:start;grid-row:1/3}
 .title{grid-column:2}
 .info{grid-column:2;text-align:left;font-size:13px}
 .info small{font-size:13px;display:inline-block;margin-left:8px}
 .entry .badge{grid-column:2;justify-self:start}
 article dl>div{grid-template-columns:1fr;gap:3px}
 .source{flex:1 1 165px}
}
@media print{
 body,header{background:white}
 main{width:100%;margin:0}
 header{padding:12px 0}
 header,header .row,header p,.stats dd{color:var(--ink)}
 nav,.sources a,footer a{display:none}
 h2,.hint{break-after:avoid}
 .source:after{display:block;content:attr(href);font-size:11px}
}`;

export function fitHTML({topic,asOf,sourceDate,hasProfile,rows,targetYear,background=[]}) {
  const items = rows.map((r,i)=>item(r,i,hasProfile));
  const counts = [...tiers.keys()].map(tier=>`<div><dt>${tier}</dt><dd>${items.filter(x=>x.tier===tier).length}</dd></div>`);
  const title = hasProfile ? '个人申请建议' : '申请条件核对';
  const summary = hasProfile&&targetYear
    ? '目标入学年份为 '+esc(targetYear)+' 年。不同年度的项目只用于规划，匹配与冲刺表示研究方向和现有经历的关联。仍需核实新一季的名额、经费和申请资格。没有足够证据时保底档留空。'
    : hasProfile
    ? '分组用于安排申请精力。相对保底只表示在本批机会中风险较低，任何一项都无法保证录取或聘用。'
    : '尚未提供个人背景，保留原有顺序。补充专业与毕业时间、成绩、研究经历、考试情况及申请偏好后，可进行个人匹配。';
  return `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${title} · ${esc(topic)}</title><style>${styles}</style></head>
<body><main id="top">
<nav aria-label="报告导航"><strong>INFORMATION DISCOVERY</strong><a href="#overview">总览</a><a href="#details">逐项分析</a></nav>
<header><div class="row"><b>${title} · ${items.length} 项</b><span>报告日期　${esc(asOf)}　原页核查　${esc(sourceDate)}</span></div>
<h1>${esc(topic)}${targetYear?' · '+esc(targetYear)+' 入学规划':''}</h1><p>${summary}</p><dl class="stats">${counts.join('')}</dl></header>
${hasProfile&&background.length?`<details style="margin:20px 0;padding:1em;background:#fffef7;border:1px solid #cbdbd1;border-radius:12px"><summary style="cursor:pointer;font-weight:bold">本次采用的简历信息与补充说明</summary><ol style="margin:1em 0 0 1em;padding-left:1em">${background.map(s=>`<li>${esc(s)}</li>`).join("")}</ol></details>`:""}
<section id="overview"><h2>${hasProfile?'申请准备顺序':'原始推荐顺序'}</h2>
<p class="hint">${hasProfile?'位次变化以原始推荐清单为基准。':''}点击项目查看申请条件和下一步。截止日按机构公告标记，请留意时区与推荐信要求。</p>
${items.length ? `<ol>${items.map(x=>x.index).join('')}</ol>` : '<p>本轮暂无可供核对的项目。</p>'}
</section>
<section id="details"><h2>逐项分析</h2>
<p class="hint">申请前请重新核对官方公告。独立科研岗仅代表聘用机会，不保证博士录取。</p>
${items.map(x=>x.card).join('')}</section>
<footer>本机报告仅供本次申请规划参考。原页核查日期之后的变化请以官方通知为准。　<a href="#top">返回顶部 ↑</a></footer>
</main></body></html>`;
}
