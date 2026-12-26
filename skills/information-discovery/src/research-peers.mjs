import { canonical, publicURL, readPublic } from './research-sources.mjs';
import { comparePeer, peerPlan, profileLabel } from './research-background.mjs';

const assert=(condition,code)=>{if (!condition) throw Error(code);};
const keys=(o,names)=>o && typeof o==='object' && !Array.isArray(o) &&
  names.split(' ').every(k=>Object.hasOwn(o,k)) && Object.keys(o).length===names.split(' ').length;
const safe=s=>typeof s==='string' && s.length>=3 && s.length<=240 &&
  !/[\p{Cc}\p{Cf}]|https?:|@|xsec.token|access.secret|1[3-9]\d{9}/iu.test(s);
const dateOK=(value,day)=>typeof value==='string' && Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString()===value && value.slice(0,10)<=day;

export function emptyPeerInput() {
  return {attempts:[],articles:[],checks:[],support:[]};
}
function evidenceOnly(aux,p,asOf,seen) {
  assert(keys(aux,'title url category region passage quote reason caution readAt') &&
    ['campus','lab','path'].includes(aux.category) &&
    (aux.category==='campus'?aux.region==='LOCAL':p.regions.includes(aux.region)) &&
    [aux.title,aux.passage,aux.quote,aux.reason,aux.caution].every(safe) &&
    aux.passage.includes(aux.quote) && aux.quote.length<=100 &&
    dateOK(aux.readAt,asOf),'support_evidence');
  publicURL(aux.url,{allowLabRoot:aux.category==='lab'});
  const id=canonical(aux.url);
  assert(!seen.has(id),'support_overlap');
  seen.add(id);
  const {passage,...card}=aux;
  return card;
}

function rerank(rows,p) {
  // Region and source diversity are tie-breakers within the same evidence band.
  // Background cannot turn a guide, unresolved lead or off-topic item into a case.
  const grade=r=>r.pending || r.fit==='uncertain' || r.action<2 ? 0 :
    r.use==='context'||r.field===1?1 : r.use==='application' &&
      r.stage==='master' && ['firsthand','interview'].includes(r.kind)?3:2;
  const placed=[], queue=rows.slice();
  const seen=(key,v)=>placed.filter(a=>a[key]===v).length;
  const score=r=>grade(r)*200 + r.match.points + r.field*5 + r.depth*2 + r.action*3 +
    p.focus.filter(t=>r.topics?.includes(t)).length*5 + Math.max(-5,Math.min(5,r.delta??0)) -
    Math.min(14,seen('region',r.region)*7) - Math.min(6,seen('source',r.source)*2);
  while(queue.length && placed.length<10) {
    queue.sort((a,b)=>score(b)-score(a));
    placed.push(queue.shift());
  }
  return placed;
}

