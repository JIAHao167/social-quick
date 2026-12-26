import {execFileSync,spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFileSync,writeFileSync,existsSync,realpathSync,lstatSync} from 'node:fs';
import {join,resolve,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

const scripts=dirname(fileURLToPath(import.meta.url));
const root=resolve('social-quick-results');
const [cmd,id,delivery,...extra]=process.argv.slice(2);
const output=v=>console.log(JSON.stringify(v));
function assert(ok,code) {if(!ok)throw Object.assign(new Error(code),{publicCode:code});}
function invoke(script,args) {
  return execFileSync(process.execPath,[join(scripts,script),...args],{stdio:['ignore','pipe','pipe'],windowsHide:true,encoding:'utf8',timeout:args[0]==='--tick'?95000:20000,maxBuffer:4000000});
}
const digest=(...args)=>JSON.parse(invoke('social-digest.mjs',args));
const saved=path=>JSON.parse(readFileSync(path,'utf8'));
const hostArgs=['--review'];

async function dispatch() {
  const profile=digest('--show',id);
  const academic=cmd==='--academic';
  assert(academic ? profile.profile.academic?.length && !profile.profile.feeds.length && !profile.profile.kinds.length : profile.terms.runner==='browser_host','wrong_runner');
  if((cmd==='--await' || academic) && profile.nextAt && profile.state==='active') {
    const ms=Date.parse(profile.nextAt)-Date.now();
    assert(ms<=300000,'outside_five_minute_window');
    if(ms>0) {
      output({stage:'waiting',due:profile.nextAt});
      await delay(ms+20);
    }
    const latest=digest('--show',id);
    assert(latest.rev===profile.rev && latest.state==='active','plan_changed');
  }
  if(academic) {
    const [receipt]=digest('--tick',id);
    if(!receipt) return output({stage:'not_due_or_already_claimed'});
    assert(receipt.id===id && receipt.run && receipt.report,'check_subscription_history');
    if(delivery==='--desktop' && receipt.report.picks.length) {
      try {output({stage:'desktop',...digest('--notify',receipt.run)});}
      catch {output({stage:'desktop',status:'unconfirmed',run:receipt.run});}
    }
    const path=join(root,'host-receipt-'+receipt.run+'.json');
    writeFileSync(path,JSON.stringify({id,run:receipt.run,file:receipt.file,items:receipt.report.picks.map(({url})=>({url}))}),{flag:'wx',mode:0o600});
    return output({stage:'prepared',run:receipt.run,file:receipt.file,matched:receipt.report.picks.length,status:receipt.state});
  }
  const claim=digest('--browser-claim',id);
  if (!claim.ready) return output({stage:'not_due_or_already_claimed'});
  let folder, child, closed=false;
  try {
    const left=Date.parse(claim.expiresAt)-Date.now();
    assert(left>30000,'window_too_short');
    child=spawn(process.execPath,[join(scripts,'social-host.mjs'),...hostArgs,claim.topic],
      {stdio:['ignore','pipe','ignore'],shell:false,windowsHide:true,timeout:left-10000});
    const exit=new Promise(resolve=>{
      child.once('error',()=>resolve(-1));
      child.once('close',code=>resolve(code));
    });
    const guard=setInterval(()=>{
      try {
        const latest=digest('--show',id);
        if(latest.rev!==profile.rev || latest.state!=='active') child.kill();
      } catch {child.kill();}
    },20000);
    guard.unref();
    try {
      const lines=createInterface({input:child.stdout,crlfDelay:Infinity});
      for await(const line of lines) {
        if(folder) continue;
        const m=/^(http:\/\/127\.0\.0\.1:\d+\/) (.+)$/.exec(line);
        assert(m,'invalid_host');
        folder=resolve(m[2]);
        assert(/^search-[\w-]{6}$/.test(basename(folder)) && dirname(folder)===root &&
          lstatSync(folder).isDirectory() && realpathSync(folder)===folder,'host_path');
        output({stage:'browser_ready',run:claim.run,home:m[1],session:basename(folder),plan:claim.plan,expiresAt:claim.expiresAt});
      }
      assert(await exit===0 && folder,'host_incomplete');
    } finally {clearInterval(guard);}
    const file=join(folder,'run.json');
    invoke('social-quick-check.mjs',[file]);
    const raw=saved(file);
    assert(JSON.stringify(raw.plan)===JSON.stringify(claim.plan) && Array.isArray(raw.session.decisions),'wrong_session');
    const {browserCoverage,describeCoverage}=await import('../src/social-digest-coverage.mjs');
    const result=digest('--browser-finish',claim.run,basename(folder));
    closed=true;
    assert(result.id===id && result.run===claim.run && result.report,'delivery_superseded');
    const coverage=browserCoverage(raw,result.report.picks);
    const notice={version:1,id,run:claim.run,session:basename(folder),state:result.state,mode:result.report.mode,
      asOf:result.report.asOf,channel:'codex_thread',handoff:'prepared',coverage,scope:describeCoverage(coverage),
      file:result.file??null,issues:result.report.issues,items:result.report.picks.map(({url,title,source,summary,reason,quote})=>
        ({url,title,source,summary,reason,quote}))};
    const receipt=join(root,'host-receipt-'+claim.run+'.json');
    writeFileSync(receipt,JSON.stringify(notice,null,2),{flag:'wx',mode:0o600});
    output({stage:'prepared',run:claim.run,receipt,matched:notice.items.length,file:notice.file});
    if(delivery==='--desktop' && notice.items.length) {
      try {output({stage:'desktop',...digest('--notify',claim.run)});}
      catch {output({stage:'desktop',status:'unconfirmed',run:claim.run});}
    }
  } catch(e) {
    if(child && child.exitCode===null && !child.killed) child.kill();
    if(!closed) {
      try {digest('--browser-finish',claim.run,'blocked');} catch {}
    }
    throw e;
  }
}
function notice() {
  const profile=digest('--show',id);
  const academic=Boolean(profile.profile.academic?.length);
  if(academic && profile.state!=='active')return output({stage:'inactive'});
  const latest=digest('--history',id).runs.find(r=>academic ? r.mode==='scheduled' && r.rev===profile.rev : r.mode==='browser');
  if(!latest || !['ok','partial','failed'].includes(latest.state)) return output({stage:latest?.state??'not_started'});
  if(cmd==='--handoff') assert(latest.run===delivery,'wrong_run');
  const receipt=digest('--receipt',latest.run);
  assert(receipt.id===id && receipt.run===latest.run,'wrong_receipt');
  const raw={id,run:latest.run,stage:latest.state,items:receipt.report.picks,issues:receipt.report.issues,file:receipt.file??null};
  if(academic) {
    raw.sources=receipt.report.sources??[];
    raw.scope='仅使用公开元数据、论文摘要和版本说明，覆盖范围见各条目。';
    if(!raw.items.length && raw.stage==='ok')return output({...raw,stage:'no_updates'});
    if(cmd==='--handoff') assert(Date.now()-Date.parse(latest.finished)<1800000,'stale_delivery');
  }
  const ref=receipt.report.picks.length;

  // Use the authoritative inbox whenever the short report is missing.
  const path=join(root,'host-receipt-'+latest.run+'.json');
  if(existsSync(path) && lstatSync(path).isFile()) {
    const record=saved(path);
    if(record.id===id && record.run===latest.run && record.items.length===ref &&
        record.items.every((v,i)=>v.url===receipt.report.picks[i].url)) {
      raw.coverage=record.coverage;
      if(!academic)raw.scope=record.scope;
      if(typeof record.file==='string' && /^delivery-[\w-]{6}$/.test(basename(dirname(record.file))) &&
          basename(record.file)==='digest.html' && dirname(dirname(dirname(record.file)))===root &&
          /^subscriptions-[a-f0-9]{16}$/.test(basename(dirname(dirname(record.file)))) && existsSync(record.file)) raw.file=record.file;
    }
  }
  if(!raw.file)raw.file=digest('--inbox',latest.run).file??null;
  if(cmd==='--handoff') {
    // Only the triggered Codex turn should take this one-use handoff.
    // Record preparation separately from host completion or delivery.
    const request={id,run:latest.run,requestedAt:new Date().toISOString(),state:'prepared_for_thread',userRead:false};
    try {writeFileSync(join(root,'codex-handoff-'+latest.run+'.json'),JSON.stringify(request),{flag:'wx',mode:0o600});}
    catch(e) {
      if(e.code==='EEXIST') return output({stage:'already_prepared',run:latest.run});
      throw e;
    }
    raw.handoff=request;
  }
  output(raw);
}
async function main() {
  if(cmd==='--help' && id===undefined) return output({
    commands:['--start ID [--desktop]','--await ID [--desktop]','--academic ID [--desktop]','--notice ID','--handoff ID RUN'],
    usage:'Use approved subscriptions only. --academic waits up to five minutes for the next slot. --handoff is for a live scheduled Codex turn only, and does not confirm delivery.'
  });
  if(cmd==='--handoff') {
    assert(!extra.length && [id,delivery].every(s=>/^[a-f0-9-]{36}$/.test(s)),'invalid_arguments');
    return notice();
  }
  assert(!extra.length && (!delivery || (delivery==='--desktop' && cmd!=='--notice')) && ['--start','--await','--academic','--notice'].includes(cmd) && /^[a-f0-9-]{36}$/.test(id),'invalid_arguments');
  if(cmd==='--notice') return notice();
  return dispatch();
}
main().catch(e=>{console.error(JSON.stringify({stage:'stopped',error:e.publicCode||'check_subscription_history'}));process.exitCode=1;});
