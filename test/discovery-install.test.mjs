import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {readFileSync,existsSync,mkdtempSync,rmSync,cpSync} from 'node:fs';
import {tmpdir,userInfo} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {hash} from '../skills/information-discovery/src/social-digest.mjs';
import {openDigest} from '../skills/information-discovery/src/social-digest-store.mjs';

test('standalone academic install, offline preview, one-shot handoff and stale-plan protection',async t=>{
 const cwd=mkdtempSync(join(tmpdir(),'discovery-install-')),skill=join(cwd,'installed skill');
 t.after(()=>rmSync(cwd,{recursive:true,force:true}));
 cpSync(new URL('../skills/information-discovery/',import.meta.url),skill,{recursive:true});
 const profile=JSON.parse(readFileSync(join(skill,'examples','robot-learning.json'),'utf8'));
 const call=(script,...args)=>JSON.parse(execFileSync(process.execPath,[join(skill,'scripts',script+'.mjs'),...args],
   {cwd,encoding:'utf8',input:JSON.stringify(profile),windowsHide:true,timeout:10000}));
 const host=(...args)=>call('social-digest-host',...args);
 assert.ok(host('--help').commands.includes('--handoff ID RUN'));
 const preview=call('social-digest','--preview','-');
 assert.equal(preview.terms.maxRequestsPerSlot,3);
 assert.equal(preview.report.mode,'preview');
 const user=userInfo(),sourceRoot=join(cwd,'social-quick-results');
 const directory=join(sourceRoot,'subscriptions-'+hash([user.homedir,user.username,user.uid]).slice(0,16));
 assert(!existsSync(join(directory,'subscriptions.sqlite')));
 let now=Date.now()-8*86400000;
 const store=openDigest({sourceRoot,directory,clock:()=>now,fetchResearch:async spec=>spec.repo?[{
   kind:'feed',source:'GitHub Releases',title:'LeRobot',url:'https://github.com/example/demo/releases/tag/v1',
   quote:'demo',body:'demo',academic:{type:'release',prerelease:false},quality:0.6,author:'Example',
   publishedAt:new Date(now-10000).toISOString(),capturedAt:new Date(now).toISOString(),coverage:'sample'
 }]:[]});
 try {
   const p=store.propose(profile);
   store.change(p.id,'activate',p.approval);
   now=Date.now();
   const [row]=await store.tick({id:p.id});
   const notice=host('--notice',p.id);
   assert.equal(notice.items.length,1);
   const result=host('--handoff',p.id,row.run);
   assert.deepEqual(result.items,notice.items);
   assert.equal(result.handoff.state,'prepared_for_thread');
   assert.equal(host('--handoff',p.id,row.run).stage,'already_prepared');
   store.change(p.id,'pause');
   assert.equal(host('--notice',p.id).stage,'inactive');
   assert.equal(host('--academic',p.id).stage,'not_due_or_already_claimed');
 } finally {store.close();}
});

test('report replay accepts only the exact previous masthead and keeps old evidence intact',async()=>{
 const {replayEdition}=await import('../skills/information-discovery/src/discovery-brand.mjs');
 const modern='<strong>INFORMATION DISCOVERY</strong><div>entry</div>';
 const old=modern.replace('INFORMATION DISCOVERY','SOCIAL QUICK');
 assert.equal(replayEdition('fit.html',modern,old),old);
 assert.equal(replayEdition('fit.html',modern,old+'!'),modern);
 assert.equal(replayEdition('fit.json',modern,old),modern);
});

test('one-shot push binds the activated revision and recovers an unclaimed completed run once',async t=>{
 const cwd=mkdtempSync(join(tmpdir(),'discovery-once-'));
 t.after(()=>rmSync(cwd,{recursive:true,force:true}));
 const skill=join(cwd,'skill');
 cpSync(new URL('../skills/information-discovery/',import.meta.url),skill,{recursive:true});
 const user=userInfo(),sourceRoot=join(cwd,'social-quick-results');
 const directory=join(sourceRoot,'subscriptions-'+hash([user.homedir,user.username,user.uid]).slice(0,16));
 const store=openDigest({sourceRoot,directory,fetchResearch:async()=>[{
  kind:'feed',source:'OpenAlex',title:'Robot learning',body:'We propose a robot control method with a finite action window.',
  quote:'We propose',url:'https://arxiv.org/abs/2412.00001',academic:{type:'paper',id:'2412.00001',provider:'openalex',version:null,updatedAt:null},
  publishedAt:null,capturedAt:new Date().toISOString(),quality:0.5,coverage:'fixture',author:null
 }]});
 try{
  const p=store.propose({title:'Once',keywords:['robot'],frequency:'once',runAt:new Date().toISOString(),
    academic:[{source:'openalex',query:'robot learning'}]});
  const {id,rev}=store.change(p.id,'activate',p.approval);
  const push=r=>JSON.parse(execFileSync(process.execPath,[join(skill,'scripts/social-digest-host.mjs'),'--push',id,String(r)],{
    cwd,windowsHide:true,timeout:10000,encoding:'utf8',stdio:['ignore','pipe','pipe']}));
  const [receipt]=await store.tick({id,expectedRev:rev});
  assert.equal(store.show(id).state,'completed');
  assert.throws(()=>push(rev+1),e=>/plan_changed/.test(e.stderr));
  const result=push(rev);
  assert.equal(result.run,receipt.run);
  assert.equal(result.items.length,1);
  assert.equal(result.handoff.state,'prepared_for_thread');
  assert.equal(push(rev).stage,'already_prepared');
  assert.equal(store.history(id).runs.length,1);
 }finally{store.close();}
});
