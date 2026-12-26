import { createHash } from 'node:crypto';
import { validateSourceUrl } from './source-url.mjs';

const esc = v => String(v ?? '').toWellFormed().replace(/[\p{Cc}\p{Cf}]/gu,' ')
  .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replaceAll('"','&quot;').replaceAll("'",'&#39;');
const places = { CA:'加拿大', AU:'澳大利亚', US:'美国', UK:'英国', HK:'香港', DE:'德国',
  AE:'阿联酋', SA:'沙特', SG:'新加坡', LOCAL:'本校', GENERAL:'通用经验' };
const levels = { program:'同校同项目', school:'同校', similar:'科研背景相似', transfer:'可借鉴' };
const states = { match:'✓ 一致', adjacent:'≈ 相近', different:'≠ 不同', unknown:'? 未知', observed:'仅展示' };
const supportKinds = { campus:'校内资料', lab:'实验室资料', path:'学习路径' };
const nameOf = (dict,key,fallback) => esc(Object.hasOwn(dict,key) ? dict[key] : fallback);
const date = iso => esc(iso?.slice(0,10) || '未知');
const quote = text => text ? '<blockquote>“'+esc(text)+'”</blockquote>' : '';

function headline({title,url,origin}) {
  const text = esc(title);
  try {
    const u = validateSourceUrl(url);
    if (u.protocol!=='https:' || u.href!==url || /[?#\\\s]|%0[ad]|(?:secret|token|password|sessionid)[=:]/i.test(url)) return text;
    if ((origin==='social'||/(^|\.)(zhihu|xiaohongshu)\.com$/.test(u.hostname)) &&
        !/^https:\/\/(?:www\.xiaohongshu\.com\/explore\/[a-f0-9]{24}|zhuanlan\.zhihu\.com\/p\/\d+|www\.zhihu\.com\/question\/\d+\/answer\/\d+)$/.test(url)) return text;
    return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${text} ↗</a>`;
  } catch { return text; }
}

function evidence(details) {
  if (!details.length) return '<p class="meta">未找到可逐项对照的证据。</p>';
  return `<details><summary>查看 ${details.length} 项背景对照</summary><dl>${details.map(d=>
    `<dt>${esc(d.label)} <span data-state="${esc(d.state)}">${nameOf(states,d.state,states.unknown)}</span></dt>
    <dd>${esc(d.note)}${quote(d.quote)}</dd>`).join('')}</dl></details>`;
}

function card(row,i) {
  const {level,summary,details}=row.match;
  const previous = row.before===null ? '新增' : '原榜第 '+esc(row.before)+' 名';
  return `<article data-region="${esc(row.region)}" data-level="${esc(level)}">
  <div class="line"><b class="rank">${String(i+1).padStart(2,'0')}</b>${previous}
    <strong>${nameOf(levels,level,'待核实')}</strong></div>
  <h3>${headline(row)}</h3>
  <div class="meta">${nameOf(places,row.region,row.region)} · ${esc(row.source)}${row.checkedAt?' · 背景核对 '+date(row.checkedAt):''}</div>
  <p class="match">${esc(summary)}</p><p>${esc(row.reason)}</p>
  <p class="note"><b>适用范围</b>　${esc(row.caution)}</p>
  ${evidence(details)}
  <footer>${quote(row.quote)}${esc(row.coverage)} · 核读于 ${date(row.readAt)}</footer></article>`;
}

function extra(row) {
  return `<div class="extra"><div class="meta">${nameOf(places,row.region,row.region)} · ${nameOf(supportKinds,row.category,'参考资料')}</div>
  <h3>${headline(row)}</h3><p>${esc(row.reason)}</p>
  <p class="note">${esc(row.caution)}</p><footer>${quote(row.quote)}核读于 ${date(row.readAt)}</footer></div>`;
}

const select = (id,label,values,names) => `<label>${label} <select id="${id}"><option value="">全部</option>${
  [...new Set(values)].map(v=>`<option value="${esc(v)}">${nameOf(names,v,v)}</option>`).join('')}</select></label>`;

// The script is constant. No report content is interpolated into JavaScript.
const filter = `const region=document.getElementById('region'),level=document.getElementById('level');
function update() {
  let n=0;
  for (const card of document.querySelectorAll('article')) {
    card.hidden=(region.value!=='' && card.dataset.region!==region.value)
      ||(level.value!=='' && card.dataset.level!==level.value);
    if(!card.hidden)n++;
  }
  document.getElementById('count').textContent=n?'显示 '+n+' 篇':'该组合暂无结果，请更换筛选条件';
}
region.onchange=level.onchange=update;
update();`;
const hash = createHash('sha256').update(filter).digest('base64');
const css = `
*{box-sizing:border-box}body{margin:0;background:#f5f5ef;color:#153734;font:16px/1.7 system-ui,"Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
main{max-width:1100px;margin:auto;padding:clamp(12px,3vw,32px)}h1,h2,h3{line-height:1.4;margin:10px 0}h1{font-size:clamp(25px,5vw,36px)}
h2{font-size:21px;margin-top:26px}h3{font-size:19px}p{margin:8px 0}a{color:#086257;text-underline-offset:4px}
header,article,.extra{padding:clamp(16px,2.7vw,26px);border-radius:14px}header{color:white;background:#113d40}
header small{color:#c6e6db;letter-spacing:.06em}header p{color:#d7e7e3;font-size:15px}
.metrics,.line,nav,label,dt{display:flex;align-items:center;flex-wrap:wrap;gap:6px 12px}
.metrics{margin-top:18px;padding-top:14px;border-top:1px solid #557879;gap:10px 22px;font-size:14px}
.metrics b{font-size:22px;color:#b3ecce;font-variant-numeric:tabular-nums}
aside{margin-top:18px;padding:10px 14px;background:#fff6e6;border-left:3px solid #b8732e;color:#744519;font-size:15px}
ul{padding-left:20px;margin:2px 0}nav{margin:12px 0 16px}select{font:inherit;background:white;color:#214443;max-width:63vw;border:1px solid #76928c;padding:9px;border-radius:7px}
output,.line strong,dt span{margin-left:auto}nav,.line,.meta,footer,dt span{font-size:14px;color:#4b6260}
.grid{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(min(100%,430px),1fr));align-items:start}
article,.extra{background:white;border:1px solid #d2dfd9;break-inside:avoid}article[hidden]{display:none}
.rank{font:700 21px/1.5 monospace;color:#14655d}.line strong,.match,[data-state=match]{color:#095648;background:#eaf6ee}
.line strong,dt span{padding:2px 9px;border-radius:6px}.match{padding:9px 12px;border-radius:8px}
[data-level=transfer] .line strong,[data-level=transfer] .match,dt span{color:#455c62;background:#edf1f2}
.note{color:#785122;font-size:15px}summary{cursor:pointer;font-weight:600;color:#075e58;padding:10px 0}
dl,dd{margin:0}dt{font-weight:600}dd{margin:3px 0 12px;color:#314c4b;font-size:15px}
[data-state=adjacent]{color:#2e517b;background:#eef5ff}[data-state=different]{color:#85400f;background:#fff2e6}
footer{border-top:1px solid #e0e9e5;margin-top:8px;padding-top:12px}blockquote{margin:6px 0;padding-left:10px;border-left:2px solid #8aaea2}
.extra{background:#fbfaf5}.end{margin:22px 0}a:focus-visible,summary:focus-visible,select:focus-visible{outline:3px solid #b85b16}
@media print{nav{display:none}.grid{display:block}article,.extra{margin:12px 0}header,header p,header small,.metrics b{background:white;color:black}}`;

export function peersHTML({asOf,profileLabel,stats,gaps,items,support=[]}) {
  const title='博士申请 · 同背景阅读单';
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${hash}'; base-uri 'none'; form-action 'none'">
<title>${title}</title><style>${css}</style></head><body><main>
<header><small>INFORMATION DISCOVERY　/　${esc(asOf)}</small><h1>${title}</h1>
<div>${esc(profileLabel)}</div>
<p>原榜 ${esc(stats.baseline)} 篇　补搜 ${esc(stats.searches)} 次　新增入选 ${esc(stats.added)} 篇</p>
<div class="metrics">${[['本轮入选',stats.selected],['同校',stats.exactSchool],['同项目',stats.exactProgram],['科研背景相似',stats.similar]]
    .map(([label,n])=>`<span><b>${esc(n)}</b>　${label}</span>`).join('')}</div></header>
${gaps.length ? '<aside><b>证据缺口</b><ul>'+gaps.map(s=>'<li>'+esc(s)+'</li>').join('')+'</ul></aside>':''}
<h2>申请经验</h2>
<p class="meta">优先比较同一申请人的硕士路径、研究方向和申请前进度。相近方向仅供方法参考。授课型与研究型学位分开判断。</p>
${items.length ? `<nav aria-label="筛选申请经验">${select('region','地区',items.map(a=>a.region),places)}
${select('level','匹配程度',items.map(a=>a.match.level),levels)}
<output id="count" aria-live="polite"></output></nav>
<section class="grid">${items.map(card).join('\n')}</section><script>${filter}</script>`:'<p>暂无可推荐的申请经验。</p>'}
${support.length ? `<h2>辅助资料</h2><p class="meta">以下资料供选题和了解项目使用，不计入申请经验排名。</p>
<section class="grid">${support.map(extra).join('\n')}</section>`:''}
<p class="meta end">未知表示证据不足。匹配程度只反映已核读的经历，不代表个人录取概率。申请条件与资助以当季官方说明为准。</p>
</main></body></html>`;
}
