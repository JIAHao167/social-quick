// GitHub matching is optional. Only a validated, public GitHub API path is
// fetched, never a URL supplied by a paper, repository or README.
import {createHash} from 'node:crypto';
import {assessPaper,candidateRepo} from './discovery-evidence.mjs';
import {codeURL,readCode,failureDetails} from './discovery-research.mjs';
import {selectDigest} from './social-digest.mjs';
const check=ok=>{if(!ok)throw Object.assign(Error('source_invalid_response'),{code:'source_invalid_response'});};
const parse=raw=>{try{return JSON.parse(raw);}catch{check(false);}};
const matchKey=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
const collection=/(?:awesome|survey|arxiv[-_]?daily|papers?[-_](?:list|daily|radar|tracker|reading)|(?:daily|awesome)[-_]?(?:arxiv|paper)|digest|reading[-_]list)/i;
export function selectRepo(item,raw){
  const data=parse(raw);
  check(data?.incomplete_results===false && Number.isSafeInteger(data.total_count) && Array.isArray(data.items)
    && data.items.length<=25 && data.total_count>=data.items.length && (data.total_count===0||data.items.length));
  const choices=[];
  const topic=matchKey(item.title.split(':')[0]);
  for(const row of data.items){
    const repo=row?.full_name;
    if(typeof repo!=='string'||row.private!==false||row.archived!==false||row.fork!==false||
      row.html_url!=='https://github.com/'+repo||collection.test(repo))continue;
    try {codeURL('readme',repo);}catch {continue;}
    const name=matchKey(repo.split('/')[1]);
    const description=matchKey(String(row.description??'').slice(0,500));
    const score=topic.length>=4 && (name===topic||description.includes(matchKey(item.title)))?4:
      topic.length>=4 && (name.includes(topic)||topic.includes(name)&&name.length>=5)?2:0;
    choices.push({repo,score});
  }
  choices.sort((a,b)=>b.score-a.score);
  return choices.length && (choices.length===1 || choices[0].score>choices[1].score)?choices[0].repo:null;
}
export function readmeReceipt(repo,raw,capturedAt){
  codeURL('readme',repo);
  const data=parse(raw);
  check(data?.type==='file' && data.encoding==='base64' && typeof data.content==='string' &&
    data.size>0 && data.size<=800000 && typeof data.sha==='string' && /^[a-f0-9]{40}$/.test(data.sha) &&
    /^readme(?:\.[a-z0-9.-]+)?$/i.test(data.name) && typeof data.html_url==='string' &&
    data.html_url.toLowerCase().startsWith('https://github.com/'+repo.toLowerCase()+'/blob/'));
  const bytes=Buffer.from(data.content,'base64');
  check(bytes.length===data.size&&bytes.toString('base64')===data.content.replace(/\s+/g,''));
  // Check identity of the returned Git blob. Never run a command from the readme.
  check(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')===data.sha);
  let text;
  try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{check(false);}
  check(text.trim()&&!text.includes('\0'));
  return {repo,text,sha:data.sha,capturedAt};
}
// Only local queue entries can supply earlier evidence. A new observation
// time alone doesn't invalidate a receipt; a changed version or abstract does.
const evidenceKey=p=>JSON.stringify([p.url,p.academic.id,p.academic.version,p.academic.provider,
  p.academic.updatedAt,p.academic.repoHint,p.title,p.body]);
export async function reviewPapers(profile,input,{clock=Date.now,signal,fetchCode=readCode,beforeGet,afterGet,seen,hidden,learning,backlog=[]}={}){
  const all=input.items.concat(backlog);
  const papers=all.filter(x=>x.academic?.type==='paper');
  if(!papers.length)return;
  const previous=new Map();
  if(profile.codeChecks)for(const p of backlog){
    const a=p.assessment;
    if(p.academic?.type==='paper' && a?.checkStatus==='readme' && a.readmeSha && Date.parse(a.readmeCapturedAt)<=clock())
      previous.set(evidenceKey(p),a);
  }
  for(const paper of papers){
    const prior=previous.size && previous.get(evidenceKey(paper));
    paper.assessment=prior?{...prior,reused:true}:{...assessPaper(paper),checkStatus:profile.codeChecks?'outside_budget':'not_requested'};
  }
  if(!profile.codeChecks)return;
  // selectDigest copies rows, retaining their assessment references. These
  // identify the exact winning observation even for duplicate URLs/timestamps.
  const originals=new Map(papers.map(p=>[p.assessment,p]));
  const initial=all.map(x=>({...x}));
  const {chosen}=selectDigest(profile,initial,{now:clock(),seen,hidden,learning});
  const picks=chosen.filter(c=>c.item.academic?.type==='paper');
  const pending=picks.filter(c=>!c.item.assessment.reused);
  const checked=new Map(),stats={source:'github',mode:'verification',count:0,lookups:0,readmes:0,received:0,bound:0,failures:0};
  stats.reused=picks.length-pending.length;
  let noSearch=false,blocked=null;
  for(const {item} of pending.slice(0,profile.codeChecks)){
    if(signal?.aborted)throw Error('aborted');
    const original=originals.get(item.assessment);
    if(blocked){original.assessment.checkStatus=blocked;continue;}
    let mode='lookup',repo=candidateRepo(item);
    let counted=false;
    function count(){if(!counted){stats.count++;counted=true;}}
    async function call(action,value,parseResult){
      mode=action;
      let reserved=false,code='ok';
      const url=codeURL(mode,value);
      function noteRequest(){
        count();
        if(mode==='lookup')stats.lookups++;else stats.readmes++;
      }
      try{
        const raw=await fetchCode(mode,value,{signal,beforeGet:()=>{beforeGet?.(url);reserved=true;noteRequest();}});
        if(!reserved)noteRequest();
        return parseResult(raw);
      }catch(e){code=failureDetails(e).error;throw e;}
      finally{if(reserved)afterGet?.(url,code);}
    }
    try{
      if(!repo){
        if(noSearch || !/^\d{4}\.\d{4,5}$/.test(item.academic.id)){
          original.assessment.checkStatus=noSearch?'cooldown':'unsupported_id';
          continue;
        }
        repo=await call('lookup',item.academic.id,raw=>selectRepo(item,raw));
        if(!repo){original.assessment.checkStatus='no_unique_repo';continue;}
      }
      const key=repo.toLowerCase();
      if(!checked.has(key)){
        checked.set(key,null);
        checked.set(key,await call('readme',repo,raw=>readmeReceipt(repo,raw,new Date(clock()).toISOString())));
        stats.received++;
      }
      const readme=checked.get(key);
      if(!readme){original.assessment.checkStatus='unavailable';continue;}
      count();
      const candidate={...item,academic:{...item.academic,repoHint:repo}};
      const assessment=assessPaper(candidate,readme);
      original.assessment={...assessment,checkStatus:'readme',bindingSource:candidateRepo(item)?'abstract_or_index':'arxiv_id_search'};
      if(assessment.bound)stats.bound++;
    }catch(e){
      const problem=failureDetails(e);
      if(e?.digestError==='stopped')throw e;
      original.assessment.checkStatus='unavailable';
      stats.failures++;
      Object.assign(stats,problem);
      input.issues.push('GitHub 论文关联核对未完成（'+problem.error+'），不推定已有配套代码');
      if(['source_rate_limited','source_cooldown','source_retry_later','source_monthly_budget'].includes(problem.error)){
        if(mode==='lookup' && problem.error!=='source_monthly_budget')noSearch=true;
        else blocked=problem.error==='source_monthly_budget'?'outside_budget':'cooldown';
        original.assessment.checkStatus=blocked??'cooldown';
      }
    }
  }
  input.sources.push(stats);
  return {initial,originals};
}

// Reapply the current clock, hidden list and delivery history at publication.
// Keep membership based on the full pre-check ranking. A README bonus can
// reorder those picks, but author diversity mustn't displace a checked paper
// with one for which the last check has already been spent.
export function selectReviewedDigest(profile,items,options,review){
  if(!review)return selectDigest(profile,items,options);
  const {initial,originals}=review;
  const result=selectDigest(profile,initial,options);
  const restore=item=>originals.get(item.assessment)??item;
  const selectedBeforeChecks=result.chosen;
  const selected=selectedBeforeChecks.map(c=>restore(c.item));
  result.chosen=selectDigest(profile,selected,options).chosen;
  if(result.report.learning){
    // Both arms freeze membership before checks. Reuse exactly the evidence
    // available in this run, never charge for extra counterfactual checks.
    const neutral={...options,learning:undefined};
    const control=selectDigest(profile,initial,neutral).chosen.map(c=>restore(c.item));
    const baseline=selectDigest(profile,control,neutral).chosen;
    result.report.baseline=baseline.map(c=>({url:c.pick.url,title:c.pick.title,score:c.score}));
    const ranks=new Map(baseline.map((c,i)=>[c.pick.url,i+1]));
    const changed=new Map(result.chosen.map(c=>[c.pick.url,c.pick.personalization?.delta]));
    for(const c of result.chosen)c.pick.baseRank=ranks.get(c.pick.url)??null;
    for(const {pick} of selectedBeforeChecks){
      const delta=changed.get(pick.url);
      if(delta!==undefined)result.report.learning.adjusted+=Number(!!delta)-Number(!!pick.personalization?.delta);
    }
    result.report.notes.push('两榜先选名单，再用本次实际取得的代码证据调整各自榜内顺序。未额外核查基础榜。');
  }
  result.report.picks=result.chosen.map(c=>c.pick);
  const reused=result.report.picks.filter(p=>p.assessment?.reused).length;
  if(reused)result.report.notes.push(reused+' 篇沿用历史 README 记录，原核查时间见明细。');
  result.backlog=result.backlog.map(restore);
  return result;
}
