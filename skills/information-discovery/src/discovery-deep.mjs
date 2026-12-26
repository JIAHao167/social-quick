// Host-assisted paper review. Only --collect does network I/O. This module
// checks the consistency of host-supplied records, not their authenticity.
import {digestProfile,hash,localDay,requireDigest as check,selectDigest} from './social-digest.mjs';
import {githubURL} from './discovery-github.mjs';

const abs=id=>'https://arxiv.org/abs/'+id;
const validID=id=>typeof id==='string' && /^\d{2}(?:0[1-9]|1[0-2])\.\d{4,5}$/.test(id);
const key=s=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const unsafe=/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]|\b(?:secret|token|cookie|password|api[_-]?key)\s*[:=]|github_pat_|\bbearer\s+\S+/i;
function text(v,max=500,min=1){
  check(typeof v==='string'&&v.trim().length>=min&&v.length<=max&&!unsafe.test(v),'invalid_text');
  return v.replace(/\s+/g,' ').trim();
}
function date(value,now) {
  const ms=Date.parse(value);
  check(typeof value==='string'&&/^\d{4}-\d\d-\d\d$/.test(value)&&Number.isFinite(ms)&&
    new Date(ms).toISOString().startsWith(value)&&value<=localDay(now),'invalid_submission_date');
  return value;
}
function instant(value,now){
  check(typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)&&
    Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,19)===value.slice(0,19)&&
    Date.parse(value)<=now,'invalid_time');
  return Date.parse(value);
}
function webPaper(record,now){
  const {id,version}=record;
  check(validID(id)&&Number.isSafeInteger(version)&&version>=1&&version<=999,'invalid_identity');
  const submitted=record.submittedAt?localDay(instant(record.submittedAt,now)):date(record.submitted,now);
  if(record.submittedAt&&record.submitted)check(submitted===record.submitted,'conflicting_submission_date');
  const observed=instant(record.observedAt,now);
  check(localDay(observed)>=submitted && (!record.submittedAt||observed>=Date.parse(record.submittedAt)),'invalid_read_time');
  const body=text(record.excerpt,5000,40);
  return {title:text(record.title,500,8),body,url:abs(id),publishedAt:submitted,author:null,
    source:'arXiv · Codex',quality:0.7,kind:'feed',quote:body.slice(0,120),
    capturedAt:new Date(observed).toISOString(),coverage:'宿主核对首发与摘要',
    academic:{id,version,submittedAt:record.submittedAt??null,type:'paper',provider:'host',updatedAt:null}};
}

// Preserve raw index counts. Host confirmation replaces the index date, never
// an inferred date from the ID. All candidate streams share the same filters.
function prepare({pool,web=[],queries=[]},now){
  const profile=digestProfile(pool.profile);
  check(profile.academic?.length&&profile.academic.every(s=>s.source==='arxiv'||s.source==='openalex')&&
    !profile.feeds.length&&!profile.kinds.length,'paper_sources_only');
  check(Array.isArray(pool.items)&&pool.items.length<=1200&&Array.isArray(web)&&web.length<=40&&
    Array.isArray(queries)&&queries.length<=12,'invalid_pool');
  const index=new Map(),host=new Map();
  for(const row of pool.items){
    const id=row.academic?.id;
    check(validID(id)&&row.academic.type==='paper'&&[abs(id),abs(id)+'v'+row.academic.version].includes(row.url)
      && Date.parse(row.capturedAt)<=now,'invalid_index_item');
    if(!index.has(id)||row.academic.provider!=='openalex')index.set(id,row);
  }
  for(const record of web){
    const next=webPaper(record,now);
    const prior=index.get(record.id);
    check(!host.has(record.id)&&(!prior||key(prior.title)===key(next.title)),'paper_identity_conflict');
    host.set(record.id,next);
  }
  const merged=new Map([...index,...host]);
  // The calendar window includes today. Unknown index dates remain unknown.
  const floor=profile.maxAgeDays?Date.parse(localDay(now))-(profile.maxAgeDays-1)*86400000:-Infinity;
  const rows=[...merged.values()].filter(row=>!host.has(row.academic.id)||Date.parse(row.publishedAt)>=floor);
  const {chosen,report}=selectDigest({...profile,limit:rows.length},rows,{now});
  const candidates=chosen.map(({item,score})=>({
    id:item.academic.id,title:item.title,url:abs(item.academic.id),
    score:Number(score.toFixed(2)),submitted:host.has(item.academic.id)?item.publishedAt:null,
    channels:[index.get(item.academic.id)?.source,host.has(item.academic.id)?'host':null].filter(Boolean),
    excerpt:item.body.slice(0,420)
  }));
  const added=[...host.keys()].filter(id=>!index.has(id)).length;
  return {profile,host,output:{sources:pool.sources,issues:pool.issues,queries:queries.map(q=>text(q,220)),
    counts:{indexRecords:pool.items.length,indexUnique:index.size,hostRecords:web.length,added,
      unique:merged.size,eligible:report.counts.matched},candidates}};
}
export function shortlist(input,now=Date.now()){
  return prepare(input,now).output;
}

