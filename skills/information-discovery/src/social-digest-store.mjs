import {shortlist,review} from './discovery-deep.mjs';
import {applyFeedback,feedbackKey,normalizePreferences,personalize} from './discovery-feedback.mjs';
import {reviewHTML} from './discovery-review-html.mjs';
import {reviewPapers,selectReviewedDigest} from './discovery-code.mjs';
import {readCode,failureDetails,providerGate,readResearch,researchError,researchStatus,reviewResearch} from './discovery-research.mjs';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {mkdirSync,lstatSync} from 'node:fs';
import {join} from 'node:path';
import {topics} from './social-quick.mjs';
import {browserWindowMs,digestProfile,digestURL,hash,localDay,nextDigest,requireDigest,selectDigest,rankDigestCandidates} from './social-digest.mjs';
import {importDigestItems} from './social-digest-input.mjs';
import {readDigestFeed} from './social-digest-feed.mjs';
import {digestHTML} from './social-digest-report.mjs';

const iso=ms=>new Date(ms).toISOString();
const isAcademic=p=>!!p.academic?.length&&!p.feeds.length&&!p.kinds.length;
const terms={costCny:0,delivery:'local_inbox',network:'reviewed_feeds_only',autoRetry:false};
const termsFor=profile=>profile.deep ? {...terms,network:'public_paper_index_and_host',runner:'codex_deep',
    maxRequestsPerSlot:profile.academic.length,hostSearches:profile.deep.webQueries,hostPapers:profile.limit,
    hostCodeChecks:profile.codeChecks??0,anonymous:true} : profile.browserTopic ? {...terms,network:'authorized_browser_host',platforms:['xiaohongshu','zhihu'],
  runner:'browser_host',maxSessionsPerSlot:1,maxReadsPerSlot:16} : profile.academic?.length ? {...terms,runner:'watch_or_tick',
    network:profile.feeds.length?'public_academic_and_reviewed_feeds':'public_academic_api',
    maxRequestsPerSlot:profile.academic.length+profile.feeds.length+2*(profile.codeChecks??0),anonymous:true,
    ...(profile.codeChecks?{githubReadmeChecks:profile.codeChecks}:{})}
    : {...terms,runner:'watch_or_tick'};
const localIssues={
  input_limit:'已达本地读取上限，本轮可能不完整',input_unavailable:'本地记录不可用',
  unsafe_input:'跳过含敏感或不安全字段的记录',invalid_opportunities:'部分机会记录未通过校验',
  invalid_articles:'部分文章记录未通过校验',invalid_authors:'部分作者记录未通过校验'
};
function collect(root,profile,reader) {
  if (!profile.kinds.length) return {items:[],issues:[],success:false};
  try {
    const {items,issues}=reader(root,profile.kinds);
    return {items,issues:issues.map(i=>localIssues[i]||'部分本地记录无法读取'),success:!!items.length || !issues.length};
  } catch { return {items:[],issues:[localIssues.input_unavailable],success:false}; }
}

// Preview is deliberately independent of the store and never spends a request.
export function previewDigest(root,input,now=Date.now()) {
  const profile=digestProfile(input), {items,issues,success}=collect(root,profile,importDigestItems);
  if(profile.browserTopic) issues.push('离线预览仅展示本机匹配，实际双站任务只接收本轮已复核记录。');
  if(profile.feeds.length || profile.academic?.length) issues.push('离线预览跳过全部联网来源，启用后才会按计划读取。');
  const {report}=selectDigest(profile,items,{now,issues,success:success || !profile.kinds.length});
  return {profile,terms:termsFor(profile),ifActivatedNextAt:nextDigest(profile,now),report};
}

function annotate(input,rows,spec,extra={}) {
  const status={...researchStatus(rows,spec),...extra};
  input.sources.push(status);
  if(status.access==='stale_cache')input.issues.push('arXiv 暂不可用，展示上次读取的历史快照（'+status.observedAt+'），无法判断新动态');
}
async function readRoute({spec,url},fetchResearch,fetchFeed,signal,beforeGet) {
  if(spec) return fetchResearch(spec,{signal,beforeGet});
  const read=()=>fetchFeed(url,{signal});
  return new URL(url).hostname==='rss.arxiv.org' && fetchFeed===readDigestFeed ? providerGate('arxiv',read) : read();
}

// Standalone public search does not open the subscription store or mark items seen.
export async function discoverResearch(input,{fetchResearch=readResearch,fetchCode=readCode,clock=Date.now,signal}={}) {
  const profile=digestProfile(input);
  requireDigest(!profile.deep && profile.academic?.length && !profile.feeds.length && !profile.kinds.length,'academic_only');
  const items=[],sources=[],issues=[];
  for(const route of reviewResearch(profile.academic)){
    const {spec,url}=route;
    try {
      const rows=await readRoute(route,fetchResearch,null,signal);
      annotate({sources,issues},rows,spec);
      items.push(...rows);
    } catch(e){
      const error=researchError(e);
      sources.push({...researchStatus([],spec),...failureDetails(e)});
      issues.push(new URL(url).hostname+' 读取失败（'+error+'），本轮不重试');
    }
  }
  const success=sources.some(r=>!r.error||r.access==='stale_cache');
  const review=await reviewPapers(profile,{items,sources,issues},{clock,signal,fetchCode});
  const {report}=selectReviewedDigest(profile,items,{now:clock(),mode:'discovery',issues,success},review);
  report.sources=sources;
  for(const item of report.picks)item.change=null;
  return {sources,report};
}

