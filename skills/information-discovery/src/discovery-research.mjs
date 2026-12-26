// Anonymous, fixed-publisher GETs. A digest never accepts a transport URL,
// follows a result link, downloads a paper, or executes repository code.
import {request} from 'node:https';
import {DatabaseSync} from 'node:sqlite';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {mkdirSync,lstatSync} from 'node:fs';
import {openalexURL,parseOpenAlex} from './discovery-openalex.mjs';
import {randomUUID,createHash} from 'node:crypto';
import {arxivURL,arxivRSSURL,parseArxiv,parseArxivRSS} from './discovery-arxiv.mjs';
import {githubURL,parseGithub} from './discovery-github.mjs';

const problem=code=>Object.assign(new Error(code),{code});
export function researchRoute(spec) {
  if(!spec || Object.getPrototypeOf(spec)!==Object.prototype) throw problem('source_not_allowed');
  const {source,...args}=spec;
  const url=source==='arxiv' ? (Object.hasOwn(args,'category') ? arxivRSSURL(args) : arxivURL(args)) :
    source==='openalex' ? openalexURL(args) : source==='github' ? githubURL(args) : null;
  if(typeof url!=='string')throw problem('source_not_allowed');
  const u=new URL(url);
  if(u.protocol!=='https:' || u.username || u.password || u.hash || u.port ||
      !['api.github.com','export.arxiv.org','rss.arxiv.org','api.openalex.org'].includes(u.hostname))throw problem('source_not_allowed');
  return {url,spec,provider:source};
}

export function reviewResearch(list) {
  if(!Array.isArray(list) || list.length>3)throw problem('source_not_allowed');
  const routes=list.map(researchRoute);
  if(new Set(routes.map(r=>r.url)).size!==routes.length || routes.filter(r=>r.provider==='arxiv').length>1)
    throw problem('source_not_allowed');
  return routes;
}

export function researchError(error){
  const code=error?.code;
  return typeof code==='string' && /^(?:source_[a-z_]{1,32}|feed_parser_unavailable)$/.test(code)?code:'source_read_failed';
}

const iso=t=>new Date(t).toISOString();
const homeCache=()=>join(homedir(),'.cache','information-discovery');
const hour=3600000;
export function retryUntil(headers={},now=Date.now()) {
  const retry=String(headers['retry-after']??'').trim();
  const delay=/^\d+$/.test(retry)?now+Number(retry)*1000:Date.parse(retry);
  const reset=headers['x-ratelimit-remaining']==='0'?Number(headers['x-ratelimit-reset'])*1000:0;
  const times=[delay,reset].filter(t=>Number.isSafeInteger(t)&&t>now&&t<8.64e15);
  return times.length ? Math.max(now+3200,...times) : now+hour;
}
export function failureDetails(err) {
  const next=err?.retryAt;
  return {error:researchError(err),...(Number.isSafeInteger(next)&&next>0&&next<8.64e15?{retryAt:iso(next)}:{})};
}
const limited=(code,retryAt)=>Object.assign(problem(code),{retryAt});
function safeDb(folder,name){
  mkdirSync(folder,{mode:0o700,recursive:true});
  const file=join(folder,name);
  if(!lstatSync(folder).isDirectory() || (lstatSync(file,{throwIfNoEntry:false})&&!lstatSync(file).isFile()))throw problem('source_gate_unavailable');
  const db=new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout=3000');
  return db;
}

