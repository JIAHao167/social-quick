import {topics} from './social-quick.mjs';
import {createHash} from 'node:crypto';

const xProfile=/^https:\/\/www\.xiaohongshu\.com\/user\/profile\/[a-f0-9]{24}$/;
const zProfile=/^https:\/\/www\.zhihu\.com\/people\/[\w-]+$/;
const note=/^https:\/\/www\.xiaohongshu\.com\/explore\/[a-f0-9]{24}$/;
const article=/^https:\/\/zhuanlan\.zhihu\.com\/p\/\d{1,24}$/;
function check(ok,code='invalid_record'){if(!ok)throw Error(code)}
function fields(v,keys){
 check(v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(' ')===keys.split(' ').sort().join(' '),'invalid_fields');
}
const integer=(n,max,min=0)=>Number.isInteger(n)&&n>=min&&n<=max;
const clean=(s,max=500)=>typeof s==='string'&&!!s.trim()&&s.length<=max&&!/(?:https?:|xsec_token|cookie\s*[:=]|access_secret|bearer\s|\b1[3-9]\d{9}\b|[\r\n]|[\w.-]+@[\w.-]+)/i.test(s);
const iso=s=>typeof s==='string'&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s;
export const snapshotId=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function validateAuthors(input){
 fields(input,'plan observedAt profiles lists');
 const {plan,lists,profiles,observedAt}=input;
 check(iso(observedAt)&&Array.isArray(plan)&&Array.isArray(lists)&&plan.length===lists.length,'bad_plan');
 const keys=plan.filter(r=>r.platform==='xiaohongshu').map(r=>r.keyword);
 check(JSON.stringify(topics(keys.length===2?keys[0].slice(0,2)+'、'+keys[1]:keys[0]))===JSON.stringify(plan),'bad_plan');
 lists.forEach((row,i)=>{
  check(Array.isArray(row)&&row.length<=50);
  for(const card of row){
   const [type,id,title]=card,x=plan[i].platform==='xiaohongshu';
   check(card.length===3&&clean(title)&&typeof id==='string'&&(x?type==='note'&&/^[a-f0-9]{24}$/.test(id):['article','answer'].includes(type)&&/^\d{1,24}$/.test(id)),'invalid_card');
  }
 });
 check(Array.isArray(profiles)&&profiles.length<=40);
 const owners=new Map();
 for(const a of profiles){
  fields(a,'route position name url listed works');
  check(integer(a.route,plan.length-1)&&integer(a.position,lists[a.route].length,1)&&integer(a.listed,1000)&&clean(a.name,100));
  const x=plan[a.route].platform==='xiaohongshu',seed=lists[a.route][a.position-1];
  check(typeof a.url==='string'&&(x?xProfile:zProfile).test(a.url)&&Array.isArray(a.works)&&a.works.length<=8,'invalid_profile');
  for(const w of a.works){
   fields(w,'title url owner at date chars page quote');
   check(typeof w.url==='string'&&(x?note:article).test(w.url)&&a.url===w.owner&&(!owners.has(w.url)||owners.get(w.url)===a.url),'wrong_author');
   owners.set(w.url,a.url);
   check(iso(w.at)&&w.at<=observedAt&&integer(w.chars,1000000)&&clean(w.title)&&(!w.date?w.date===null:clean(w.date,40)));
   check(w.page===null||(x&&integer(w.page,6,1)&&w.quote!==null),'bad_page');
   check(w.quote===null||(clean(w.quote,60)&&w.quote.trim().length>=3&&(w.page||w.chars>=w.quote.length)),'bad_quote');
  }
  check(!a.works.length||(seed[0]!=='answer'&&a.works.some(w=>w.url.endsWith('/'+seed[1]))),'wrong_seed');
 }
 return input;
}