// Each finding carries a location and an exact excerpt from a host-read
// passage. Save a fingerprint rather than redistributing the whole passage.
function citation(part,url){
  check(part?.url===url,'wrong_evidence_source');
  const passage=text(part?.passage,20000,6),quote=text(part?.quote,180,6);
  check(passage.includes(quote),'quote_mismatch');
  return {url,location:text(part.location,120),quote,digest:hash(passage)};
}
function githubLink(value) {
  githubURL({repo:value});
  check(!/(^|\/)(?:awesome[-_.]|paper[s]?[-_.]?(?:list|daily)|arxiv[-_.]?daily)/i.test(value),'collection_not_implementation');
  return 'https://github.com/'+value;
}
function projectPage(raw){
  const url=new URL(raw);
  check(/^https:\/\/[a-z\d-]+\.github\.io\/[a-z\d._/-]*$/i.test(raw)&&url.href===raw,'invalid_project_link');
  return raw;
}
function implementation(code,paper,full){
  const empty={linked:false};
  if(!code)return {...empty,status:'not_checked'};
  if(!code.repo){
    if(!code.project)return {...empty,status:'unverified',reason:text(code.reason)};
    const project=projectPage(code.project);
    check([paper.url,full].includes(code.from)&&Array.isArray(code.targets)&&code.targets.includes(project),'invalid_link_source');
    return {...empty,status:'unverified',project,reason:text(code.reason),evidence:citation(code.statusNote,project)};
  }
  const url=githubLink(code.repo);
  check(code.readme?.url===url,'wrong_repo');
  const repo=citation(code.readme,url);
  const landing=code.project?projectPage(code.project):null;
  const anchor=landing??url;
  const label=citation(code.link,landing??code.from);
  const implementation=/\b(?:code|implementation|github|repository|repo|software)\b|代码|实现/i;
  const unrelated=/\b(?:baselines?|dependencies|dependency|related work|comparison|external libraries|references?|bibliography|citation|third[- ]party|unrelated|coming soon|to be released)\b|基线|依赖|引用|即将发布/i;
  if(code.role!=='implementation'||!implementation.test(label.quote)||unrelated.test(label.quote))
    return {...empty,status:'unverified',reason:'缺少明确的论文实现声明'};
  // Link targets must have been opened and recorded, not inferred from text.
  const edge=code.from;
  check([paper.url,full,landing].filter(Boolean).includes(edge),'invalid_link_source');
  check(Array.isArray(code.targets)&&code.targets.length<=12,'invalid_link_targets');
  const targets=code.targets;
  const unique=(list,target)=>Array.isArray(list)&&list.length<=12&&
    list.filter(v=>typeof v==='string'&&v.startsWith('https://github.com/')).length===1&&list.includes(target);
  const paired=edge===landing && targets.includes(paper.url) && unique(targets,url);
  const directed=edge!==landing && targets.includes(anchor) &&
    (landing?unique(code.projectTargets,url):unique(targets,url));
  const denied=/\b(?:placeholder|(?:code|dataset) soon|coming soon|will be released|not (?:yet )?(?:released|available)|unrelated|paper list)\b/i;
  const entry=text(code.entry,160,4);
  check(text(code.readme.passage,20000).includes(entry),'entry_not_found');
  if(!(paired||directed)||denied.test(code.readme.passage))
    return {...empty,status:'unverified',reason:'缺少明确来源链或实现尚未发布'};
  return {linked:true,status:'host_link_checked',url,from:edge,project:landing,entry,
    scope:text(code.scope,250,6),linkEvidence:label,evidence:repo};
}

