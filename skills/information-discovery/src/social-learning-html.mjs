// A saved sheet is read-only. Only the local feedback server supplies a nonce.
const esc = value => String(value ?? '').toWellFormed()
  .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;').replaceAll("'", '&#39;');

const actions = { save: '收藏', approve: '认可', skip: '跳过', clear: '撤销' };
const note = /^https:\/\/www\.xiaohongshu\.com\/explore\/[a-f0-9]{24}$/;
const zhihu = /^https:\/\/(?:zhuanlan\.zhihu\.com\/p\/[1-9]\d{0,20}|www\.zhihu\.com\/question\/[1-9]\d{0,19}\/answer\/[1-9]\d{0,19})$/;
const sensitive = /(?:https?:|www\.|(?:xsec|access|refresh|auth|session)[_ .-]?(?:token|secret)|cookie|bearer|@|\d{11,}|[\p{Cc}\p{Cf}])/iu;

const safeTitle = title => typeof title === 'string' && title.trim() && title.length <= 500 &&
  !sensitive.test(title.normalize('NFKC'));
function source(item) {
  const { url, title } = item;
  if (!safeTitle(title)) return '<h3>标题未显示，请核对来源</h3>';
  const link = (href, label) =>
    `<a rel="noreferrer noopener" target="_blank" href="${esc(href)}">${esc(label)}</a>`;
  if (typeof url !== 'string' || !(note.test(url) || zhihu.test(url)))
    return `<h3>${esc(title)}</h3>`;
  const fallback = note.test(url) && title.length <= 240
    ? link('https://www.xiaohongshu.com/search_result?keyword=' + encodeURIComponent(title.toWellFormed()),
      '直链失效时按原题搜小红书') : '';
  return `<h3>${link(url, title)}</h3>${fallback && '<small>' + fallback + '</small>'}`;
}

function controls(item, nonce, revision) {
  if (!nonce) return '';
  if (typeof item.key !== 'string' || !/^[a-f0-9]{64}$/.test(item.key)) throw Error('invalid_feedback_key');
  const buttons = Object.entries(actions).map(([action, label]) => {
    const state = action === 'clear' ? (item.mark ? '' : ' disabled')
      : ` aria-pressed="${action === item.mark}"`;
    return `<button type="submit" name="action" value="${action}"${state}>${label}</button>`;
  });
  return `<form method="post" action="/" aria-label="原编号 ${item.before} 的反馈">
    <input type="hidden" name="nonce" value="${esc(nonce)}">
    <input type="hidden" name="revision" value="${revision}">
    <input type="hidden" name="key" value="${item.key}">
    ${buttons.join('')}
  </form>`;
}

function card(item, nonce, revision, enabled) {
  const { before, after, mark, quote, comment, page, reasons } = item;
  const rank = after == null ? '候选' : `第 ${after} 位`;
  const shift = after == null ? '' : before - after;
  const change = !shift ? '' : `<span>${shift > 0 ? '上升' : '下降'} ${Math.abs(shift)} 位</span>`;
  const status = mark && mark !== 'clear' && Object.hasOwn(actions, mark)
    ? `<strong>已${actions[mark]}</strong>` : '';
  const conditions = [
    item.fit === 'uncertain' && '适用条件待核',
    item.availability === 'unknown' && '招募情况未知',
    item.availability === 'recruiting' && '原帖招募，当前名额待核',
    item.discussion?.kind === 'correction' && '评论提出纠正，需核对原文',
  ].filter(Boolean);
  const caseYear = Number.isInteger(item.year) && item.year >= 1990 && item.year <= 2099
    ? `<small>案例年份 ${item.year} 年 · 仅供参考，当季政策请以官网为准。</small>` : '';
  const evidence = quote || comment ? `<details>
    <summary>查看引用依据</summary>
    ${quote ? `<p>${page ? '图 ' + esc(page) : '正文'}　“${esc(quote)}”</p>` : ''}
    ${comment ? `<p>评论　“${esc(comment)}”</p>` : ''}
  </details>` : '';
  const why = enabled && reasons?.length ? reasons.map(esc).join(' · ') :
    !enabled ? '暂停期间沿用原顺序' : mark === 'skip' ? '已跳过这篇，可撤销' :
    shift ? '其他条目重新排序，本文顺位随之变化' : '沿用原始排序依据';
  return `<article id="post-${before}">
    <div class="meta"><b>${rank}</b> 原编号 ${before} ${change}${status}</div>
    ${caseYear}
    ${conditions.length ? '<p class="note">' + conditions.join(' · ') + '</p>' : ''}
    ${source(item)}
    ${item.reason ? '<p>' + esc(item.reason) + '</p>' : ''}
    ${item.caution ? '<p class="note">提示　' + esc(item.caution) + '</p>' : ''}
    ${item.discussion?.note ? '<p class="note">评论说明　' + esc(item.discussion.note) + '</p>' : ''}
    <p class="why"><b>排序说明</b>　${why}</p>
    ${evidence}
    ${controls(item, nonce, revision)}
  </article>`;
}

