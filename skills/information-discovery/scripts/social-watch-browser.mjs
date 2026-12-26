// For the active, authorized browser tool. No hidden API, page scripts or credentials.
function watchReceipt(plan,authors,quotes){
 return {baseline:plan.baseline,observedAt:new Date().toISOString(),profiles:authors.map(a=>({
  url:a.url,status:a.status,listed:a.rows.map(r=>r.link),
  works:a.works.map(w=>{
   const {url,owner,title,date,at}=w;
   const [quote=null,page=null]=quotes[url]??[];
   if(owner!==a.url||quote!==null&&!(page===null?w.body.includes(quote):w.viewed?.includes(page)))throw Error('wrong_quote '+title);
   return {url,owner,title,date,at,chars:w.body.length,quote,page};
  })
 }))};
}

function watchPicks(a,limit=3){
 if(!Number.isInteger(limit)||limit<1||limit>8)throw Error('invalid_limit');
 const phd=/博士申请|申博|美博|德博|PhD/i.test(a.keyword);
 const tokens=a.keyword.toLowerCase().match(/[a-z0-9]+|[\u4e00-\u9fff]+/g)??[];
 const parts=tokens.flatMap(t=>t.length<=2?[t]:Array.from({length:t.length-1},(_,i)=>t.slice(i,i+2)));
 return a.rows.map((r,j)=>{
  const hits=parts.filter(s=>r.title.toLowerCase().includes(s)).length;
  const match=phd?/CSC|博士申|申博|Ph\.?D|套磁|SOP|科研经历|德签|美博|德博|外导|岗位制|学术简历|文书|CV|面试|推荐信|全奖|研究计划|研究题目|课题|选校|TV-L|申请条件/i.test(r.title):hits>0;
  if(!match||a.delivered.includes(r.link)||a.read.includes(r.link))return null;
  if(phd&&/plog|vlog|硕士申请|银行卡|旅行|实习机会|发论文.*面试|博后招聘|租房|二手转让/i.test(r.title)&&!/博士申请|申博|套磁|研究计划|推荐信/i.test(r.title))return null;
  const practical=phd&&/清单|面试|申请|timeline|时间线|套磁|外导|材料|经验|复盘|checklist|CV|研究计划|招生|TV-L/i.test(r.title);
  return {j,score:(a.seen.includes(r.link)?0:25)+(practical?10:0)+Math.min(5,hits)*2-j*0.6-(r.pin?4:0)};
 }).filter(Boolean).sort((a,b)=>b.score-a.score).slice(0,limit).map(p=>p.j).sort((a,b)=>a-b);
}

