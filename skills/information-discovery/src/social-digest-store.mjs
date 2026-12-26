import {reviewPapers,selectReviewedDigest} from './discovery-code.mjs';
import {readCode,failureDetails,providerGate,readResearch,researchError,researchStatus,reviewResearch} from './discovery-research.mjs';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {mkdirSync,lstatSync} from 'node:fs';
import {join} from 'node:path';
import {topics} from './social-quick.mjs';
import {browserWindowMs,digestProfile,digestURL,hash,localDay,nextDigest,requireDigest,selectDigest} from './social-digest.mjs';
import {importDigestItems} from './social-digest-input.mjs';
import {readDigestFeed} from './social-digest-feed.mjs';
import {digestHTML} from './social-digest-report.mjs';

const iso=ms=>new Date(ms).toISOString();
const terms={costCny:0,delivery:'local_inbox',network:'reviewed_feeds_only',autoRetry:false};
const termsFor=profile=>profile.browserTopic ? {...terms,network:'authorized_browser_host',platforms:['xiaohongshu','zhihu'],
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
  requireDigest(profile.academic?.length && !profile.feeds.length && !profile.kinds.length,'academic_only');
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
    exec("UPDATE runs SET state='interrupted',finished=? WHERE state='running' AND started<=CASE WHEN mode='browser' THEN ? ELSE ? END",iso(now),iso(now-browserWindowMs),iso(now-300000));
  }
  function claim(id,mode,expectedRev) {
    return tx(()=>{
      const now=clock();
      expire(now);
      const row=get(id);
      if(expectedRev!==undefined)requireDigest(row.rev===expectedRev,'plan_changed');
      const scheduled=mode!=='manual';
      const profile=digestProfile(JSON.parse(row.profile));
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
        now,mode,nextAt:due,seen,hidden,issues:input.issues,success:input.success || !!job.backlog.length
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
    requireDigest(['manual','scheduled'].includes(mode),'invalid_mode');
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
      if(job.profile.academic && current(job)){
        // A tick may share the same fetched rows between subscriptions. The
        // approved GitHub checks and their evidence belong to this job alone.
        input.items=input.items.map(item=>item.academic?.type==='paper'?{...item}:item);
        input.review=await reviewPapers(job.profile,input,{clock,signal,fetchCode,backlog:job.backlog,...exclusionInfo(job.id,job.profile),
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
    if (options.id!==undefined) requireDigest(!JSON.parse(get(options.id).profile).browserTopic,'wrong_runner');
    const due=all("SELECT id FROM subscriptions WHERE state='active' AND due<=? AND json_extract(profile,'$.browserTopic') IS NULL "+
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
  return {propose,change,run,tick,browserClaim,browserFinish,inbox,unread,markRead,feedback,heartbeat,list,history,
    show(id){return tx(()=>{expireOnce(clock(),id);return describe(get(id));});},
    close(){exec('DELETE FROM workers WHERE worker=?',worker);db.close();}};
}
