import {hash,officialLink,requireValue} from './social-opportunities.mjs';

// This function is also the offline worksheet's engine. Keep it pure and self-contained.
// It orders the applicant's own choices. It never estimates an admissions probability.
export function evaluateFit(items,profile,answers,asOf,sourceDate){
 const p=profile;
 const blank=v=>v==null;
 const confirmed=Object.values(p).some(v=>!blank(v))||items.some(x=>{
  const a=answers[x.id]??{};
  return !!(a.direction||a.experience||a.conditions);
 });
 const rows=items.map((x,index)=>{
  const a=answers[x.id]??{}, strengths=[], gaps=[], unknowns=[], checks=[];
  let blocked=false, pending=false, next='';
  const flag=(field,status,reason,action)=>{
   checks.push({field,status,reason});
   if(status==='pass')strengths.push(reason);
   if(status==='fail'||status==='gap')gaps.push(reason);
   if(status==='unknown')unknowns.push(reason);
   if(status==='unknown')pending=true;
   if(status==='fail'&&!blocked){blocked=true;next=action||reason}
   if(!next&&action)next=action;
  };
  const originalRank=index+1;
  const days=Math.round((Date.parse(x.deadline)-Date.parse(asOf))/86400000);
  if(!confirmed){
   return {...x,originalRank,tier:'待核实',strengths,gaps,unknowns:[x.prompt],checks,
    next:days<=0?'公告日期已到或已过，先查时区及延期信息。':'补充个人资料后再判断，先对照上述条件。',order:0};
  }
  const planning=p.targetYear!=null&&x.kind!=='research'&&p.targetYear!==x.intakeYear;
  if(planning)flag('cycle','unknown','本条公告没有确认 '+p.targetYear+' 年入学名额、资助或截止日期。','等目标入学季公告发布后再核条件。');
  if(days<=0)flag('date','unknown','公告日期已到或已过，未核实具体时区、延期或系统状态。','重新查阅官网，确认仍能提交后再决定。');
  else if(asOf!==sourceDate)flag('date','unknown','使用此前核查的公告，本轮尚未重新确认有效性。','先复核最新公告与截止时间。');
  if(p.country&&x.country!==p.country)flag('country','fail','超出本次指定的申请国家。','先考虑符合地区限制的机会。');
  if(x.kind==='research'){
   if(p.researchJob===false)flag('route','fail','本次只考虑直接读博，独立科研岗不满足该目标。','只有愿意先受聘做研究时再考虑。');
   if(blank(p.researchJob))flag('route','unknown','需确认是否接受独立聘用和另行申请博士。','先决定是否接受不附带博士录取的岗位。');
  }
  if(x.minDegree){
   if(!p.degree)flag('degree','unknown','入学或到岗前可取得的学位尚未确认。','核对毕业时间及等效学位认定。');
   else if(x.minDegree==='master'&&p.degree!=='master')
    flag('degree','fail','要求硕士或等效资格，目前只确认可取得本科。','如有其他等效资格，先向项目方核实。');
   else if(x.minDegree==='master'&&p.currentDegree==='bachelor'){
    const early=p.completionMonth&&x.intakeYear&&Number(p.completionMonth.slice(0,4))>x.intakeYear;
    flag('degree','unknown',(p.completionMonth?'硕士预计 '+p.completionMonth+' 毕业。':'硕士尚未取得。')+
      (early?'原岗位早于毕业时间，仅参考后续同类招聘。':'须确认学位取得日不晚于实际到岗日，以及是否接受预计毕业证明。'),'核实毕业证签发及到岗时点。');
   }else flag('degree','pass','可取得的学位层次与要求相符，专业和取得日期需另核。');
  }
  if(x.minIelts!=null){
   if(p.ielts==null)flag('ielts','unknown','往期雅思总分线 '+x.minIelts+'，其他英语证明或豁免需核实。','核对英语证明。');
   else if(p.ielts<x.minIelts)flag('ielts','unknown','雅思 '+p.ielts+' 低于所列 '+x.minIelts+'，差 '+(x.minIelts-p.ielts)+' 分。可核对替代成绩或豁免。','安排提分，并核对考试类型、有效期与豁免。');
   else flag('ielts','pass','雅思总分达到所列 '+x.minIelts+'，仍需核对类别、单项与有效期。');
  }
  if(x.minMasterGpa4!=null){
   if(blank(p.masterGpa4))flag('masterGpa','unknown','硕士成绩或等效认定未确认，不使用本科分数代替。','等硕士成绩单出具后核对学校标准。');
   else if(p.masterGpa4<x.minMasterGpa4)flag('masterGpa','fail','当前硕士成绩低于要求，复查最终成绩。','核实最终绩点和等效认定。');
   else flag('masterGpa','pass','硕士绩点达到公告所列数值。');
  }
  if(x.minGpa4!=null){
   if(blank(p.gpa4))flag('gpa','unknown','需核对本科成绩是否相当于美制 '+x.minGpa4+'/4，不直接折算其他分制。','查阅校方对等学历和成绩标准。');
   else if(p.gpa4<x.minGpa4)flag('gpa','fail','自报的本科美制成绩低于公布的 '+x.minGpa4+'/4。','核实学校认可的成绩换算结果。');
   else flag('gpa','pass','自报的本科美制成绩达到所列要求。');
  }
  if(x.test){
   const either=x.test==='either', label=either?'GRE 或 GMAT':'GRE';
   if(p.gre===true||(either&&p.gmat===true))flag('test','pass','可按时提交有效 '+label+'。');
   else if(p.gre===false&&(!either||p.gmat===false))flag('test','fail','无法在截止前提供必需的 '+label+'。','除非能按时提供有效成绩，建议跳过本轮。');
   else flag('test','unknown','尚未确认能否按时提交 '+label+'。','先核实成绩有效期与送分时间。');
  }
  if(x.minRefs!=null){
   if(blank(p.references)||p.references<x.minRefs)
    flag('references','unknown','需要 '+x.minRefs+' 位推荐人，尚未确认能按时备齐。','区分填报推荐人资料和信件送达，尽快确认 '+x.minRefs+' 位推荐人。');
   else flag('references','pass','所列 '+x.minRefs+' 位推荐人名额可备齐，留意信件期限。');
  }
  if(a.conditions==='blocked')flag('remaining','fail',a.conditionNote||'已确认有无法在本轮补齐的必要条件。','除非该项限制解除，建议暂缓。');
  else if(a.conditions==='met')flag('remaining','pass',a.conditionNote||'已自行核对本项目的其余必要条件。');
  else flag('remaining','unknown',a.conditionNote||x.prompt,x.prompt);
  if(a.direction==='other')flag('direction','fail',a.directionNote||'与本次研究目标不符。','以目标方向为先，暂缓准备这一项。');
  else if(!a.direction)flag('direction','unknown','目标研究方向尚未确认。','先确认是否愿意围绕这个方向开展研究。');
  else flag('direction',a.direction==='direct'?'pass':'gap',a.directionNote||(a.direction==='direct'?'目标研究方向直接相关。':'研究方向相邻，需要解释转向动机。'));
  if(!a.experience)flag('experience','unknown','尚未确认相关研究或项目经历。','选择一个最能证明研究能力的项目。');
  else if(a.experience==='direct')flag('experience','pass',a.experienceNote||'已有该方向的直接研究经历。');
  else flag('experience','gap',a.experienceNote||(a.experience==='none'?'暂无直接研究经历。':'已有方法可迁移，需补充与该方向的联系。'));
  const aim=!a.direction||!a.experience?'待核实':a.direction==='other'?'暂不建议':
    a.direction==='direct'&&a.experience==='direct'?'匹配':'冲刺';
  const late=p.targetYear&&p.completionMonth&&Number(p.completionMonth.slice(0,4))>p.targetYear&&x.minDegree==='master';
  if(late)flag('timing','fail','预计硕士毕业晚于目标入学年份。','调整入学年份或另核允许延后提交学位的安排。');
  const tier=blocked?'暂不建议':planning&&p.degree?aim:pending?'待核实':aim;
  const hard=checks.some(c=>['degree','test','gpa','masterGpa','timing','remaining'].includes(c.field)&&c.status==='fail');
  const eligible=hard?'现有材料不满足门槛':blocked?'方向或路径优先级低':planning?'目标年度未核实':pending?'待核实':'初步符合';
  const order=({匹配:3,冲刺:2,待核实:1,暂不建议:0})[tier]*100+
    ({direct:30,adjacent:15}[a.direction]??0)+({direct:12,adjacent:6}[a.experience]??0)-
    unknowns.length+(blocked&&!hard?5:0)-(x.kind==='research'&&p.targetYear!=null&&p.researchJob!==true?8:0);
  // Keep the safety tier empty without independent evidence of a fallback route.
  next=a.next||next||(tier==='匹配'?'优先准备与项目直接相关的研究成果、方法与个人贡献。':'先用一个可验证的成果说明转向所需的方法基础，再决定投入。');
  return {...x,originalRank,tier,eligible,planning,strengths,gaps,unknowns,checks,next,order};
 });
 return rows.sort((a,b)=>b.order-a.order||a.originalRank-b.originalRank).map(({order,...r},i)=>({...r,rank:i+1}));
}

