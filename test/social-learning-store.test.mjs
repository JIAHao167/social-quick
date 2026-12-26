import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { feedbackState, topicId } from '../skills/information-discovery/src/social-learning-store.mjs';
import { signalsFor, storyId } from '../skills/information-discovery/src/social-learning-rank.mjs';

const args = ['master','cs,transport','DE,UK','2030','ra','v3:firstpaper,taught'];
const phd = (params = args) => topicId({version:3, args:params});
const quick = (...plan) => topicId({session:{mode:'quick_browser'},plan});
const q = {platform:'zhihu',keyword:'example data'};
const n = {platform:'xiaohongshu',keyword:'EXAMPLE DATA'};
const a = phd(), b = quick(q,n);
const article = 'https://example.test/research/hello';
const one = storyId(article), two = storyId(article + '/next');
const signals = signalsFor({kind:'firsthand',use:'research',outcome:'paper',title:'SECRET_TITLE'});
const save = {id:one,action:'save',signals};
const skip = {id:two,action:'skip',signals:[]};
const blank = {revision:0,enabled:true,freshness:'balanced',entries:[]};

function sandbox(t) {
  const root = mkdtempSync(join(tmpdir(),'local-marks-'));
  t.after(() => rmSync(root, {recursive:true,force:true}));
  const file = join(root,'state','marks.sqlite');
  const run = (command = null, topic = a) => feedbackState(file,topic,command);
  return {root,file,run};
}

test('topic keys canonicalize sets and isolate changed goals, dates, stages and searches', () => {
  assert.match(a,/^[a-f0-9]{64}$/);
  assert.notEqual(a,b);
  assert.equal(a, phd(['master','transport,cs','UK,DE','2030','ra','v3:taught,firstpaper']));
  for (const [i, v] of ['other','cs','DE','2031','phd','v3'].entries()) {
    assert.notEqual(a,phd(args.with(i,v)));
  }
  assert.equal(b,quick(n,{...q,keyword:'  Example   DATA  '}));
  assert.notEqual(b,quick(n));
  assert.notEqual(b,quick(q,{...n,keyword:'examples data'}));
  for (const run of [{}, {version:2,args}, {version:3,args:args.with(5,'v2')},
    {session:{mode:'quick_browser'},plan:[]}]) assert.throws(() => topicId(run), /invalid_topic/);
});

test('cold reads and invalid first changes leave no storage, even a parent folder', t => {
  const {root,file,run} = sandbox(t);
  assert.deepEqual(run(),blank);
  assert.throws(() => feedbackState(file,'untrusted'),/invalid_topic/);
  assert.throws(() => run({revision:1,changes:[save]}),/stale_revision/);
  for (const changes of [[],[save,save],Array(11).fill(save),[null],[{...save,id:article}],
    [{...save,signals:['@private']}],[{...save,signals:null}],[{...save,action:'like'}],
    [{...save,title:'SECRET_TITLE'}],[save,{...skip,signals:['not_tag']}]]){
    assert.throws(() => run({revision:0,changes}), /invalid_feedback/);
  }
  for(const bad of [{revision:-1,changes:[save]}, {revision:0,control:'forget'},
    {revision:0,control:'reset',changes:[save]}]) assert.throws(() => run(bad),/invalid_feedback/);
  assert.ok(!existsSync(join(root,'state')));
});

test('an item has one persisted label, repeated writes are neutral and clear is reversible', t => {
  const {run,file} = sandbox(t);
  const first = run({revision:0,changes:[save,skip]});
  assert.equal(first.revision,1);
  assert.equal(first.entries.length,2);
  assert.deepEqual(first,run({revision:1,changes:[skip,save]}));
  const approved = {...save,action:'approve'};
  const edited = run({revision:1,changes:[approved,{id:two,action:'clear'}]});
  assert.deepEqual(edited,{...blank,revision:2,entries:[approved]});
  assert.deepEqual(run(),edited);
  assert.deepEqual(run({revision:2,changes:[{id:one,action:'clear'}]}),{...blank,revision:3});
  const raw = readFileSync(file);
  for (const token of [article,'SECRET_TITLE','example data',...args]) {
    if (token.length >= 5) assert.ok(!raw.includes(token));
  }
});

test('pause prevents new signals, keeps previous ones, and reset invalidates old clients only in its topic', t => {
  const {run} = sandbox(t);
  const before = run({revision:0,changes:[save]});
  const unrelated = run({revision:0,changes:[skip]},b);
  const paused = run({revision:1,control:'pause'});
  assert.deepEqual(paused,{...before,revision:2,enabled:false});
  assert.throws(() => run({revision:2,changes:[{id:one,action:'clear'},skip]}),/learning_paused/);
  assert.deepEqual(run(),paused);
  assert.deepEqual(run({revision:2,control:'resume'}),{...before,revision:3});
  assert.throws(() => run({revision:1,changes:[skip]}),/stale_revision/);
  assert.deepEqual(run({revision:3,control:'reset'}),{...blank,revision:4});
  assert.throws(() => run({revision:0,changes:[save]}),/stale_revision/);
  assert.deepEqual(run(null,b),unrelated);
});

test('freshness can be set by itself or atomically with explicit labels for one topic', t => {
  const {run} = sandbox(t);
  const recent = run({revision:0,control:'recent'});
  assert.deepEqual(recent,{...blank,revision:1,freshness:'recent'});
  assert.deepEqual(run({revision:1,control:'recent'}),recent);
  assert.deepEqual(run(null,b),blank);
  const oneLabel = run({revision:1,changes:[save]});
  assert.equal(oneLabel.freshness,'recent');
  assert.deepEqual(run({revision:2,control:'balanced'}),{...blank,revision:3,entries:[save]});
  const both = run({revision:3,changes:[skip],freshness:'recent'});
  assert.equal(both.revision,4);
  assert.equal(both.entries.length,2);
  assert.equal(both.freshness,'recent');
  assert.throws(() => run({revision:4,changes:[save],freshness:'private'}),/invalid_feedback/);
  assert.throws(() => run({revision:4,control:'pause',freshness:'balanced'}),/invalid_feedback/);
  assert.deepEqual(run(),both);
  assert.equal(run({revision:4,control:'pause'}).freshness,'recent');
  assert.throws(() => run({revision:5,control:'balanced'}),/learning_paused/);
  assert.deepEqual(run({revision:5,control:'reset'}),{...blank,revision:6});
});

test('force a SQLite error after a successful first operation and check transaction rollback', t => {
  const {run,file} = sandbox(t);
  const old = run({revision:0,changes:[save]});
  const db = new DatabaseSync(file);
  try {
    db.exec("CREATE TRIGGER testfail BEFORE INSERT ON marks BEGIN SELECT RAISE(ABORT,'test_failure'); END;");
  } finally { db.close(); }
  assert.throws(() => run({revision:1,changes:[{id:one,action:'clear'},skip],freshness:'recent'}),/test_failure/);
  assert.deepEqual(run(),old);
});

test('never adopts an unrelated SQLite database', t => {
  const {root} = sandbox(t);
  const other = join(root,'other.sqlite');
  const db = new DatabaseSync(other);
  try { db.exec('CREATE TABLE unrelated(x integer)'); } finally { db.close(); }
  const before = readFileSync(other);
  assert.throws(() => feedbackState(other,a,{revision:0,changes:[save]}),/invalid_store/);
  assert.deepEqual(readFileSync(other),before);
});
