import {feedbackKey,personalize,normalizePreferences} from './discovery-feedback.mjs';
import {reviewResearch} from './discovery-research.mjs';
import {createHash} from 'node:crypto';
import {topics as browserPlan} from './social-quick.mjs';
import {validateSourceUrl} from './source-url.mjs';
import {validateDigestFeed} from './social-digest-feed.mjs';

export const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function requireDigest(ok, reason) {
  if (!ok) throw Object.assign(new Error(reason), {digestError:reason});
}
const fold = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
const clean = (s,n) => {
  requireDigest(typeof s==='string' && s.trim() && s.length<=n && !/[\x00-\x1f\x7f]|https?:|(?:secret|token|cookie|password)\s*[:=]/i.test(s), 'invalid_text');
  return s.trim();
};
const integer = (n,min,max) => {
  requireDigest(Number.isInteger(n) && n>=min && n<=max, 'number_out_of_range');
  return n;
};
function words(list, max=16) {
  requireDigest(Array.isArray(list) && list.length<=max, 'invalid_list');
  return [...new Set(list.map(x=>fold(clean(x,60))))];
}

export const browserWindowMs=30*60*1000;
export function digestProfile(input) {
  const allowed = 'title keywords requireAll exclude prefer kinds feeds academic codeChecks deep browserTopic frequency runAt weekday at timezone limit maxAgeDays monthlyRequests'.split(' ');
  requireDigest(input && Object.getPrototypeOf(input)===Object.prototype && Object.keys(input).every(k=>allowed.includes(k)), 'invalid_fields');
  const {title,keywords,requireAll=[],exclude=[],prefer=[],academic=[],codeChecks=0,kinds=academic?.length?[]:['articles'],feeds=[],frequency='weekly',
    weekday=1,at='09:00',timezone='Asia/Shanghai',limit=5,maxAgeDays=null,monthlyRequests=academic?.length ? Math.min(100,(feeds?.length+academic.length+(input.deep?0:codeChecks*2))*(frequency==='once'?1:32)) : feeds?.length ? 32 : 0}=input;
  const topics=words(keywords), required=words(requireAll), removed=words(exclude), selected=words(kinds,3);
  requireDigest(topics.length && ![...topics,...required].some(t=>removed.includes(t)), 'check_keywords');
  requireDigest(selected.every(k=>['articles','authors','opportunities'].includes(k)),'invalid_kind');
  let routes;
  try {routes=reviewResearch(academic);} catch {requireDigest(false,'invalid_academic_source');}
  requireDigest(Array.isArray(feeds) && feeds.length+routes.length<=3 && (selected.length || feeds.length || routes.length), 'check_sources');
  let approved;
  try { approved=[...new Set(feeds.map(validateDigestFeed))]; } catch { requireDigest(false,'unapproved_feed'); }
  requireDigest(!routes.some(r=>r.provider==='arxiv') || !approved.some(url=>new URL(url).hostname==='rss.arxiv.org'),'duplicate_arxiv_source');
  integer(codeChecks,0,5);
  if(codeChecks) requireDigest(!approved.length && !selected.length && routes.some(r=>r.provider==='arxiv'||r.provider==='openalex'),'invalid_code_scope');
  let deep;
  if(Object.hasOwn(input,'deep')){
    const d=input.deep;
    requireDigest(d&&Object.getPrototypeOf(d)===Object.prototype&&Object.keys(d).every(k=>['webQueries','preferences','omit'].includes(k))
      && !selected.length&&!approved.length&&routes.length&&routes.every(r=>['arxiv','openalex'].includes(r.provider))
      && limit<=5 && codeChecks<=limit && !Object.hasOwn(input,'browserTopic'),'invalid_deep_scope');
    const omit=d.omit??[];
    requireDigest(Array.isArray(omit)&&omit.length<=100&&omit.every(v=>typeof v==='string'&&/^\d{2}(?:0[1-9]|1[0-2])\.\d{4,5}$/.test(v)),'invalid_omissions');
    deep={webQueries:integer(d.webQueries??0,0,5),preferences:normalizePreferences(d.preferences),omit:[...new Set(omit)]};
  }
  const requests=approved.length+routes.length+(deep?0:codeChecks*2);
  requireDigest(timezone==='Asia/Shanghai','invalid_schedule');
  let schedule;
  if (frequency==='once') {
    const {runAt}=input;
    requireDigest((Object.hasOwn(input,'browserTopic') || routes.length && !selected.length && !approved.length) && !Object.hasOwn(input,'weekday') && !Object.hasOwn(input,'at') &&
      typeof runAt==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(runAt) &&
      Number.isFinite(Date.parse(runAt)) && new Date(runAt).toISOString()===runAt,'invalid_schedule');
    schedule={runAt};
  } else {
    requireDigest(!Object.hasOwn(input,'runAt') && ['weekly','daily'].includes(frequency) && typeof at==='string' &&
      /^([01]\d|2[0-3]):[0-5]\d$/.test(at), 'invalid_schedule');
    schedule={weekday:integer(weekday,1,7),at};
  }
  let browser={};
  if (Object.hasOwn(input,'browserTopic')) {
    const topic=clean(input.browserTopic,80);
    requireDigest(!topic.startsWith('-') && selected.length===1 && selected[0]==='articles' && !requests,'invalid_browser_scope');
    try {browserPlan(topic);} catch {requireDigest(false,'invalid_browser_topic');}
    browser={browserTopic:topic};
  }
  return {...browser,...(deep?{deep}:{}),title:clean(title,100),keywords:topics,requireAll:required,exclude:removed,prefer:words(prefer),
    kinds:selected,feeds:approved,...(routes.length?{academic}:{}),...(codeChecks?{codeChecks}:{}),frequency,...schedule,timezone,limit:integer(limit,1,10),
    maxAgeDays:maxAgeDays===null ? null : integer(maxAgeDays,1,365),
    monthlyRequests:integer(monthlyRequests,requests,requests ? 100 : 0)};
}

