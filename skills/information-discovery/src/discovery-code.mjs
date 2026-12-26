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
const interest=item=>{
  const words=item.title+' '+item.body;
  return 12*Number(Boolean(candidateRepo(item)))+
    6*Number(/open[- ]source|code (?:is|and|available)|release (?:our|the) code|publicly available/i.test(words))+
    2*Number(/^[\w-]{4,25}:\s/.test(item.title))+
    2*Number(/benchmark|reproduc|simulation|real-world|demonstrations/i.test(words));
};
export async function reviewPapers(profile,input,{clock=Date.now,signal,fetchCode=readCode,beforeGet,afterGet,seen,hidden}={}){
  const papers=input.items.filter(x=>x.academic?.type==='paper');
  if(!papers.length)return;
  for(const paper of papers)paper.assessment={...assessPaper(paper),checkStatus:profile.codeChecks?'outside_budget':'not_requested'};
  if(!profile.codeChecks)return;
  const pool=selectDigest({...profile,limit:100},papers,{now:clock(),seen,hidden}).chosen;
  const ranked=pool.sort((a,b)=>interest(b.item)+b.score-interest(a.item)-a.score);
  const pending=[],groups=new Set();
  // Cover distinct topic phrases before assigning spare checks.
  for(const c of ranked){
    const text=(c.item.title+' '+c.item.body).toLowerCase();
    const hit=profile.keywords.find(w=>text.includes(w));
    if(!groups.has(hit)){pending.push(c);groups.add(hit);}
  }
  for(const c of ranked)if(!pending.includes(c))pending.push(c);
  const checked=new Map(),stats={source:'github',mode:'verification',count:0,lookups:0,readmes:0,received:0,bound:0,failures:0};
  let noSearch=false;
  for(const {item} of pending.slice(0,profile.codeChecks)){
    if(signal?.aborted)throw Error('aborted');
    const original=papers.find(p=>p.url===item.url&&p.capturedAt===item.capturedAt);
    if(!original)continue;
    let mode='lookup',repo=candidateRepo(item);
    async function call(action,value,parseResult){
      mode=action;
      if(mode==='lookup')stats.lookups++;else stats.readmes++;
      let reserved=false,code='ok';
      const url=codeURL(mode,value);
      try{
        const raw=await fetchCode(mode,value,{signal,beforeGet:()=>{beforeGet?.(url);reserved=true;}});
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
        stats.count++;
        repo=await call('lookup',item.academic.id,raw=>selectRepo(item,raw));
        if(!repo){original.assessment.checkStatus='no_unique_repo';continue;}
      }else stats.count++;
      const key=repo.toLowerCase();
      if(!checked.has(key)){
        checked.set(key,null);
        checked.set(key,await call('readme',repo,raw=>readmeReceipt(repo,raw,new Date(clock()).toISOString())));
        stats.received++;
      }
      const readme=checked.get(key);
      if(!readme){original.assessment.checkStatus='unavailable';continue;}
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
        if(mode==='lookup')noSearch=true;else break;
      }
    }
  }
  input.sources.push(stats);
}