const css = `
*{box-sizing:border-box}
body{margin:0;background:#f1f4f1;color:#17383b;font:16px/1.65 system-ui,"Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
main{width:min(94%,840px);margin:24px auto 60px}
h1,h2,h3,p{margin:8px 0}h1,h2,h3{line-height:1.45}h1{font-size:clamp(24px,4vw,34px)}
h2{font-size:20px;margin-top:24px}h3{font-size:19px}
header,article,.order{padding:clamp(14px,3vw,26px);border-radius:16px}
header{background:#123f44;color:white}header small{color:#c8e8df}
article,.order{margin:14px auto;border:1px solid #d3dfde;background:white}
a{color:#07655a;text-underline-offset:4px}
.meta,form,.stats{display:flex;align-items:center;flex-wrap:wrap;gap:8px 14px}
.stats span{border:1px solid #80ada9;padding:2px 12px;border-radius:16px}
.stats{margin-top:14px}.meta,.stats,small,details,.note{font-size:14px}
.meta{color:#455e69}.meta b{font-size:17px;color:#0a625b}
.meta strong{margin-left:auto;color:#82501c}.note{color:#864719}
.why{border-left:3px solid #79b8a7;padding:8px 12px;background:#eff8f4;font-size:15px}
summary{cursor:pointer;font-weight:600;color:#164f51;padding:4px 0}
ol{padding-left:0;margin-bottom:0;list-style:none}
li a{display:grid;grid-template-columns:4em minmax(0,1fr) 5em;gap:8px;padding:9px 0;border-top:1px solid #dde5e2;text-decoration:none}
li a:hover span{text-decoration:underline}li b:last-child{text-align:right}
form{padding-top:12px;margin-top:12px;border-top:1px solid #dce6e1;gap:8px}
button{font:inherit;cursor:pointer;color:#0b5b54;border:1px solid #95b5ae;padding:7px 15px;border-radius:10px;background:white;min-height:44px}
button[aria-pressed=true]{color:white;background:#08655a;border-color:#08655a}
button:not(:disabled):hover{box-shadow:0 0 0 2px #6dbba6}
button[value=clear]{margin-left:auto;border-color:transparent;color:#6a5546}button:disabled{cursor:default;opacity:.45}
:focus-visible{outline:3px solid #c57124;outline-offset:3px}
@media(max-width:480px){form{gap:4px}button{padding:6px 0;flex:1;font-size:15px}}
@media print{form{display:none}article{break-inside:avoid}body{background:white}}
`;

/** Render a single snapshot. Only a checked key and revision can identify a vote. */
export function feedbackHTML(view, nonce = null) {
  const { enabled, revision, ref, items, counts } = view;
  if (!Number.isSafeInteger(revision) || revision < 0 || typeof enabled !== 'boolean' ||
    !items.every(({ before, after }) => Number.isSafeInteger(before) && before > 0 &&
      (after === null || (Number.isSafeInteger(after) && after > 0)))) throw Error('invalid_feedback_view');
  const live = enabled && typeof nonce === 'string' && nonce.length ? nonce : null;
  const recent = view.freshness === 'recent' && Number.isInteger(view.asOfYear) &&
    view.asOfYear >= 1990 && view.asOfYear <= 2099
    ? `<p>近期优先${enabled ? '' : '（已暂停）'} · ${view.asOfYear - 2} 年及以前按较早案例处理。案例年份与发布日期可能不同，当季政策请查官网。</p>`
    : '';
  const original = [...items].sort((a, b) => a.before - b.before);
  const main = original.filter(a => a.after !== null).sort((a, b) => a.after - b.after);
  const rest = original.filter(a => a.after === null);
  const order = original.map(a => `<li><a href="#post-${a.before}"><b>原 ${a.before}</b>
    <span>${safeTitle(a.title) ? esc(a.title) : '标题未显示'}</span><b>${a.after !== null ? '现 ' + a.after :
      a.mark === 'skip' ? '已跳过' : '候选'}</b></a></li>`).join('');
  const instruction = !enabled ? '偏好学习已暂停。已保存的标记仍在，可在聊天中要求恢复。' :
    live ? '点击卡片上的按钮即可反馈。排序会更新，原编号保持不变。撤销会清除该篇的标记。' :
    `这是只读快照。请在聊天里引用批次 ${esc(ref)} 和原编号，说明收藏、认可、跳过或撤销。`;
  const render = rows => rows.map(a => card(a, live, revision, enabled)).join('');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="referrer" content="${live ? 'same-origin' : 'no-referrer'}">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action '${live ? 'self' : 'none'}'">
  <title>我的阅读单 · Information Discovery</title><style>${css}</style></head><body><main>
  <header><small>INFORMATION DISCOVERY　/　批次 ${esc(ref)}　·　版本 ${revision}</small>
    <h1>我的阅读单</h1><p>${instruction}</p>
    ${recent}
    <p>反馈仅用于本机同主题排序，不会操作站内账号。收藏比认可权重高，跳过可将该篇移出推荐。</p>
    <div class="stats">本主题标记 <span>收藏 ${esc(counts.save)}</span><span>认可 ${esc(counts.approve)}</span><span>跳过 ${esc(counts.skip)}</span></div>
  </header>
  ${order ? '<details class="order"><summary>对照原始顺序与当前排名</summary><ol>' + order + '</ol></details>' : ''}
  <h2>优先阅读 · ${main.length} 篇</h2>
  ${render(main) || '<p>本批暂无可推荐内容。</p>'}
  ${view.leadsToVerify?.length ? '<p>待核实的课题组见附录原编号 ' +
    view.leadsToVerify.map(esc).join('、') + '。请确认是否仍招募及参与条件。</p>' : ''}
  ${rest.length ? '<h2>其他候选与已跳过内容 · ' + rest.length + ' 篇</h2>' + render(rest) : ''}
  </main></body></html>`;
}
