import {mkdirSync,mkdtempSync,writeFileSync,lstatSync,readFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {join,resolve} from 'node:path';
import {userInfo} from 'node:os';
import {hash,requireDigest} from '../src/social-digest.mjs';
import {openDigest,previewDigest,discoverResearch} from '../src/social-digest-store.mjs';
import {notifyDigest} from '../src/social-digest-notify.mjs';
import {digestHTML} from '../src/social-digest-report.mjs';

const sourceRoot=resolve('social-quick-results');
const user=userInfo();
const directory=join(sourceRoot,'subscriptions-'+hash([user.homedir,user.username,user.uid]).slice(0,16));
const [action,first,second,...extra]=process.argv.slice(2);
const usage={
  input:'Use a JSON object or - for UTF-8 JSON on stdin. Plans use Beijing time. Node >=22.13.',
  sample:{title:'研究动态',keywords:['robotics','机器人'],kinds:['articles','authors'],frequency:'weekly',weekday:1,at:'09:00',limit:5},
  academicSample:{title:'机器人学习',keywords:['robot learning','lerobot'],academic:[{"source":"arxiv","query":"robot learning","categories":["cs.RO"]},{"source":"github","query":"robot learning"},{"source":"github","repo":"huggingface/lerobot"}]},
  feedback:'save / approve / skip / undo. Use the delivered rank, not the re-ranked position.',
  commands:['--learn ID JSON','--learning ID [pause|resume|reset]','--deep-start ID REV','--deep-pool RUN','--deep-finish RUN JSON','--rate RUN RANK ACTION','--preferences ID [JSON]','--personalized RUN','--discover JSON','--preview JSON','--propose JSON','--edit ID JSON','--list','--show ID','--activate ID APPROVAL',
    '--run ID','--browser-claim ID','--browser-finish RUN SESSION_NAME_OR_blocked','--tick [ID]','--tick-rev ID REV','--watch [seconds]','--unread','--mark-read RUN','--history ID','--inbox RUN','--receipt RUN','--notify RUN','--hide RUN RANK','--unhide RUN RANK',
    '--pause ID','--resume ID APPROVAL','--cancel ID']
};
function profile(arg,limit=16000) {
  const raw=arg==='-'?readFileSync(0,'utf8'):arg;
  requireDigest(raw && raw.length<limit,'invalid_json');
  try { return JSON.parse(raw.replace(/^\uFEFF/,'')); } catch {requireDigest(false,'invalid_json');}
}
function print(data){console.log(JSON.stringify(data));}
function publish(result,html) {
  if(!result.report) return result;
  try {
    const dir=mkdtempSync(join(directory,result.run?'delivery-':'preview-'));
    const file=join(dir,'digest.html');
    writeFileSync(file,html || digestHTML(result.report),{flag:'wx',mode:0o600});
    return {...result,file};
  } catch {
    if(!result.run) requireDigest(false,'preview_export_failed');
    return {...result,exportError:'use --inbox with this run ID to export again'};
  }
}

async function main() {
  if(!action || action==='--help') return print(usage);
  const arity={'--learn':2,'--learning':second===undefined?1:2,'--deep-start':2,'--deep-pool':1,'--deep-finish':2,'--rate':3,'--preferences':second===undefined?1:2,'--personalized':1,'--discover':1,'--preview':1,'--propose':1,'--edit':2,'--list':0,'--show':1,'--activate':2,
    '--run':1,'--browser-claim':1,'--browser-finish':2,'--tick-rev':2,'--tick':first===undefined?0:1,'--watch':first===undefined?0:1,'--unread':0,'--mark-read':1,'--history':1,'--inbox':1,'--receipt':1,'--notify':1,'--hide':2,'--unhide':2,
    '--pause':1,'--resume':2,'--cancel':1};
  requireDigest(Object.hasOwn(arity,action) && process.argv.length===3+arity[action],'invalid_command');
  mkdirSync(sourceRoot,{recursive:true,mode:0o700});
  requireDigest(lstatSync(sourceRoot).isDirectory(),'unsafe_source_root');
  mkdirSync(directory,{recursive:true,mode:0o700});
  requireDigest(lstatSync(directory).isDirectory(),'unsafe_directory');
  if(action==='--discover') return print(publish(await discoverResearch(profile(first))));
  if(action==='--preview') return print(publish(previewDigest(sourceRoot,profile(first))));
  const store=openDigest({directory,sourceRoot});
  try {
    if(action==='--learn')return print(store.learn(first,profile(second)));
    if(action==='--learning')return print(store.learning(first,second));
    if(action==='--deep-start'){
      requireDigest(/^[1-9]\d{0,9}$/.test(second),'invalid_revision');
      return print(await store.deepStart(first,Number(second)));
    }
    if(action==='--deep-pool')return print(store.deepPool(first));
    if(action==='--deep-finish')return print(store.deepFinish(first,profile(second,2000000)));
    if(action==='--rate')return print(store.rate(first,Number(second),extra[0]));
    if(action==='--personalized')return print(store.personalized(first));
    if(action==='--preferences')return print(store.preferences(first,second===undefined?undefined:profile(second)));
    if(action==='--unread') return print(store.unread());
    if(action==='--mark-read') return print(store.markRead(first));
    if(action==='--list') return print(store.list());
    if(action==='--show') return print(store.show(first));
    if(action==='--propose') return print(store.propose(profile(first)));
    if(action==='--history') return print(store.history(first));
    if(action==='--notify') return print(notifyDigest(directory,store.inbox(first)));
    if(action==='--receipt') {
      const {html,...receipt}=store.inbox(first);
      return print(receipt);
    }
    if(action==='--inbox') {
      const {html,...receipt}=store.inbox(first);
      return print(publish(receipt,html));
    }
    if(action==='--hide'||action==='--unhide') return print(store.feedback(first,Number(second),action==='--hide'));
    if(action==='--browser-claim') return print(store.browserClaim(first));
    if(action==='--browser-finish') return print(publish(store.browserFinish(first,second)));
    if(action==='--run') return print(publish(await store.run(first)));
    if(action==='--tick-rev') {
      requireDigest(/^[1-9]\d{0,9}$/.test(second),'invalid_revision');
      return print((await store.tick({id:first,expectedRev:Number(second)})).map(r=>publish(r)));
    }
    if(action==='--tick') return print((await store.tick({id:first})).map(r=>publish(r)));
    if(action==='--watch') {
      const controller=new AbortController(), {signal}=controller;
      const stop=()=>controller.abort();
      requireDigest(first===undefined || /^[1-9]\d{0,4}$/.test(first),'invalid_watch_seconds');
      const timeout=first?setTimeout(stop,1000*Number(first)):null;
      process.once('SIGINT',stop);
      process.once('SIGTERM',stop);
      store.heartbeat();
      const heartbeat=setInterval(()=>store.heartbeat(),30000);
      try {
        print({pollSeconds:30,delivery:'local_inbox',stop:'Ctrl+C'});
        while(!signal.aborted) {
          const results=await store.tick({signal});
          for(const result of results) {
            const {report,...receipt}=publish(result);
            print({...receipt,picks:report?.picks.length});
          }
          await delay(30000,null,{signal}).catch(e=>{if(!signal.aborted) throw e;});
        }
      } finally {clearInterval(heartbeat);clearTimeout(timeout);}
      return;
    }
    return print(store.change(first,action.slice(2),action==='--edit'?profile(second):second));
  } finally {store.close();}
}
main().catch(e=>{console.error(JSON.stringify({error:e.digestError||'operation_failed'}));process.exitCode=1;});
