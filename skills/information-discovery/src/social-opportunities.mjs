import {createHash} from 'node:crypto';
import {topics} from './social-quick.mjs';

export const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function requireValue(ok,code){if(!ok)throw Error(code)}
const day=86400000;
const goodText=s=>typeof s==='string'&&!!s.trim()&&s.length<=1000&&!/[\r\n\x00]|xsec_token|access_secret|cookie\s*[:=]|bearer\s/i.test(s);
const dayOK=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
export const beijing=ms=>new Date(ms+8*3600000).toISOString().slice(0,10);

export function discoveryPlan(topic,visit){
 const terms=[...new Set(topics(topic).map(r=>r.keyword))];
 const leads=[];
 for(const a of visit?.profiles??[])for(const w of a.works){
  if(!goodText(w.title)||!/招生|招募|科研岗位|博士机会|PhD (?:opening|position)|奖学金|funded/i.test(w.title))continue;
  if(w.owner!==a.url||!/^https:\/\/(www\.xiaohongshu\.com\/explore\/[a-f0-9]{24}|zhuanlan\.zhihu\.com\/p\/\d+)$/.test(w.url))continue;
  leads.push({title:w.title,url:w.url,at:w.at});
 }
 return {topic,terms,leads,queries:terms.flatMap(t=>/美国/.test(t)?
  ['site:edu PhD admissions full tuition stipend deadline','site:edu predoctoral research fellow salary apply deadline']:
  ['site:de doctoral researcher TV-L E13 application deadline','site:mpg.de fully funded PhD positions deadline'])};
}

