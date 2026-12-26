// A subscription owns its feedback map. Only pass confirmed papers from that
// subscription to applyFeedback. Reading, opening or skipping is never a vote.
import {createHash} from 'node:crypto';

const plain=o=>o!==null&&typeof o==='object'&&Object.getPrototypeOf(o)===Object.prototype;
const fold=s=>s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
const idOK=id=>typeof id==='string'&&/^\d{2}(?:0[1-9]|1[0-2])\.\d{4,5}$/.test(id);
const actions=['like','less','hide'];
const limit=500;
function check(ok,reason='invalid_feedback'){
  if(!ok)throw Object.assign(new Error(reason),{digestError:reason});
}

// These selectors rely solely on checked fields. A mention in an abstract
// or a sentence about missing code cannot satisfy a code availability filter.
const selectors=new Map([
  ['配套代码',i=>i.code?.linked===true],
  ['可仿真',i=>i.reproduction?.minimum==='simulation'],
  ['离线复核',i=>i.reproduction?.minimum==='offline'],
  ['需要硬件',i=>i.reproduction?.minimum==='hardware']
]);
const aliases=new Map([
  ['verified code','配套代码'],['有代码','配套代码'],['代码','配套代码'],['github','配套代码'],['code','配套代码'],
  ['simulation ready','可仿真'],['offline','离线复核'],['hardware required','需要硬件']
]);
function terms(values=[]){
  check(Array.isArray(values)&&values.length<=16,'invalid_preferences');
  const words=new Set();
  for(const value of values){
    check(typeof value==='string'&&value.length<=60&&!/[\p{Cc}\p{Cf}]/u.test(value),'invalid_preferences');
    const s=fold(value);
    check(s.length<=60&&/[\p{L}\p{N}]/u.test(s)&&/^[\p{L}\p{N}\p{M} .+#_-]+$/u.test(s)&&
      !/(?:github_pat_|gh[pousr]_|sk-[a-z\d_-]{12,}|\d{10}|\b(?:token|secret|password|cookie|bearer|api[_ -]?key)\b)/i.test(s),
      'invalid_preferences');
    words.add(aliases.get(s)??s);
  }
  return [...words];
}
export function normalizePreferences(prefs={}){
  check(plain(prefs)&&Object.keys(prefs).every(k=>k==='prefer'||k==='avoid'),'invalid_preferences');
  const prefer=terms(prefs.prefer),avoid=terms(prefs.avoid);
  check(!prefer.some(word=>avoid.includes(word)),'conflicting_preferences');
  return {prefer,avoid};
}

// Retain only paper IDs, explicit actions and a bounded set of topic hashes.
// Title terms bridge English candidates and already-reviewed papers. Free-form
// user context (fit, notes, explanations) is not used to derive topic hashes.
const generic=new Set('robot robots robotic robotics learning embodied model models using with from into through towards study method methods benchmark evaluation system systems data paper based real world task tasks'.split(' '));
function tags(item){
  const text=fold([item.task,item.title].filter(x=>typeof x==='string').join(' '));
  const words=text.match(/[a-z][a-z0-9]{3,29}|\p{Script=Han}{2,20}/gu)??[];
  return [...new Set(words.filter(w=>!generic.has(w)))].slice(0,12)
    .map(w=>createHash('sha256').update(w).digest('hex'));
}
function validate(state){
  check(plain(state)&&Object.keys(state).length<=limit);
  for(const [id,v] of Object.entries(state)){
    check(idOK(id)&&plain(v)&&Object.keys(v).length===2&&actions.includes(v.action)&&
      Array.isArray(v.tags)&&v.tags.length<=12&&new Set(v.tags).size===v.tags.length&&
      v.tags.every(t=>typeof t==='string'&&/^[0-9a-f]{64}$/.test(t))&&
      (v.action!=='hide'||v.tags.length===0));
  }
}
export function applyFeedback(state={},item,action){
  validate(state);
  check(idOK(item?.id)&&(actions.includes(action)||action==='undo'));
  const next={...state};
  if(action==='undo')delete next[item.id];
  else {
    check(Object.hasOwn(state,item.id)||Object.keys(state).length<limit,'feedback_limit');
    next[item.id]={action,tags:action==='hide'?[]:tags(item)};
  }
  // Persistable snapshots must not alias nested arrays on a previous receipt.
  for(const [id,v] of Object.entries(next))
    next[id]=Object.freeze({action:v.action,tags:Object.freeze([...v.tags])});
  return Object.freeze(next);
}

function matches(term,item,fields){
  if(selectors.has(term))return selectors.get(term)(item);
  const escaped=term.replace(/[.+]/g,'\\$&');
  const start=/^[a-z0-9]/.test(term)?'(?<![a-z0-9])':'';
  const end=/[a-z0-9+#]$/.test(term)?'(?![a-z0-9+#])':'';
  const rx=new RegExp(start+escaped+end);
  return fields.some(s=>rx.test(s));
}

// Evidence points remain untouched. At most ±0.45 at either end means two
// articles one whole point apart cannot trade places on preference alone.
export function personalize(items,preferences={},state={}){
  validate(state);
  const {prefer,avoid}=normalizePreferences(preferences);
  const history=new Map();
  for(const vote of Object.values(state)){
    for(const t of vote.tags)history.set(t,(history.get(t)??0)+(vote.action==='like'?1:-1));
  }
  const ranked=[];
  for(const item of items){
    check(idOK(item?.id));
    const action=state[item.id]?.action??null;
    if(action==='hide')continue;
    const fields=[item.title,item.task,item.fit,item.excerpt].filter(s=>typeof s==='string').map(fold);
    const hit=prefer.filter(t=>matches(t,item,fields)),miss=avoid.filter(t=>matches(t,item,fields));
    const reasons=[];
    if(hit.length)reasons.push('优先项匹配「'+hit.join('、')+'」');
    if(miss.length)reasons.push('降低优先级「'+miss.join('、')+'」');
    let weight=20*(Number(!!hit.length)-Number(!!miss.length));
    if(action){
      weight+=action==='like'?35:-35;
      reasons.push(action==='like'?'你对这篇标记了喜欢':'你对这篇标记了少看');
    }else if(history.size){
      // A single vote, repeated votes on one ID and opposing votes must not
      // turn into broad topic preferences. Count one small signal at most.
      const votes=tags(item).map(t=>history.get(t)??0);
      const tilt=Number(votes.some(n=>n>=2))-Number(votes.some(n=>n<=-2));
      if(tilt)reasons.push('本订阅中含相同主题词的多篇论文曾被标记为'+(tilt>0?'喜欢':'少看'));
      weight+=5*tilt;
    }
    const delta=Math.max(-45,Math.min(45,weight))/100;
    ranked.push({...item,personalization:{delta,action,reasons}});
  }
  if(!ranked.some(x=>x.personalization.delta!==ranked[0].personalization.delta))return ranked;
  const base=item=>item.points??item.score??0;
  return ranked.sort((a,b)=>(base(b)+b.personalization.delta)-(base(a)+a.personalization.delta));
}
