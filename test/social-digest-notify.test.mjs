import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {notifyDigest} from '../skills/information-discovery/src/social-digest-notify.mjs';

function sandbox(t) {
  const dir=mkdtempSync(join(tmpdir(),'sq-desktop-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return {dir,receipt:{run:randomUUID(),state:'ok',report:{title:'样例',picks:[{title:'标题',summary:'一次复盘'}]}}};
}
test('notification sends compact plain data once, without a claim of user attention',t=>{
  const {dir,receipt:r}=sandbox(t);
  r.report.picks[0].summary='测试\n'+'a'.repeat(300);
  let count=0, data;
  const fn=payload=>{count++;data=payload;return 'shown';};
  const first=notifyDigest(dir,r,fn);
  assert.equal(first.status,'shown');
  assert.equal(first.readConfirmed,false);
  assert.ok(data.body.length<112);
  assert.equal(data.body.split('\n').length,2);
  const again=notifyDigest(dir,r,fn);
  assert.equal(again.duplicateSuppressed,true);
  assert.equal(again.status,'shown');
  assert.equal(count,1);
});
test('empty, failed and invalid receipts cannot trigger desktop notifications',t=>{
  const {dir,receipt:r}=sandbox(t);
  for(const row of [{...r,run:'../another'},{...r,state:'failed'},{...r,report:{picks:[]}}]){
    assert.throws(()=>notifyDigest(dir,row,()=>{throw Error('unreachable');}),/nothing_to_deliver/);
  }
});
test('crash before receipt causes no repeated delivery or false confirmation',t=>{
  const {dir,receipt:r}=sandbox(t);
  writeFileSync(join(dir,'desktop-'+r.run+'.requested'),'reserved');
  let called=false;
  const result=notifyDigest(dir,r,()=>{called=true;return 'shown';});
  assert.equal(result.duplicateSuppressed,true);
  assert.equal(result.status,'unconfirmed');
  assert.equal(called,false);
});
test('OS submission does not imply display, unknown status is never promoted',t=>{
  const {dir,receipt:r}=sandbox(t);
  for(const [value,expected] of [['unknown','unconfirmed'],['submitted','submitted'],['unsupported','unsupported']]){
    assert.equal(notifyDigest(dir,{...r,run:randomUUID()},()=>value).status,expected);
  }
});