// Hosts attest official provenance after reading visible source text. A hostname
// or search snippet cannot establish funding, eligibility, or an open portal.
export function officialLink(s){
 if(typeof s!=='string'||!/^[\x21-\x7e]+$/.test(s)||!s.startsWith('https://')||/[\\<>"#]/.test(s))return false;
 try{
  const u=new URL(s);
  return !u.username&&!u.password&&!u.port&&u.href===s&&
   /^(?:[a-z0-9-]+\.)+(?:edu|de)$|^(?:www\.)?dynamic-inverse-problems\.eu$|^euraxess\.ec\.europa\.eu$/.test(u.hostname)&&
   [...u.searchParams.keys()].every(k=>['lang','id','job','c'].includes(k));
 }catch{return false}
}
const months='January February March April May June July August September October November December'.split(' ');
function corroborates(date,pieces){
 const [y,m,d]=date.split('-'),month=months[Number(m)-1];
 const re=new RegExp('(?:^|[^0-9a-z])(?:'+month+' +0?'+Number(d)+'(?:st|nd|rd|th)?|0?'+Number(d)+' +'+month+')(?:$|[^0-9a-z])','i');
 return pieces.some(s=>s.includes(date)||s.includes(d+'.'+m+'.'+y)||re.test(s))&&pieces.some(s=>s.includes(y));
}
const norm=s=>s.normalize('NFKC').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g,'');
function reviewItem(item,scan){
 const {asOf}=scan;
 const problems=[];
 const evidence={};
 const sources=[];
 for(const s of item.sources){
  requireValue(goodText(s.label)&&goodText(s.url)&&Array.isArray(s.fragments),'source_format');
  if(s.authority!=='official'||!officialLink(s.url))problems.push('来源未通过官方域名与宿主归属检查');
  if(!Number.isFinite(Date.parse(s.at))||!s.at.endsWith('Z')||beijing(Date.parse(s.at))!==asOf)problems.push('缺少当日原页核读');
  if(!s.locations||s.locations.length!==s.fragments.length||!s.locations.every(n=>Number.isInteger(n)&&n>0))problems.push('引文缺少来源位置');
  for(const [key,fragment] of s.fragments){
   requireValue(['deadline','funding','requirements','apply','scope','status'].includes(key)&&goodText(fragment)&&fragment.length<=165,'invalid_fragment');
   (evidence[key]??=[]).push(fragment);
  }
  sources.push({...s,snapshot:hash({url:s.url,fragments:s.fragments})});
 }
 const type=item.kind;
 if(item.status!=='call')problems.push(item.explanation||'当前状态未确认');
 if(!['funded_phd','paid_phd','research'].includes(type))problems.push('类型待核');
 if(!item.sources.length||!['deadline','funding','requirements','apply'].every(k=>evidence[k]?.length))problems.push('缺少日期、经费、资格或投递依据');
 if(![item.funding,item.requirements,item.reason,item.caution,item.apply,item.deadlineNote].every(goodText))problems.push('说明不完整');
 const valid=dayOK(item.deadline);
 const daysLeft=valid?(Date.parse(item.deadline)-Date.parse(asOf))/day:null;
 if(!valid||item.deadlineType!=='final')problems.push('无明确最终日期');
 else if(daysLeft<0)problems.push('截止日期已过');
 else if(!corroborates(item.deadline,evidence.deadline??[]))problems.push('日期与原文不符');
 else if(daysLeft===0)problems.push('截止当日须再次核实剩余时间');
 const funds=(evidence.funding??[]).join(' ');
 if(type==='funded_phd'){
  if(!/tuition|required coursework/i.test(funds)||!/stipend|full funding|fully funded/i.test(funds))problems.push('尚未核到学费和生活支持');
 }else if(!/salary|TV-L|E\s?13|stipend|remuneration|pay scale|salary grade/i.test(funds))problems.push('薪酬依据不足');
 if(/not guaranteed to receive|funding is not guaranteed for (?:all|ph)|no funding|no stipend|unpaid|self-funded|not funded/i.test(funds))problems.push('资金条款不满足要求');
 if(item.fundingConfirmed!==true||item.fit==='ineligible')problems.push('经费未确认或不符硬条件');
 if(item.status!=='call'&&item.explanation)return {...item,sources,daysLeft,hold:item.explanation};
 const priority=40+(item.durationKnown?15:0)+(item.exactTime?6:0)+(item.broadEntry?7:0)+
  (item.kind==='funded_phd'?10:item.kind==='paid_phd'?8:4)+(item.conditionsClear?8:0)+
  (daysLeft>=10&&daysLeft<=35?9:daysLeft>35?6:3);
 return {...item,sources,daysLeft,priority,hold:[...new Set(problems)].join('；')};
}
function changes(previous,records){
 if(!previous)return [];
 const events=[];
 const byId=new Map(records.map(r=>[r.id,r]));
 for(const old of previous.records){
  const item=byId.get(old.id);
  if(!item||item.status==='unknown'){events.push({title:old.title,reason:'本轮未核实，保留旧证据，未判关闭。'});continue}
  if(item.deadline!==old.deadline)events.push({title:item.title,reason:'截止标注变化 '+(old.deadline??'未知')+' → '+(item.deadline??'未知')});
  const labels={funding:'经费',requirements:'资格',apply:'申请方式',deadline:'截止说明',status:'状态'};
  for(const [key,label] of Object.entries(labels)){
   const evidence=r=>r.sources.flatMap(s=>s.fragments.filter(f=>f[0]===key).map(f=>s.url+' '+f[1])).sort();
   if(hash(evidence(item))!==hash(evidence(old))||key==='status'&&item.status!==old.status)
    events.push({title:item.title,reason:label+'来源或摘录有变化，请对照两次记录，不能据此认定政策已变。'});
  }
 }
 for(const item of records)if(!previous.records.some(r=>r.id===item.id))events.push({title:item.title,reason:'首次收录，未判定发布日期。'});
 return events;
}
export function rankOpportunities(scan,previous=null){
 requireValue(dayOK(scan.asOf)&&goodText(scan.topic)&&Array.isArray(scan.items)&&scan.items.length<=100,'invalid_batch');
 requireValue((scan.parent??null)===(previous?hash(previous):null)&&(!previous||previous.topic===scan.topic&&scan.asOf>=previous.asOf),'wrong_previous');
 const ids=new Set(),links=new Set(),titles=new Set(),records=[],eligible=[],excluded=[];
 for(const item of scan.items){
  requireValue(/^[a-z0-9-]{2,90}$/.test(item.id)&&!ids.has(item.id)&&['US','DE'].includes(item.country)&&
   goodText(item.institution)&&goodText(item.title)&&Array.isArray(item.sources),'invalid_item');
  ids.add(item.id);
  const r=reviewItem(item,scan);
  const key=norm(r.institution+r.title),url=r.sources[0]?.url?.split('?')[0];
  if(!r.hold&&(titles.has(key)||links.has(url)))r.hold='同一申请入口或项目，合并计数';
  if(!r.hold){titles.add(key);links.add(url);eligible.push(r)}
  records.push(r);
 }
 const sort=(a,b)=>b.priority-a.priority||a.daysLeft-b.daysLeft||a.id.localeCompare(b.id,'en');
 eligible.sort(sort);
 // Reserve one research post per country where available. Fill remaining
 // slots by country and then by global priority, with distinct institutions.
 const chosen=[],schools=new Set();
 function add(r){
  if(r&&!schools.has(norm(r.institution))&&chosen.length<10){
   chosen.push(r);schools.add(norm(r.institution));
  }
 }
 for(const country of ['US','DE']){
  const pool=eligible.filter(r=>r.country===country);
  add(pool.find(r=>r.kind==='research'));
  for(const r of pool)if(chosen.filter(c=>c.country===country).length<5)add(r);
 }
 for(const r of eligible)add(r);
 chosen.sort(sort);
 for(const r of records)if(!chosen.includes(r))excluded.push({title:r.institution+' · '+r.title,reason:r.hold||'符合基本门槛，按机构去重和本轮名额列为备选。'});
 return {version:'social-opportunities-v1',topic:scan.topic,asOf:scan.asOf,checked:records.length,
  previous:scan.parent??null,verification:'official_page_review',personalEligibility:'unknown',submission:false,subscription:false,
  records,recommendations:chosen,excluded,changes:changes(previous,records)};
}

// Date markers use the date printed by the issuer, never an inferred local time.
// There are no reminders, attendees, invitations, or scheduling requests.
export function deadlineCalendar(report){
 const clean=s=>String(s).replaceAll('\\','\\\\').replaceAll(',','\\,').replaceAll(';','\\;').replace(/[\r\n]+/g,'\\n');
 function fold(s){
  let out='',len=0;
  for(const c of s){
   const n=Buffer.byteLength(c);
   if(len+n>75){out+='\r\n ';len=1}
   out+=c;len+=n;
  }
  return out;
 }
 const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Social Quick//Applications//ZH','CALSCALE:GREGORIAN'];
 for(const w of report.recommendations){
  const at=w.sources.map(s=>s.at).sort().at(-1);
  const stamp=new Date(at).toISOString().slice(0,19).replace(/[-:]/g,'')+'Z';
  lines.push('BEGIN:VEVENT','UID:'+hash([w.id,w.deadline])+'@social-quick.local','DTSTAMP:'+stamp,
   'DTSTART;VALUE=DATE:'+w.deadline.replaceAll('-',''),'TRANSP:TRANSPARENT',
   'SUMMARY:'+clean('申请截止日 · '+w.institution+' · '+w.title),
   'DESCRIPTION:'+clean('按官网原日期标记。'+w.deadlineNote+' '+w.caution),
   'URL:'+w.sources[0].url,'END:VEVENT');
 }
 return [...lines,'END:VCALENDAR',''].map(fold).join('\r\n');
}
