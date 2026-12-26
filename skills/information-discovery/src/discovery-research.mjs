// Anonymous, fixed-publisher GETs. A digest never accepts a transport URL,
// follows a result link, downloads a paper, or executes repository code.
import {request} from 'node:https';
import {DatabaseSync} from 'node:sqlite';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {mkdirSync,lstatSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {arxivURL,arxivRSSURL,parseArxiv,parseArxivRSS} from './discovery-arxiv.mjs';
import {githubURL,parseGithub} from './discovery-github.mjs';

const problem=code=>Object.assign(new Error(code),{code});
export function researchRoute(spec) {
  if(!spec || Object.getPrototypeOf(spec)!==Object.prototype) throw problem('source_not_allowed');
  const {source,...args}=spec;
  const url=source==='arxiv' ? (Object.hasOwn(args,'category') ? arxivRSSURL(args) : arxivURL(args)) :
    source==='github' ? githubURL(args) : null;
  if(typeof url!=='string')throw problem('source_not_allowed');
  const u=new URL(url);
  if(u.protocol!=='https:' || u.username || u.password || u.hash || u.port ||
      !['api.github.com','export.arxiv.org','rss.arxiv.org'].includes(u.hostname))throw problem('source_not_allowed');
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

// Share one anonymous gate across workspaces and both old and new arXiv routes.
// Only timestamps, provider keys and opaque lock IDs are written here.
export async function providerGate(provider,read,{folder=join(homedir(),'.cache','information-discovery'),clock=Date.now}={}) {
  mkdirSync(folder,{mode:0o700,recursive:true});
  const file=join(folder,'limits.sqlite');
  if(!lstatSync(folder).isDirectory() || (lstatSync(file,{throwIfNoEntry:false})&&!lstatSync(file).isFile()))throw problem('source_gate_unavailable');
  const db=new DatabaseSync(file);
  const token=randomUUID();
  try {
    db.exec('PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS gates(name TEXT PRIMARY KEY,until_ms INTEGER,token TEXT); CREATE TABLE IF NOT EXISTS usage(name TEXT,at_ms INTEGER);');
    const now=clock();
    db.exec('BEGIN IMMEDIATE');
    const last=db.prepare('SELECT until_ms FROM gates WHERE name=?').get(provider);
    db.prepare('DELETE FROM usage WHERE at_ms<=?').run(now-3600000);
    if(last?.until_ms>now || db.prepare('SELECT COUNT(*) n FROM usage WHERE name=?').get(provider).n>=55) {
      db.exec('ROLLBACK');
      throw problem('source_cooldown');
    }
    db.prepare('INSERT OR REPLACE INTO gates VALUES(?,?,?)').run(provider,now+45000,token);
    db.prepare('INSERT INTO usage VALUES(?,?)').run(provider,now);
    db.exec('COMMIT');
    let pause=provider==='arxiv'?3200:0;
    try {return await read();}
    catch(error){
      if(error?.code==='source_rate_limited') pause=3600000;
      throw error;
    } finally {
      db.prepare('UPDATE gates SET until_ms=? WHERE name=? AND token=?').run(clock()+pause,provider,token);
    }
  } finally {db.close();}
}

async function getDocument(url,signal) {
  const github=new URL(url).hostname==='api.github.com';
  const timeout=AbortSignal.timeout(20000);
  const stop=signal?AbortSignal.any([timeout,signal]):timeout;
  return new Promise((resolve,reject)=>{
    const fail=code=>reject(problem(code));
    const req=request(url,{method:'GET',agent:false,signal:stop,headers:{
      'User-Agent':'Information-Discovery/1.0 (+https://github.com/JIAHao167/social-quick)',
      'Accept':github?'application/vnd.github+json':'application/atom+xml, application/xml, text/xml',
      'Accept-Encoding':'identity'
    }},res=>{
      const ct=(res.headers['content-type']||'').split(';')[0].trim().toLowerCase();
      const status=res.statusCode;
      if(status!==200) {
        res.destroy();
        return fail(status===429 || status===403 && (res.headers['x-ratelimit-remaining']==='0'||res.headers['retry-after']) ?
          'source_rate_limited':status===403?'source_forbidden':status===404?'source_not_found':'source_http_error');
      }
      if((github?!['application/json','application/vnd.github+json'].includes(ct):!['application/atom+xml','application/xml','text/xml'].includes(ct)) ||
        res.headers['content-encoding']&&res.headers['content-encoding']!=='identity') {
        res.destroy();return fail('source_content_type');
      }
      if(/(?:^|,)\s*(?:no-store|private)\b/i.test(res.headers['cache-control']||'')){
        res.destroy();return fail('source_cache_forbidden');
      }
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

export async function readResearch(spec,{signal}={}) {
  const {provider,url}=researchRoute(spec);
  const raw=await providerGate(provider,()=>getDocument(url,signal));
  const at=new Date().toISOString();
  if(provider==='arxiv')return Object.hasOwn(spec,'category') ? parseArxivRSS(raw,at) : parseArxiv(raw,at);
  const {source,...options}=spec;
  return parseGithub(raw,at,options);
}

export function researchStatus(items,spec) {
  return {source:spec.source,mode:spec.repo?'releases':spec.category?'category':'search',count:items.length,
    withDate:items.filter(i=>i.publishedAt).length,observedAt:items[0]?.capturedAt??null};
}