const dayMs=86400000, offset=28800000;
export const localDay = now => new Date(now+offset).toISOString().slice(0,10);
export function nextDigest(profile,now) {
  if (profile.frequency==='once') return now<Date.parse(profile.runAt)+browserWindowMs?profile.runAt:null;
  let when = Date.parse(localDay(now)+'T'+profile.at+':00+08:00');
  if (when<=now) when+=dayMs;
  if (profile.frequency==='weekly') {
    const day = new Date(when+offset).getUTCDay() || 7;
    when+=((profile.weekday-day+7)%7)*dayMs;
  }
  return new Date(when).toISOString();
}

export function digestURL(raw) {
  const u=validateSourceUrl(raw);
  requireDigest(u.protocol==='https:' && raw.length<=2048,'invalid_url');
  if (!u.hash.startsWith('#/') && !u.hash.startsWith('#!')) u.hash='';
  for (const key of [...u.searchParams.keys()]) {
    if (/^(utm_.+|fbclid|gclid|spm|xsec_.*|share_id|share_source|source_from)$/i.test(key)) u.searchParams.delete(key);
    else requireDigest(!/token|secret|cookie|password|auth|session|signatur|api[_-]?key/i.test(key),'unsafe_link');
  }
  if (/^(www\.)?xiaohongshu\.com$/.test(u.hostname) && /^\/(?:explore|discovery\/item)\/[\w-]+\/?$/.test(u.pathname)) {
    u.hostname='www.xiaohongshu.com';
    u.pathname=u.pathname.replace('/discovery/item/','/explore/').replace(/\/$/,'');
    u.search='';
  }
  if (/^(www\.)?arxiv\.org$/.test(u.hostname)) u.pathname=u.pathname.replace(/\/+$/,'');
  if (/^(www\.)?arxiv\.org$/.test(u.hostname) && /^\/(abs|pdf)\/\d{4}\.\d{4,5}(v\d+)?(\.pdf)?$/.test(u.pathname)) {
    u.hostname='arxiv.org';
    u.pathname=u.pathname.replace('/pdf/','/abs/').replace(/(v\d+)?(\.pdf)?$/,'');
    u.search='';
  }

  if(u.hostname==='arxiv.org' && /^\/abs\/[a-z][a-z.-]*\/\d{7}v\d+$/.test(u.pathname))u.pathname=u.pathname.replace(/v\d+$/,'');
  return u.href;
}
const timestamp = value => {
  if (typeof value!=='string' || !/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d))?$/.test(value) || !Number.isFinite(Date.parse(value)) ||
      new Date(value.slice(0,10)).toISOString().slice(0,10)!==value.slice(0,10)) return null;
  return Date.parse(value.length===10?value+'T00:00:00+08:00':value);
};
const textHit = (text,word) => {
  // Avoid treating AI in "paid" or US in "campus" as a topic hit.
  if (!/^[a-z0-9]+$/i.test(word)) return text.includes(word);
  return new RegExp('(?:^|[^a-z0-9])'+word+'(?![a-z0-9])').test(text);
};
const coverageLabels={feed_summary_only:'订阅源摘要',feed_entry_only:'订阅源条目',title_only:'仅标题'};
function version(item) {
  const paper=item.url.match(/^https:\/\/(?:www\.)?arxiv\.org\/(?:abs|pdf)\/\d{4}\.\d{4,5}(v\d+)/)?.[1];
  // Re-fetching, or a different review of the same excerpt, is not new evidence.
  const content=item.kind==='feed' || item.kind==='opportunities' ? item.body : item.quote || item.body;
  const fields=[fold(item.title),fold(content),item.deadline||null,paper||(item.academic?.version?'v'+item.academic.version:null)];
  if(item.academic?.type==='release') fields.push(item.academic.prerelease);
  return hash(fields);
}

