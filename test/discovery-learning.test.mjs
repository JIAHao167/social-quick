import test from 'node:test';
import assert from 'node:assert/strict';
import {applyFeedback,feedbackKey,personalize} from '../skills/information-discovery/src/discovery-feedback.mjs';

function paper(n,title,version=1){
  const id='2601.'+String(n).padStart(5,'0');
  return {title,url:'https://arxiv.org/abs/'+id+'v'+version,academic:{type:'paper',id,version}};
}
function project(repo,topics=[]){
  return {title:repo,url:'https://github.com/'+repo,academic:{type:'repository',repo,topics}};
}
function release(repo,tag){
  return {title:repo+' · '+tag,url:'https://github.com/'+repo+'/releases/tag/'+encodeURIComponent(tag),
    academic:{type:'release',repo,tag}};
}
const work=paper(1,'Vision-Language-Action Policies for Manipulation');
const impl=project('Lab/Toolkit',['VLA','manipulation']);
const other=paper(2,'Autonomous Navigation');
const delta=(item,state)=>personalize([item],{},state)[0]?.personalization.delta;

test('one vote per paper across revisions and deep review, or per project across releases and casing',()=>{
  const revision=paper(1,'Revised title',3);
  const deep={id:work.academic.id,title:work.title};
  const update=release('LAB/toolkit','v2/rc');
  assert.equal(feedbackKey(work),feedbackKey(revision));
  assert.equal(feedbackKey(work),feedbackKey(deep));
  assert.equal(feedbackKey(impl),'github:lab/toolkit');
  assert.equal(feedbackKey(impl),feedbackKey(update));
  const one=applyFeedback({},work,'save');
  const two=applyFeedback(one,impl,'skip');
  const edited=applyFeedback(applyFeedback(two,revision,'approve'),update,'save');
  assert.deepEqual(Object.keys(edited),[deep.id,'github:lab/toolkit']);
  assert.equal(edited[deep.id].action,'approve');
  assert.equal(edited['github:lab/toolkit'].action,'save');
  assert.equal(delta(update,two),undefined);
  assert.equal(delta(impl,edited),1.4);
  assert.equal(delta(deep,one),0.4);
  assert.deepEqual(applyFeedback(applyFeedback(edited,deep,'undo'),impl,'undo'),{});
});

test('reject missing, malformed, mismatched, unsafe or ambiguous identities and non-canonical stored keys',()=>{
  const bad=[
    null, {}, {url:work.url}, {...work,url:other.url}, {...work,url:work.url+'0'},
    {...work,url:'https://example.test/abs/'+work.academic.id},
    {...other,academic:{type:'paper',id:'2600.00001'}},
    {...impl,url:'https://github.com/Lab/Other'}, {...impl,url:impl.url+'/issues/3'},
    {...impl,url:'https://github.com@invalid.test/Lab/Toolkit'}, project('Lab/..'),
    project('Lab/ghp_abcdefghijklmnop'), {...impl,academic:{type:'article',repo:'Lab/Toolkit'}},
    release('Lab/Toolkit','../bad'), {...release('Lab/Toolkit','v1'),url:release('Lab/Toolkit','v2').url}
  ];
  for(const row of bad){
    assert.equal(feedbackKey(row),null);
    assert.throws(()=>applyFeedback({},row,'save'),/invalid_feedback/);
  }
  for(const key of ['2601.00001v2','Lab/Toolkit','github:Lab/Toolkit','github:lab/.','github:lab/a/b']){
    assert.throws(()=>personalize([work],{},{[key]:{action:'approve',tags:[]}}),/invalid_feedback/);
  }
});

