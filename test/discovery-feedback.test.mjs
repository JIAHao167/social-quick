import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizePreferences,applyFeedback,personalize} from '../skills/information-discovery/src/discovery-feedback.mjs';

const paper=(n,title,extra={})=>({id:'2502.'+String(n).padStart(5,'0'),title,points:4,...extra});
const ids=items=>items.map(x=>x.id);
const adjustment=item=>item.personalization.delta;
const gait=paper(1,'Humanoid locomotion',{task:'人形步态',reproduction:{minimum:'hardware'}});
const touch=paper(2,'Tactile control',{task:'触觉传感',code:{linked:true},reproduction:{minimum:'simulation'}});
const items=[gait,touch];

test('preferences normalize phrases and reject conflicting or private input',()=>{
  assert.deepEqual(normalizePreferences(),{prefer:[],avoid:[]});
  assert.deepEqual(normalizePreferences({prefer:['  ＶＬＡ ','VLA','触觉','code','配套代码'],avoid:['Noise']}),
    {prefer:['vla','触觉','配套代码'],avoid:['noise']});
  for(const prefs of [null, {unknown:[]},{prefer:'tactile'},{avoid:[null]},{prefer:['配套代码'],avoid:['github']},
    {prefer:[' DATA   sources '],avoid:['data sources']},{prefer:Array(17).fill('test')},{avoid:['a'.repeat(61)]}]){
    assert.throws(()=>normalizePreferences(prefs),/preferences/);
  }
  for(const term of ['','\n科学','token:123','x@example.test','https://example.test','12345678901','ghp_abc123','<a>']){
    assert.throws(()=>normalizePreferences({prefer:[term]}),/invalid_preferences/);
  }
});
test('empty preferences and unrelated feedback preserve incoming order even on unsorted candidates',()=>{
  const first=paper(3,'Invited talk',{points:2});
  const source=[first,...items],snapshot=structuredClone(source);
  for(const result of [personalize(source),personalize(source,{prefer:['missing']},applyFeedback({},paper(5,'Other'),'like'))]){
    assert.deepEqual(ids(result),ids(source));
    assert(result.every(x=>adjustment(x)===0&&x.personalization.reasons.length===0));
    assert.notEqual(result[0],first);
  }
  assert.deepEqual(source,snapshot);
  assert.deepEqual(personalize([]),[]);
});
test('abstract keywords match standalone phrases without inventing verified implementations',()=>{
  const a={id:gait.id,title:'Paid tools written in C++',excerpt:'Code will be released soon.',score:11.1};
  const b={id:touch.id,title:'AI for control',excerpt:'Tactile robot learning',score:11};
  for(const prefer of [['AI'],['robot learning'],['tactile']]){
    const result=personalize([a,b],{prefer});
    assert.deepEqual(ids(result),[b.id,a.id]);
    assert.equal(adjustment(result[1]),0);
    assert.equal(result[0].score,11);
  }
  assert.equal(adjustment(personalize([a],{prefer:['C++']})[0]),0.2);
  assert.equal(adjustment(personalize([a],{prefer:['code']})[0]),0);
  assert.equal(personalize([a,b],{avoid:['paid']})[0].id,b.id);
});
test('review preferences use checked facts, leave evidence and reviewer scores unchanged',()=>{
  const snapshot=structuredClone(items);
  const [a,b]=personalize(items,{prefer:['配套代码','可仿真','触觉','tactile'],avoid:['需要硬件']});
  assert.equal(a.id,touch.id);
  assert.equal(adjustment(a),0.2);
  assert.equal(adjustment(b),-0.2);
  assert.match(a.personalization.reasons[0],/配套代码/);
  assert.match(b.personalization.reasons[0],/需要硬件/);
  assert.equal(a.points,touch.points);
  assert.deepEqual(items,snapshot);
  const pending=paper(3,'GitHub',{code:{linked:false,status:'unverified'},fit:'尚无配套代码'});
  assert.equal(adjustment(personalize([pending],{prefer:['github']})[0]),0);
  const offline=paper(4,'Audit',{reproduction:{minimum:'offline'}});
  assert.ok(adjustment(personalize([offline],{prefer:['离线复核']})[0])>0);
});
test('positive, negative, hidden and undo actions replace each other per paper and subscription',()=>{
  const liked=applyFeedback({},touch,'like');
  const less=applyFeedback(liked,touch,'less');
  const hidden=applyFeedback(less,touch,'hide');
  const next=applyFeedback(hidden,touch,'undo');
  assert.equal(personalize(items,{},liked)[0].id,touch.id);
  assert.equal(personalize([touch,gait],{},less)[0].id,gait.id);
  assert.deepEqual(ids(personalize(items,{prefer:['触觉']},hidden)),[gait.id]);
  assert.deepEqual(hidden[touch.id].tags,[]);
  assert.deepEqual(next,{});
  assert.deepEqual(ids(personalize(items,{},next)),ids(items));
  assert.deepEqual(ids(personalize(items,{},{})),ids(items));
  assert.deepEqual(applyFeedback(liked,touch,'like'),liked);
  assert.equal(liked[touch.id].action,'like');
  assert.equal(less[touch.id].action,'less');
  assert.throws(()=>liked[touch.id].tags.pop(),TypeError);
  const loaded=JSON.parse(JSON.stringify(liked));
  const updated=applyFeedback(loaded,gait,'less');
  loaded[touch.id].tags.length=0;
  assert.ok(updated[touch.id].tags.length);
});
test('two distinct votes are required for bounded related-paper influence; no full text retained',()=>{
  const a=paper(3,'Tactile display',{fit:'private note',excerpt:'private excerpt'});
  const b=paper(4,'Tactile feedback');
  const one=applyFeedback({},a,'like');
  assert.doesNotMatch(JSON.stringify(one),/tactile|display|private|fit|excerpt/i);
  const again=applyFeedback(one,a,'like');
  const both=applyFeedback(again,b,'like');
  const opposed=applyFeedback(both,b,'less');
  const undone=applyFeedback(both,b,'undo');
  for(const state of [one,again,opposed,undone]){
    assert.deepEqual(ids(personalize(items,{},state)),ids(items));
    assert.equal(adjustment(personalize([touch],{},state)[0]),0);
  }
  const [similar]=personalize(items,{},JSON.parse(JSON.stringify(both)));
  assert.equal(similar.id,touch.id);
  assert.equal(adjustment(similar),0.05);
  assert.equal(similar.personalization.action,null);
  const negative=applyFeedback(opposed,a,'less');
  assert.equal(adjustment(personalize([touch],{},negative)[0]),-0.05);
  assert.equal(adjustment(personalize([gait],{},negative)[0]),0);
});
test('even combined preference and feedback cannot reverse a full point of evidence',()=>{
  const weak={...touch,points:3};
  const state=applyFeedback(applyFeedback({},weak,'like'),gait,'less');
  const ranked=personalize([weak,gait],{prefer:['tactile'],avoid:['humanoid']},state);
  assert.deepEqual(ids(ranked),[gait.id,weak.id]);
  assert.deepEqual(ranked.map(adjustment),[-0.45,0.45]);
});
test('malformed actions, IDs, state and duplicate tag votes fail closed',()=>{
  const state=applyFeedback({},touch,'like');
  const key=state[touch.id].tags[0];
  assert.throws(()=>applyFeedback({},touch,'open'),/invalid_feedback/);
  assert.throws(()=>applyFeedback({},{id:'__proto__'},'hide'),/invalid_feedback/);
  for(const bad of [null,[],{[touch.id]:{action:'like',tags:[key,key]}},
    {[touch.id]:{action:'hide',tags:[key]}},{[touch.id]:{action:'like',tags:['personal text']}},
    {[touch.id]:{action:'like',tags:[],note:'private'}}]){
    assert.throws(()=>personalize(items,{},bad),/invalid_feedback/);
  }
});