// One process-shared lease per service, plus a separate rolling GitHub search budget.
export async function providerGate(provider,read,{folder=homeCache(),clock=Date.now,search=false,beforeGet}={}) {
  const db=safeDb(folder,'limits.sqlite');
  const token=randomUUID(),bucket=search?'github-search':provider;
  try {
    db.exec('CREATE TABLE IF NOT EXISTS gates(name TEXT PRIMARY KEY,until_ms INTEGER,token TEXT); CREATE TABLE IF NOT EXISTS usage(name TEXT,at_ms INTEGER);');
    db.exec('BEGIN IMMEDIATE');
    const now=clock();
    db.prepare('DELETE FROM usage WHERE at_ms<=?').run(now-hour);
    const blocked=db.prepare('SELECT MAX(until_ms) t FROM gates WHERE name IN (?,?)').get(provider,bucket).t??0;
    const usage=db.prepare('SELECT COUNT(*) n,MIN(at_ms) firstAt FROM usage WHERE name=? AND at_ms>?');
    const total=usage.get(provider,now-hour);
    const searches=search?usage.get(bucket,now-60000):null;
    const retryAt=Math.max(blocked,total.n>=55?total.firstAt+hour:0,searches?.n>=8?searches.firstAt+60000:0);
    if(retryAt>now) {
      db.exec('ROLLBACK');
      throw limited('source_cooldown',retryAt);
    }
    try {beforeGet?.();}
    catch(error){db.exec('ROLLBACK');throw error;}
    db.prepare('INSERT OR REPLACE INTO gates VALUES(?,?,?)').run(provider,now+45000,token);
    const mark=db.prepare('INSERT INTO usage VALUES(?,?)');
    mark.run(provider,now);
    if(search)mark.run(bucket,now);
    db.exec('COMMIT');
    let pause=0;
    try {return await read();}
    catch(error){
      if(error?.code==='source_rate_limited' || error?.code==='source_retry_later'){
        const at=error.retryAt??clock()+hour;
        if(search) db.prepare('INSERT OR REPLACE INTO gates VALUES(?,?,?)').run(bucket,at,token);
        else pause=at;
      }
      throw error;
    } finally {
      db.prepare('UPDATE gates SET until_ms=? WHERE name=? AND token=?').run(
        Math.max(clock()+(provider==='arxiv'?3200:0),pause),provider,token);
    }
  } finally {db.close();}
}

async function getDocument(url,signal,meta={}) {
  const host=new URL(url).hostname,github=host==='api.github.com',json=github||host==='api.openalex.org';
  const timeout=AbortSignal.timeout(20000);
  const stop=signal?AbortSignal.any([timeout,signal]):timeout;
  return new Promise((resolve,reject)=>{
    const fail=code=>reject(problem(code));
    const req=request(url,{method:'GET',agent:false,signal:stop,headers:{
      'User-Agent':'Information-Discovery/1.0 (+https://github.com/JIAHao167/social-quick)',
      'Accept':github?'application/vnd.github+json':json?'application/json':'application/atom+xml, application/xml, text/xml',
      'Accept-Encoding':'identity'
    }},res=>{
      const ct=(res.headers['content-type']||'').split(';')[0].trim().toLowerCase();
      const status=res.statusCode;
      if(status!==200) {
        res.destroy();
        if(status===429 || status===403 && (res.headers['x-ratelimit-remaining']==='0'||res.headers['retry-after']) ||
            status===503 && res.headers['retry-after'])
          return reject(limited(status===503?'source_retry_later':'source_rate_limited',retryUntil(res.headers)));
        return fail(status===403?'source_forbidden':status===404?'source_not_found':'source_http_error');
      }
      if((json?!['application/json','application/vnd.github+json'].includes(ct):!['application/atom+xml','application/xml','text/xml'].includes(ct)) ||
        res.headers['content-encoding']&&res.headers['content-encoding']!=='identity') {
        res.destroy();return fail('source_content_type');
      }
      if(/(?:^|,)\s*(?:no-store|private)\b/i.test(res.headers['cache-control']||'')){
        res.destroy();return fail('source_cache_forbidden');
      }
      meta.cacheable=!/\b(?:no-cache|must-revalidate)\b/i.test(res.headers['cache-control']||'');
      const chunks=[];let size=0;
      res.on('data',buf=>{
        size+=buf.length;
        if(size>2000000){fail('source_size_limit');res.destroy();return;}
        chunks.push(buf);
      });
      res.on('error',()=>fail('source_network_error'));
      res.on('end',()=>{
        if(!res.complete) return fail('source_incomplete');
        try {resolve(new TextDecoder('utf8',{fatal:true}).decode(Buffer.concat(chunks)));}
        catch{fail('source_invalid_response');}
      });
    });
    req.on('error',()=>fail(signal?.aborted?'source_cancelled':timeout.aborted?'source_timeout':'source_network_error'));
    req.end();
  });
}

function tagged(items,details){
  Object.defineProperty(items,'access',{value:details,configurable:true});
  return items;
}