// Feedback comes only from the supplied subscription. "seen" is a per-subscription delivery ledger.
// All times are observation times unless a real publication time is available.
export function selectDigest(profile,items,{now=Date.now(),mode='preview',nextAt=null,seen=new Map(),
    hidden=new Set(),issues=[],success=true,learning}={}) {
  const counts={scanned:items.length,matched:0,duplicates:0,excluded:0,remaining:0};
  const today=localDay(now), groups=new Map(), candidates=[];
  let undated=0;
  for (const item of items) {
    let url;
    try { url=digestURL(item.url); } catch { counts.excluded++; continue; }
    if (!item.title?.trim() || hidden.has(url)) { counts.excluded++; continue; }
    const observed=timestamp(item.capturedAt) ?? 0;
    if (observed>now) { counts.excluded++; continue; }
    const paper=item.academic?.type==='paper';
    if(paper && !/^https:\/\/arxiv\.org\/abs\//.test(item.url)){counts.excluded++;continue;}
    const old=groups.get(url);
    if (old) {
      counts.duplicates++;
      const revision=paper && old.item.academic?.type==='paper'
        ? Number(old.item.academic.provider==='openalex')-Number(item.academic.provider==='openalex') ||
          (item.academic.version??0)-(old.item.academic.version??0) ||
          (timestamp(item.academic.updatedAt)??0)-(timestamp(old.item.academic.updatedAt)??0) : 0;
      if (revision<0 || (!revision && (observed<old.observed || (observed===old.observed && item.quality<=old.item.quality)))) continue;
    }
    const link=paper || /^https:\/\/(?:www\.)?arxiv\.org\/(?:abs|pdf)\/\d{4}\.\d{4,5}(v\d+)?(\.pdf)?\/?$/.test(item.url) ? item.url : url;
    groups.set(url,{item:{...item,url:link},observed});
  }
  for (const [url,{item,observed}] of groups) {
    const {title,body,quote,author,source,deadline}=item;
    const heading=fold(title), text=fold([title,body,quote,author].join(' '));
    const has=w=>textHit(text,w), hits=profile.keywords.filter(has), priority=profile.prefer.filter(has);
    const published=timestamp(item.publishedAt);
    const relevantDate=item.academic?.type==='paper' ? timestamp(item.academic.updatedAt)??published :
      item.academic?.type==='repository' ? timestamp(item.academic.pushedAt)??published : published;
    const age=relevantDate===null ? null : (now-relevantDate)/dayMs;
    if (!hits.length || !profile.requireAll.every(has) || profile.exclude.some(has)) { counts.excluded++; continue; }
    if (profile.maxAgeDays && age===null) undated++;
    if (
        (deadline && (timestamp(deadline)===null || deadline<today)) ||
        (published!==null && published>now) || (age!==null && age<0) || (profile.maxAgeDays && (age===null || age>profile.maxAgeDays))) {
      counts.excluded++; continue;
    }
    const fingerprint=version(item), history=seen.get(url);
    if (history && (item.academic?.type==='paper' && (item.academic.version??0)<(history.paperVersion??0) || history.versions.has(fingerprint) || !observed || history.last>=observed)) {
      counts.duplicates++; continue;
    }
    const inTitle=hits.some(w=>textHit(heading,w));
    const urgent=deadline && timestamp(deadline)-now<=7*dayMs;
    const assessment=item.academic?.type==='paper'?item.assessment:null;
    const bonus=Number.isInteger(assessment?.bonus)?Math.max(0,Math.min(5,assessment.bonus)):0;
    const score=bonus+Math.min(hits.length,4)*3 + (inTitle?4:0) + (priority.length?3:0) +
      Math.max(0,Math.min(1,Number(item.quality)||0))*3 + (quote?1:0) +
      (age===null?0:Math.max(0,2-age/15)) + (urgent?2:0);
    const why=[(inTitle?'标题与主题相符，':'')+'命中「'+hits.slice(0,4).join('、')+'」',
      priority.length?'符合优先项「'+priority.slice(0,2).join('、')+'」':null,
      assessment?.innovation?.quote?'摘要提供了可核对的方法线索':null,
      assessment?.bound && assessment.reproduction.signals.length?'仓库说明含'+assessment.reproduction.signals.join('、'):null,
      urgent?'原公告截止日临近，请回官网核实':null,
      quote?'附可核对的摘录':null].filter(Boolean).join('。')+'。';
    const summary=(body || '').replace(/\s+/g,' ').trim();
    candidates.push({item,key:url,score,fingerprint,observed,pick:{title,url:item.url,kind:item.kind,...(assessment?{assessment}:{}),...(item.academic?{academic:item.academic}:{}),...(item.freshBrowser?{freshBrowser:true}:{}),author,source,
      summary:summary.slice(0,240).toWellFormed()+(summary.length>240?'…':''),quote:quote||null,reason:why,
      change:history?'updated':'first',deadline:deadline||null,publishedAt:published===null?null:item.publishedAt,
      capturedAt:observed?item.capturedAt:null,coverage:coverageLabels[item.coverage]??item.coverage}});
  }
  const ranking=rankDigestCandidates(candidates,profile.limit,learning);
  const {chosen,remaining}=ranking;
  counts.excluded+=ranking.learning?.filtered??0;
  counts.matched=chosen.length+remaining.length;
  counts.remaining=remaining.length;
  const notes=undated?[undated+' 条匹配记录缺少可信日期，已按时间范围排除。']:[];
  if (remaining.filter(c=>c.item.kind==='feed').length>300) issues=[...issues,'超过 300 条待选订阅源记录，只保留前 300 条供后续推荐。'];
  const report={title:profile.title,asOf:new Date(now).toISOString(),timezone:profile.timezone,mode,
    status:!success?'failed':issues.length?'partial':'ok',nextAt,counts,notes,issues:[...new Set(issues)],picks:chosen.map(c=>c.pick)};
  if(ranking.learning){
    report.learning=ranking.learning;
    report.baseline=ranking.baseline;
  }
  return {report,chosen,backlog:remaining.filter(c=>c.item.kind==='feed').slice(0,300).map(c=>c.item)};
}

function selectTop(candidates,limit) {
  const rankScore=c=>c.score+(c.pick.personalization?.delta??0);
  candidates.sort((a,b)=>rankScore(b)-rankScore(a) || b.observed-a.observed || a.pick.url.localeCompare(b.pick.url));
  const chosen=[], sources=new Set(), authors=new Set();
  // In a narrow score band prefer a new publisher or author, never fill the
  // quota with an excluded entry. Unselected entries stay eligible.
  const formats=new Set(candidates.map(c=>c.item.academic?.type).filter(Boolean));
  while (candidates.length && chosen.length<limit) {
    // Reserve a slot per matching academic format when the limit allows it.
    const needFormat=formats.size>0 && formats.size>=limit-chosen.length;
    let best=0, bestAdjusted=-Infinity;
    for (const [idx,c] of candidates.entries()) {
      if (needFormat && !formats.has(c.item.academic?.type)) continue;
      if (rankScore(c)<bestAdjusted) break;
      const {source,author}=c.item;
      const adjusted=rankScore(c)-(sources.has(source)?1:0)-(author && authors.has(fold(author))?2:0);
      if (adjusted>bestAdjusted) { best=idx; bestAdjusted=adjusted; }
    }
    const [entry]=candidates.splice(best,1);
    chosen.push(entry);
    formats.delete(entry.item.academic?.type);
    sources.add(entry.item.source);
    if(entry.item.author) authors.add(fold(entry.item.author));
  }
  return {chosen,remaining:candidates};
}

// Both arms use the same eligible rows, source quotas and diversity penalty.
// Never write the preference delta into evidence scores, queue items or seen.
export function rankDigestCandidates(rows,limit,learning) {
  const stored=learning?.state??{},feedbackCount=Object.keys(stored).length;
  const prefs=learning?.preferences??{};
  const active=feedbackCount || prefs.prefer?.length || prefs.avoid?.length || learning?.paused;
  const base=rows.map(c=>{
    if(!c.pick.academic)return c;
    const {personalization,baseRank,...pick}=c.pick;
    return {...c,pick:{...pick,baseScore:c.score}};
  });
  if(!active)return selectTop(base,limit);
  const baseline=selectTop([...base],limit).chosen.map(c=>({url:c.pick.url,title:c.pick.title,score:c.score}));
  const ranks=new Map(baseline.map((r,i)=>[r.url,i+1]));
  const eligible=base.filter(c=>feedbackKey(c.pick));
  const evaluated=personalize(eligible.map(c=>c.pick),learning.paused?{}:prefs,learning.paused?{}:stored);
  const signals=new Map(evaluated.map(p=>[p.url,p.personalization]));
  let filtered=0,adjusted=0;
  const ranked=[];
  for(const c of base){
    if(!feedbackKey(c.pick)){ranked.push(c);continue;}
    const personalization=signals.get(c.pick.url);
    if(!personalization){filtered++;continue;}
    if(personalization.delta!==0)adjusted++;
    ranked.push({...c,pick:{...c.pick,baseRank:ranks.get(c.pick.url)??null,personalization}});
  }
  return {...selectTop(ranked,limit),baseline,learning:{feedbackCount,paused:!!learning.paused,filtered,adjusted}};
}
