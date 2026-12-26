// Offline HTML rendering of a validated review. No JS, embedded remote media
// or executable README commands. The plain JSON carries all source fingerprints.
const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const link=(url,label)=>'<a href="'+esc(url)+'" rel="noreferrer">'+esc(label)+'</a>';
const amounts={hardware:'需要实物验证',offline:'可先离线核算',simulation:'可先做仿真',unknown:'所需资源待核实'};
export function reviewHTML(report){
  const c=report.counts;
  const cards=report.picks.map((p,i)=>{
    const {code,innovation,reproduction:r}=p;
    const proof=[p.method,p.result,code.evidence].filter(Boolean).map(e=>
      '<li>'+link(e.url,e.location)+' <q>'+esc(e.quote)+'</q></li>').join('');
    return '<article><header><b>'+String(i+1).padStart(2,'0')+'　'+esc(p.task)+'</b><time>首发 '+esc(p.submitted)+' · v'+p.version+'</time></header>'+
      '<h2>'+link(p.url,p.title)+'</h2><p>'+esc(p.fit)+'</p>'+
      (p.personalization?.reasons.length?'<p>本期偏好　'+esc(p.personalization.reasons.join(' · '))+'</p>':'')+
      '<h3>贡献与对照</h3><p>'+esc(innovation.contribution)+' '+
      esc(innovation.comparison??'对照结果未知')+'</p><p>'+link(p.result.url,'正文 · '+p.result.location)+'　'+esc(innovation.level)+'</p>'+
      '<h3>'+esc(amounts[r.minimum])+'</h3><p>'+esc(r.firstStep)+'</p><p class="caution">'+esc(r.limitation)+'</p><p>'+
      (code.linked?link(code.url,'GitHub')+'　<code>'+esc(code.entry)+'</code>　'+esc(code.scope):esc(code.reason??'未核查仓库'))+
      (code.project?'　'+link(code.project,'项目页'):'')+'</p><details><summary>核对证据与阅读范围</summary><p>方法与实验章节 · '+esc(p.observedAt)+'</p><ul>'+proof+'</ul></details></article>';
  }).join('');
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\';style-src \'unsafe-inline\';base-uri \'none\'">'+
    '<title>'+esc(report.title)+'</title><style>body{max-width:850px;margin:auto;padding:4vw;color:#193332;background:#f5f6f2;font:16px/1.65 system-ui;overflow-wrap:anywhere}article{background:white;border:1px solid #d5dfd6;padding:3vw;margin:25px 0;border-radius:14px}header{display:flex;justify-content:space-between;flex-wrap:wrap;color:#42645a}h1,h2{line-height:1.27}h3{font-size:1em;margin-bottom:0}h3+p{margin-top:.4em}a,summary{color:#00625e;text-underline-offset:.18em;cursor:pointer}h2 a{text-decoration:none}a:hover{text-decoration:underline}details,code{font-size:.9em}details{border-top:1px solid #ddd;padding-top:12px}.caution{border-left:3px solid #bf8644;padding-left:12px;color:#794514}</style>'+
    '<main><b>INFORMATION DISCOVERY　/　研究简报</b><h1>'+esc(report.title)+'</h1><p>'+c.unique+' 篇去重候选　·　'+c.eligible+' 篇通过初筛　·　'+c.selected+' 篇入选　·　'+c.linked+' 个对应仓库</p>'+
    '<p>'+esc(report.scope)+' 首发按北京时间计算。数字为作者报告。</p>'+
    (report.deliveryRun?'<p>期次 '+esc(report.deliveryRun)+' · 反馈请在原对话回复序号及喜欢、少推荐、隐藏或撤销。只影响这个订阅。</p>':'')+
    (report.issues??[]).map(s=>'<p>'+esc(s)+'</p>').join('')+cards+'</main></html>';
}
