// Run in the active browser host. Evidence is kept in memory until submit().
function authorReceipt(lists,profiles,quotes){
 const observedAt=new Date().toISOString();
 return {observedAt,lists,profiles:profiles.map(a=>({
  name:a.name,url:a.url,route:a.route,position:a.position,listed:a.rows.length,
  works:a.works.map(w=>{
   const {url,title,owner,at,date}=w;
   const [quote,page=null]=quotes[url]??[null];
   if(owner!==a.url||!w.body||quote!==null&&(!quote||!(page===null?w.body.includes(quote):w.viewed?.includes(page))))throw Error('check_quote '+title);
   return {url,title,owner,at,date,chars:w.body.length,quote,page};
  })
 }))};
}
async function discoverAuthors(browser,ui,home,terms){
 const plan=['xiaohongshu','zhihu'].flatMap(platform=>terms.map(keyword=>({platform,keyword})));
 const live=async()=>{
  if(!/^http:\/\/127\.0\.0\.1:\d+\/$/.test(home)||await ui.url()!==home)throw Error('origin');
  const v=JSON.parse(await ui.playwright.locator('pre').innerText({timeoutMs:3000}));
  if(v.step!=='search'||v.sequence!==1||JSON.stringify(v.request)!==JSON.stringify(plan))throw Error('scope');
 };
 await live();
 const sources=[],cards=[],profiles=[],tabs=[],blocked=new Set(),visible={visible:true},issues=[];
 const open=async()=>{const t=await browser.tabs.new();tabs.push(t);return t};
 const wait=l=>l.first().waitFor({state:'visible',timeoutMs:8000});
 const clean=s=>s.split(/[?#]/)[0];
 async function guard(t,platform,target){
  if(blocked.has(platform))throw Error('blocked');
  if(await t.playwright.getByText(/^(登录后查看(?:搜索结果|全文|评论|笔记|主页)|请完成验证|安全验证|操作频繁|访问异常|请验证|访问频繁)$/).filter(visible).count()){
   blocked.add(platform);throw Error('blocked');
  }
  if(target&&clean(await t.url())!==target)throw Error('navigation_mismatch');
 }
 async function search({platform,keyword}){
  if(blocked.has(platform)){sources.push(null);return [];}
  const t=await open(),x=platform==='xiaohongshu';
  sources.push(t);
  const root=x?'https://www.xiaohongshu.com/search_result':'https://www.zhihu.com/search';
  await t.goto(root+(x?'?keyword=':'?type=content&q=')+encodeURIComponent(keyword));
  const links=t.playwright.locator(x?'.footer a.title':'a[href*="zhuanlan.zhihu.com/p/"],a[href*="/answer/"]').filter(visible);
  await wait(links).catch(()=>{});await guard(t,platform,root);
  if(new URL(await t.url()).searchParams.get(x?'keyword':'q')!==keyword)throw Error('query');
  const found=await links.evaluateAll((es,x)=>es.map(e=>{
   const a=x?e.closest('.footer')?.querySelector('a[href*="/user/profile/"]'):null;
   return [e.innerText.trim(),e.href.split(/[?#]/)[0],a?.href.split(/[?#]/)[0]];
  }),x);
  const seen=new Set();
  return found.filter(([s,u])=>{
   if(!s||seen.has(u)||!(x?/^https:\/\/www\.xiaohongshu\.com\/search_result\/[a-f0-9]{24}$/:/^https:\/\/(?:zhuanlan\.zhihu\.com\/p|www\.zhihu\.com\/question\/\d+\/answer)\/\d+$/).test(u))return false;
   seen.add(u);return true;
  }).slice(0,30);
 }
 for(const route of plan)cards.push(await search(route).catch(e=>{issues.push([route.platform,e.message.slice(0,30)]);return []}));
 const lists=cards.map(row=>row.map(([s,u])=>[u.includes('/answer/')?'answer':u.includes('/p/')?'article':'note',u.split('/').pop(),s]));
 async function article(t,url){
  if(!/^https:\/\/zhuanlan.zhihu.com\/p\/\d+$/.test(url)||blocked.has('zhihu'))throw Error('article');
  await t.goto(url);
  await wait(t.playwright.locator('article .Post-RichTextContainer')).catch(()=>{});
  await guard(t,'zhihu',url);
  const w=await t.playwright.locator('article').first().evaluate(e=>{
   const a=[...e.querySelectorAll('a[href*="/people/"]')].find(l=>l.innerText.trim()&&!l.closest('.Post-RichTextContainer'));
   return {owner:a?.href.split(/[?#]/)[0],name:a?.innerText.trim(),body:e.querySelector('.Post-RichTextContainer')?.innerText.trim(),
    title:e.querySelector('h1.Post-Title')?.innerText.trim(),date:e.innerText.match(/(?:发布于|编辑于)\s*\d{4}-\d\d-\d\d/g)?.at(-1)??null};
  });
  if(!w.body||!w.title||!w.name||!/^https:\/\/www\.zhihu\.com\/people\/[\w-]+$/.test(w.owner))throw Error('unverified');
  return {...w,url,at:new Date().toISOString()};
 }
 async function profile(route,position){
  const seed=cards[route]?.[position-1],platform=plan[route]?.platform,x=platform==='xiaohongshu';
  if(!seed||blocked.has(platform)||profiles.length>=40||seed[1].includes('/answer/'))throw Error('unavailable');
  const t=await open(),q=t.playwright,works=[];
  let url=seed[2],rows,name;
  if(!x){
   const w=await article(t,seed[1]);
   url=w.owner;name=w.name;works.push(w);
  }else if(!/^https:\/\/www\.xiaohongshu\.com\/user\/profile\/[a-f0-9]{24}$/.test(url))throw Error('unverified');
  const prior=profiles.find(a=>a.url===url);
  if(prior)return prior;
  await t.goto(url);
  await wait(q.locator(x?'.user-name':'a[href$="/posts"]')).catch(()=>{});await guard(t,platform,url);
  if(x){
   name=(await q.locator('.user-name').filter(visible).first().innerText({timeoutMs:3500})).trim();
   const links=q.locator('.footer a.title').filter(visible);
   await wait(links).catch(()=>{});await guard(t,platform,url);
   rows=await links.evaluateAll((es,u)=>es.filter(e=>[...e.closest('.footer').querySelectorAll('a')].some(l=>l!==e&&l.href.split(/[?#]/)[0]===u))
    .map(e=>[e.innerText.trim(),e.href.split(/[?#]/)[0]]).filter(([s,v])=>s&&v.startsWith(u+'/')),url);
  }else{
   const posts=q.locator('a[href$="/posts"]').filter({hasText:/^文章\s*\d+/}).filter(visible);
   const destinations=await posts.evaluateAll(es=>[...new Set(es.map(e=>e.href.split(/[?#]/)[0]))]);
   if(destinations.length===1&&destinations[0]===url+'/posts'){
    await t.goto(url+'/posts');
    const links=q.locator('a[href*="zhuanlan.zhihu.com/p/"]').filter(visible);
    await wait(links).catch(()=>{});await guard(t,platform,url+'/posts');
    rows=await links.evaluateAll(es=>es.map(e=>[e.innerText.trim(),e.href.split(/[?#]/)[0]]).filter(([s])=>s));
   }else rows=[];
  }
  const a={route,position,url,name,rows:rows.slice(0,40),works,t};
  if(x)await read(a,-1);
  profiles.push(a);return a;
 }
 async function read(a,index,inspect){
  const {platform}=plan[a.route],x=platform==='xiaohongshu',t=a.t,q=t.playwright;
  if(blocked.has(platform)||a.works.length>=8)throw Error('stopped');
  const [title,u]=index===-1?cards[a.route][a.position-1]:a.rows[index];
  const id=u.split('/').pop(),old=a.works.find(w=>w.url.endsWith('/'+id));
  if(old&&!inspect)return old;
  let w;
  if(!x)w=await article(t,u);
  else{
   const root=index===-1?sources[a.route]:t,p=root.playwright;
   await guard(root,platform,index===-1?'https://www.xiaohongshu.com/search_result':a.url);
   const links=p.locator('.footer a.title').filter(visible);
   const pos=(await links.evaluateAll(es=>es.map(e=>e.href.split(/[?#]/)[0]))).indexOf(u);
   if(pos<0||!/^[a-f0-9]{24}$/.test(id))throw Error('missing');
   await links.nth(pos).click({timeoutMs:4500});
   try{
    await wait(p.locator('#noteContainer #detail-desc')).catch(()=>{});await guard(root,platform);
    const data=await p.locator('#noteContainer').evaluate(e=>({
     title:e.querySelector('#detail-title')?.innerText.trim(),owner:e.querySelector('.author-wrapper a[href*="/user/profile/"]')?.href.split(/[?#]/)[0],
     date:e.querySelector('.date')?.innerText.match(/(?:编辑于\s*)?(?:\d{4}-)?\d\d-\d\d|(?:编辑于\s*)?\d+天前|昨天|今天/)?.[0]??null,
     body:e.querySelector('#detail-desc')?.innerText.trim()
    }));
    if(!data.body||data.title!==title||data.owner!==a.url||clean(await root.url()).split('/').pop()!==id)throw Error('mismatch');
    const viewed=inspect?await inspect(root):[];
    w={...data,url:'https://www.xiaohongshu.com/explore/'+id,at:new Date().toISOString(),viewed};
   }finally{
    const close=p.locator('.close-circle').filter(visible);
    if(await close.count()===1){await close.click({timeoutMs:3000});await p.locator('#noteContainer').waitFor({state:'hidden',timeoutMs:4000})}
   }
  }
  if(w.owner!==a.url)throw Error('wrong_author');
  if(old)a.works[a.works.indexOf(old)]=w;else a.works.push(w);
  return w;
 }
 async function submit(quotes){
  const value=authorReceipt(lists,profiles,quotes);
  await live();await ui.playwright.getByRole('textbox',{name:'本步回执'}).fill(JSON.stringify(value),{timeoutMs:9000});await live();
  await ui.playwright.getByRole('button',{name:'校验并继续'}).click({timeoutMs:5000});
  await wait(ui.playwright.locator('ol').or(ui.playwright.getByText(/校验失败/)));
  return ui.playwright.domSnapshot();
 }
 return {lists,issues,profiles,profile,read,submit,close:()=>Promise.allSettled(tabs.map(t=>t.close()))};
}
export {discoverAuthors,authorReceipt};
