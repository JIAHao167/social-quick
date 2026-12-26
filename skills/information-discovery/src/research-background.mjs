// Local categories, never a CV. The degree holder, career stage and target
// country must be verified by the host before it records a claim.
const schools = {
  buaa:['北航','Beihang University'], kcl:["伦敦国王学院","King's College London"],
  cuhksz:['港中深','CUHK-Shenzhen'], cuhk:['香港中文大学','CUHK'], bupt:['北邮','Beijing University of Posts and Telecommunications'],
  hkust:['港科大','HKUST'], hku:['香港大学','HKU'], sustech:['南方科技大学','SUSTech'],
  sjtu:['上海交大','SJTU'], zju:['浙江大学','Zhejiang University'], nus:['新加坡国立大学','NUS'],
  ntu:['南洋理工大学','Nanyang Technological University'], uoft:['多伦多大学','University of Toronto'],
  ubc:['英属哥伦比亚大学','UBC'], kaust:['KAUST','KAUST'], mbzuai:['MBZUAI','MBZUAI']
};
const programs = {
  'mphil-ai':['人工智能哲学硕士','MPhil','artificial intelligence'],
  'mphil-cs':['计算机科学哲学硕士','MPhil','computer science'],
  'mphil-ee':['电子工程哲学硕士','MPhil','electrical engineering'],
  'msc-ai':['人工智能理学硕士','MSc','artificial intelligence'],
  'msc-air':['人工智能与机器人理学硕士','MSc','artificial intelligence and robotics'],
  'msc-cs':['计算机科学理学硕士','MSc','computer science'],
  'msc-ds':['数据科学理学硕士','MSc','data science'],
  'msc-ee':['电子工程理学硕士','MSc','electrical engineering']
};
const fields = {
  signal:['信号处理','signal processing',/signal processing|信号处理|信號處理/i],
  reasoning:['大模型推理能力','large language model reasoning',/reasoning|逻辑推理|推理能力|思维链/i],
  inference:['大模型推理系统','LLM inference',/inference|serving|推理加速|推理系统|推理优化|推理部署|推理与部署/i],
  llm:['大语言模型','large language models',/large language model|\bLLMs?\b|大模型|大语言模型/i],
  vision:['计算机视觉','computer vision',/computer vision|visual understanding|计算机视觉/i],
  ml:['机器学习','machine learning',/machine learning|\bML\b|机器学习/i],
  robotics:['机器人','robotics',/robotics?|机器人/i],
  systems:['计算机系统','computer systems',/computer systems|计算机系统|系统方向/i],
  data:['数据科学','data science',/data science|数据科学/i],
  transport:['交通运输','transportation',/transportation|交通运输/i],
  nlp:['自然语言处理','natural language processing',/natural language processing|\bNLP\b|自然语言处理/i]
};
const majors = {
  telecom:['通信',/通信|通讯|telecommunications engineering|communication[s]? engineering/i],
  ee:['电子电气',/电子|电气|electrical|electronic engineering/i],
  cs:['计算机',/computer science|计算机/i], math:['数学',/mathematics|数学/i],
  mechanical:['机械',/mechanical|机械/i]
};
const outputs={none:'尚无产出',unpublished:'尚无已发表论文',submitted:'已有投稿',published:'已有发表'};
const labels={school:'硕士院校',program:'硕士项目',months:'硕士学制',undergrad:'本科院校',
  major:'本科专业',fields:'研究方向',research:'科研经历',output:'申请前产出'};
const values={school:schools,undergrad:schools,program:programs,fields,major:majors,
  research:{yes:['有科研经历'],no:['暂无科研经历']},
  output:Object.fromEntries(Object.entries(outputs).map(([k,v])=>[k,[v]]))};
const valid=(key,v)=>key==='months' ? [12,18,24,30,36].includes(v) :
  typeof v==='string' && Object.hasOwn(values,key) && Object.hasOwn(values[key],v);
