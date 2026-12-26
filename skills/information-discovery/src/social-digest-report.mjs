// Static output only. Retain the selection order and the time precision supplied
// by the engine. Rendering never fetches the linked document or sends a message.
const esc = v => String(v ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const pad = n => String(n).padStart(2,'0');
const labels = new Map([['feed','动态'],['articles','文章'],['authors','作者动态'],['opportunities','申请机会']]);
const modes = new Map([['preview','预览'],['scheduled','定时运行'],['manual','手动运行'],['discovery','单次检索']]);
const states = new Map([['ok','已完成'],['partial','部分完成'],['failed','运行失败']]);

function makeTime(timezone) {
  let clock;
  try {
    clock = new Intl.DateTimeFormat('sv-SE', {timeZone:timezone || 'UTC',year:'numeric',month:'2-digit',day:'2-digit',
      hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  } catch { return makeTime('UTC'); }
  const render = (stamp, fallback) => {
    if(typeof stamp !== 'string' || !/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d))?$/.test(stamp)
      || !Number.isFinite(Date.parse(stamp)) || new Date(stamp.slice(0,10)).toISOString().slice(0,10)!==stamp.slice(0,10)) return fallback;
    return `<time datetime="${esc(stamp)}">${stamp.length===10 ? stamp : esc(clock.format(new Date(stamp)))}</time>`;
  };
  return {zone:esc(clock.resolvedOptions().timeZone),render};
}

function publicLink(raw) {
  if(typeof raw!=='string' || !/^https:\/\//i.test(raw) || /[\s\u0000-\u001f\u007f<>"\\]/.test(raw)) return null;
  let url;
  try { url = new URL(raw); } catch { return null; }
  if(url.username || url.password || url.port || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(url.hostname)
    || /\.(?:local|localhost|internal|lan)$/.test(url.hostname)) return null;
  for(const key of url.searchParams.keys()){
    if(/token|password|secret|signature|authorization|session|cookie|api[_-]?key/i.test(key))return null;
  }
  return url;
}

function evidenceCard(item,render){
  const a=item.assessment;
  if(!a || item.academic?.type!=='paper')return '';
  const {innovation:p,reproduction:r}=a;
  const checkLabel={outside_budget:'本篇未进入本轮代码核对名额',not_requested:'本次未请求额外代码核对',no_unique_repo:'检索后未锁定唯一仓库',unsupported_id:'当前编号格式不支持补查',cooldown:'检索处于冷却期',unavailable:'代码来源不可用',readme:'已读仓库 README'}[a.checkStatus];
  const repo=publicLink(a.repoUrl);
  const valid=repo?.hostname==='github.com' && repo.pathname==='/'+a.repo;
  const link=valid?'<a href="'+esc(repo.href)+'" target="_blank" rel="noopener noreferrer">'+esc(a.repo)+' ↗</a>':'';
  const origin=publicLink(item.academic.indexUrl);
  const series=origin?.hostname==='openalex.org'?'<a href="'+esc(origin.href)+'" target="_blank" rel="noopener noreferrer">OpenAlex 条目 ↗</a>':'';
  const sha=valid && /^[a-f0-9]{40}$/i.test(a.readmeSha??'')?'<small>README · '+esc(a.readmeSha.slice(0,9))+' · '+render(a.readmeCapturedAt,'时间未知')+'</small>':'';
  const note=x=>x?'<p class="fragment">'+esc(x)+'</p>':'';
  const observations=Object.entries(r.quotes??{}).filter(([k])=>r.signals.includes(k));
  return '<section class="evidence" aria-label="研究证据"><div class="row"><strong>创新线索 · '+esc(p.level)+'</strong>'+series+'</div>'+
    '<p>'+esc(p.reason)+'</p>'+note(p.quote)+note(p.comparisonQuote)+
    '<div class="row"><strong>代码关联 · '+(a.bound?'仓库与论文相符':link?'候选待核':'证据不足')+'</strong>'+link+'</div>'+
    '<p>'+(checkLabel?esc(checkLabel)+'。':'')+esc(a.linkReason)+'</p>'+sha+
    '<div class="row"><strong>复现准备 · '+esc(r.level)+'</strong></div>'+
    (r.signals.length?'<p>有依据的步骤　'+esc(r.signals.join('、'))+'</p>':'')+
    (r.missing.length?'<p>待核对　'+esc(r.missing.join('、'))+'</p>':'')+
    '<p>'+esc(r.reason)+'</p>'+
    ((r.flags??[]).length?'<details><summary>摘要中需核实的实验条件 · '+esc(r.flags.map(f=>f.label).join('、'))+'</summary>'+
      r.flags.map(f=>'<small>'+esc(f.label)+'</small>'+note(f.quote)+'<p>'+esc(f.action)+'</p>').join('')+'</details>':'')+
    (r.nextStep?'<p class="why"><strong>复现第一步</strong>'+esc(r.nextStep)+'</p>':'')+
    (observations.length?'<details><summary>核对 README 片段</summary>'+observations.map(([k,q])=>'<small>'+esc(k)+'</small>'+note(q)).join('')+'</details>':'')+
    '</section>';
}
function sourceOverview(report,render){
  const labels={arxiv:'arXiv',github:'GitHub',openalex:'OpenAlex'};
  if(!report.sources?.length)return '';
  const rows=report.sources.map(s=>{
    const name=labels[s.source]??'来源';
    const detail=s.mode==='verification'?'检查 '+s.count+' 篇 · 读到 '+(s.received??0)+' 份 README · 确认关联 '+s.bound+' 篇':
      (s.mode==='category'?'分类公告':s.mode==='releases'?'版本发布':s.query||'检索')+' · '+(s.error&&s.access!=='stale_cache'?'未完成':s.count+' 条');
    const mode=s.access==='cache'?'24 小时内缓存':s.access==='stale_cache'?'历史快照':s.access==='live'?'在线读取':'';
    const next=s.retryAt?' · 下次可尝试时间 '+render(s.retryAt,'待定'):'';
    return '<li><strong>'+esc(name)+'</strong>　'+esc(detail)+(mode?' · '+mode:'')+
      (s.observedAt?' · '+render(s.observedAt,'待核'):'')+(s.error?' · '+esc(s.error):'')+next+'</li>';
  });
  return '<section class="source-list"><h2>本期检索范围</h2><ul>'+rows.join('')+'</ul></section>';
}

// Project only the frozen counts from this receipt. Do not look up current
// votes when re-exporting a past digest or handing it to the host.
export function learningSummary({learning}) {
  if (!learning) return null;
  const {feedbackCount,paused,filtered,adjusted}=learning;
  if (![feedbackCount,filtered,adjusted].every(n=>Number.isSafeInteger(n) && n>=0) ||
      typeof paused!=='boolean' || (!feedbackCount && !paused)) return null;
  return {feedbackCount,paused,filtered,adjusted};
}

function learningOverview(info, count) {
  if (!info) return '';
  const detail=info.paused?'本订阅的个性化排序已暂停。':
    `本订阅有 ${info.feedbackCount} 条反馈。本期调整了 ${info.adjusted} 条候选的排序分，按反馈过滤了 ${info.filtered} 条。原始评分不变。`;
  const hint=count && !info.paused?'<p class="by">请在对话中按本期序号反馈「收藏」「认可」「跳过」或「撤销」。</p>':'';
  return '<section class="source-list"><h2>反馈与排序</h2><p>'+detail+'</p>'+hint+'</section>\n';
}

function learningDetail(item, rank) {
  const {baseRank,baseScore,personalization}=item;
  if (!item.academic || !Number.isFinite(personalization?.delta)) return '';
  const {delta,reasons}=personalization;
  const before=baseRank===null?'基础榜未入选':
    Number.isSafeInteger(baseRank) && baseRank>0?'基础榜第 '+baseRank+' 名':'';
  const parts=[before && before+' → 本期第 '+rank+' 名',
    Number.isFinite(baseScore)?'原始分 '+baseScore.toFixed(2):'',
    '排序调整 '+(delta>0?'+':'')+delta.toFixed(2)];
  const why=Array.isArray(reasons)?reasons.filter(s=>typeof s==='string').map(esc).join('。'):'';
  return '<p class="by">'+parts.filter(Boolean).join(' · ')+(why?'<br>'+why:'')+'</p>\n  ';
}

function entry(item, index, render, single, learning) {
  const num = pad(index+1);
  const title = esc(item.title || '无标题条目');
  const feed = item.kind==='feed';
  const link = publicLink(item.url);
  const a=item.academic;
  const label = a?.type==='paper'?'论文预印本':a?.type==='repository'?'项目':a?.type==='release'?'版本发布':labels.get(item.kind) || '其他';
  const detail=!a?'':(a.type==='paper' ? [a.category,a.version?'v'+a.version:'版本未知'] :
    a.type==='repository' ? [a.language,a.license,a.stars!=null?'★ '+a.stars:null] : [a.prerelease?'预发布':'正式发布'])
      .filter(Boolean).map(esc).join(' · ');
  const announcement=a?.type==='paper' && Object.hasOwn(a,'feedGeneratedAt');
  const effective=announcement?null:a?.type==='repository'?a.pushedAt:a?.type==='paper'?a.updatedAt:null;
  const change = single?'本次命中':item.change==='first'?'本订阅首见':item.change==='updated'?'记录有变':'变化待核';
  const updated = item.change==='updated'?' update':'';
  const source = [item.source, item.author].filter(Boolean).map(esc).join(' · ');
  const indexed=a?.provider==='openalex';
  const published = render(indexed?item.publishedAt?.slice(0,10):item.publishedAt, '');
  const captured = render(item.capturedAt, '');
  const deadline = item.deadline ? `<span class="due">原公告截止　${render(item.deadline,'待核实')}</span>` : '';
  const jump = `<li><a href="#pick-${num}"><b>${num}</b><span>${title}</span></a></li>`;
  const card = `<article id="pick-${num}" aria-labelledby="title-${num}">
  <div class="row">
    <span class="num">${num}</span>
    <span class="tag${updated}">${change}</span><span>${label} · ${feed?'公开订阅源':item.freshBrowser?'本轮浏览器核读':'历史记录'}</span>
    ${deadline}
  </div>
  <h2 id="title-${num}">${title}</h2>
  ${source?`<p class="by">${source}</p>`:''}
  ${detail?'<p class="by">'+detail+'</p>':''}
  <p class="why"><strong>推荐理由</strong>${esc(item.reason || '推荐依据待补充')}</p>
  ${learning && !learning.paused?learningDetail(item,index+1):''}${item.summary?`<p>${esc(item.summary)}</p>`:''}
  ${item.quote && !item.summary?.startsWith(item.quote)?`<blockquote><small>${feed?'订阅源摘录':'记录摘录'}</small>${esc(item.quote)}</blockquote>`:''}
  ${evidenceCard(item,render)}
  <div class="scope">
    <span>阅读范围　${esc(item.coverage || '未标明')}</span>
    <span>${published?(indexed?'索引出版日　':announcement?'分类公告　':a?.type==='repository'?'创建　':'发布　')+published:'发布时间未知'}</span>
    ${effective?'<span>'+(a.type==='paper'?'论文更新':'仓库推送')+'　'+render(effective,'时间未知')+'</span>':''}
    <span>${captured?'采集　'+captured:'采集时间未知'}</span>
  </div>
  <div class="row actions">
    ${link?`<a class="origin" href="${esc(link.href)}" target="_blank" rel="noopener noreferrer">查看原文 ↗　${esc(link.hostname)}</a>`:'<span>原文链接待核实</span>'}
    <a href="#top">返回顶部 ↑</a>
  </div></article>`;
  return {jump,card};
}

const styles = `
:root{--ink:#123b36;--teal:#066354;--muted:#536863;--line:#cddbd4;--warm:#88431f;--soft:#e7f3ee}
*{box-sizing:border-box}
body{margin:0;background:#f6f6ef;color:var(--ink);font:16px/1.72 system-ui,"Microsoft YaHei",sans-serif;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
main{width:min(92%,1080px);margin:24px auto 50px}
h1,h2,p,blockquote,ol,dl,dd{margin:0}
h1,h2{line-height:1.4;text-wrap:pretty}
h1,article h2{font-family:Georgia,"Songti SC","SimSun",serif}
h1{font-size:clamp(29px,4.4vw,52px);margin:.24em 0 .32em}
h2{font-size:20px}article h2{font-size:clamp(21px,2.4vw,29px);margin:10px 0 6px}
small,footer,.by,.scope,.row,aside,dt{font-size:14px;color:var(--muted)}
a{color:var(--teal);text-decoration-thickness:1px;text-underline-offset:4px}
a:hover{color:var(--warm)}
a:focus-visible{outline:3px solid #a46429;outline-offset:3px}
.row{display:flex;align-items:center;flex-wrap:wrap;gap:8px 14px}
.mast{border-top:5px solid var(--ink);border-bottom:1px solid var(--line);padding:12px 0}
.mast strong{letter-spacing:.13em;color:var(--ink);margin-right:auto}
header{padding:clamp(22px,3.5vw,42px) 0 20px}
.status,.tag{padding:2px 9px;border-radius:6px;background:var(--soft);color:var(--teal);font-weight:650}
.partial,.failed,.update,.due{color:var(--warm);background:#f9ead9}
.due{padding:1px 8px;margin-left:auto}
.stats{margin-top:22px;border-radius:14px;background:var(--ink);display:grid;grid-template-columns:repeat(6,1fr);padding:20px 0;row-gap:18px}
.stats div{padding:0 10px;text-align:center;border-left:1px solid #477069}
.stats div:first-child{border-left:none}
dt{color:#c9ded7}dd{color:#fff;font:clamp(28px,3.5vw,41px)/1.18 Georgia,serif;margin-top:3px}
.stats div:first-child dd{color:#f1d3a3}
aside{margin:0 0 20px;border:1px solid #e5caa6;border-radius:10px;padding:14px 20px;color:#78411e;background:#fff6e8}
aside ul{margin:4px 0 0;padding-left:1.3em}
.grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(205px,24%);gap:clamp(18px,3vw,32px);align-items:start}
nav{grid-column:2;grid-row:1}
nav h2{padding:10px 0;border-bottom:2px solid var(--ink)}
ol{padding:0;list-style:none}
li a{display:flex;align-items:baseline;gap:12px;border-bottom:1px solid var(--line);font-size:15px;padding:12px 0;text-decoration:none;color:var(--ink)}
li a:hover{text-decoration:underline}
li a b{font:italic 19px Georgia,serif;color:var(--teal)}
article,.empty{background:#fffef9;border:1px solid var(--line);padding:clamp(18px,3vw,32px);border-radius:14px;margin-bottom:18px;scroll-margin-top:14px}
article:first-child{border-top:4px solid var(--teal)}
article:target{outline:2px solid var(--teal)}
.num{font:italic 30px Georgia,serif;color:var(--teal)}
.why{margin:16px 0;background:var(--soft);border-left:3px solid var(--teal);padding:10px 14px}
.why strong{margin-right:.8em;color:var(--teal)}
blockquote{margin-top:14px;padding-left:14px;border-left:2px solid var(--line);color:#39574f;white-space:pre-line}
blockquote small{display:block;margin-bottom:3px}
.scope{display:flex;flex-wrap:wrap;gap:3px 18px;margin:18px 0 14px}
.actions{border-top:1px solid var(--line);padding-top:13px;justify-content:space-between}
.origin{font-weight:650}
.source-list{padding:2px 4px 16px;margin-bottom:16px;border-bottom:1px solid var(--line)}
.source-list h2{font-size:18px}.source-list ul{margin:7px 0 0;padding-left:20px;color:var(--muted);font-size:14px}
.evidence{border-top:1px solid var(--line);margin-top:18px;font-size:15px}
.evidence .row{margin-top:15px;color:var(--teal);font-size:15px}
.evidence .fragment{font:15px/1.6 Georgia,serif;padding-left:12px;border-left:2px solid var(--line);margin:8px 0}
.evidence details{margin-top:8px}.evidence summary{cursor:pointer;color:var(--teal)}
footer{border-top:1px solid var(--line);padding-top:16px;margin-top:10px}
footer p+p,.empty p{margin-top:6px}
@media(max-width:800px){
 .grid{display:flex;flex-direction:column;gap:15px}
 nav,section{width:100%}
 li a{padding:7px 0}
 .stats{grid-template-columns:repeat(3,1fr);padding:16px 0}
 .stats div:nth-child(4){border-left:none}
 .due{margin-left:0}
}
@media print{
 body,article,.stats,aside{background:white;color:black}
 main{width:100%;margin:0}.grid{display:block}
 nav,.actions a:last-child{display:none}
 dt,dd,.stats div:first-child dd{color:black}
 article,.stats,aside{break-inside:avoid}
 .origin:after{content:attr(href);display:block;font-weight:400}
}
`;

function emptyMessage(status) {
  if (status === 'failed') return '<h2>本轮未能完成检查</h2><p>暂时无法判断是否有新内容。请查看上方的运行提示。</p>';
  if (status === 'partial') return '<h2>已检查的部分暂无推荐</h2><p>未完成的来源仍可能有新内容。</p>';
  return '<h2>本轮暂无新推荐</h2><p>在本次检查范围内，没有符合条件且需要再次提示的条目。</p>';
}

export function digestHTML(report) {
  const {zone, render} = makeTime(report.timezone);
  const title = esc(report.title || '我的信息订阅');
  const status = states.has(report.status) ? report.status : 'failed';
  const issues = report.issues || [];
  const picks = report.picks || [];
  const learning = learningSummary(report);
  const entries = picks.map((item, index) => entry(item, index, render, report.mode==='discovery', learning));
  const counts = report.counts || {};
  const stats = [['本期推荐', picks.length], ['扫描', counts.scanned], ['匹配', counts.matched],
    ['重复', counts.duplicates], ['排除', counts.excluded], ['剩余', counts.remaining]];
  const single=report.mode==='discovery';
  const first = picks.filter(item => item.change === 'first').length;
  const changed = picks.filter(item => item.change === 'updated').length;
  const next = render(report.nextAt, '');
  const warning = status === 'failed' ? '运行失败，不能据此判断更新情况。'
    : status === 'partial' ? '部分来源未完成，本期仅覆盖已检查的内容。' : '运行提示';
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${title} · 订阅简报</title>
<style>${styles}</style>
</head>
<body>
<main id="top">
<div class="row mast"><strong>INFORMATION DISCOVERY　/　订阅简报</strong>${render(report.asOf, '生成时间未知')}<span>${zone}</span></div>
<header>
  <div class="row"><span class="status ${status}">${states.get(status)}</span>${modes.get(report.mode) || '运行方式未知'}</div>
  <h1>${title}</h1>
  <div class="row">${single?'<span>本次查询未建立订阅</span>':'<span>首见 '+first+' 条</span><span>记录有变 '+changed+' 条</span>'}${next ? `<span>下次计划　${next}</span>` : ''}</div>
  <dl class="stats">${stats.map(([label, n]) => `<div><dt>${label}</dt><dd>${Number.isSafeInteger(n) && n >= 0 ? n : '—'}</dd></div>`).join('')}</dl>
  ${(report.notes || []).map(note=>'<p>'+esc(note)+'</p>').join('')}
</header>
${issues.length || status !== 'ok' ? `<aside><strong>${warning}</strong>${issues.length ? `<ul>${issues.map(issue => `<li>${esc(issue)}</li>`).join('')}</ul>` : ''}</aside>` : ''}
${learningOverview(learning,picks.length)}${sourceOverview(report,render)}
${entries.length ? `<div class="grid">
  <nav aria-label="本期目录"><h2>本期目录</h2><ol>${entries.map(row => row.jump).join('')}</ol></nav>
  <section aria-label="推荐条目">${entries.map(row => row.card).join('\n')}</section>
</div>` : `<section class="empty">${emptyMessage(status)}</section>`}
<footer>
  ${report.mode === 'preview' ? '<p>本页为预览，不能据此确认订阅已启用或消息已投递。</p>' : ''}
  ${single?'<p>本次独立检索不消耗任何订阅的推送名额，不记录已推荐状态。</p>':'<p>“首见”表示本订阅首次发现这条记录，发布时间可能更早。“记录有变”可能仅涉及摘要或元数据。</p>'}
  <p>历史记录沿用此前采集的材料。公开订阅源可能只提供标题或摘要，详情与截止日期请查阅原文。</p>
</footer>
</main>
</body>
</html>`;
}
