import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {copyFileSync,mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {digestHTML,learningSummary} from '../skills/information-discovery/src/social-digest-report.mjs';

const stats={feedbackCount:4,paused:false,filtered:1,adjusted:2};
const report={title:'Robotics',mode:'scheduled',status:'ok',
  learning:{...stats,state:'private-history'},picks:[
    {kind:'feed',title:'Robotics Lab',url:'https://github.com/sample/lab',academic:{type:'repository'},
      baseScore:10.4,baseRank:null,personalization:{delta:0.75,action:null,reasons:['操作 <script>bad()</script> & 仿真']}},
    {kind:'feed',title:'Robot policy',url:'https://arxiv.org/abs/2601.12345',academic:{type:'paper'},
      baseScore:11.02,baseRank:1,personalization:{delta:-0.25,action:null,reasons:['同类反馈']}}
  ]};

test('a learned digest separates delivered positions from base ranks and escapes reasons',()=>{
  const before=structuredClone(report);
  const html=digestHTML(report);
  assert.deepEqual(report,before);
  assert.deepEqual(learningSummary(report),stats);
  assert.match(html,/4 条反馈.*2 条候选的排序分.*过滤了 1 条/);
  assert.match(html,/按本期序号反馈/);
  const [,repo,paper]=html.split('<article id=');
  assert.match(repo,/pick-01.*[\s\S]*基础榜未入选 → 本期第 1 名 · 原始分 10\.40 · 排序调整 \+0\.75/);
  assert.match(repo,/&lt;script&gt;bad\(\)&lt;\/script&gt; &amp; 仿真/);
  assert.match(paper,/基础榜第 1 名 → 本期第 2 名 · 原始分 11\.02 · 排序调整 -0\.25/);
  assert.doesNotMatch(html,/<script|private-history/i);
});

test('no implicit learning on unmarked, invalid or paused reports',()=>{
  const baseline=digestHTML({...report,learning:undefined});
  for(const diff of [{feedbackCount:0},{feedbackCount:-1},{adjusted:'<img>'},{paused:'false'}]){
    assert.equal(digestHTML({...report,learning:{...stats,...diff}}),baseline);
  }
  const paused=digestHTML({...report,learning:{...stats,paused:true}});
  assert.match(paused,/个性化排序已暂停/);
  assert.doesNotMatch(paused+baseline,/基础榜|排序调整|同类反馈|按本期序号反馈/);
  assert.doesNotMatch(digestHTML({...report,picks:[]}),/按本期序号反馈/);
});

test('scheduled host hands off the frozen order once, without copying feedback into the ticket',t=>{
  // Use the actual host CLI with a read-only receipt fixture in a disposable
  // workspace. Never invoke a real subscription or write to its directory.
  const dir=mkdtempSync(join(tmpdir(),'digest-learning-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  for(const path of ['scripts','src','data/private-evidence','social-quick-results'])
    mkdirSync(join(dir,path),{recursive:true});
  const host=join(dir,'scripts/social-digest-host.mjs');
  copyFileSync(new URL('../skills/information-discovery/scripts/social-digest-host.mjs',import.meta.url),host);
  copyFileSync(new URL('../skills/information-discovery/src/social-digest-report.mjs',import.meta.url),join(dir,'src/social-digest-report.mjs'));
  const id=randomUUID(),run=randomUUID(),file=join(dir,'digest.html'),slot=new Date().toISOString();
  const rows={
    '--show':{id,rev:3,state:'completed',profile:{academic:[{source:'arxiv'}],frequency:'once',runAt:slot}},
    '--history':{runs:[{run,mode:'scheduled',rev:2,slot,finished:slot,state:'ok'}]},
    '--receipt':{id,run,report},'--inbox':{file}
  };
  writeFileSync(file,digestHTML(report));
  writeFileSync(join(dir,'scripts/social-digest.mjs'),
    'const rows='+JSON.stringify(rows)+';console.log(JSON.stringify(rows[process.argv[2]]));');
  const call=(...args)=>JSON.parse(execFileSync(process.execPath,[host,...args],{cwd:dir,encoding:'utf8',windowsHide:true}));
  const preview=call('--notice',id);
  assert.deepEqual(preview.learning,stats);
  assert.deepEqual(preview.items.map(p=>[p.originalRank,p.baseRank]),[[1,null],[2,1]]);
  assert.equal(preview.handoff,undefined);
  const out=call('--handoff',id,run);
  assert.deepEqual(out.items,preview.items);
  assert.deepEqual(out.handoff.urls,report.picks.map(p=>p.url));
  assert.equal(out.handoff.file,file);
  assert.equal(out.handoff.rev,2);
  assert.equal(out.handoff.userRead,false);
  assert.equal(out.handoff.state,'prepared_for_thread');
  assert.doesNotMatch(JSON.stringify(out.handoff),/private-history|feedbackCount|同类反馈/);
  assert.equal(call('--handoff',id,run).stage,'already_prepared');
});
