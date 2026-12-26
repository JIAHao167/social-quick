// Only explicit actions on confirmed subscription items are votes. An item
// left unread, including one not selected for a digest, carries no signal.
import {createHash} from 'node:crypto';
import {githubURL} from './discovery-github.mjs';

const plain=o=>o!==null&&typeof o==='object'&&Object.getPrototypeOf(o)===Object.prototype;
const fold=s=>s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
const paperID=id=>typeof id==='string'&&/^(?:[a-z][a-z.-]{0,29}\/\d{2}(?:0[1-9]|1[0-2])\d{3}|\d{2}(?:0[1-9]|1[0-2])\.\d{4,5})$/.test(id);
const actions=['like','less','hide','save','approve','skip'];
const limit=500;
function check(ok,reason='invalid_feedback'){
  if(!ok)throw Object.assign(new Error(reason),{digestError:reason});
}

function repoKey(repo){
  try {githubURL({repo});} catch {return null;}
  return 'github:'+repo.toLowerCase();
}
// The parser already validates each source. Check that an inbox row still
// binds that identity to its actual URL before using it for feedback.
export function feedbackKey(item){
  if(!plain(item))return null;
  const {academic:a,url}=item;
  if(a===undefined&&url===undefined)return paperID(item.id)?item.id:null; // existing deep reviews
  if((a!==undefined&&!plain(a))||typeof url!=='string'||url.length>1024)return null;
  if(!a||a.type==='paper'){
    const paper=a??item;
    const match=/^https:\/\/arxiv\.org\/abs\/(.+?)(?:v([1-9]\d{0,5}))?$/.exec(url);
    if(!paperID(paper.id)||match?.[1]!==paper.id||
        (match[2]&&paper.version!=null&&Number(match[2])!==paper.version))return null;
    return paper.id;
  }
  if(a.type!=='repository'&&a.type!=='release')return null;
  const key=repoKey(a.repo);
  if(!key||!url.startsWith('https://github.com/'))return null;
  const name=url.slice('https://github.com/'.length).split('/').slice(0,2).join('/');
  if(repoKey(name)!==key)return null;
  const suffix=url.slice('https://github.com/'.length+name.length);
  if(a.type==='repository')return suffix===''?key:null;
  if(!suffix.startsWith('/releases/'))return null;
  const target=suffix.slice('/releases/'.length);
  const tag=a.tag??target.replace(/^tag\//,'').replace(/%2F/g,'/');
  if(typeof tag!=='string'||tag.length>160||
      !tag.split('/').every(s=>/^[a-z0-9_+-][a-z0-9._+-]*$/i.test(s)))return null;
  return [tag,'tag/'+tag,'tag/'+encodeURIComponent(tag)].includes(target)?key:null;
}

// These selectors rely solely on checked fields. A mention in an abstract
// or a sentence about missing code cannot satisfy a code availability filter.
const selectors=new Map([
  ['配套代码',i=>i.academic?i.academic.type==='paper'&&i.assessment?.bound===true:i.code?.linked===true],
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

// Explicit save/approve can transfer immediately on these specific subtopics.
// A topic is a reading interest, never evidence of available code or hardware.
const digest=word=>createHash('sha256').update(word).digest('hex');
const signals=[
  ['vla','视觉语言动作',/\bvlas?\b|\bvision language action\b|视觉语言动作/],
  ['manipulation','机器人操作',/\b(?:manipulation|grasp(?:ing)?|bimanual|dexterous)\b|双臂操作|灵巧|机械臂|抓取|机器人操作/],
  ['reinforcement','强化学习',/\b(?:reinforcement learning|rl|ppo|grpo)\b|强化学习/],
  ['imitation','模仿学习',/\b(?:imitation learning|behaviou?r(?:al)? cloning|learning from demonstrations?)\b|模仿学习|行为克隆/],
  ['navigation','导航',/\b(?:navigation|slam|objectnav|vln|path planning)\b|导航|路径规划/],
  ['simulation','仿真与迁移',/\b(?:simulation|simulators?|sim2real|sim to real|mujoco|isaac lab|isaac sim)\b|仿真/],
  ['locomotion','运动控制',/\b(?:locomotion|gait|quadrupeds?)\b|步态|四足机器人/],
  ['tactile','触觉',/\b(?:tactile|haptics?|visuotactile)\b|触觉/],
  ['teleoperation','遥操作',/\b(?:teleoperation|teleop)\b|遥操作/],
  ['world model','世界模型',/\bworld models?\b|世界模型/],
  ['diffusion','扩散模型',/\bdiffusion\b|扩散模型|扩散策略/],
  ['llm','大语言模型',/\b(?:llms?|large language models?)\b|大语言模型/],
  ['vlm','视觉语言模型',/\b(?:vlms?|vision language models?)\b|视觉语言模型/],
  ['retrieval','检索增强生成',/\b(?:rag|retrieval augmented generation)\b|检索增强生成/],
  ['segmentation','图像分割',/\b(?:semantic|image|instance) segmentation\b|图像分割|语义分割/]
].map(([word,label,pattern])=>[digest('topic:'+word),label,pattern]);
const labels=new Map(signals.map(([hash,label])=>[hash,label]));
const generic=new Set(('robot robots robotic robotics learning embodied model models using with from into through towards study method methods benchmark evaluation system systems data paper based real world task tasks '+
  'control policy policies code github research arxiv awesome training dataset datasets open source deep neural network networks framework efficient general intelligence project approach language vision visual agent agents').split(' '));
function publicFields(item){
  const {academic:a}=item;
  if(!a||a.type==='paper')return [item.title];
  // Strip the account name. A repository title is often just owner/name.
  // Its public description and topics may say what the project actually does.
  return [a.repo.split('/')[1],...(Array.isArray(a.topics)?a.topics:[])];
}
function tags(item){
  const text=fold(publicFields(item).filter(x=>typeof x==='string').join(' '));
  const summary=item.academic?.type==='repository'?(item.summary??item.body):null;
  const fields=(text+' '+(typeof summary==='string'?fold(summary.slice(0,240)):'')).replace(/[-_‐‑–—]+/g,' ');
  const found=new Set();
  for(const [hash,,pattern] of signals)if(pattern.test(fields))found.add(hash);
  // Preserve open vocabulary for repeated title/topic matches. Do not index
  // the author, free-form host evaluation, summary text, user notes or fit.
  const words=text.match(/[a-z][a-z0-9]{3,29}|\p{Script=Han}{2,20}/gu)??[];
  for(const word of words)if(!generic.has(word))found.add(digest(word));
  return [...found].slice(0,12);
}
function validate(state){
  check(plain(state)&&Object.keys(state).length<=limit);
  for(const [id,v] of Object.entries(state)){
    const valid=paperID(id)||(id.startsWith('github:')&&repoKey(id.slice(7))===id);
    check(valid&&plain(v)&&Object.keys(v).length===2&&actions.includes(v.action)&&
      Array.isArray(v.tags)&&v.tags.length<=12&&new Set(v.tags).size===v.tags.length&&
      v.tags.every(t=>typeof t==='string'&&/^[0-9a-f]{64}$/.test(t))&&
      (v.action!=='hide'||v.tags.length===0));
  }
}
export function applyFeedback(state={},item,action){
  validate(state);
  const id=feedbackKey(item);
  check(id&&(actions.includes(action)||action==='undo'));
  const next={...state};
  if(action==='undo')delete next[id];
  else {
    check(Object.hasOwn(state,id)||Object.keys(state).length<limit,'feedback_limit');
    next[id]={action,tags:action==='hide'?[]:tags(item)};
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

// Scores below are in hundredths of a ranking point. Use only the strongest
// match on each side, so correlated tags on a single item cannot stack.
function related(item,history,ordinary,reasons){
  let up=0,down=0,positive,negative;
  for(const tag of tags(item)){
    const votes=history.get(tag);
    if(!votes)continue;
    const {save,approve,skip,like,less}=votes;
    const label=labels.get(tag),topic=label?'「'+label+'」':'相同标题词或项目标签';
    const repeated=save+approve>=2;
    const support=label||repeated ? save*(ordinary?85:15)+approve*(ordinary?55:10) : 0;
    const penalty=skip>=2 ? skip*(ordinary?25:5) : 0;
    const prior=Math.abs(like-less)>=2?Math.sign(like-less)*(ordinary?30:5):0;
    const net=Math.min(ordinary?115:25,support+Math.max(prior,0))-
      Math.min(ordinary?80:15,penalty-Math.min(prior,0));
    if(net>up){
      up=net;
      positive='本订阅中'+topic+'相关内容曾获'+(support?(save?'收藏':'认可'):'喜欢');
    }
    if(net<down){
      down=net;
      negative='本订阅中多次'+(penalty?'跳过':'标记少看')+topic+'相关内容';
    }
  }
  if(positive)reasons.push(positive);
  if(negative)reasons.push(negative);
  return up+down;
}
const exact={
  save:[140,40,'收藏'],approve:[95,25,'认可'],like:[110,35,'喜欢'],less:[-110,-35,'少看']
};
// Evidence stays unchanged. Even two opposite adjustments cannot reverse
// a whole deep-review evidence point or a three-point digest keyword hit.
export function personalize(items,preferences={},state={}){
  validate(state);
  const {prefer,avoid}=normalizePreferences(preferences);
  const history=new Map();
  for(const vote of Object.values(state)){
    for(const t of vote.tags){
      if(!history.has(t))history.set(t,{save:0,approve:0,skip:0,like:0,less:0});
      history.get(t)[vote.action]++;
    }
  }
  const ranked=[];
  for(const item of items){
    const id=feedbackKey(item);
    check(id);
    const action=state[id]?.action??null;
    if(action==='hide'||action==='skip')continue;
    const ordinary=!!item.academic;
    const text=ordinary?[...publicFields(item),item.summary??item.body]:[item.title,item.task,item.fit,item.excerpt];
    const fields=text.filter(s=>typeof s==='string').map(fold);
    const hit=prefer.filter(t=>matches(t,item,fields)),miss=avoid.filter(t=>matches(t,item,fields));
    const reasons=[];
    if(hit.length)reasons.push('优先项匹配「'+hit.join('、')+'」');
    if(miss.length)reasons.push('降低优先级「'+miss.join('、')+'」');
    let weight=(ordinary?60:20)*(Number(!!hit.length)-Number(!!miss.length));
    if(action){
      const [regular,deep,label]=exact[action];
      weight+=ordinary?regular:deep;
      reasons.push('你对'+(id.startsWith('github:')?'该项目':'这篇论文')+'标记了'+label);
    }else if(history.size){
      weight+=related(item,history,ordinary,reasons);
    }
    const cap=ordinary?140:45;
    const delta=Math.max(-cap,Math.min(cap,weight))/100;
    ranked.push({...item,personalization:{delta,action,reasons}});
  }
  if(!ranked.some(x=>x.personalization.delta!==ranked[0].personalization.delta))return ranked;
  const base=item=>item.points??item.baseScore??item.score??0;
  return ranked.sort((a,b)=>(base(b)+b.personalization.delta)-(base(a)+a.personalization.delta));
}