export function openDigest({directory,sourceRoot,clock=Date.now,local=importDigestItems,fetchFeed=readDigestFeed,fetchResearch=readResearch,fetchCode=readCode}) {
  mkdirSync(directory,{recursive:true,mode:0o700});
  const path=join(directory,'subscriptions.sqlite');
  requireDigest(lstatSync(directory).isDirectory() && (!lstatSync(path,{throwIfNoEntry:false}) || lstatSync(path).isFile()),'unsafe_directory');
  const db=new DatabaseSync(path);
  db.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL;");
  db.exec("CREATE TABLE IF NOT EXISTS subscriptions(id TEXT PRIMARY KEY,rev INTEGER,state TEXT,profile TEXT,due TEXT,queue TEXT);" +
    "CREATE TABLE IF NOT EXISTS events(id TEXT,rev INTEGER,state TEXT,at TEXT,profile TEXT);" +
    "CREATE TABLE IF NOT EXISTS runs(run TEXT PRIMARY KEY,id TEXT,rev INTEGER,mode TEXT,started TEXT,slot TEXT,state TEXT,finished TEXT,report TEXT,html TEXT);" +
    "CREATE UNIQUE INDEX IF NOT EXISTS one_active_job ON runs(id) WHERE state='running';"+
    "CREATE UNIQUE INDEX IF NOT EXISTS unique_slot ON runs(id,rev,slot) WHERE mode='scheduled';"+
    "CREATE UNIQUE INDEX IF NOT EXISTS browser_slot ON runs(id,rev,slot) WHERE mode='browser';"+
    "CREATE TABLE IF NOT EXISTS deep_packets(run TEXT PRIMARY KEY,packet TEXT);"+
    "CREATE TABLE IF NOT EXISTS deep_feedback(id TEXT PRIMARY KEY,prefs TEXT,votes TEXT);"+
    "CREATE TABLE IF NOT EXISTS learning_control(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,paused INTEGER NOT NULL);"+
    "CREATE UNIQUE INDEX IF NOT EXISTS deep_slot ON runs(id,rev,slot) WHERE mode='deep';"+
    "CREATE TABLE IF NOT EXISTS requests(id TEXT,run TEXT,source TEXT,month TEXT,at INTEGER,result TEXT,PRIMARY KEY(run,source));"+
    "CREATE INDEX IF NOT EXISTS requests_by_source ON requests(source,at);"+
    "CREATE TABLE IF NOT EXISTS seen(id TEXT,url TEXT,version TEXT,observed INTEGER,run TEXT,PRIMARY KEY(id,url,version));"+
    "CREATE TABLE IF NOT EXISTS paper_versions(id TEXT,url TEXT,version INTEGER,PRIMARY KEY(id,url));"+
    "CREATE TABLE IF NOT EXISTS hidden(id TEXT,url TEXT,PRIMARY KEY(id,url));"+
    "CREATE TABLE IF NOT EXISTS opened(run TEXT PRIMARY KEY,at TEXT);"+
    "CREATE TABLE IF NOT EXISTS workers(worker TEXT PRIMARY KEY,beat INTEGER);");
  const one=(s,...args)=>db.prepare(s).get(...args);
  const all=(s,...args)=>db.prepare(s).all(...args);
  const exec=(s,...args)=>db.prepare(s).run(...args);
  function tx(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {const r=fn();db.exec('COMMIT');return r;}
    catch(e) {db.exec('ROLLBACK');throw e;}
  }
  function get(id) {
    const row=one('SELECT * FROM subscriptions WHERE id=?',id);
    requireDigest(row,'not_found');
    return row;
  }
  const spent=(id,now)=>one('SELECT count(*) n FROM requests WHERE id=? AND month=?',id,localDay(now).slice(0,7)).n;
  function describe(row) {
    const {id,rev,state,profile,due}=row;
    const result={id,rev,state,profile:JSON.parse(profile),terms:termsFor(JSON.parse(profile)),nextAt:due,requestsThisMonth:spent(id,clock())};
    if (['pending_authorization','paused'].includes(state)) result.approval=hash([id,rev,state,profile,result.terms]);
    return result;
  }
  function log(id,now) {
    const row=get(id);
    exec('INSERT INTO events VALUES(?,?,?,?,?)',id,row.rev,row.state,iso(now),row.profile);
    return describe(row);
  }
  function propose(input) {
    const profile=digestProfile(input);
    return tx(()=>{
      const id=randomUUID();
      exec("INSERT INTO subscriptions VALUES(?,1,'pending_authorization',?,NULL,'[]')",id,JSON.stringify(profile));
      return log(id,clock());
    });
  }
  function change(id,action,value) {
    return tx(()=>{
      const row=get(id), now=clock();
      requireDigest(row.state!=='cancelled','already_cancelled');
      requireDigest(row.state!=='completed','already_completed');
      const consumed=row.state==='active' && row.due===null && JSON.parse(row.profile).frequency==='once';
      requireDigest(!consumed || action==='pause' || action==='cancel','already_claimed');
      let profile=row.profile, state, due=null;
      if (action==='edit') {
        profile=JSON.stringify(digestProfile(value));
        state='pending_authorization';
      } else if (action==='activate' || action==='resume') {
        requireDigest(row.state===(action==='resume'?'paused':'pending_authorization'),'invalid_transition');
        requireDigest(value===describe(row).approval,'approval_mismatch');
        state='active';
        due=nextDigest(digestProfile(JSON.parse(profile)),now);
        requireDigest(due,'expired_schedule');
      } else if (action==='pause') {
        requireDigest(row.state==='active','invalid_transition');
        state=consumed?'completed':'paused';
      } else {
        requireDigest(action==='cancel','invalid_transition');
        state='cancelled';
      }
      // Old results can neither publish nor charge new requests after this revision.
      exec("UPDATE runs SET state='superseded',finished=? WHERE id=? AND state='running'",iso(now),id);
      if(action==='edit'||action==='cancel'){
        exec('DELETE FROM deep_feedback WHERE id=?',id);
        exec('DELETE FROM learning_control WHERE id=?',id);
      }
      exec('DELETE FROM deep_packets WHERE run IN (SELECT run FROM runs WHERE id=?)',id);
      const queue=action==='edit'||action==='cancel'?'[]':row.queue;
      exec('UPDATE subscriptions SET rev=rev+1,state=?,profile=?,due=?,queue=? WHERE id=?',state,profile,due,queue,id);
      return log(id,now);
    });
  }
  const current=job=>one("SELECT 1 FROM subscriptions s JOIN runs r ON s.id=r.id AND s.rev=r.rev WHERE r.run=? AND s.state='active' AND r.state='running'",job.run);
  function complete(id,now) {
    exec("UPDATE subscriptions SET state='completed',due=NULL,rev=rev+1 WHERE id=?",id);
    log(id,now);
  }
  // Called under the same lock as claims and publication. For a one-shot, the
  // window starts at the approved time, even when the host wakes up late.
  function expireOnce(now,idFilter=null) {
    const cutoff=iso(now-browserWindowMs);
    for (const {id} of all("SELECT id FROM subscriptions WHERE state='active' AND json_extract(profile,'$.frequency')='once' "+
      "AND json_extract(profile,'$.runAt')<=? AND (? IS NULL OR id=?)",cutoff,idFilter,idFilter)) {
      exec("UPDATE runs SET state='interrupted',finished=? WHERE id=? AND state='running'",iso(now),id);
      complete(id,now);
    }
  }
  function expire(now) {
    expireOnce(now);
    exec("UPDATE runs SET state='interrupted',finished=? WHERE state='running' AND started<=CASE WHEN mode IN ('browser','deep') THEN ? ELSE ? END",iso(now),iso(now-browserWindowMs),iso(now-300000));
    exec("DELETE FROM deep_packets WHERE run NOT IN (SELECT run FROM runs WHERE state='running')");
  }
  function claim(id,mode,expectedRev) {
    return tx(()=>{
      const now=clock();
      expire(now);
      const row=get(id);
      if(expectedRev!==undefined)requireDigest(row.rev===expectedRev,'plan_changed');
      const scheduled=mode!=='manual';
      const profile=digestProfile(JSON.parse(row.profile));
      requireDigest(Boolean(profile.deep)===(mode==='deep'),'wrong_runner');
      requireDigest(Boolean(profile.browserTopic)===(mode==='browser'),'wrong_runner');
      requireDigest(profile.frequency!=='once' || scheduled,'wrong_runner');
      if (scheduled && (row.state!=='active'||!row.due||row.due>iso(now))) return null;
      requireDigest(row.state==='active','not_active');
      if (one("SELECT 1 FROM runs WHERE id=? AND state='running'",id)) {
        if(scheduled) return null;
        requireDigest(false,'busy');
      }
      const run=randomUUID();
      const due=profile.frequency==='once'?null:scheduled?nextDigest(profile,now):row.due;
      // Advance the slot before I/O. After an outage, only one catch-up is due.
      exec("INSERT INTO runs VALUES(?,?,?,?,?,?,'running',NULL,NULL,NULL)",run,id,row.rev,mode,iso(now),scheduled?row.due:null);
      exec('UPDATE subscriptions SET due=? WHERE id=?',due,id);
      return {id,run,mode,profile,due,started:now,backlog:JSON.parse(row.queue)};
    });
  }
  function reserve(job,source) {
    return tx(()=>{
      const now=clock();
      expireOnce(now,job.id);
      if (!current(job)) return 'stopped';
      if (spent(job.id,now)>=job.profile.monthlyRequests) return 'monthly_budget';
      if (one('SELECT 1 FROM requests WHERE source=? AND at>?',source,now-60000)) return 'cooldown';
      // Count attempts, including failed or interrupted I/O. No automatic retry.
      exec("INSERT INTO requests VALUES(?,?,?,?,?,'reserved')",job.id,job.run,source,localDay(now).slice(0,7),now);
      return null;
    });
  }
  function permit(job,url){
    const reason=reserve(job,url);
    if(reason==='stopped')requireDigest(false,'stopped');
    if(reason)throw Object.assign(Error('request_blocked'),{code:'source_'+reason});
  }
  function setResult(job,url,result){
    exec('UPDATE requests SET result=? WHERE run=? AND source=?',result,job.run,url);
  }
  function exclusionInfo(id,profile) {
    const seen=new Map(),hidden=new Set(all('SELECT url FROM hidden WHERE id=?',id).map(x=>x.url));

    for(const row of all('SELECT url,version,observed FROM seen WHERE id=?',id)) {
        if(!seen.has(row.url)) seen.set(row.url,{versions:new Set(),last:0});
        const history=seen.get(row.url);
        history.versions.add(row.version);
        history.last=Math.max(history.last,row.observed);
      }
      if(profile.academic) for(const {url,version} of all('SELECT url,version FROM paper_versions WHERE id=?',id)) {
        if(seen.has(url))seen.get(url).paperVersion=version;
      }
    return {seen,hidden};
  }
  function finish(job,input) {
    return tx(()=>{
      const {run,id,profile,mode,due}=job,now=clock();
      expire(now);
      if(!current(job)) return {run,id,state:one('SELECT state FROM runs WHERE run=?',run).state};
      const {seen,hidden}=exclusionInfo(id,profile);
      const {report,chosen,backlog}=selectReviewedDigest(profile,input.items.concat(job.backlog),{
        now,mode,nextAt:due,seen,hidden,learning:isAcademic(profile)?feedbackProfile(id,profile):undefined,issues:input.issues,success:input.success || !!job.backlog.length
      },input.review);
      if(input.sources?.length)report.sources=input.sources;
      const html=digestHTML(report);
      // The durable inbox and seen markers are one transaction. HTML export
      // can be repeated without fetching again or generating another delivery.
      exec('UPDATE runs SET state=?,finished=?,report=?,html=? WHERE run=?',report.status,iso(now),JSON.stringify(report),html,run);
      for (const {key,observed,fingerprint} of chosen)
        exec('INSERT INTO seen VALUES(?,?,?,?,?)',id,key,fingerprint,observed,run);
      for(const {key,item} of chosen) if(item.academic?.type==='paper' && item.academic.version)
        exec('INSERT INTO paper_versions VALUES(?,?,?) ON CONFLICT(id,url) DO UPDATE SET version=max(version,excluded.version)',id,key,item.academic.version);
      exec('UPDATE subscriptions SET queue=? WHERE id=?',JSON.stringify(backlog),id);
      if(profile.frequency==='once') complete(id,now);
      return {id,run,state:report.status,report};
    });
  }
  async function run(id,mode='manual',{signal,expectedRev}={},round=null) {
    requireDigest(['manual','scheduled','deep'].includes(mode),'invalid_mode');
    const job=claim(id,mode,expectedRev);
    if(!job) return null;
    try {
      const input=collect(sourceRoot,job.profile,local);
      input.sources=[];
      const routes=[...job.profile.feeds.map(url=>({url})),...reviewResearch(job.profile.academic??[])];
      for(const route of routes) {
        const {url,spec}=route;
        if(!current(job))break;
        if(signal?.aborted) throw Error('aborted');
        const routeKey=(spec?'academic:':'feed:')+url;
        if (round?.has(routeKey)) {
          if (!current(job)) break;
          if(spec)annotate(input,round.get(routeKey),spec,{shared:true});
          input.items.push(...round.get(routeKey));
          input.success=true;
          continue;
        }
        const deferred=spec && fetchResearch===readResearch;
        const problem=deferred?null:reserve(job,url);
        if(problem==='stopped') break;
        const domain=new URL(url).hostname;
        if(problem) {
          if(spec)input.sources.push({...researchStatus([],spec),error:problem});
          input.issues.push(domain+(problem==='monthly_budget'?' 本月请求额度已用完':' 处于冷却期，未再次请求'));
          continue;
        }
        let result='ok',reserved=!deferred;
        try {
          const rows=await readRoute(route,fetchResearch,fetchFeed,signal,deferred?()=>{permit(job,url);reserved=true;}:undefined);
          if(spec)annotate(input,rows,spec);
          if(rows.access?.error)result=rows.access.error;
          round?.set(routeKey,rows);
          input.items.push(...rows);
          input.success=true;
        } catch(e) {
          if(e?.digestError==='stopped')break;
          result=/^(source_[a-z_]{1,30}|feed_parser_unavailable)$/.test(e?.code) ? e.code : 'read_failed';
          if(spec)input.sources.push({...researchStatus([],spec),...failureDetails(e)});
          input.issues.push(domain+' 读取失败（'+result+'），本轮不重试');
        }
        if(reserved)setResult(job,url,result);
      }
      if(mode==='deep')return holdDeep(job,input);
      if(job.profile.academic && current(job)){
        // A tick may share the same fetched rows between subscriptions. The
        // approved GitHub checks and their evidence belong to this job alone.
        input.items=input.items.map(item=>item.academic?.type==='paper'?{...item}:item);
        input.review=await reviewPapers(job.profile,input,{clock,signal,fetchCode,backlog:job.backlog,...exclusionInfo(job.id,job.profile),
          learning:isAcademic(job.profile)?feedbackProfile(job.id,job.profile):undefined,
          beforeGet:url=>permit(job,url),afterGet:(url,result)=>setResult(job,url,result)});
      }
      if(signal?.aborted) throw Error('aborted');
      return finish(job,input);
    } catch {
      exec("UPDATE runs SET state='interrupted',finished=? WHERE run=? AND state='running'",iso(clock()),job.run);
      return {id,run:job.run,state:one('SELECT state FROM runs WHERE run=?',job.run).state};
    }
  }
  async function tick(options={}) {
    const now=clock(), results=[], round=new Map();
    tx(()=>expire(now));
    if(options.id!==undefined){
      const profile=JSON.parse(get(options.id).profile);
      requireDigest(!profile.browserTopic&&!profile.deep,'wrong_runner');
    }
    const due=all("SELECT id FROM subscriptions WHERE state='active' AND due<=? AND json_extract(profile,'$.browserTopic') IS NULL AND json_extract(profile,'$.deep') IS NULL "+
      "AND (? IS NULL OR id=?) ORDER BY due,id",iso(now),options.id??null,options.id??null);
    for(const {id} of due) {
      if(options.signal?.aborted) break;
      try {
        const value=await run(id,'scheduled',options,round);
        if(value) results.push(value);
      } catch(e) {
        results.push({id,state:'blocked',reason:e.digestError||'check_profile_or_store'});
      }
    }
    return results;
  }
  // A deep slot is claimed before index I/O. The validated input stays local
  // until the host has read the papers. No intermediate list goes to "seen".
  function feedbackProfile(id,profile) {
    const row=one('SELECT prefs,votes FROM deep_feedback WHERE id=?',id);
    const control=one('SELECT revision,paused FROM learning_control WHERE id=?',id);
    return {preferences:row?JSON.parse(row.prefs):profile.deep?.preferences??normalizePreferences(),
      state:row?JSON.parse(row.votes):{},paused:!!control?.paused,revision:control?.revision??0};
  }
  function bumpFeedback(id,paused){
    exec('INSERT INTO learning_control VALUES(?,1,?) ON CONFLICT(id) DO UPDATE SET revision=revision+1'+
      (paused===undefined?'':',paused=excluded.paused'),id,Number(!!paused));
  }
  function saveFeedback(id,preferences,state) {
    bumpFeedback(id);
    exec('INSERT OR REPLACE INTO deep_feedback VALUES(?,?,?)',id,JSON.stringify(preferences),JSON.stringify(state));
  }
  function scope(id){
    const row=get(id),profile=JSON.parse(row.profile);
    requireDigest(isAcademic(profile)&&row.state!=='cancelled','wrong_runner');
    return {profile,rev:row.rev,...feedbackProfile(id,profile)};
  }
  function learning(id,command){
    return tx(()=>{
      const {rev,preferences,state,paused,revision}=scope(id);
      requireDigest(command===undefined||['pause','resume','reset'].includes(command),'invalid_learning_command');
      if(command==='pause'||command==='resume')bumpFeedback(id,command==='pause');
      if(command==='reset')saveFeedback(id,preferences,{});
      return {id,rev,revision:revision+Number(!!command),feedbackCount:command==='reset'?0:Object.keys(state).length,
        paused:command==='pause'||(command!=='resume'&&paused)};
    });
  }
  // Explicit calibration before a first delivery. Only public article/repository
  // projections are accepted. No network access, source evidence or seen events.
  function learn(id,batch){
    return tx(()=>{
      const {profile,rev,preferences,state,paused,revision}=scope(id);
      requireDigest(batch?.rev===rev,'plan_changed');
      requireDigest(batch.revision===revision,'feedback_changed');
      requireDigest(!paused,'learning_paused');
      requireDigest(Array.isArray(batch.changes)&&batch.changes.length>0&&batch.changes.length<=20,'invalid_feedback');
      const keys=new Set();
      let next=state;
      for(const row of batch.changes){
        requireDigest(row&&Object.keys(row).every(k=>['action','url','title','topics','summary'].includes(k))&&
          ['save','approve','skip','undo'].includes(row.action)&&typeof row.url==='string'&&row.url.length<=200,'invalid_feedback');
        const {url,title,topics=[],summary='',action}=row;
        const paper=/^https:\/\/arxiv\.org\/abs\/(\d{4}\.\d{4,5})(?:v[1-9]\d{0,5})?$/.exec(url);
        const repo=/^https:\/\/github\.com\/([^/]+\/[^/]+)$/.exec(url);
        requireDigest((paper&&profile.academic.some(x=>x.source==='arxiv'||x.source==='openalex'))||
          (repo&&profile.academic.some(x=>x.source==='github')),'unsupported_feedback_source');
        requireDigest(typeof title==='string'&&title.trim()&&title.length<=500&&typeof summary==='string'&&summary.length<=240&&
          !/[\p{Cc}\p{Cf}<>]|https?:|@|(?:github_pat_|gh[pousr]_|sk-[a-z\d_-]{12,}|(?:secret|token|password|cookie)\s*[:=])/iu.test(title+summary)&&
          Array.isArray(topics)&&topics.length<=20&&topics.every(t=>typeof t==='string'&&/^[a-z0-9-]{1,50}$/i.test(t))&&
          (paper?!topics.length&&!summary:title===repo[1]),'invalid_feedback');
        const item={title,url,summary,academic:paper?{type:'paper',id:paper[1]}:{type:'repository',repo:repo[1],topics}};
        const key=feedbackKey(item);
        requireDigest(key&&!keys.has(key),'invalid_feedback');
        keys.add(key);
        next=applyFeedback(next,item,action);
      }
      saveFeedback(id,preferences,next);
      return {id,rev,revision:revision+1,feedbackCount:Object.keys(next).length,paused};
    });
  }
  function feedbackFor(run){
    const {id,report}=inbox(run),profile=JSON.parse(get(id).profile);
    const rev=one('SELECT rev FROM runs WHERE run=?',run).rev;
    // Pausing or completing doesn't change scope. An edit starts a new scope.
    requireDigest(isAcademic(profile) && get(id).state!=='cancelled' &&
      (profile.deep?report.deliveryRun===run:['scheduled','manual'].includes(report.mode)) &&
      !one("SELECT 1 FROM events WHERE id=? AND rev>? AND state='pending_authorization'",id,rev),'feedback_scope_changed');
    return {id,report,deep:!!profile.deep,...feedbackProfile(id,profile)};
  }
  function personalized(run){
    const {id,report,preferences,state,paused,deep}=feedbackFor(run);
    const items=report.picks.map((p,i)=>({...p,originalRank:i+1}));
    if(deep)items.sort((a,b)=>(a.baseRank??a.originalRank)-(b.baseRank??b.originalRank));
    const picks=deep?personalize(items,paused?{}:preferences,paused?{}:state):
      rankDigestCandidates(items.map((pick,i)=>({pick,item:pick,score:pick.baseScore??-i,observed:Date.parse(pick.capturedAt)||0})),
        items.length,{state,preferences,paused}).chosen.map(c=>c.pick);
    if(!deep){
      // This view contains only delivered items. Do not reinterpret their
      // full-pool control ranks (including items originally outside top K).
      const ranks=new Map((report.baseline??report.picks).map((x,i)=>[x.url,i+1]));
      for(const pick of picks)pick.baseRank=ranks.get(pick.url)??null;
    }
    return {id,run,picks,preferences,paused,feedbackCount:Object.keys(state).length};
  }
  function rate(run,position,action){
    return tx(()=>{
      const {id,report,preferences,state,paused}=feedbackFor(run);
      requireDigest(!paused||action==='undo','learning_paused');
      requireDigest(Number.isInteger(position)&&position>0&&position<=report.picks.length,'bad_rank');
      saveFeedback(id,preferences,applyFeedback(state,report.picks[position-1],action));
      return personalized(run);
    });
  }
  function preferences(id,values){
    return tx(()=>{
      const current=scope(id);
      if(values!==undefined){
        current.preferences=normalizePreferences(values);
        saveFeedback(id,current.preferences,current.state);
      }
      return {id,preferences:current.preferences,feedbackCount:Object.keys(current.state).length};
    });
  }
  function deepJob(run){
    const row=one("SELECT * FROM runs WHERE run=? AND mode='deep' AND state='running'",run);
    requireDigest(row&&current(row),'inactive_deep_run');
    const sub=get(row.id),profile=JSON.parse(sub.profile);
    const expires=Date.parse(profile.frequency==='once'?row.slot:row.started)+browserWindowMs;
    requireDigest(clock()<expires,'expired_deep_run');
    const data=one('SELECT packet FROM deep_packets WHERE run=?',run);
    requireDigest(data,'collecting');
    const pool=JSON.parse(data.packet);
    const feedback=feedbackProfile(row.id,profile);
    return {...row,started:Date.parse(row.started),due:sub.due,expires,profile,pool,...feedback,
      ...(feedback.paused?{state:{},preferences:normalizePreferences()}: {})};
  }
  function excludeDeep(job){
    const {seen,hidden}=exclusionInfo(job.id,job.profile),omit=new Set(job.profile.deep.omit);
    return (id,version)=>{
      const key='https://arxiv.org/abs/'+id;
      return hidden.has(key)||omit.has(id)||['hide','skip'].includes(job.state[id]?.action)||
        (seen.has(key)&&(!version||version<=(seen.get(key).paperVersion??0)));
    };
  }
  function deepPool(run){
    const job=deepJob(run),exclude=excludeDeep(job);
    const {candidates,counts}=shortlist({pool:job.pool},clock());
    const versions=new Map(job.pool.items.map(x=>[x.academic.id,x.academic.version]));
    const available=candidates.filter(c=>!exclude(c.id,versions.get(c.id)));
    const ranked=personalize(available,job.preferences,job.state);
    return {stage:'needs_review',id:job.id,rev:job.rev,run,slot:job.slot,started:iso(job.started),expires:iso(job.expires),
      title:job.profile.title,keywords:job.profile.keywords,limit:job.profile.limit,codeChecks:job.profile.codeChecks??0,
      webQueries:job.profile.deep.webQueries,preferences:job.preferences,feedbackCount:Object.keys(job.state).length,
      sources:job.pool.sources,issues:job.pool.issues,counts:{...counts,available:ranked.length},candidates:ranked};
  }
  async function deepStart(id,rev){
    requireDigest(Number.isSafeInteger(rev)&&rev>0,'invalid_revision');
    return await run(id,'deep',{expectedRev:rev})??{stage:'not_due_or_already_claimed'};
  }
  function holdDeep(job,input){
    return tx(()=>{
      const now=clock();
      expire(now);
      requireDigest(current(job),'inactive_deep_run');
      const {profile,run}=job;
      const pool={profile,items:[],sources:input.sources,issues:input.issues,asOf:iso(now)};
      let size=0;
      for(const item of input.items){
        const bytes=Buffer.byteLength(JSON.stringify(item))+1;
        if(pool.items.length>=1200||size+bytes>3500000){
          pool.issues.push('本期候选超过容量，部分未纳入。');break;
        }
        size+=bytes;pool.items.push(item);
      }
      exec('INSERT INTO deep_packets VALUES(?,?)',run,JSON.stringify(pool));
      return deepPool(run);
    });
  }
  function deepFinish(run,packet) {
    return tx(()=>{
      const job=deepJob(run),{id,profile,pool}=job,now=clock();
      requireDigest(packet&&Object.keys(packet).every(k=>['web','queries','reviews','issues'].includes(k)),'invalid_packet_fields');
      const {web=[],queries=[],reviews=[],issues=[]}=packet;
      requireDigest(Array.isArray(queries)&&queries.length<=profile.deep.webQueries&&
        Array.isArray(web)&&web.length<=profile.limit&&Array.isArray(reviews)&&reviews.length<=profile.limit,'host_budget_exceeded');
      const allowedIssues=['search_unavailable','fulltext_unavailable','repo_unavailable','no_new_papers'];
      requireDigest(Array.isArray(issues)&&issues.length<=4&&issues.every(s=>allowedIssues.includes(s)),'invalid_host_issue');
      const exclude=excludeDeep(job);
      for(const item of [...web,...reviews]){
        const at=Date.parse(item.observedAt);
        requireDigest(at>=job.started&&at<=now,'stale_host_evidence');
      }
      for(const item of web){
        requireDigest(!exclude(item.id,item.version),'already_seen_or_hidden');
        const indexed=pool.items.filter(x=>x.academic.id===item.id);
        requireDigest(indexed.length||queries.length,'unapproved_web_addition');
        requireDigest(indexed.every(x=>!x.academic.version||Number(x.academic.version)<=item.version),'older_paper_version');
      }
      const report=review({pool,web,queries,reviews},now);
      report.baseline=report.picks.map(({url,title,points})=>({url,title,score:points}));
      report.picks=personalize(report.picks.map((p,i)=>({...p,baseRank:i+1})),job.preferences,job.state);
      report.deliveryRun=run;
      report.feedbackCount=Object.keys(job.state).length;
      report.issues.push(...issues);
      if(!report.picks.length && !pool.sources.some(x=>!x.error)&&!web.length) report.status='failed';
      else if(issues.length)report.status='partial';
      const html=reviewHTML(report);
      exec('UPDATE runs SET state=?,finished=?,report=?,html=? WHERE run=?',report.status,iso(now),JSON.stringify(report),html,run);
      for(const p of report.picks){
        exec('INSERT INTO seen VALUES(?,?,?,?,?)',id,p.url,hash([p.id,p.version]),Date.parse(p.observedAt),run);
        exec('INSERT INTO paper_versions VALUES(?,?,?) ON CONFLICT(id,url) DO UPDATE SET version=max(version,excluded.version)',id,p.url,p.version);
      }
      exec('DELETE FROM deep_packets WHERE run=?',run);
      if(profile.frequency==='once')complete(id,now);
      return {id,run,state:report.status,report};
    });
  }
  // Host-driven browser subscriptions are never invoked by the local worker.
  // The same slot cannot be reopened after a crash, login wall or user pause.
  function browserClaim(id) {
    const job=claim(id,'browser');
    if (!job) return {ready:false};
    return {ready:true,id,run:job.run,topic:job.profile.browserTopic,plan:topics(job.profile.browserTopic),
      maxReads:16,expiresAt:iso((job.profile.frequency==='once'?Date.parse(job.profile.runAt):job.started)+browserWindowMs)};
  }
  function browserFinish(run,sessionName) {
    const now=clock();
    tx(()=>expire(now));
    const r=one("SELECT * FROM runs WHERE run=? AND mode='browser'",run);
    requireDigest(r && current({run}),'browser_slot_closed');
    const row=get(r.id),profile=digestProfile(JSON.parse(row.profile));
    const job={id:r.id,run,mode:'scheduled',profile,due:row.due,backlog:[]};
    let input={items:[],success:false,issues:['双站任务未取得本轮可核验的阅读记录，不能判断是否有更新。']};
    if (sessionName!=='blocked') {
      try {
        const result=local(sourceRoot,['articles'],{sessionName,plan:topics(profile.browserTopic),started:r.started,finished:iso(now)});
        if(!result.issues.length && result.items.length && result.items.every(i=>i.freshBrowser)) input={...result,success:true};
      } catch (err) {
        // A failed one-off read still consumes the window and leaves a receipt.
        if (profile.frequency!=='once') throw err;
      }
    }
    return finish(job,input);
  }
  function inbox(run) {
    const row=one('SELECT id,run,state,report,html FROM runs WHERE run=? AND report IS NOT NULL',run);
    requireDigest(row,'no_report');
    return {...row,report:JSON.parse(row.report)};
  }
  function unread(){
    return all("SELECT id,run,state,finished,json_extract(report,'$.title') title,json_array_length(report,'$.picks') picks FROM runs "+
      "WHERE report IS NOT NULL AND NOT EXISTS(SELECT 1 FROM opened WHERE opened.run=runs.run) "+
      "AND (state!='ok' OR json_array_length(report,'$.picks')>0) ORDER BY rowid DESC LIMIT 50");
  }
  function markRead(run){
    inbox(run);
    exec('INSERT OR IGNORE INTO opened VALUES(?,?)',run,iso(clock()));
    return {run,read:true};
  }
  function feedback(run,position,hide=true) {
    return tx(()=>{
      const {id,report}=inbox(run);
      requireDigest(Number.isInteger(position) && position>=1 && position<=report.picks.length,'bad_rank');
      const url=digestURL(report.picks[position-1].url);
      if(hide) exec('INSERT OR IGNORE INTO hidden VALUES(?,?)',id,url);
      else exec('DELETE FROM hidden WHERE id=? AND url=?',id,url);
      return {id,position,hidden:hide};
    });
  }
  const worker=randomUUID();
  function heartbeat(){
    const now=clock();
    exec('DELETE FROM workers WHERE beat<?',now-120000);
    exec('INSERT OR REPLACE INTO workers VALUES(?,?)',worker,now);
  }
  function list(){
    tx(()=>expireOnce(clock()));
    return {recentWorkerHeartbeat:!!one('SELECT 1 FROM workers WHERE beat>=?',clock()-90000),
      subscriptions:all('SELECT * FROM subscriptions ORDER BY rowid').map(describe)};
  }
  function history(id) {
    tx(()=>expireOnce(clock(),id));
    get(id);
    return {
      changes:all('SELECT rev,state,at FROM events WHERE id=? ORDER BY rowid DESC LIMIT 50',id),
      runs:all('SELECT run,rev,mode,started,slot,state,finished FROM runs WHERE id=? ORDER BY rowid DESC LIMIT 50',id),
      requests:all('SELECT run,source,at,result FROM requests WHERE id=? ORDER BY rowid DESC LIMIT 50',id)
    };
  }
  return {propose,change,run,tick,deepStart,deepPool,deepFinish,personalized,preferences,rate,learning,learn,browserClaim,browserFinish,inbox,unread,markRead,feedback,heartbeat,list,history,
    show(id){return tx(()=>{expireOnce(clock(),id);return describe(get(id));});},
    close(){exec('DELETE FROM workers WHERE worker=?',worker);db.close();}};
}