const own=(obj,k)=>Object.hasOwn(obj,k);
const keys=(o,list,required=true)=>{
 requireValue(o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>list.includes(k))&&
  (!required||list.every(k=>own(o,k))),'unexpected_or_missing_fields');
};
const compact=s=>typeof s==='string'&&!!s.trim()&&s.length<=260&&!/[\x00-\x1f@]|https?:|xsec_token|bearer |access[_ ]?secret|\d{9,}/i.test(s);
const day=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const one=(s,values)=>requireValue(s===null||values.includes(s),'invalid_value');
const profileKeys=['currentDegree','completionMonth','masterGpa4','degree','references','gre','gmat','gpa4','researchJob','country','targetYear','ielts'];
const prompts=['direction','experience','conditions'];
const nulls=names=>Object.fromEntries(names.map(k=>[k,null]));
export function fitTemplate(report){
 const rows=report.recommendations;
 requireValue(report.version==='social-opportunities-v1'&&report.verification==='official_page_review'&&
  day(report.asOf)&&rows.length<=10&&rows.length>0&&new Set(rows.map(r=>r.id)).size===rows.length,'invalid_shortlist');
 for(const r of rows)requireValue(/^[a-z0-9-]{2,90}$/.test(r.id)&&r.hold===''&&r.status==='call'&&day(r.deadline)&&
  r.sources.length>0&&r.sources.every(s=>s.authority==='official'&&officialLink(s.url)&&s.snapshot===hash({url:s.url,fragments:s.fragments})),'invalid_opportunity');
 return {
  snapshot:hash(report),
  rules:Object.fromEntries(rows.map(r=>[r.id,{minDegree:null,minRefs:null,test:null,minGpa4:null,minMasterGpa4:null,minIelts:null,intakeYear:null,prompt:'',anchors:[]} ])),
  profile:nulls(profileKeys),facts:[],from:{},
  answers:Object.fromEntries(rows.map(r=>[r.id,{...nulls(prompts),refs:[]}]))
 };
}
// Host-reviewed rules are linked to the exact archived wording; unrelated campaigns cannot reuse them.
export function fitItems(report,rules){
 const template=fitTemplate(report);
 keys(rules,Object.keys(template.rules));
 return report.recommendations.map(r=>{
  const v=rules[r.id];keys(v,Object.keys(template.rules[r.id]));
  one(v.minDegree,['master','bachelor']);one(v.minRefs,[1,2,3]);one(v.test,['gre','either']);
  requireValue(v.minGpa4===null||Number.isFinite(v.minGpa4)&&v.minGpa4>0&&v.minGpa4<=4,'invalid_gpa');
  requireValue(compact(v.prompt)&&Array.isArray(v.anchors)&&v.anchors.length>=1&&v.anchors.length<=8&&
   v.anchors.every(q=>compact(q)&&q.length>=2&&[r.requirements,r.apply,r.caution,r.deadlineNote].some(f=>f.includes(q))),'invalid_anchor');
  const evidence=v.anchors.join(' ');
  requireValue(v.intakeYear===null||Number.isInteger(v.intakeYear)&&v.intakeYear>=Number(report.asOf.slice(0,4))&&v.intakeYear<=Number(r.deadline.slice(0,4))+1,'invalid_intake');
  if(v.minIelts!==null)requireValue(typeof v.minIelts==='number'&&v.minIelts>0&&v.minIelts<=9&&Number(/IELTS\s*(?:总分\s*)?(\d+(?:\.\d+)?)/i.exec(evidence)?.[1])===v.minIelts,'no_ielts_evidence');
  if(v.minDegree)requireValue(v.minDegree==='master'?/硕士/.test(evidence):/本科|本硕/.test(evidence),'no_degree_evidence');
  if(v.minRefs)requireValue(new RegExp(v.minRefs+'\\s*[名封位]推荐').test(evidence),'no_reference_evidence');
  if(v.test)requireValue(v.test==='gre'?/须[^。]*GRE/.test(evidence)&&!evidence.includes('GMAT'):/须[^。]*GRE[^。]*GMAT/.test(evidence),'no_test_evidence');
  if(v.minMasterGpa4!==null)requireValue(typeof v.minMasterGpa4==='number'&&v.minMasterGpa4>0&&v.minMasterGpa4<=4&&Number(/硕士(?:最低)?\s*GPA\s*至少\s*(\d+(?:\.\d+)?)/.exec(evidence)?.[1])===v.minMasterGpa4,'no_master_grade_evidence');
  if(v.minGpa4)requireValue(Number(/GPA\s*至少\s*(\d+(?:\.\d+)?)/.exec(evidence)?.[1])===v.minGpa4,'no_grade_evidence');
  const {id,institution,title,kind,country,deadline,deadlineNote,funding,apply,caution,requirements}=r;
  return {id,institution,title,kind,country,deadline,deadlineNote,funding,apply,caution,requirements,...v,
    sources:r.sources.map(({label,url})=>({label,url}))};
 });
}
export function rankFit(report,batch,asOf){
 const template=fitTemplate(report);
 keys(batch,Object.keys(template));
 requireValue(template.snapshot===batch.snapshot&&day(asOf)&&asOf>=report.asOf,'wrong_source_or_date');
 const items=fitItems(report,batch.rules);
 const {profile:p,facts,from,answers}=batch;
 keys(p,profileKeys);keys(from,profileKeys,false);keys(answers,Object.keys(template.rules));
 requireValue(Array.isArray(facts)&&facts.length<=45&&facts.every(compact),'invalid_private_facts');
 const validIndex=i=>Number.isInteger(i)&&i>0&&i<=facts.length;
 requireValue(p.targetYear===null||Number.isInteger(p.targetYear)&&p.targetYear>=2000&&p.targetYear<=2100,'invalid_year');
 requireValue(p.ielts===null||Number.isInteger(p.ielts*2)&&typeof p.ielts==='number'&&p.ielts>=0&&p.ielts<=9,'invalid_ielts');
 one(p.currentDegree,['bachelor','master']);
 requireValue(p.completionMonth===null||typeof p.completionMonth==='string'&&day(p.completionMonth+'-01'),'invalid_month');
 requireValue(p.masterGpa4===null||Number.isFinite(p.masterGpa4)&&p.masterGpa4>=0&&p.masterGpa4<=4,'invalid_grade');
 requireValue(!(p.currentDegree==='master'&&p.degree==='bachelor'),'degree_conflict');
 one(p.degree,['bachelor','master']);one(p.country,['US','DE']);one(p.references,[0,1,2,3]);
 for(const k of ['gre','gmat','researchJob'])one(p[k],[true,false]);
 requireValue(p.gpa4===null||Number.isFinite(p.gpa4)&&p.gpa4>=0&&p.gpa4<=4,'invalid_gpa');
 for(const k of profileKeys)requireValue(p[k]===null?!own(from,k):validIndex(from[k]),'unbound_fact');
 for(const v of Object.values(answers)){
  keys(v,[...prompts,'refs','directionNote','conditionNote','experienceNote','next'],false);
  one(v.direction,['direct','adjacent','other']);one(v.experience,['direct','adjacent','none']);
  one(v.conditions,['met','missing','blocked']);
  const active=prompts.some(k=>v[k]!==null);
  requireValue(Array.isArray(v.refs)&&v.refs.every(validIndex)&&!!v.refs.length===active,'unbound_answer');
  for(const [k,n] of [['direction','directionNote'],['conditions','conditionNote'],['experience','experienceNote']]){
   requireValue(v[k]===null?!own(v,n):compact(v[n]),'missing_explanation');
  }
  if(own(v,'next'))requireValue(active&&compact(v.next),'invalid_next');
 }
 const hasProfile=profileKeys.some(k=>p[k]!==null)||Object.values(answers).some(a=>a.refs.length);
 const rows=evaluateFit(items,p,answers,asOf,report.asOf);
 return {version:'social-fit-v1.1',sourceDigest:batch.snapshot,assessmentDigest:hash(batch),asOf,sourceDate:report.asOf,topic:report.topic,
   hasProfile,targetYear:p.targetYear,background:hasProfile?facts:[],mode:hasProfile?'host_judgment':'intake_only',probability:null,longTermProfile:false,
   rows:rows.map(row=>({...row,factRefs:[...new Set([...answers[row.id].refs,...Object.values(from)])].sort((a,b)=>a-b)}))};
}
