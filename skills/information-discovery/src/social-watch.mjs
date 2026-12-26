import {snapshotId,rankAuthors} from './social-authors.mjs';
const assert=(ok,key='invalid_watch')=>{if(!ok)throw Error(key)};
const iso=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&v===new Date(v).toISOString();
const valid=(s,n=250)=>typeof s==='string'&&s.trim()&&s.length<=n&&!/[\r\n<>]|https?:|xsec_token|access_secret|cookie\s*[:=]|bearer\s|[\w.-]+@[\w.-]+|\b1[3-9]\d{9}\b/i.test(s);
const exact=(v,keys)=>assert(v&&Object.keys(v).sort().join(' ')===keys.split(' ').sort().join(' '),'invalid_fields');
const itemURL=(author,url)=>typeof url==='string'&&(author.includes('xiaohongshu.com')?
 /^https:\/\/www\.xiaohongshu\.com\/explore\/[a-f0-9]{24}$/:/^https:\/\/zhuanlan\.zhihu\.com\/p\/\d{1,24}$/).test(url);

export function seedWatch(input,review,ranking){
 const rebuilt=rankAuthors(input,review,ranking.recommendations.length);
 assert(snapshotId(rebuilt)===snapshotId(ranking),'stale_ranking');
 const authors=ranking.recommendations.map(({name,url,keyword})=>{
  const read=[...new Set(input.profiles.filter(a=>a.url===url).flatMap(a=>a.works.map(w=>w.url)))];
  return {name,url,keyword,baselineAt:input.observedAt,seen:read,read,delivered:[]};
 });
 return {version:1,source:snapshotId(ranking),terms:ranking.terms,observedAt:input.observedAt,authors};
}

export function watchPlan(state,days=90){
 assert(Number.isInteger(days)&&days>0&&days<=365&&state.version===1&&iso(state.observedAt)&&state.authors.length>0&&state.authors.length<=10);
 const authors=state.authors.map(({name,url,keyword,baselineAt,seen,read,delivered})=>{
  assert(/^https:\/\/(?:www\.xiaohongshu\.com\/user\/profile\/[a-f0-9]{24}|www\.zhihu\.com\/people\/[\w-]+)$/.test(url)
   &&valid(name,100)&&valid(keyword)&&iso(baselineAt)&&baselineAt<=state.observedAt);
  const visited=new Set(seen),opened=new Set(read);
  assert(seen.every(u=>itemURL(url,u))&&read.every(u=>visited.has(u))&&delivered.every(u=>opened.has(u)));
  return {name,url,keyword,baselineAt,seen,read,delivered};
 });
 assert(new Set(authors.map(a=>a.url)).size===authors.length);
 return {baseline:snapshotId(state),baselineAt:state.observedAt,authors,days};
}

export function validateVisit(plan,v){
 exact(v,'baseline observedAt profiles');
 assert(v.baseline===plan.baseline&&iso(v.observedAt)&&v.observedAt>plan.baselineAt,'wrong_baseline');
 assert(Array.isArray(v.profiles)&&v.profiles.length===plan.authors.length,'incomplete_visit');
 const used=new Set();
 for(const [i,a] of v.profiles.entries()){
  const expected=plan.authors[i];
  exact(a,'url status listed works');
  assert(a.url===expected.url&&['ok','blocked','partial','unavailable'].includes(a.status),'wrong_profile');
  assert(Array.isArray(a.listed)&&a.listed.length<=60&&Array.isArray(a.works)&&a.works.length<=8);
  const links=new Set(a.listed);
  assert(links.size===a.listed.length&&a.listed.every(u=>itemURL(a.url,u)&&!used.has(u)),'invalid_links');
  for(const u of links)used.add(u);
  if(a.status==='ok')assert(links.size>0,'empty_page');
  if(a.status==='unavailable'||a.status==='blocked')assert(!links.size,'unexpected_listing');
  const reads=new Set();
  for(const w of a.works){
   exact(w,'url owner title date at chars quote page');
   assert(w.owner===a.url&&links.has(w.url)&&!reads.has(w.url),'wrong_author');
   reads.add(w.url);
   assert(iso(w.at)&&w.at>=plan.baselineAt&&w.at<=v.observedAt&&valid(w.title)&&
    (w.date===null||valid(w.date,48))&&Number.isInteger(w.chars)&&w.chars>=0&&w.chars<=1000000,'invalid_work');
   assert(w.page===null||(w.url.includes('xiaohongshu.com')&&Number.isInteger(w.page)&&w.page>=1&&w.page<=6&&w.quote),'bad_page');
   if(w.quote!==null)assert(valid(w.quote,60)&&w.quote.trim().length>=3&&(w.page||w.quote.length<=w.chars),'bad_evidence');
  }
 }
 return v;
}
export {snapshotId,assert,valid,exact};

export function receiveVisit(plan,v,started,now=Date.now()){
 validateVisit(plan,v);
 const times=[v.observedAt,...v.profiles.flatMap(a=>a.works.map(w=>w.at))].map(Date.parse);
 assert(times.every(t=>t<=now+5000&&t>=started-5000),'clock_skew');
 return v;
}