test('fresh papers and repositories share specific subtopics without stacking correlated signals',()=>{
  const save=applyFeedback({},work,'save'),approve=applyFeedback({},work,'approve');
  assert.ok(delta(work,save)>delta(work,approve));
  assert.ok(delta(impl,save)>delta(impl,approve));
  assert.equal(delta(impl,save),delta(project('Group/Other',['vla']),save));
  const reverse=applyFeedback({},impl,'save');
  assert.equal(delta(work,reverse),delta(impl,save));
  const candidate={...project('Group/Demo'),summary:'A vision-language-action agent'};
  assert.equal(delta(candidate,save),delta(impl,save));
  assert.equal(delta(other,reverse),0);
  const [top]=personalize([other,work],{},reverse);
  assert.equal(top.url,work.url);
  assert.equal(top.personalization.action,null);
  assert.match(top.personalization.reasons[0],/视觉语言动作.*收藏/);
  assert.equal(delta(impl,{}),0);
});

test('one explicit skip filters the identity; similar items need repeated skips from different IDs',()=>{
  const first=applyFeedback({},work,'skip');
  const same=applyFeedback(first,paper(1,work.title,2),'skip');
  const blocked=applyFeedback(same,impl,'skip');
  const next=paper(3,'Learning VLA policies');
  assert.equal(delta(work,same),undefined);
  assert.equal(delta(impl,same),0);
  assert.equal(delta(next,same),0);
  assert.ok(delta(next,blocked)<0);
  assert.equal(delta(other,blocked),0);
  assert.equal(delta(next,applyFeedback(blocked,impl,'undo')),0);
  assert.equal(delta(next,applyFeedback(first,impl,'hide')),0);
  assert.throws(()=>applyFeedback(first,other,'unread'),/invalid_feedback/);
});

test('generic terms, owner names, author metadata and private evaluation text never trigger boosts',()=>{
  const metadata={fit:'vision language action',task:'manipulation',author:'VLA',notes:'grasping',excerpt:'VLA'};
  const first={...paper(4,'Robot Learning for Embodied AI'),...metadata};
  const second={...project('VLA/robot-learning',['embodied-ai']),...metadata};
  const state=applyFeedback(applyFeedback({},first,'save'),second,'approve');
  assert.equal(delta(work,state),0);
  assert.equal(delta(paper(5,'Embodied Robot Learning'),state),0);
  const deep={id:first.academic.id,title:first.title,...metadata};
  assert.equal(delta(impl,applyFeedback({},deep,'save')),0);
  const stored=JSON.stringify(state);
  assert.doesNotMatch(stored,/vision language|grasping|https:|notes|author|embodied-ai|manipulation/i);
  assert.doesNotMatch(JSON.stringify(applyFeedback({},work,'save')),/language|manipulation/i);
  assert.equal(delta(work,JSON.parse(stored)),0);
});

test('an interest in simulation cannot assert readiness or verified code and cannot override evidence',()=>{
  const topic=project('Group/Simulator',['simulation']);
  const weak={...paper(5,'Simulation for robot learning'),baseScore:5,assessment:{bound:false}};
  const strong={...other,baseScore:8};
  const state=applyFeedback(applyFeedback({},weak,'save'),strong,'less');
  const snapshot=structuredClone([strong,weak]);
  const ranked=personalize([weak,strong],{prefer:['simulation','可仿真','配套代码'],avoid:['navigation']},state);
  assert.deepEqual(ranked.map(p=>p.url),[strong.url,weak.url]);
  assert.deepEqual(ranked.map(p=>p.personalization.delta),[-1.4,1.4]);
  assert.deepEqual([strong,weak],snapshot);
  assert.equal(ranked[1].assessment.bound,false);
  assert.doesNotMatch(JSON.stringify(ranked[1].personalization),/可仿真|配套代码/);
  assert.ok(delta(topic,state)>0);
  assert.equal(personalize([topic],{prefer:['配套代码','可仿真']})[0].personalization.delta,0);
  const checked={...weak,assessment:{bound:true}};
  assert.ok(personalize([checked],{prefer:['配套代码']})[0].personalization.delta>0);
});