const display=(k,v)=>k==='months'?v+' 个月':values[k][v][0];
const object=v=>v && typeof v==='object' && !Array.isArray(v);
export function backgroundOf(data) {
  if (!object(data) || !Object.keys(data).length ||
      Object.entries(data).some(([k,v])=>k==='fields'
        ? !Array.isArray(v) || !v.length || v.length>3 || new Set(v).size!==v.length || v.some(f=>!valid(k,f))
        : !valid(k,v)) || (data.program && !data.school)) throw Error('background_categories');
  return Object.fromEntries(Object.keys(labels).filter(k=>Object.hasOwn(data,k)).map(k=>[k,data[k]]));
}
export const profileLabel=b=>Object.entries(b).map(([k,v])=>
  k==='fields'?v.map(f=>display(k,f)).join(' 或 '):labels[k]+' '+display(k,v)).join(' · ');

const location={
  CA:['加拿大','Canada'],AU:['澳大利亚','Australia'],DE:['德国','Germany'],US:['美国','United States'],
  UK:['英国','UK'],HK:['香港','Hong Kong'],SA:['沙特','Saudi Arabia'],AE:['阿联酋','UAE'],SG:['新加坡','Singapore']
};
export function peerPlan(base, profile) {
  const b=backgroundOf(profile), routes=[];
  if (base.profile.stage!=='master') throw Error('master_profile_required');
  if (base.profile.goals?.includes('taught') && b.program?.startsWith('mphil-')) throw Error('degree_conflict');
  if (base.profile.campus && b.school && base.profile.campus!==b.school) throw Error('different_campus');
  const add=(region,axis,query)=>routes.push({id:region+'-'+axis,region,axis,query});
  const school=schools[b.school], program=programs[b.program];
  const area=base.profile.fields?.includes('cs')?'计算机':
    fields[b.fields?.[0]??base.profile.fields?.[0]]?.[0]??program?.[0]??'';
  if (base.scope!=='social') {
    for(const region of base.profile.regions) {
      const [cn,en]=location[region];
      if (program) add(region,'program','"'+school[1]+'" "'+program[1]+'" "'+program[2]+'" '+en+' PhD');
      if (school) add(region,'school','"'+school[0]+'" '+cn+' 博士 '+area+' 硕士 申请 经验');
      for(const field of b.fields??[]) {
        const topic=fields[field][1];
        add(region,field,en+' PhD "'+topic+'" master\'s application experience interview');
      }
      if (b.output) add(region,'output',cn+' '+(b.fields?'('+b.fields.map(f=>fields[f][0]).join(' OR ')+')':'')+
        ' 硕士 '+({none:'无论文',unpublished:'无论文',submitted:'在投',published:'有论文'})[b.output]+' 博士 申请 经验');
      if (b.undergrad) {
        const suffix={CA:'site:ca',AU:'site:edu.au',UK:'site:ac.uk',SG:'site:edu.sg'}[region]??'';
        add(region,'undergrad',['"'+schools[b.undergrad][1]+'"','"bachelor"','PhD',en,
          b.major==='telecom'?'wireless communications':'graduate student',suffix].join(' ').trim());
      }
      if (b.months) add(region,'months',en+' "'+b.months+' month" master\'s PhD application experience');
    }
    if (school) add('LOCAL','campus',school[0]+' '+(program?.[0]??'硕士')+' 研究方向 课题组 培养方案');
  }
  return {background:b,routes};
}