export function compareCases(base,profile,input,asOf) {
  assert(keys(input,'attempts articles checks support') &&
    Object.values(input).every(Array.isArray) && input.checks.length<=34 &&
    input.articles.length<=24 && input.support.length<=14 && input.attempts.length<=12,'peer_input');
  const {background,routes}=peerPlan(base,profile);
  assert(/^\d{4}-\d\d-\d\d$/.test(asOf) && dateOK(asOf+'T00:00:00.000Z',asOf),'date');
  const byId=new Map(routes.map(r=>[r.id,r])),done=new Map(),opened=new Map();
  for (const a of input.attempts) {
    assert(keys(a,'id status') && byId.has(a.id) && !done.has(a.id) &&
      ['read','empty','blocked'].includes(a.status),'peer_attempt');
    done.set(a.id,a.status);
    if(a.status==='read') opened.set(a.id,byId.get(a.id));
  }
  const fresh=input.articles.map(a=>{
    const r=readPublic(a,opened,base.profile,asOf);
    assert(r.kind!=='guide' && r.use==='application','personal_case_only');
    return r;
  });
  for(const id of opened.keys()) assert(fresh.some(a=>a.route===id),'missing_article');
  const checks=new Map();
  for(const c of input.checks) {
    assert(keys(c,'url readAt claims') && !checks.has(c.url) && dateOK(c.readAt,asOf),'peer_check');
    checks.set(c.url,c);
  }
  const seen=new Set(), seenCase=new Set(), seenQuote=new Set();
  const rows=[...base.items,...fresh].map((r,i)=>{
    const id=canonical(r.url);
    const excerpt=r.quote.normalize('NFKC').toLowerCase().replace(/[\p{P}\s]/gu,'');
    assert(!seen.has(id) && !(r.caseId && seenCase.has(r.caseId)) &&
      !(excerpt.length>=24 && seenQuote.has(excerpt)),'duplicate_case');
    seen.add(id);
    if(r.caseId) seenCase.add(r.caseId);
    seenQuote.add(excerpt);
    const check=checks.get(r.url);
    checks.delete(r.url);
    if (check) assert(check.readAt>=r.readAt,'stale_peer_check');
    const match=comparePeer(background,check,r);
    const before=i<base.items.length?i+1:null;
    const coverage=before?'原榜记录 · '+r.coverage.replace(/^本轮检索 · /,''):r.coverage;
    return {...r,before,coverage,checkedAt:check?.readAt??null,match};
  });
  assert(!checks.size,'unbound_peer_check');
  assert(!input.support.length || base.scope!=='social','social_scope');
  const support=input.support.map(r=>evidenceOnly(r,base.profile,asOf,seen));
  const items=rerank(rows,base.profile);
  const isSchool=r=>['school','program'].includes(r.match.level);
  const stats={baseline:base.items.length,selected:items.length,added:items.filter(r=>!r.before).length,
    exactSchool:items.filter(isSchool).length,exactProgram:items.filter(r=>r.match.level==='program').length,
    similar:items.filter(r=>r.match.similar).length,searches:done.size};
  const gaps=[], next=[];
  for (const region of base.profile.regions) {
    const cases=items.filter(r=>r.region===region && r.stage==='master' && r.use==='application' &&
      ['firsthand','interview'].includes(r.kind) && r.field>=2 && r.fit!=='uncertain' && !r.pending);
    const needs=[];
    if(background.program && !cases.some(r=>r.match.level==='program')) needs.push('program');
    if(background.school && !cases.some(isSchool)) needs.push('school');
    if (needs.length) gaps.push(region+' 未核实'+(needs.includes('school')?'同校硕士':'同项目')+'申请经历。');
    if (background.fields) {
      const missing=background.fields.filter(key=>!cases.some(r=>r.match.field===key));
      needs.push(...missing);
      if(missing.length) gaps.push(region+' 缺少直接方向的硕士申请复盘（'+missing.map(k=>profileLabel({fields:[k]})).join('、')+'）。');
    }
    if(background.output && !cases.some(r=>r.match.states.output==='match')) {
      needs.push('output');
      gaps.push(region+' 未核实与当前产出阶段完全一致的硕士申请案例。');
    }
    if(background.research==='yes' && (background.output || background.fields) &&
       !cases.some(r=>r.match.similar)) {
      gaps.push(region+' 未核实同一申请人的科研经历与已指定的方向、产出阶段相近。');
      for (const axis of [...(background.fields??[]),...(background.output?['output']:[])])
        if(!needs.includes(axis)) needs.push(axis);
    }
    if(background.undergrad && !cases.some(r=>r.match.states.undergrad==='match')) needs.push('undergrad');
    if(background.months && !cases.some(r=>r.match.states.months==='match')) needs.push('months');
    if(needs.includes('undergrad')||needs.includes('months'))
      gaps.push(region+' 主榜无明确'+[needs.includes('undergrad')?'同本科院校':'',needs.includes('months')?'同硕士学制':''].filter(Boolean).join('、')+'证据。');
    next.push(needs.map(k=>byId.get(region+'-'+k)).filter(r=>r && !done.has(r.id)));
  }
  if(done.size && [...done.values()].includes('blocked')) gaps.push('有受限检索，覆盖不完整。');
  const remaining=Array.from({length:routes.length},(_,i)=>next.map(n=>n[i]).filter(Boolean)).flat();
  if(byId.has('LOCAL-campus') && !done.has('LOCAL-campus') && !support.some(r=>r.category==='campus'))
    remaining.push(byId.get('LOCAL-campus'));
  return {version:1,asOf,profileLabel:profileLabel(background),stats,gaps,items,support,
    next:remaining.slice(0,Math.min(4,12-done.size))};
}
