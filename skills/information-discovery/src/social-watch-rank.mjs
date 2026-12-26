import {watchPlan,validateVisit,snapshotId,assert,exact,valid} from './social-watch.mjs';
import {classifyDate} from './social-watch-dates.mjs';

const merge=(old,values)=>[...new Set([...old,...values])];
export function watchTemplate(plan,visit){
 validateVisit(plan,visit);
 return {snapshot:snapshotId({plan,visit}),authors:visit.profiles.map(a=>({
  url:a.url,reason:'',reviews:a.works.map(w=>({url:w.url,kind:'skip',focus:'',reason:'',caution:'',
   relevance:null,quality:null,practical:null}))
 }))};
}
function select(candidates,cap,countByAuthor,passages){
 const result=[],topics=new Set();
 candidates.sort((a,b)=>b.score-a.score||b.time.day.localeCompare(a.time.day)||a.url.localeCompare(b.url,'en'));
 // For equally useful alternatives show different applications of the advice.
 for(const item of candidates){
  if(result.length===cap)break;
  const match=item.quote.normalize('NFKC').toLowerCase().replace(/\s/g,'');
  if(passages.has(match)||topics.has(item.focus)||(countByAuthor.get(item.author)??0)>=2)continue;
  result.push(item);topics.add(item.focus);passages.add(match);
  countByAuthor.set(item.author,(countByAuthor.get(item.author)??0)+1);
 }
 return result;
}

export function rankWatch(state,plan,visit,review){
 assert(snapshotId(watchPlan(state,plan.days))===snapshotId(plan),'stale_watch');
 validateVisit(plan,visit);
 assert(visit.observedAt>state.observedAt,'stale_visit');
 exact(review,'snapshot authors');
 assert(review.snapshot===snapshotId({plan,visit})&&review.authors.length===plan.authors.length,'wrong_review');
 const stats={listed:0,read:0,unseen:0,newPublished:0,seenBefore:0};
 const recent=[],extra=[],authors=[],outcomes=[];
 const next=structuredClone(state);
 const previousOwners=new Map(state.authors.flatMap(a=>a.seen.map(u=>[u,a.url])));
 for(const [i,a] of visit.profiles.entries()){
  const old=plan.authors[i],r=review.authors[i],target=next.authors[i];
  exact(r,'url reason reviews');
  assert(a.url===r.url&&a.works.length===r.reviews.length&&valid(r.reason),'wrong_author_review');
  const prior=new Set(old.seen),read=new Set(old.read),sent=new Set(old.delivered);
  assert(a.listed.every(u=>!previousOwners.has(u)||previousOwners.get(u)===a.url),'ownership_changed');
  const unseen=a.listed.filter(u=>!prior.has(u)).length;
  authors.push({name:old.name,url:a.url,status:a.status,reason:r.reason,listed:a.listed.length,read:a.works.length,unseen,baselineAt:old.baselineAt});
  stats.listed+=a.listed.length;stats.read+=a.works.length;stats.unseen+=unseen;
  for(const [j,w] of a.works.entries()){
   const v=r.reviews[j];
   exact(v,'url kind focus reason caution relevance quality practical');
   assert(w.url===v.url&&['firsthand','guide','opportunity','skip'].includes(v.kind),'wrong_work');
   const time=classifyDate(w.date,w.at,plan.baselineAt,plan.days);
   if(read.has(w.url))stats.seenBefore++;
   const novelty=prior.has(w.url)?'known':time.after===true?'new':'discovered';
   if(novelty==='new')stats.newPublished++;
   const row={url:w.url,author:old.url,novelty,time,previouslyRead:read.has(w.url),decision:'skipped'};
   outcomes.push(row);
   if(v.kind==='skip'){
    assert(valid(v.reason)&&!v.focus&&!v.caution&&[v.relevance,v.quality,v.practical].every(n=>n===null),'skip_reason');
    continue;
   }
   assert(w.quote&&(w.page||w.chars>=180)&&valid(v.focus,45)&&valid(v.reason)&&valid(v.caution),'missing_support');
   const values=[v.relevance,v.quality,v.practical];
   assert(values.every(n=>Number.isInteger(n)&&n>=0&&n<=3),'invalid_rating');
   if(sent.has(w.url)){row.decision='already_delivered';continue}
   if(time.window==='old'){row.decision='outside_window';continue}
   if(Math.min(...values)<2||values.reduce((s,n)=>s+n,0)<7){row.decision='low_value';continue}
   if(time.window!=='recent'&&!(time.kind==='edited'&&time.day)){row.decision='date_uncertain';continue}
   const score=v.relevance*4+v.quality*3+v.practical*4+(novelty==='new'?9:read.has(w.url)?0:4);
   const item={...v,author:old.url,name:old.name,title:w.title,date:w.date,quote:w.quote,page:w.page,
    previouslyRead:row.previouslyRead,time,novelty,score};
   row.decision='reserve';
   (time.window==='recent'?recent:extra).push(item);
  }
  // Do not drop old entries when the homepage truncates or fails to load.
  target.seen=merge(old.seen,a.listed);
  target.read=merge(old.read,a.works.map(w=>w.url));
  if(a.status==='ok')target.baselineAt=visit.observedAt;
 }
 const counts=new Map(),passages=new Set();
 const recommendations=select(recent,10,counts,passages);
 const supplements=select(extra,Math.min(4,10-recommendations.length),counts,passages);
 for(const item of [...recommendations,...supplements]){
  next.authors.find(a=>a.url===item.author).delivered.push(item.url);
  outcomes.find(w=>w.url===item.url).decision=item.time.window==='recent'?'recommended':'supplement';
 }
 next.observedAt=visit.observedAt;
 const report={version:'social-watch-v1',mode:'host_judgment',autoFollow:false,subscription:false,
  terms:state.terms,observedAt:visit.observedAt,baselineAt:plan.baselineAt,days:plan.days,
  stats,authors,recommendations,supplements,outcomes};
 return {state:next,report};
}
