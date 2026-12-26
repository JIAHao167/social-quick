import { validateSourceUrl } from './source-url.mjs';
import { planSources, nextSources, validFocus, focusNames } from './research-routes.mjs';

function requireThat(ok, message) {
  if (!ok) throw Error(message);
}
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === keys.split(' ').length &&
  keys.split(' ').every(k=>Object.hasOwn(value,k));
const unsafe = /[\p{Cc}\p{Cf}]|https?:|www\.|@|xsec.token|cookie\s*[:=]|bearer\s|access.secret|1[3-9]\d{9}/iu;
const line = (s,n=180) => typeof s==='string' && s.trim()===s && s.length>=3 && s.length<=n && !unsafe.test(s);
const stamp = s => typeof s==='string' && Number.isFinite(Date.parse(s)) && new Date(s).toISOString()===s;
const forumThread = /^\/bbs\/thread-(\d+)-\d+-\d+\.html$/;

export function publicURL(value, {allowLabRoot=false}={}) {
  requireThat(typeof value==='string' && value.length<=450 &&
    !/[?#\\\s]|%0[ad]|(?:secret|token|password|sessionid)[=:]/i.test(value), 'public_url');
  const u = validateSourceUrl(value);
  requireThat(u.protocol==='https:' && u.href===value && (allowLabRoot || u.pathname!=='/') &&
    !/(^|\.)(?:zhihu\.com|xiaohongshu\.com|xhslink\.com|zhimg\.com)\.?$/i.test(u.hostname) &&
    !u.hostname.endsWith('.') && !/^\/(?:search|login|signin|redirect)(?:\/|$)/i.test(u.pathname), 'public_url');
  return u;
}

export function canonical(url) {
  const u = new URL(url);
  const domain = u.hostname.replace(/^www\./,'');
  const thread = domain==='1point3acres.com' && u.pathname.match(forumThread);
  return domain + (thread ? '/thread/'+thread[1] : u.pathname.replace(/\/+$/,''));
}

// Freeze only the already eligible, visible v3 results. Do not import an
// applicant profile, the rest of the archive, or the underlying feedback file.
export function socialSnapshot(batch, view) {
  requireThat(view.ref===batch.ref,'wrong_feedback');
  return view.items.filter(item=>item.after!==null).sort((a,b)=>a.after-b.after).map(item=>{
    const r = batch.rows[item.before-1];
    requireThat(r.url===item.url,'social_row');
    const {title,url,region,kind,field,stage,depth,year,action,fit,quote,reason,caution,read} = r;
    const source = r.platform==='zhihu'?'知乎':'小红书';
    const parts = [r.page ? '图 '+r.page : '正文','可见评论文本 '+read.texts+' 条',
      read.reported===null?'总量未知':'页面标示 '+read.reported+' 条'];
    if (r.reply) parts.push(r.reply[3]);
    return {origin:'social',source,title,url,region,kind,field,stage,depth,year,action,fit,quote,reason,caution,
      use:r.use==='research'||r.use==='ra'?'research':'application',
      topics:[...(['funding','interview'].includes(r.use)?[r.use]:[]),...(r.outcome==='paper'?['paper']:[])],
      coverage:parts.join(' · '),readAt:read.at,delta:item.delta,
      pending:r.availability==='unknown' || r.reply?.[1]==='correction' || r.outcome==='none'};
  });
}

export function readPublic(m, attempts, p, asOf) {
  requireThat(m && typeof m==='object' && !Array.isArray(m),'article');
  const {topics=[],...record}=m;
  requireThat(validFocus(topics) && exact(record,'route url title region kind stage field depth action fit year readAt coverage passage quote reason caution caseId use'),'record_shape');
  const route=attempts.get(m.route);
  requireThat(route && (!route.region || route.region===m.region) && p.regions.includes(m.region),'route_region');
  const u=publicURL(m.url);
  if (route.url) requireThat(route.url===m.url,'wrong_revisit');
  if (route.domain) requireThat(u.hostname===route.domain || u.hostname.endsWith('.'+route.domain),'source_domain');
  requireThat(['firsthand','interview','guide'].includes(m.kind) &&
    ['master','bachelor','other','unknown'].includes(m.stage) &&
    ['direct','transfer','uncertain'].includes(m.fit) && [1,2,3].includes(m.field) &&
    [2,3].includes(m.depth) && [2,3].includes(m.action) &&
    (m.year===null || (Number.isInteger(m.year) && m.year>=1990 && m.year<=+asOf.slice(0,4)+1)) &&
    (m.caseId===null || (typeof m.caseId==='string' && /^case-[1-9]\d{0,2}$/.test(m.caseId))), 'assessment');
  requireThat(stamp(m.readAt) && m.readAt.slice(0,10)<=asOf &&
    ['application','research','context'].includes(m.use) &&
    ['full','partial','discussion'].includes(m.coverage) &&
    (m.coverage!=='discussion'||(m.kind==='guide' && m.use==='context')) &&
    line(m.title) && line(m.reason,200) && line(m.caution) &&
    line(m.passage,240) && m.passage.length>=12 && line(m.quote,80) && m.passage.includes(m.quote),'article_evidence');
  const {passage, ...rest} = m;
  return {...rest,topics,origin:'public',source:u.hostname.replace(/^www\./,''),
    coverage:(route.url?'旧链接复核':'本轮检索')+' · '+
      ({full:'原文全文',partial:'原文部分段落',discussion:'可见讨论'})[m.coverage]};
}

function fitTier(r) {
  if (r.pending || r.fit==='uncertain' || r.action<2) return 0;
  if (r.use==='context') return 1;
  if (r.use==='research' && r.fit!=='direct') return Math.min(2,r.field);
  return r.field;
}
function score(r,p) {
  // Fit bands dominate all diversity adjustments. A method-only guide
  // cannot displace an actionable, on-topic firsthand case just to fill a slot.
  const priority=p.focus.filter(key=>r.topics?.includes(key)).length;
  return 100*fitTier(r) + 5*priority + (p.stage!=='other' && r.stage===p.stage ? 16 : 0)
    + (r.kind==='firsthand' ? 8 : r.kind==='interview' ? 6 : 0)
    + (r.fit==='direct' ? 5 : 0) + r.action*3 + r.depth*2 + Math.max(-5,Math.min(5,r.delta??0));
}

function rank(rows,p) {
  const sorted=rows.slice().sort((a,b)=>score(b,p)-score(a,p));
  const ids=new Set(), pool=[];
  for (const r of sorted) {
    const keys=['url:'+canonical(r.url)];
    if (r.caseId) keys.push(r.caseId);
    // Short, common phrases are not evidence that two applicants are the same.
    const quote=r.quote.normalize('NFKC').toLowerCase().replace(/[\p{P}\s]/gu,'');
    if (quote.length>=24) keys.push('excerpt:'+quote);
    if (!keys.some(k=>ids.has(k))) pool.push(r);
    for (const key of keys) ids.add(key);
  }
  const unique=pool.length, result=[];
  const count = (key,value)=>result.filter(r=>r[key]===value).length;
  const value = r=>score(r,p) - Math.min(18,count('region',r.region)*9) - Math.min(9,count('source',r.source)*3);
  while (pool.length && result.length<10) {
    pool.sort((a,b)=>value(b)-value(a));
    result.push(pool.shift());
  }
  return {items:result,duplicates:rows.length-unique};
}

export function compileSources(context, input, asOf) {
  const {scope,args,social,prior} = context;
  const plan=planSources(scope,args,context.focus), p=plan.profile;
  requireThat(/^\d{4}-\d\d-\d\d$/.test(asOf) && stamp(asOf+'T00:00:00.000Z'),'date');
  requireThat(Array.isArray(social) && social.length<=10 && (!social.length || scope!=='public') &&
    social.every(r=>r.origin==='social' && ['知乎','小红书'].includes(r.source) &&
      (p.regions.includes(r.region) || (p.campus && r.region==='LOCAL') ||
      (p.goals.includes('general') && r.region==='GENERAL'))),'social_scope');
  requireThat(Array.isArray(prior) && prior.length<=10 && new Set(prior).size===prior.length &&
    (!prior.length || scope!=='social'),'revisit');
  const routes=new Map(plan.routes.map(r=>[r.id,r]));
  prior.forEach((url,i)=>routes.set('revisit-'+(i+1),{url:publicURL(url).href}));
  requireThat(exact(input,'attempts articles') && Array.isArray(input.attempts) &&
    input.attempts.length<=12+prior.length && Array.isArray(input.articles) && input.articles.length<=36,'input');
  const attempted=new Map(), opened=new Map();
  for (const a of input.attempts) {
    requireThat(a && typeof a.id==='string','attempt');
    const r=routes.get(a.id);
    requireThat(exact(a,'id status') && r && !attempted.has(a.id) &&
      ['read','empty','blocked'].includes(a.status),'attempt');
    attempted.set(a.id,a.status);
    if (a.status==='read') opened.set(a.id,r);
  }
  const searches=input.attempts.filter(a=>!a.id.startsWith('revisit-'));
  requireThat(searches.length<=12,'search_budget');
  const articles=input.articles.map(m=>readPublic(m,opened,p,asOf));
  for (const id of opened.keys()) requireThat(articles.some(m=>m.route===id),'missing_read');
  const rows=[...social,...articles];
  const {items,duplicates}=rank(rows,p);
  const gaps=[];
  for(const region of p.regions) {
    const cases=items.filter(r=>r.region===region && fitTier(r)===3 && ['firsthand','interview'].includes(r.kind));
    for(const key of p.focus) if(!items.some(r=>r.region===region && fitTier(r)>=2 && r.topics?.includes(key)))
      gaps.push(region+' 尚缺'+focusNames[key]+'的具体证据');
    if (!cases.length) gaps.push(region+' 尚缺研究方向直接相关的亲历或访谈');
    else if (p.stage!=='other' && !cases.some(r=>r.stage===p.stage)) gaps.push(region+' 尚缺同学位路径的直接相关案例');
  }
  if (scope==='mixed' && !social.length) gaps.push('双站没有可合并的推荐');
  if (scope!=='social' && !articles.length) gaps.push('尚无公开网页原文入选');
  const blocked = input.attempts.filter(a=>a.status==='blocked').map(a=>a.id);
  if (blocked.length) gaps.push('访问受限或不可用 · '+blocked.join('、'));
  const stats={social:social.length, public:articles.length, searches:searches.length,
    revisits:attempted.size-searches.length, duplicates,selected:items.length};
  const eligible=items.filter(r=>fitTier(r)>=2).map(r=>({...r,field:fitTier(r)}));
  return {version:1,asOf,scope,profile:p,stats,gaps,items,next:nextSources(plan,eligible,searches)};
}