// Numeric credit needs matching values in the experimental passage, not
// just a table number, reference or section locator. No unit conversion.
function matchesNumbers(comparison,quote,passage){
  const values=s=>(s??'').replace(/(?:table|fig(?:ure)?\.?|section|图|表|§)\s*\d+(?:\.\d+)*/gi,' ')
    .replace(/【[^】]*】|\[\d+(?:,\s*\d+)*\]/g,' ').replace(/(?<=\d),(?=\d{3}\b)/g,'')
    .match(/-?\d+(?:\.\d+)?/g)??[];
  const claims=values(comparison),displayed=values(quote),available=values(passage);
  return claims.length>0&&claims.some(n=>displayed.includes(n))&&claims.every(n=>available.includes(n));
}

function evaluate(r,paper,now){
  const id=paper.academic.id,version=paper.academic.version;
  const full='https://arxiv.org/'+(r.format==='pdf'?'pdf':'html')+'/'+id+'v'+version;
  const capturedAt=text(r.observedAt,30);
  check(localDay(instant(capturedAt,now))>=paper.publishedAt,'invalid_read_time');
  check((r.format==='html'||r.format==='pdf')&&r.url===full,'wrong_fulltext_version');
  const method=citation(r.method,full),result=citation(r.result,full);
  check(method.quote!==result.quote&&method.location!==result.location&&
    !/abstract|摘要/i.test(method.location+' '+result.location),'insufficient_sections');
  const baseline=r.comparison?text(r.comparison,350,8):null;
  const checks=implementation(r.code,paper,full);
  const metric=matchesNumbers(baseline,result.quote,r.result.passage);
  check(!baseline||!/\d/.test(baseline)||metric,'comparison_numbers_not_found');
  const contribution=text(r.contribution,400,8);
  const limitation=text(r.limitation,400,8),firstStep=text(r.firstStep,350,8);
  const task=text(r.task,80),fit=text(r.fit,260,6);
  check(['offline','simulation','hardware','unknown'].includes(r.minimum),'invalid_minimum');
  const score={method:1,comparison:baseline?1:0,measured:metric?1:0,linked:checks.linked?1:0,
    reusable:checks.linked&&['offline','simulation'].includes(r.minimum)?1:0};
  return {id,title:paper.title,url:paper.url,submitted:paper.publishedAt,submittedAt:paper.academic.submittedAt,version,observedAt:capturedAt,
    coverage:'fulltext_sections',task,fit,method,result,
    innovation:{contribution,comparison:baseline,level:metric?'有定量对照':baseline?'有对照说明':'方法线索',priorityEstablished:false},
    code:checks,reproduction:{minimum:r.minimum,firstStep,limitation,executed:false},
    evidencePoints:score,points:Object.values(score).reduce((a,b)=>a+b,0)};
}

export function review(input,now=Date.now()){
  const {host,profile,output}=prepare(input,now);
  const {reviews}=input;
  check(Array.isArray(reviews)&&reviews.length<=10&&
    new Set(reviews.map(r=>r.id)).size===reviews.length,'invalid_reviews');
  check(reviews.filter(r=>r.code).length<=(profile.codeChecks??0),'code_budget_exceeded');
  const eligible=new Set(output.candidates.map(r=>r.id));
  const reviewed=reviews.map(r=>{
    check(host.has(r.id)&&eligible.has(r.id),'unconfirmed_or_excluded');
    return evaluate(r,host.get(r.id),now);
  });
  // Host nominates for fit. Evidence breaks ties before recency. No placeholders.
  reviewed.sort((a,b)=>b.points-a.points||b.submitted.localeCompare(a.submitted)||a.id.localeCompare(b.id));
  const picks=[],tasks=new Set();
  while(reviewed.length&&picks.length<profile.limit){
    const next=reviewed.findIndex(r=>r.points===reviewed[0].points&&!tasks.has(key(r.task)));
    const [item]=reviewed.splice(Math.max(0,next),1);
    tasks.add(key(item.task));picks.push(item);
  }
  const counts={...output.counts,reviewed:reviews.length,selected:picks.length,
    checked:picks.filter(p=>p.code.status!=='not_checked').length,linked:picks.filter(p=>p.code.linked).length};
  return {title:profile.title,asOf:new Date(now).toISOString(),mode:'host_judgment',
    scope:'宿主提供的正文片段与仓库证据，未验证首创性，未运行代码。',counts,
    sources:output.sources,queries:output.queries,issues:output.issues,
    status:picks.length===profile.limit&&(!profile.codeChecks||counts.linked===picks.length)&&!output.issues?.length?'ok':'partial',
    picks};
}
