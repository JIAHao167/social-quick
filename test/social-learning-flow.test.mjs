import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runPersonal } from '../skills/information-discovery/src/social-personal.mjs';
import { personalHTML } from '../skills/information-discovery/src/social-personal-report.mjs';
import { quickRun, quickHTML } from '../skills/information-discovery/src/social-quick.mjs';
import { feedbackView } from '../skills/information-discovery/src/social-learning.mjs';
import { storyId } from '../skills/information-discovery/src/social-learning-rank.mjs';

const cli = fileURLToPath(new URL('../skills/information-discovery/scripts/social-learning.mjs', import.meta.url));
const api = new URL('../skills/information-discovery/src/social-learning.mjs', import.meta.url).href;
const started = '2024-01-01T00:00:00.000Z';

test('a pending lead promoted after a skip cannot also appear in the appendix', () => {
  const rows = Array.from({length:13}, (_,i)=>({
    title:'小组' + i, url:'https://zhuanlan.zhihu.com/p/' + (100 + i),
    kind:'lab', use:'ra', depth:3, action:3, field:2, fit:i>=10?'uncertain':'direct'
  }));
  const entries = [1,11].map(i=>({id:storyId(rows[i].url), action:'skip', signals:[]}));
  const view = feedbackView({rows,includeLeads:true},{revision:1,enabled:true,entries});
  assert.equal(view.items[10].after,10);
  assert.deepEqual(view.leadsToVerify,[13]);
  assert.equal(view.items[11].after,null);
});

test('a quick v5 sheet must match the archived batch before accepting a mark', async t => {
  const {root,call,reject} = isolate(t), events=[];
  const run = await quickRun(['美国博士申请经验'],{review:true,exchange(type,req,validate){
    const value = type==='search' ? [[],[['article','937','我的美国博士申请经验']]] :
      type==='review' ? req.map(v=>[v.url,v.at,['firsthand',2,'整理套磁过程',0,'第一轮整理经历',null]]) :
      {url:req.url, observedAt:new Date().toISOString(),bodyChars:400,figures:1,tags:[1,2,8,13],
        commentSignals:2,thread:{pages:[11,60],folds:0,remaining:0,reported:63,texts:60,empty:0,mediaOnly:0,
          clipped:0,stop:'stable',nested:[],alternate:{texts:60,absent:0,extra:0}}};
    const result=validate(value);
    const event={sequence:events.length+1,type,at:new Date().toISOString(),
      ...(type==='search'?{picks:result.picks,lists:result.lists}:{receipt:result})};
    events.push(event);
    writeFileSync(join(root,'step-'+event.sequence+'.json'),JSON.stringify(event));
    return result;
  }});
  run.session.events=events;
  writeFileSync(join(root,'run.json'),JSON.stringify(run));
  const html=quickHTML(run);
  writeFileSync(join(root,'reading-list.html'),html);
  const first=call('--show',root);
  assert.equal(first.items.length,1);
  writeFileSync(join(root,'reading-list.html'),'other sheet');
  reject(/archive_check_failed/,'--rate',root,first.ref,'0','1=approve');
  writeFileSync(join(root,'reading-list.html'),html);
  assert.equal(call('--rate',root,first.ref,'0','1=approve').items[0].mark,'approve');
});

function isolate(t) {
  const root = mkdtempSync(join(tmpdir(), 'learning flow-'));
  t.after(() => rmSync(root, {recursive:true, force:true}));
  const env = {...process.env, HOME:root, USERPROFILE:root};
  delete env.NODE_OPTIONS;
  const spawn = (...args) => spawnSync(process.execPath, args, {
    cwd:root, env, timeout:15000, encoding:'utf8', windowsHide:true,
  });
  // No feedback API or CLI runs until the OS has confirmed a disposable home.
  const probe = spawn('-p', 'require("node:os").homedir()');
  assert.equal(probe.status, 0, probe.stderr);
  assert.equal(probe.stdout.trim(), root);
  function json(run) {
    assert.equal(run.status, 0, run.stderr);
    return JSON.parse(run.stdout);
  }
  return {
    root,
    call: (...args) => json(spawn(cli, ...args)),
    reject: (error, ...args) => {
      const run = spawn(cli, ...args);
      assert.equal(run.status, 1);
      assert.match(run.stderr, error);
    },
    auto: dir => json(spawn('--input-type=module', '-e', `
      import { homedir } from 'node:os';
      import { readFileSync, writeFileSync } from 'node:fs';
      import { join } from 'node:path';
      if (homedir() !== process.cwd()) throw Error('sandbox_home');
      const { autoReadingList } = await import(process.argv[1]);
      const dir = process.argv[2];
      const run = JSON.parse(readFileSync(join(dir,'run.json'),'utf8'));
      const view = autoReadingList(run, (name,body) => {
        if (name !== 'for-you.html') throw Error('unexpected_name');
        writeFileSync(join(dir,name),body,{flag:'wx'});
      });
      console.log(JSON.stringify(view));
    `, api, dir)),
  };
}

