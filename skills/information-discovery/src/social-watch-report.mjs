// Self-contained, offline reader. Unknown link formats degrade to text.
const profile = /^https:\/\/(?:www\.xiaohongshu\.com\/user\/profile\/[0-9a-f]{24}|www\.zhihu\.com\/people\/[\w-]+)$/;
const work = /^https:\/\/(?:www\.xiaohongshu\.com\/explore\/[0-9a-f]{24}|zhuanlan\.zhihu\.com\/p\/\d+|www\.zhihu\.com\/question\/\d+\/answer\/\d+)$/;
const esc = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const valid = (url, pattern) => typeof url === 'string' && pattern.test(url);
const text = value => esc(String(value ?? '').replace(/\b[0-9a-f]{24}\b/gi, '…'));
function link(url, label, pattern) {
  if (!valid(url, pattern)) return text(label);
  return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${text(label)}<span aria-hidden="true"> ↗</span></a>`;
}
function site(url) {
  if (!valid(url, profile)) return '来源待核';
  return url.startsWith('https://www.zhihu.com/') ? '知乎' : '小红书';
}
function beijing(iso) {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '时间未知';
  return new Date(ms + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
}
function dateLabel(w) {
  const stamp = text(w.date || '日期未知');
  const day = w.time.day ? text(w.time.day) : '日期待核';
  switch (w.time.kind) {
    case 'inferred': return `${stamp} · 推定 ${day}，原文未标年份`;
    case 'relative': return `${stamp} · 按查看时间估算 ${day}`;
    case 'published': return stamp;
    case 'edited': return `${stamp} · 仅有编辑时间`;
    default: return `${stamp} · 发布时间待核`;
  }
}
function article(w, i) {
  let label = '首次发现', style = '';
  if (w.novelty === 'known') label = '此前已见';
  if (w.novelty === 'new' && w.time.after === true && w.time.window === 'recent'
      && ['published', 'relative'].includes(w.time.kind)) {
    label = '上次检查后发布';
    style = ' new';
  }
  const citation = w.page ? '图文第 ' + text(w.page) + ' 页' : '正文';
  return `<article>
    <span class="num">${String(i + 1).padStart(2, '0')}</span>
    <div class="entry">
      <div class="line"><span class="tag${style}">${label}</span>${text(w.focus)}</div>
      <h3>${link(w.url, w.title, work)}</h3>
      <div class="by">${site(w.author)} · ${link(w.author, w.name, profile)}　${dateLabel(w)}</div>
      <p>${text(w.reason)}</p>
      ${w.quote ? `<blockquote><small>${citation}</small> “${text(w.quote)}”</blockquote>` : ''}
      ${w.caution ? `<p class="note">${text(w.caution)}</p>` : ''}
    </div>
  </article>`;
}
function authorRow(a) {
  const status = new Map([['ok','已查看'],['partial','部分可见'],['blocked','访问受限'],['unavailable','未能读取']]);
  return `<li>
    <div><small>${site(a.url)}</small> ${link(a.url, a.name, profile)}</div>
    <div class="counts">列出 ${text(a.listed)} · 选读 ${text(a.read)} · 首次发现 ${text(a.unseen)}</div>
    <b class="${a.status === 'ok' ? '' : 'warning'}">${status.get(a.status) ?? '待核'}</b>
    ${a.reason ? `<small class="why">${text(a.reason)}</small>` : ''}
  </li>`;
}
const styles = `
:root{--ink:#163831;--muted:#49635f;--paper:#fbf9f2;--edge:#cad6ca;--clay:#964120}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.72 system-ui,"Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
main{width:min(92%,940px);margin:32px auto 60px}
nav,.line,.overline{display:flex;gap:12px;flex-wrap:wrap;align-items:center}
nav,.overline{justify-content:space-between}
nav{border-top:5px solid var(--ink);padding:16px 0;font-weight:650;font-size:14px}
nav span{letter-spacing:.15em}nav a{margin-left:14px}
a{color:#0d6154;text-decoration-thickness:1px;text-underline-offset:4px}
a:hover,.warning{color:var(--clay)}
a:focus-visible{outline:3px solid #bc6927;outline-offset:4px}
header{background:var(--ink);color:#fffef5;padding:clamp(20px,4vw,42px);border-radius:16px}
header .overline{color:#d1e9dd;letter-spacing:.05em;font-size:14px}
h1,h2,h3,p,dl,dd,blockquote,ul{margin:0}
h1{font-size:clamp(24px,3.7vw,38px);margin:10px 0 18px;line-height:1.32;letter-spacing:.012em}
h2{font-size:24px;line-height:1.4}h2 span{color:var(--clay);font-weight:500;padding-left:10px;font-size:18px}
h3{font-size:clamp(19px,2.8vw,23px);line-height:1.45;margin:10px 0}
h3 a{color:var(--ink);text-decoration:none}h3 a span{font-size:.75em;color:var(--clay)}h3 a:hover{text-decoration:underline}
dl{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;border-top:1px solid #5b7970;padding-top:16px}
dt{font-size:14px;color:#cee2d8}dd,.num{font:34px/1.3 Georgia,serif;font-variant-numeric:lining-nums}
dl div:last-child dd{color:#f5cb8b}
p,blockquote{margin-top:12px}section{margin-top:36px;scroll-margin-top:16px}
small,.by,.note,.counts,footer,.hint{font-size:14px;color:var(--muted)}
.hint{margin:8px 0 16px}
article{display:grid;grid-template-columns:64px 1fr;gap:12px;border-top:1px solid var(--edge);padding:24px 0;break-inside:avoid}
.num{color:#55746c;font-style:italic}.entry{min-width:0}
.line{font-size:14px;font-weight:600;color:#5d4638}
.tag{border-radius:4px;padding:2px 10px;background:#e1ece4;color:var(--ink)}
.new{background:#f6e4cc;color:#823005}
blockquote{background:#f0eee5;font-size:15px;border-left:3px solid #b26b44;padding:10px 16px}
blockquote small{margin-right:8px;color:var(--clay)}
ul{list-style:none;padding:0}
li{display:grid;grid-template-columns:minmax(0,1fr) minmax(220px,35%) 86px;align-items:center;gap:4px 12px;padding:12px 0;border-top:1px solid var(--edge);break-inside:avoid}
li small{margin-right:8px}li b{font-size:14px;text-align:right}.why{grid-column:1/-1}
footer{margin-top:24px;border-top:2px solid var(--ink);padding-top:12px}
@media(max-width:660px){
  main{margin:12px auto 32px}dl{grid-template-columns:1fr 1fr}dd{font-size:29px}
  article{grid-template-columns:1fr;gap:10px}.num{font-size:23px}
  li{grid-template-columns:minmax(0,1fr) auto}li b{grid-area:1/2}.counts{grid-column:1/-1}
  nav a{margin:0 14px 0 0}
}
@media print{
  main{width:100%;margin:0}nav{display:none}header{background:white;border:1px solid var(--ink)}
  header,header .overline,dt,dl div:last-child dd{color:var(--ink)}
  h2,.hint{break-after:avoid}
}`;

export function watchHTML(r) {
  const {stats:s, recommendations:top, supplements:extra, authors} = r;
  const metrics = [['主页列出',s.listed],['本轮选读',s.read],['首次发现',s.unseen],['确认新发布',s.newPublished]];
  const title = text(r.terms.join(' · '));
  const window = '近 ' + text(r.days) + ' 天';
  return `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>作者追踪 · ${title}</title><style>${styles}</style>
</head><body><main>
<nav aria-label="阅读导航"><span>INFORMATION DISCOVERY</span><div><a href="#picks">近期精选</a>${extra.length ? '<a href="#more">补充选读</a>' : ''}<a href="#coverage">作者覆盖</a></div></nav>
<header>
  <div class="overline"><strong>作者追踪 · ${authors.length} 位</strong><span>${beijing(r.observedAt)} 北京时间</span></div>
  <h1>${title}</h1>
  <dl>${metrics.map(([label,count]) => `<div><dt>${label}</dt><dd>${text(count)}</dd></div>`).join('')}</dl>
</header>
<p>${s.newPublished > 0 ? '本轮有 ' + text(s.newPublished) + ' 篇作品可确认在上次检查后发布。' : '本轮未能确认有作品在上次检查后发布。'}</p>
<p class="hint">对照时间为 ${beijing(r.baselineAt)}（北京时间）。首次发现统计主页列表中本机尚未记录的作品，包含未读作品和可能的旧文。本轮选读中有 ${text(s.seenBefore)} 篇此前已读。</p>
<section id="picks"><h2>${window}精选<span>${top.length} 篇</span></h2>
<p class="hint">按阅读价值排序。仅标月日的作品按最近一次出现的月日推定年份，无法据此确认是上次检查后发布。</p>
${top.length ? top.map(article).join('') : '<p>本轮没有符合近期精选条件的作品。</p>'}
</section>
${extra.length ? `<section id="more"><h2>补充选读<span>${extra.length} 篇</span></h2>
<p class="hint">以下作品的发布时间未能确认，单独列出供参考。编辑日期不计为发布日期。</p>
${extra.map(article).join('')}</section>` : ''}
<section id="coverage"><h2>作者覆盖<span>${authors.length} 位</span></h2>
<p class="hint">统计仅覆盖本轮可见的主页列表与实际打开的内容。访问受限或未读到作品时，无法判断作者是否更新。</p>
<ul>${authors.map(authorRow).join('')}</ul></section>
<footer>点击标题打开原文。若直链受限，可点击作者名在主页按标题查找。本次仅在本机对比记录，未关注作者或创建订阅。</footer>
</main></body></html>`;
}