async function trackAuthors(browser,ui,home,expected){
 const live=async()=>{
  if(!/^http:\/\/127\.0\.0\.1:\d+\/$/.test(home)||await ui.url()!==home)throw Error('origin');
  const s=JSON.parse(await ui.playwright.locator('pre').innerText({timeoutMs:3000}));
  if(s.step!=='search'||s.sequence!==1||JSON.stringify(s.request.authors.map(a=>a.url))!==JSON.stringify(expected))throw Error('scope');
  return s.request;
 };
 const plan=await live();
 if(!expected.length||expected.length>10||expected.some(u=>!/^https:\/\/(?:www\.xiaohongshu\.com\/user\/profile\/[a-f0-9]{24}|www\.zhihu\.com\/people\/[\w-]+)$/.test(u)))throw Error('scope');
 const authors=plan.authors.map(a=>({...a,rows:[],works:[],status:'unavailable',x:a.url.includes('xiaohongshu.com')}));
 const visible={visible:true},blocked=new Set(),issues=[];
 const clean=u=>u.split(/[?#]/)[0];
 const wait=l=>l.first().waitFor({state:'visible',timeoutMs:6500});
 async function guard(t,platform,target){
  if(blocked.has(platform)||await t.playwright.getByText(/^(登录后查看(?:搜索结果|全文|评论|笔记|主页)|请完成验证|安全验证|操作频繁|访问异常|请验证|访问频繁)$/).filter(visible).count()){
   blocked.add(platform);throw Error('blocked');
  }
  if(target&&clean(await t.url())!==target)throw Error('navigation_mismatch');
 }
 async function list(a){
  const {url,x}=a;
  if(blocked.has(x)){a.status='blocked';return}
  const t=a.t=await browser.tabs.new(),q=t.playwright;
  await t.goto(url);
  await wait(q.locator(x?'.user-name':'a[href$="/posts"]')).catch(()=>{});
  await guard(t,x,url);
  let rows;
  if(x){
   const name=(await q.locator('.user-name').filter(visible).first().innerText({timeoutMs:3000})).trim();
   if(name!==a.name)throw Error('changed_name');
   const links=q.locator('.footer a.title').filter(visible);
   await wait(links).catch(()=>{});await guard(t,x,url);
   rows=await links.evaluateAll((es,u)=>es.filter(e=>[...e.closest('.footer').querySelectorAll('a')].some(l=>l!==e&&l.href.split(/[?#]/)[0]===u))
    .map(e=>[e.innerText.trim(),e.href.split(/[?#]/)[0],!!e.closest('section')?.innerText.includes('置顶')]).filter(([s,v])=>s&&v.startsWith(u+'/')),url);
  }else{
   const nav=await q.locator('a[href$="/posts"]').filter({hasText:/^文章\s*\d+/}).filter(visible)
    .evaluateAll(es=>[...new Set(es.map(e=>e.href.split(/[?#]/)[0]))]);
   if(nav.length!==1||nav[0]!==url+'/posts')throw Error('no_posts');
   await t.goto(nav[0]);
   const links=q.locator('a[href*="zhuanlan.zhihu.com/p/"]').filter(visible);
   await wait(links).catch(()=>{});await guard(t,x,nav[0]);
   rows=await links.evaluateAll(es=>es.map(e=>[e.innerText.trim(),e.href.split(/[?#]/)[0],false]).filter(([s])=>s));
  }
  const seen=new Set();
  for(const [title,u,pin] of rows){
   const id=u.split('/').pop();
   if(seen.has(id)||!(x?/^[a-f0-9]{24}$/.test(id):/^https:\/\/zhuanlan.zhihu.com\/p\/\d+$/.test(u)))continue;
   seen.add(id);
   const link=x?'https://www.xiaohongshu.com/explore/'+id:u;
   a.rows.push({title,url:u,link,pin});
   if(a.rows.length>=60)break;
  }
  a.status=a.rows.length?'ok':'unavailable';
 }
 async function article(t,url){
  if(!/^https:\/\/zhuanlan.zhihu.com\/p\/\d+$/.test(url)||blocked.has(false))throw Error('article');
  await t.goto(url);
  await wait(t.playwright.locator('article .Post-RichTextContainer')).catch(()=>{});
  await guard(t,false,url);
  const w=await t.playwright.locator('article').first().evaluate(e=>{
   const a=[...e.querySelectorAll('a[href*="/people/"]')].find(l=>l.innerText.trim()&&!l.closest('.Post-RichTextContainer'));
   return {owner:a?.href.split(/[?#]/)[0],name:a?.innerText.trim(),body:e.querySelector('.Post-RichTextContainer')?.innerText.trim(),
    title:e.querySelector('h1.Post-Title')?.innerText.trim(),date:e.innerText.match(/(?:发布于|编辑于)\s*\d{4}-\d\d-\d\d/g)?.at(-1)??null};
  });
  if(!w.body||!w.title||!w.name||!/^https:\/\/www\.zhihu\.com\/people\/[\w-]+$/.test(w.owner))throw Error('unverified');
  return {...w,url,at:new Date().toISOString()};
 }

 async function readItem(a,index,inspect){
  const {x,t}=a,r=a.rows[index],u=r.url,title=r.title,id=r.link.split('/').pop();
  const old=a.works.find(w=>w.url===r.link);
  if(old&&!inspect)return old;
  if(blocked.has(x)||!old&&a.works.length>=8)throw Error('stopped');
  let w;
  if(!x)w=await article(t,u);
  else{
   const root=t,p=t.playwright;
   await guard(t,x,a.url);
   const links=p.locator('.footer a.title').filter(visible);
   const position=async()=>(await links.evaluateAll(es=>es.map(e=>e.href.split(/[?#]/)[0]))).indexOf(u);
   let pos=await position();
   if(pos<0){
    await links.first().press('Home',{timeoutMs:2400});
    await wait(links.filter({hasText:title})).catch(()=>{});
    await guard(t,x,a.url);pos=await position();
   }
   if(pos<0)throw Error('missing');
   await links.nth(pos).click({timeoutMs:4500});
   try{
    await wait(p.locator('#noteContainer #detail-title')).catch(()=>{});
    await p.locator('#noteContainer #detail-desc').waitFor({state:'visible',timeoutMs:2100}).catch(()=>{});
    await guard(t,x);
    const data=await p.locator('#noteContainer').evaluate(e=>({
     title:e.querySelector('#detail-title')?.innerText.trim(),owner:e.querySelector('.author-wrapper a[href*="/user/profile/"]')?.href.split(/[?#]/)[0],
     date:e.querySelector('.date')?.innerText.match(/(?:编辑于\s*)?(?:(?:\d{4}-)?\d\d-\d\d|\d+(?:天|分钟|小时)前|昨天|今天|前天|刚刚)/)?.[0]??null,
     body:e.querySelector('#detail-desc')?.innerText.trim()||''
    }));
    if(data.title!==title||data.owner!==a.url||clean(await root.url()).split('/').pop()!==id)throw Error('mismatch');
    const viewed=inspect?await inspect(root):[];
    w={...data,url:'https://www.xiaohongshu.com/explore/'+id,at:new Date().toISOString(),viewed};
   }finally{
    const close=p.locator('.close-circle').filter(visible);
    if(await close.count()===1){await close.click({timeoutMs:3000});await p.locator('#noteContainer').waitFor({state:'hidden',timeoutMs:4000})}
   }
  }
  if(w.owner!==a.url||w.url!==r.link)throw Error('wrong_author');
  if(old)a.works[a.works.indexOf(old)]=w;else a.works.push(w);
  return w;
 }

 function fail(a,e){
  a.status=a.rows.length?'partial':blocked.has(a.x)?'blocked':'unavailable';
  issues.push([a.name,/^[a-z_]+$/.test(e.message)?e.message:'browser_error']);
 }
 async function read(i,j,inspect){
  const a=authors[i];
  if(!a?.rows[j]||a.delivered.includes(a.rows[j].link))throw Error('out_of_scope');
  try{return await readItem(a,j,inspect)}catch(e){fail(a,e);return null}
 }
 async function scan(limit=3){
  for(const [i,a] of authors.entries()){
   for(const j of watchPicks(a,limit)){
    if(blocked.has(a.x)||a.works.length>=8)break;
    await read(i,j);
   }
  }
  return authors.map(a=>a.works.map(w=>[w.title,w.date,w.body.length]));
 }
 for(const a of authors)try{await list(a)}catch(e){fail(a,e)}
 async function submit(quotes){
  if((await live()).baseline!==plan.baseline)throw Error('changed_plan');
  const data=watchReceipt(plan,authors,quotes),q=ui.playwright;
  await q.getByRole('textbox',{name:'本步回执'}).fill(JSON.stringify(data),{timeoutMs:9000});
  if(await ui.url()!==home)throw Error('origin');
  await q.getByRole('button',{name:'校验并继续'}).click({timeoutMs:5000});
  await wait(q.locator('ol').or(q.getByText(/校验失败/)));
  return (await q.domSnapshot()).split('\n').slice(-3).join('\n').slice(-150);
 }
 return {authors,issues,scan,read,submit,close:()=>Promise.allSettled(authors.filter(a=>a.t).map(a=>a.t.close()))};
}
export {watchReceipt,watchPicks,trackAuthors};
