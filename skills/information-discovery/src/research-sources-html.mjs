import { createHash } from 'node:crypto';
import { validateSourceUrl } from './source-url.mjs';

const esc = value => String(value ?? '').toWellFormed().replace(/[\p{Cc}\p{Cf}]/gu, ' ')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const places = {
  US:'美国', CA:'加拿大', AU:'澳大利亚', UK:'英国', DE:'德国', AE:'阿联酋',
  SA:'沙特', HK:'香港', SG:'新加坡', LOCAL:'本校', GENERAL:'通用经验',
};
const stage = { master:'硕后申博', bachelor:'本科直博', other:'其他路径', unknown:'阶段未明' };
const kind = { firsthand:'亲历', guide:'指南', interview:'访谈', lab:'课题组信息' };
const scope = { mixed:'跨平台', public:'公开网页', social:'站内检索' };
const match = ['', '可借鉴', '相近方向', '方向直接相关'];
const place = key => places[key] ?? key;

function headline({ url, title, origin }) {
  const text = esc(title);
  try {
    const href = validateSourceUrl(url);
    if (href.protocol !== 'https:' || /[?#\\\s]/u.test(url)) return text;
    if (origin === 'social' && !/^https:\/\/(?:www\.xiaohongshu\.com\/explore\/[a-f0-9]{24}|zhuanlan\.zhihu\.com\/p\/\d+|www\.zhihu\.com\/question\/\d+\/answer\/\d+)$/.test(url)) return text;
    return `<a href="${esc(href.href)}" target="_blank" rel="noopener noreferrer">${text} ↗</a>`;
  } catch { return text; }
}

function card(a, i) {
  const badges = [kind[a.kind], stage[a.stage], match[a.field],
    ({application:'申请经历与方法', research:'科研准备', context:'辅助讨论'})[a.use], a.year ? a.year + ' 年' : '年份待核'];
  return `<article data-region="${esc(a.region)}" data-source="${esc(a.source)}">
    <div class="line"><b>${String(i + 1).padStart(2, '0')}</b><strong>${esc(place(a.region))}</strong>
      <span>${a.origin === 'social' ? '站内' : '公开网页'} · ${esc(a.source)}</span></div>
    <h2>${headline(a)}</h2><small>${badges.filter(Boolean).map(esc).join(' · ')}</small>
    <p>${esc(a.reason)}</p><p class="limit"><b>适用范围</b>　${esc(a.caution)}</p>
    <footer>${a.quote ? '<blockquote>“' + esc(a.quote) + '”</blockquote>' : ''}
      <small>${esc(a.coverage)}　·　核读于 ${esc(a.readAt?.slice(0, 10))}</small></footer>
  </article>`;
}

const select = (key, label, values, format = v => v) =>
  `<label>${label} <select id="${key}"><option value="">全部</option>${
    [...new Set(values)].map(v => `<option value="${esc(v)}">${esc(format(v))}</option>`).join('')
  }</select></label>`;

// A fixed offline script, independent of all report data. Filtering keeps original ranks.
const filter = `const region=document.getElementById('region'),source=document.getElementById('source');
function update(){
  let count=0;
  for(const card of document.querySelectorAll('article')){
    card.hidden=(region.value!=='' && card.dataset.region!==region.value)
      ||(source.value!=='' && card.dataset.source!==source.value);
    if(!card.hidden) count++;
  }
  document.getElementById('count').textContent=count?'显示 '+count+' 篇':'该组合无结果，可切换筛选条件';
}
region.onchange=source.onchange=update;
update();`;
const hash = createHash('sha256').update(filter).digest('base64');

const css = `
*{box-sizing:border-box}body{margin:0;background:#f3f5f1;color:#183a39;font:16px/1.7 system-ui,"Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
main{width:min(94%,1060px);margin:24px auto 52px}header,article{border-radius:16px;padding:clamp(16px,3vw,28px)}
header{background:#103f43;color:#fff}header small{color:#ceebde;letter-spacing:.06em}
h1,h2{line-height:1.45;margin:8px 0}h1{font-size:clamp(24px,4vw,34px)}h2{font-size:20px}
p{margin:12px 0}header p{margin-bottom:0}small,.line,nav,aside{font-size:14px;color:#4a6665}
aside{border-left:3px solid #a8652c;margin:18px 0;padding-left:12px}ul{margin:0;padding-left:20px}
.line,nav,label{display:flex;gap:8px 12px;flex-wrap:wrap;align-items:center}nav{padding:18px 0}
select{max-width:min(62vw,240px);font:inherit;color:#184944;padding:9px;background:white;border:1px solid #87a39c;border-radius:8px}
output,.line span{margin-left:auto}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,410px),1fr));gap:16px}
article{display:flex;flex-direction:column;background:white;border:1px solid #d2e0dd;break-inside:avoid}
[hidden]{display:none}.line b{font:700 17px/1.4 monospace;color:#086458}.line strong{background:#eaf5f2;padding:2px 9px;border-radius:6px;color:#195752}
a{color:#075f55;text-underline-offset:4px}.limit{margin-top:0;font-size:15px}.limit b{color:#8c471b}
footer{margin-top:auto;border-top:1px solid #d8e7e1;padding-top:12px}blockquote{margin:0 0 6px;color:#355b52}
@media print{nav{display:none}section{display:block}article{margin:12px 0}header,header small{background:white;color:black}}`;

export function sourcesHTML({ asOf, profile, scope: mode, stats, gaps, items }) {
  const title = (profile.ra ? '博士申请与科研实习' : '博士申请') + ' · ' + esc(scope[mode]) + '阅读单';
  const filters = select('region', '地区', items.map(a => a.region), place) +
    select('source', '来源', items.map(a => a.source));
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${hash}'; base-uri 'none'; form-action 'none'">
<title>${title}</title><style>${css}</style></head><body><main>
<header><small>INFORMATION DISCOVERY　/　${esc(asOf)}</small>
<h1>${title}</h1>
<div>${esc(stage[profile.stage])}　·　${profile.fields.map(esc).join(' / ')}　·　${profile.regions.map(place).map(esc).join('、')}</div>
<p>站内候选 ${esc(stats.social)} 篇　网页核读 ${esc(stats.public)} 条　去重 ${esc(stats.duplicates)} 条　入选 ${esc(stats.selected)} 篇</p></header>
${gaps.length ? '<aside><b>仍需补充</b><ul>' + gaps.map(g => '<li>' + esc(g) + '</li>').join('') + '</ul></aside>' : ''}
${items.length ? `<nav aria-label="筛选阅读单">${filters}<output id="count" aria-live="polite"></output></nav>
<section>${items.map(card).join('\n')}</section><script>${filter}</script>` : '<p>暂无可推荐的材料。</p>'}
<small>原文与受访者的个人经验仅供参考。申请条件、资助及空缺请按当季官方信息核实。</small>
</main></body></html>`;
}