// Cache only public arXiv Atom documents. Reparse them on each use, keeping
// original observation times. Never treat an error or private response as an empty feed.
export async function arxivSnapshot(spec,{folder=homeCache(),clock=Date.now,transport=getDocument,signal,beforeGet}={}) {
  const {provider,url}=researchRoute(spec);
  if(provider!=='arxiv')throw problem('source_not_allowed');
  const key=createHash('sha256').update(url).digest('hex');
  const parse=Object.hasOwn(spec,'category')?parseArxivRSS:parseArxiv;
  const db=safeDb(folder,'arxiv.sqlite');
  try {
    db.exec('CREATE TABLE IF NOT EXISTS documents(k TEXT PRIMARY KEY,observed INTEGER,raw TEXT)');
    const now=clock();
    db.prepare('DELETE FROM documents WHERE observed<? OR observed>?').run(now-7*24*hour,now);
    const saved=db.prepare('SELECT observed,raw FROM documents WHERE k=?').get(key);
    let prior=null;
    if(saved)try {prior=await parse(saved.raw,iso(saved.observed));} catch {db.prepare('DELETE FROM documents WHERE k=?').run(key);}
    const cache=err=>tagged(prior,{access:err?'stale_cache':'cache',observedAt:iso(saved.observed),
      ...(err?failureDetails(err):{refreshAt:iso(saved.observed+24*hour)})});
    if(prior && now-saved.observed<24*hour)return cache();
    try {
      return await providerGate('arxiv',async()=>{
        const meta={};
        const raw=await transport(url,signal,meta);
        const at=clock(),items=await parse(raw,iso(at));
        if(meta.cacheable!==false) {
          db.prepare('INSERT OR REPLACE INTO documents VALUES(?,?,?)').run(key,at,raw);
          db.exec('DELETE FROM documents WHERE k NOT IN (SELECT k FROM documents ORDER BY observed DESC LIMIT 32)');
        } else db.prepare('DELETE FROM documents WHERE k=?').run(key);
        return tagged(items,{access:'live',observedAt:iso(at)});
      },{folder,clock,beforeGet:()=>{
        if(signal?.aborted)throw problem('source_cancelled');
        beforeGet?.();
      }});
    }catch(e){
      if(prior && ['source_cooldown','source_rate_limited','source_retry_later','source_network_error','source_timeout','source_http_error'].includes(e.code))return cache(e);
      throw e;
    }
  }finally{db.close();}
}

export async function readResearch(spec,{signal,beforeGet}={}) {
  const {provider,url}=researchRoute(spec);
  if(provider==='arxiv')return arxivSnapshot(spec,{signal,beforeGet});
  const raw=await providerGate(provider,()=>getDocument(url,signal),{search:provider==='github'&&!!spec.query,
    beforeGet:()=>{if(signal?.aborted)throw problem('source_cancelled');beforeGet?.();}});
  const at=new Date().toISOString(),{source,...options}=spec;
  const items=provider==='openalex'?parseOpenAlex(raw,at,options):parseGithub(raw,at,options);
  return tagged(items,{access:'live',observedAt:at});
}

// Only accept the two narrow GitHub API paths that are constructed below.
export function codeURL(mode,value) {
  if(mode==='readme'){
    const route=githubURL({repo:value});
    return new URL('readme',route).href;
  }
  if(mode!=='lookup'||typeof value!=='string'||!/^\d{2}(?:0[1-9]|1[0-2])\.\d{4,5}$/.test(value))throw problem('source_not_allowed');
  return 'https://api.github.com/search/repositories?'+new URLSearchParams({q:'"'+value+'" in:readme archived:false is:public',per_page:'25'});
}
export function readCode(mode,value,{signal,beforeGet}={}){
  const url=codeURL(mode,value);
  return providerGate('github',()=>getDocument(url,signal),{search:mode==='lookup',beforeGet:()=>{
    if(signal?.aborted)throw problem('source_cancelled');
    beforeGet?.(url);
  }});
}

export function researchStatus(items,spec) {
  return {source:spec.source,...(spec.query?{query:spec.query}:{}),mode:spec.repo?'releases':spec.category?'category':'search',count:items.length,
    withDate:items.filter(i=>i.publishedAt).length,observedAt:items[0]?.capturedAt??null,...items.access};
}