const master=/硕士|碩士|硕博|master(?:'s|’s|s)?\b|\bm\.?\s*(?:phil|sc|s|eng)\b/i;
const bachelor=/本科|学士|學士|bachelor|undergrad|\bb\.?\s*(?:sc|s|eng)\b/i;
const schoolAliases={
  cuhksz:/港中深|港中大[（(]深圳[）)]|香港中文大学[（(]深圳[）)]|(?:CUHK|Chinese University of Hong Kong)[,\s(–-]+(?:Shenzhen|SZ)\b/i,
  bupt:/北邮|北京邮电大学|BUPT\b|Beijing University of Posts and Telecommunications/i,
  buaa:/北航|北京航空航天大学|Beihang|BUAA\b/i,
  kcl:/伦敦国王学院|King.s College London|\bKCL\b/i
};
function schoolIn(code,text) {
  if (code==='cuhk' && (schoolAliases.cuhksz.test(text) || /深圳|shenzhen/i.test(text))) return false;
  if (code==='hkust' && /广州|guangzhou|hkust[ (\-]+gz/i.test(text)) return false;
  if (schoolAliases[code]) return schoolAliases[code].test(text);
  return schools[code].some(s=>/^[A-Za-z]+$/.test(s)
    ? new RegExp('\\b'+s+'\\b','i').test(text) : text.toLowerCase().includes(s.toLowerCase()));
}

function programIn(code,s) {
  const [cn,degree,subject]=programs[code];
  if (/mphil\s*[-–/]\s*phd|硕士[—-]博士/i.test(s)) return false;
  const t=s.toLowerCase().replace(/\./g,'').replace(/\s+/g,' ');
  const award=degree==='MPhil'?'(?:\\bmphil\\b|哲学硕士|master of philosophy)':'(?:\\bmsc\\b|理学硕士|master of science)';
  const discipline='(?:\\b'+subject+'\\b|'+cn.slice(0,-4)+(code.endsWith('-ai')?'|\\bai\\b':'')+')';
  if(code.endsWith('-ai') && /(?:artificial intelligence|\bai)\s*(?:and|&)\s*robotics|人工智能与机器人/.test(t)) return false;
  // Require the degree and subject to form a single name. A research topic
  // elsewhere in a biography is not evidence for the name of the degree.
  const link='\\s*(?:(?:in|of)\\s+|[（(:,-]\\s*)?';
  return new RegExp(award+link+discipline+'|'+discipline+link+award).test(t);
}

// A host supplies a single applicant's continuous, short excerpt. Reject
// cross-stage cues even if a page mentions the right university somewhere.
function supports(key,v,s) {
  if (['school','program','months'].includes(key)) {
    if (!master.test(s) || bachelor.test(s) || /(?:^|\W)ph\.?d\b|博士|博后/i.test(s) || /(?:appl(?:y|ied|ying) (?:for|to)|申请|拟申请|录取通知|applications? (?:for|to)|offered admission|prospective|rejected|exchange student|交换生|訪問|实习|internship|visiting|任职|faculty at)/i.test(s)) return false;
    if (key==='school') return schoolIn(v,s);
    if (key==='program') return programIn(v,s);
    return new RegExp('\\b'+v+'[- ]?months?\\b|'+v+'\\s*个月','i').test(s) ||
      (v===24 && /两年|二年|2年|\b(two|2)[- ]years?\b/i.test(s));
  }
  if(key==='undergrad'||key==='major')
    return bachelor.test(s) && !master.test(s) && (key==='major'?majors[v][1].test(s):schoolIn(v,s));
  if (key==='fields') return fields[v][2].test(s) &&
    (!['inference','reasoning'].includes(v) || fields.llm[2].test(s));
  if (key==='research') {
    const absent=/(?:无|没有|从未|没|未曾|未)(?:任何|做过|参与过|接触过|参加过|进行过|做|过)?科研|(?:no|without|never had) (?:any |prior |previous )*research (?:experience|background)|never (?:done|did|conducted) (?:any )?research/i.test(s);
    return v==='no'?absent:!absent && /research (?:experience|project|assistant|work|intern|background)|conducted research|科研(?:经历|项目|实习|经验|工作|推)|做过科研|研究经历|做实验|研究工作|实验项目|thesis research/i.test(s);
  }
  const none=/无产出|没有产出|尚无成果|no research (?:output|results)/i.test(s);
  const noPaper=/无论文|没有论文|未发表|没有发[表过]|no (?:prior )?(?:papers?|publications?)|without (?:any )?(?:papers?|publications?)/i.test(s);
  if(v==='none') return none;
  if(v==='unpublished') return noPaper;
  if(v==='submitted') return /投稿|在投|under review|submitted/i.test(s);
  return !none && !noPaper && !/unpublished|not published|non-peer-reviewed|未录用/i.test(s) &&
    /已发表|发表了|已录用|\bpublished\b|publication record|accepted paper|peer-reviewed/i.test(s);
}
export function factsFrom(block, row) {
  const result=new Map();
  if (!block) return result;
  if (!Array.isArray(block.claims) || !block.claims.length || block.claims.length>12 ||
    !['firsthand','interview'].includes(row.kind) || row.use==='context' || row.pending)
    throw Error('applicant_evidence_required');
  for (const c of block.claims) {
    if(!object(c) || Object.keys(c).sort().join(',')!=='key,passage,quote,value' ||
      !valid(c.key,c.value) || result.has(c.key) ||
      typeof c.passage!=='string' || c.passage.length>220 || typeof c.quote!=='string' ||
      c.quote.length<3 || c.quote.length>115 || !c.passage.includes(c.quote) ||
      /[\p{Cc}\p{Cf}]|https?:|@|\d{11,}|access.secret|xsec.token/iu.test(c.passage) ||
      !supports(c.key,c.value,c.quote) ||
      (c.key==='research' && c.value==='yes' && supports('research','no',c.passage)) ||
      (['school','program','months'].includes(c.key) && row.stage!=='master'))
      throw Error('unsubstantiated_background_'+c?.key);
    result.set(c.key,c);
  }
  if (result.get('research')?.value==='no' && ['submitted','published'].includes(result.get('output')?.value))
    throw Error('conflicting_research');
  if(result.has('program')) {
    const a=result.get('school'), b=result.get('program');
    if(!a || a.passage!==b.passage || !programIn(b.value,a.quote) || !schoolIn(a.value,b.quote))
      throw Error('program_without_school');
  }
  return result;
}

const near={telecom:['ee'],ee:['telecom'],signal:[],reasoning:['llm','nlp','ml'],inference:['llm','systems','ml'],
  llm:['reasoning','inference','nlp'],nlp:['llm','reasoning'],unpublished:['none','submitted'],none:['unpublished']};
export function comparePeer(b,block,row) {
  const facts=factsFrom(block,row), states={};
  const details=Object.entries(b).map(([axis,target])=>{
    const claim=facts.get(axis);
    const wanted=Array.isArray(target)?target:[target];
    const same=wanted.includes(claim?.value);
    const state=!claim?'unknown':axis==='program' && same && states.school!=='match'?'adjacent':same?'match':
      wanted.some(v=>near[v]?.includes(claim.value))?'adjacent':'different';
    states[axis]=state;
    let note=!claim?'原文未核实，未计分。':'原文可核实'+display(axis,claim.value)+'。';
    if(axis==='output' && target==='none' && claim?.value==='unpublished')
      note+='没有发表论文，其他成果未知。';
    if(axis==='program' && state==='adjacent' && states.school!=='match') note+='仅专业与学位相同，院校未匹配。';
    return {label:labels[axis],state,note,quote:claim?.quote??null};
  });
  for(const [axis,claim] of facts) {
    if(!Object.hasOwn(b,axis)) details.push({label:labels[axis],state:'observed',
      note:'原文可核实'+display(axis,claim.value)+'。用户未指定此项，未计分。',quote:claim.quote});
  }
  const sameSchool=states.school==='match' && row.use==='application' && row.field>=2 && row.fit!=='uncertain',sameProgram=sameSchool && states.program==='match';
  const research=states.research==='match' && b.research==='yes';
  const compatible=states.output==='match'||states.output==='adjacent';
  const sameField=states.fields==='match';
  const similar=row.stage==='master' && row.use==='application' && research && (compatible ||
    (sameField && !b.output)) && row.field>=2 && row.fit!=='uncertain' &&
    (!b.fields || states.fields==='match' || states.fields==='adjacent');
  const level=sameProgram?'program':sameSchool?'school':similar?'similar':'transfer';
  const positives=details.filter(d=>d.state==='match'||d.state==='adjacent')
    .map(d=>d.label+(d.state==='match'?'一致':'相近'));
  const explanation=positives.length?positives.join('、')+'。':
    row.stage==='master'?'硕士路径，可参考申请方法。':'仅参考方法，未核实相同的硕士路径。';
  const limit=states.output==='different'?'原文的产出阶段不同。':
    states.output==='adjacent' && b.output==='none'?'作者明确无已发表论文，其他产出未知。':'';
  const summary=explanation+limit;
  const weights={school:16,program:22,months:3,undergrad:4,major:5,fields:18,research:7,output:16};
  let points=0;
  for (const [k,s] of Object.entries(states)) {
    if(k==='program' && !sameSchool) continue;
    if(s==='match') points+=weights[k];
    if(s==='adjacent') points+=weights[k]/2;
    if(s==='different' && k==='output') points-=5;
  }
  return {level,summary,details,similar,points,states,field:sameField?facts.get('fields').value:null};
}