// A pair of month/day labels can prove a minimum separation, never an exact year.
// Use the shorter arc in a common year, ignoring leap days (conservative).
export function publicationSpan(works){
 const dates=[];
 for(const w of works){
  const m=/^(?:发布于\s*)?(?:(\d{4})-)?(\d\d-\d\d)$/.exec(w.date??'');
  if(!m)continue;
  const s=(m[1]||'2001')+'-'+m[2],d=Date.parse(s);
  if(!Number.isFinite(d)||new Date(d).toISOString().slice(0,10)!==s||(m[1]&&s>w.at.slice(0,10)))continue;
  dates.push({exact:m[1]?d/86400000:null,day:m[2]==='02-29'?null:Date.parse('2001-'+m[2])/86400000});
 }
 let exactDays=null,minimumDays=null;
 for(const [i,a] of dates.entries())for(const b of dates.slice(i+1)){
  if(a.exact!==null&&b.exact!==null)exactDays=Math.max(exactDays??0,Math.abs(a.exact-b.exact));
  else if(a.day!==null&&b.day!==null){
   const diff=Math.abs(a.day-b.day);
   minimumDays=Math.max(minimumDays??0,Math.min(diff,365-diff));
  }
 }
 return {exactDays,minimumDays};
}

export function rankAuthors(input,review,limit=10){
 validateAuthors(input);
 check(integer(limit,10,1),'invalid_limit');
 fields(review,'snapshot ratings');
 check(review.snapshot===snapshotId(input)&&Array.isArray(review.ratings),'wrong_snapshot');
 const profiles=new Map(),seen=new Set(),candidates=[],singles=[];
 for(const a of input.profiles){
  if(!profiles.has(a.url))profiles.set(a.url,{...a,works:new Map()});
  const dest=profiles.get(a.url);
  for(const w of a.works)if(!dest.works.has(w.url))dest.works.set(w.url,w);
 }
 for(const r of review.ratings){
  fields(r,'author kind focus reason caution assessments');
  const a=profiles.get(r.author);
  check(a&&!seen.has(a.url),'unknown_or_duplicate_author');seen.add(a.url);
  check(['firsthand','guide','assisted','uncertain','promotion','off_topic'].includes(r.kind)&&[r.focus,r.reason,r.caution].every(s=>clean(s,220))&&Array.isArray(r.assessments));
  const works=[],used=new Set(),passages=new Set();
  for(const item of r.assessments){
   fields(item,'url quality practical');
   const {url,quality,practical}=item,w=a.works.get(url);
   check(w&&!used.has(url)&&integer(quality,3)&&integer(practical,3),'invalid_assessment');
   used.add(url);
   if(quality<2||practical<2)continue;
   check(w.quote&&(w.page||w.chars>=180),'missing_evidence');
   const key=w.quote.normalize('NFKC').replace(/\s/g,'').toLowerCase();
   if(passages.has(key))continue;
   passages.add(key);
   works.push({...w,quality,practical});
  }
  if(!works.length||['promotion','off_topic','uncertain'].includes(r.kind))continue;
  works.sort((a,b)=>b.quality+b.practical-a.quality-a.practical);
  const span=publicationSpan(works);
  const sustained=works.length>=3&&(span.exactDays>=90||span.minimumDays>=90);
  const average=works.reduce((s,w)=>s+w.quality+w.practical,0)/(works.length*6);
  const score=Math.round(50*average+10*Math.min(4,works.length)+(r.kind==='firsthand'?10:r.kind==='guide'?5:0));
  const {kind,focus,reason,caution}=r;
  const entry={name:a.name,url:a.url,...input.plan[a.route],kind,focus,reason,caution,works,span,score,
   tier:sustained?'worth_following':'worth_reading'};
  (works.length>=2?candidates:singles).push(entry);
 }
 const sort=(a,b)=>Number(b.tier==='worth_following')-Number(a.tier==='worth_following')||b.score-a.score||a.url.localeCompare(b.url,'en');
 candidates.sort(sort);singles.sort(sort);
 const recommendations=candidates.slice(0,limit);
 return {version:'social-authors-v1',mode:'host_judgment',humanReviewed:false,autoFollow:false,
  snapshot:review.snapshot,observedAt:input.observedAt,terms:[...new Set(input.plan.map(x=>x.keyword))],
  cards:input.lists.flat().length,profiles:profiles.size,read:[...profiles.values()].reduce((n,a)=>n+a.works.size,0),
  candidates:candidates.length,recommendations,singles,remaining:candidates.slice(limit)};
}