// Synthetic browser receipts with the same first story across batches. A
// duplicate card in each search should never produce a second ranked entry.
async function archive(root, name, offset = 0, year = '2030') {
  const dir = join(root,name);
  const args = ['master','transport','AU',year,'ra','v3'];
  let count = 0;
  const run = await runPersonal(args, (type, request, validate) => {
    if (type === 'focus') return validate({route: request.canFinish && count >= 12 ? null :
      (request.available.find(r => r.purpose === 'ra') ?? request.available[0]).route});
    if (type === 'search') {
      const cards = Array.from({length:3}, () => {
        const id = ++count === 1 ? '1' : String(offset + count);
        return [request.platform === 'zhihu' ? id : id.padStart(24,'b'), '交通仿真报告 ' + id];
      });
      return validate({status:'ok',cards:[...cards,cards[0]]});
    }
    if (type === 'choose') {
      assert.equal(request.pool.length,3);
      return validate([0,1,2]);
    }
    if (type === 'read') return validate(request.picks.map(({url}) => ({
      url,at:started,chars:320,figures:0,photos:0,reported:null,nodes:0,texts:0,
      direct:true,useful:true,ra:false,paging:{initial:0,more:0,expands:0,stop:'unavailable'},
    })));
    assert.equal(type,'review');
    return validate(request.map(({url}, i) => [url,started,[
      'firsthand','AU',3,'master',3,'research',null,0,'仿真样本组' + String.fromCharCode(65 + i),
      '用仿真结果建立基线','仅为研究方法参考',null,'historical',3,'direct','experiment',
    ]]));
  }, started);
  mkdirSync(dir);
  writeFileSync(join(dir,'run.json'),JSON.stringify(run));
  writeFileSync(join(dir,'reading-list.html'),personalHTML(run));
  return dir;
}

const read = (dir,name) => readFileSync(join(dir,name),'utf8');
const top = view => view.items.filter(r => r.after !== null).sort((a,b) => a.after - b.after);

test('CLI persists explicit marks, refills skips, and exports a separate replayable reading list', async t => {
  const {root,call,reject} = isolate(t);
  const dir = await archive(root,'first');
  const saved = [read(dir,'run.json'),read(dir,'reading-list.html')];
  const cold = call('--show',dir);
  assert.equal(cold.revision,0);
  assert.equal(cold.items.length,12);
  assert.deepEqual(top(cold).map(r => r.before),[1,2,3,4,5,6,7,8,9,10]);
  const args = ['--rate',dir,cold.ref];
  const changed = call(...args,'0','1=skip','4=save','7=approve','--recent');
  assert.equal(changed.revision,1);
  assert.equal(changed.freshness,'recent');
  assert.deepEqual(changed.counts,{save:1,approve:1,skip:1});
  assert.equal(changed.items[0].after,null);
  assert.ok(changed.items[3].after < 4);
  assert.ok(top(changed).some(r => r.before === 11));
  assert.equal(new Set(top(changed).map(r => r.url)).size,10);
  assert.deepEqual(call(...args,'1','4=save'),changed);
  reject(/stale_revision/,...args,'0','4=clear');
  reject(/unknown_row/,...args,'1','1=clear','13=approve');
  reject(/invalid_feedback/,...args,'1','3=save','3=skip');
  assert.deepEqual(call('--show',dir),changed);
  const {path,...exported} = call('--export',dir);
  assert.deepEqual(exported,changed);
  assert.equal(dirname(path),dir);
  const html = readFileSync(path,'utf8');
  assert.ok(html.includes(changed.items[3].url));
  assert.doesNotMatch(html,/<form\b/i);
  assert.deepEqual([read(dir,'run.json'),read(dir,'reading-list.html')],saved);
  const undone = call(...args,'1','1=clear','--balanced');
  assert.equal(undone.freshness,'balanced');
  assert.equal(undone.counts.skip,0);
  assert.equal(undone.items[0].mark,null);
  writeFileSync(join(dir,'reading-list.html'),'tampered');
  reject(/archive_check_failed/,...args,'2','4=clear');
  writeFileSync(join(dir,'reading-list.html'),saved[1]);
  assert.deepEqual(call('--show',dir),undone);
});

test('automatic next-batch ranking inherits only same-topic marks, pause and reset restore baseline', async t => {
  const {root,call,reject,auto} = isolate(t);
  const first = await archive(root,'a');
  const next = await archive(root,'b',100);
  const other = await archive(root,'c',100,'2031');
  assert.equal(auto(next),null);
  const {ref} = call('--show',first);
  call('--rate',first,ref,'0','1=skip','3=save');
  reject(/wrong_batch/,'--rate',next,ref,'1','2=skip');
  const view = auto(next);
  assert.deepEqual(view,call('--show',next));
  assert.notEqual(view.ref,ref);
  assert.equal(view.items[0].mark,'skip');
  assert.ok(view.items.some(r => !r.mark && r.delta > 0 && r.reasons.length));
  assert.ok(!top(view).some(r => r.mark === 'skip'));
  assert.equal(new Set(top(view).map(r => r.key)).size,10);
  assert.ok(read(next,'for-you.html').includes(top(view)[0].title));
  assert.equal(auto(other),null);
  const pause = call('--control',next,view.ref,'1','pause');
  assert.equal(pause.enabled,false);
  assert.equal(top(pause)[0].before,1);
  assert.equal(auto(first),null);
  reject(/learning_paused/,'--rate',first,ref,'2','2=save');
  const active = call('--control',first,ref,'2','resume');
  assert.equal(active.enabled,true);
  assert.equal(active.items[2].mark,'save');
  const reset = call('--control',first,ref,'3','reset');
  assert.deepEqual(reset.counts,{save:0,approve:0,skip:0});
  assert.equal(auto(first),null);
});
