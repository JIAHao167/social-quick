const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const link=(href,label)=>`<a target="_blank" rel="noopener noreferrer" href="${esc(href)}">${esc(label)} ↗</a>`;
const formal=a=>a.tier==='worth_following';
function card(a,i){
 const span=a.span;
 const duration=Math.max(span.exactDays||0,span.minimumDays||0);
 const type={firsthand:'亲历自述',guide:'经验指南',assisted:'提及外部协助'}[a.kind];
 return `<article class="${formal(a)?'priority':''}">
 <div class="num">${String(i+1).padStart(2,'0')}</div>
 <section><div class="meta">${a.platform==='zhihu'?'知乎':'小红书'}　·　${esc(a.keyword)}　·　${type}</div>
 <h2>${link(a.url,a.name)}</h2><h3>${esc(a.focus)}</h3>
 <div class="meta"><b>${formal(a)?'优先关注':'先读代表作'}</b>　${a.works.length} 篇合格　·　${duration?'发布跨度至少 '+duration+' 天':'发布跨度待核'}</div>
 <p>${esc(a.reason)}</p><aside>${esc(a.caution)}</aside>
 <ol>${a.works.map(w=>`<li>${link(w.url,w.title)}<small>${esc(w.date??'日期未知')} · ${w.page?'图 '+w.page:'正文'}　“${esc(w.quote)}”</small></li>`).join('')}</ol>
 </section></article>`;
}
export function authorHTML(r){
 const count=r.recommendations.filter(formal).length;
 return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">
 <title>作者清单 · ${esc(r.terms.join(' / '))}</title>
 <style>
 *{box-sizing:border-box}body{margin:0;background:#f7f5ef;color:#192e2b;font:16px/1.7 system-ui,"Microsoft YaHei",sans-serif}
 main{max-width:1090px;margin:auto;padding:44px 5%}header{border-top:5px solid #10443d;padding:18px 0 10px}h1{font-size:clamp(26px,4vw,41px);line-height:1.25;margin:15px 0}
 h2,h3,p{margin:8px 0}h2{font-size:23px}h3{font-size:17px;font-weight:600}a{color:#095e53;text-underline-offset:4px;text-decoration-thickness:1px}a:hover{color:#993e12}
 article{display:grid;grid-template-columns:58px 1fr;gap:15px;border-top:1px solid #abc1b8;padding:26px 0;break-inside:avoid}
 .num{font:italic 38px Georgia;color:#587775}.priority .num,.priority b{color:#a14720}aside{padding:8px 15px;background:#ede9df;font-size:14px;border-left:3px solid #b98657}
 ol{padding-left:22px;margin-bottom:0}li{margin-top:10px}.meta,small,footer{display:block;color:#516966;font-size:14px}b{color:#15584f}
 details{margin:16px 0}summary{cursor:pointer}footer{border-top:2px solid #144a40;padding-top:16px}
 @media(max-width:570px){main{padding-top:20px}article{grid-template-columns:1fr;gap:0}.num{font-size:25px}h2{font-size:21px}li{overflow-wrap:anywhere}}
 </style><main><header><div class="meta">INFORMATION DISCOVERY　 /　作者发现　 /　${esc(r.observedAt.slice(0,10))} UTC</div>
 <h1>${esc(r.terms.join(' · '))}</h1>
 <p>${r.cards} 张搜索卡片　→　${r.profiles} 个主页　→　${r.read} 篇作品　→　${r.recommendations.length} 位作者</p>
 <p>建议优先关注 ${count} 位，其余 ${r.recommendations.length-count} 位先读代表作。点击作者名打开主页。若小红书直链受限，可在主页按标题查找。</p>
 <details><summary>查看排序依据与阅读范围</summary>
 本轮只评可见正文和注明页码的图页。名单要求至少两篇相关作品，每篇质量与实用性均达到 2/3。三篇以上且可证发布时间跨度至少 90 天的作者优先。月日只估算跨年与同年两种情况中较短的间隔，编辑时间不计。层内按平均质量与实用性（50 分）、合格作品数（每篇 10 分，上限 40）和来源类型（亲历 10、指南 5、提及协助 0）排序。未审阅的作品不参与评价，关注门槛为本项目暂定标准。</details></header>
 ${r.recommendations.map(card).join('')}
 <footer>当前 GPT 对抽样作品作出判断，未核实作者真实身份或录取结果。只按所读内容推荐，不代表持续活跃、全站排名或服务背书。未执行关注或订阅。</footer></main></html>`;
}
