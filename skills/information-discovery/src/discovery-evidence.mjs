// Pure, conservative evidence extraction. Both sources are untrusted text.
// No Markdown rendering, link resolution, shell execution or model calls.
const unsafe=/[\x00-\x08\x0b-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069]|\b(?:github_pat_|gh[opusr]_|glpat-|sk-|AIza|AKIA)[\w-]{8,}|\b(?:bearer|password|passwd|secret|api[_-]?key|access[_-]?token|token|authorization|cookie|private key)\b\s*[:= ]|@|(?:ignore|disregard|override|forget|bypass).{0,80}(?:previous|prior|instruction|prompt|rules?|directions?|polic(?:y|ies)|guidelines?)|(?:system|assistant|developer|user)\s*:|(?:system|developer|hidden) prompt|(?:invoke|call|use) (?:the )?tool|(?:send|reveal|exfiltrate|print|show).{0,40}(?:credentials?|password|secret|prompt|key)|(?:run|execute) (?:this|the following) command|忽略.{0,20}(?:指令|提示|要求)|系统提示|密钥|密码/i;
const pending=/\b(?:todo|tbd|wip|pending|planned|soon|unavailable|unreleased|missing|placeholder|deprecated|unsupported|cannot|not|never|without|no|won't|[a-z]+n't|will (?:be|release|provide|publish|add)|in progress|to be released|future work)\b|\[ \]|尚未|未(?:实现|公开|提供|发布)|暂无|即将|待(?:发布|完成)|并非|不(?:是|提供|包含|支持|可用)/i;
const reserved=/^(?:about|account|advisories|apps|codespaces|collections|contact|enterprise|events|explore|features|issues|join|login|logout|marketplace|new|notifications|oauth|organizations|orgs|pulls|redirect|search|security|sessions|settings|site|sponsors|topics|trending|users)$/i;
function repoName(value) {
  if(typeof value!=='string'||value.length>170||unsafe.test(value)||/\b\d{10,}\b/.test(value))return null;
  const name=value.replace(/^https:\/\/github\.com\//i,'').replace(/\/$/,'').replace(/\.git$/i,'');
  if(!/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?\/[a-z0-9_.-]{1,100}$/i.test(name)||
      name.includes('..')||name.endsWith('.')||reserved.test(name.split('/')[0]))return null;
  return name;
}
const clauses=text=>text.split(/(?:\r?\n|(?<=[.!?])\s+|(?<=[。！？]))/u).map(s=>s.trim()).filter(s=>s&&!unsafe.test(s));
const unrelated=/\b(?:baseline|compared (?:to|with)|built on|based on|uses?|third.party|related work|inspired by|dependency|dependencies)\b|基于|参考|借鉴/i;
function candidates(item) {
  if(item?.academic?.type!=='paper')return {};
  const hint=item.academic.repoHint;
  const found=new Map();
  const hintName=repoName(hint);
  if(hint!=null&&!hintName)return {};
  if(hintName)found.set(hintName.toLowerCase(),hintName);
  const body=typeof item.body==='string'?item.body:'';
  if(body.length>16000)return {};
  let explicit=false,contradicted=false;
  for(const line of clauses(body)) {
    // Accept only complete HTTPS root URLs, including Markdown link targets.
    // Anchoring the token prevents matching the payload of a redirect URL.
    for(const token of line.replace(/\[[^\]:/]{1,100}\]\((?=https:\/\/github\.com\/)/gi,'(').split(/\s+/)){
      const url=token.replace(/^(?:(?:code|repository|代码)[:：])?[(<{（]*/i,'').replace(/[>})\],;.!。；，）]+$/,'');
      if(!/^https:\/\/github\.com\//i.test(url))continue;
      const name=repoName(url);
      if(!name||(body.length===2000&&body.endsWith(url)))continue;
      found.set(name.toLowerCase(),name);
      const prefix=line.slice(0,line.indexOf(url));
      if(unrelated.test(prefix)||pending.test(line))contradicted=true;
      else explicit=true;
    }
  }
  if(found.size!==1)return {};
  return {repo:[...found.values()][0],explicit:explicit&&!contradicted,contradicted};
}
export function candidateRepo(item) {
  return candidates(item).repo??null;
}

// Keep a literal, short fragment. Never return an executable Markdown link,
// a block of shell commands, HTML, credentials or control instructions.
function excerpt(line,pattern) {
  if(unsafe.test(line))return null;
  for(const part of line.split(/https?:\/\/\S+|[<>$\x60|;&{}[\]\\]/i)){
    const i=part.search(pattern);
    if(i<0)continue;
    let start=Math.max(0,i-62);
    if(start>0 && /[a-z0-9]/i.test(part[start-1]+part[start])){
      const boundary=part.indexOf(' ',start);
      if(boundary>0 && boundary<i)start=boundary+1;
    }
    let end=start+175;
    if(end<part.length && /[a-z0-9]/i.test(part[end-1]+part[end])){
      const boundary=part.lastIndexOf(' ',end);
      if(boundary>i+20)end=boundary;
    }
    const s=part.slice(start,end).trim();
    if(s.isWellFormed()&&!unsafe.test(s)&&!/[=:]\s*\S{32,}|\b[\w-]{40,}\b/.test(s))return s;
  }
  return null;
}
const method=/\b(?:we|this (?:paper|work|study)) (?:propose|present|develop|introduce|design|formulate|devise)s?\b|(?:本文|我们)(?:提出|设计|开发)/i;
const contrast=/\b(?:outperform\w*|surpass\w*|baseline\w*|compared (?:to|with)|relative to|state.of.the.art)\b|优于|相比|基线/i;
const metric=/\b(?:accuracy|F1|BLEU|mAP|AUC|error|latency|speedup|improv\w*|reduc\w*|outperform\w*|surpass\w*|achiev\w*|gain\w*)\b|提升|降低|优于|准确率/i;
const number=/\d+(?:\.\d+)?\s*(?:\\?%|％|×|x\b|(?:percentage )?points?\b|ms\b|个百分点)|(?:F1|BLEU|mAP|AUC|accuracy)\s*(?:of|:|=)?\s*\d/i;
function originality(body) {
  let idea=null,result=null;
  for(const line of clauses(body)){
    if(pending.test(line)||/\b(?:survey|review|prior work|others|previously)\b|综述/i.test(line))continue;
    if(!idea&&method.test(line)&&(line.length>24||/[\u4e00-\u9fff]{12}/.test(line)))idea=excerpt(line,method);
    if(!result&&contrast.test(line)&&metric.test(line)&&number.test(line)){
      const quote=excerpt(line,number);
      if(quote&&contrast.test(quote)&&metric.test(quote))result=quote;
    }
  }
  const strong=idea&&result;
  return {level:strong?'方法与量化对比':idea?'方法线索':'证据不足',
    reason:(strong?'摘要陈述了方法并报告量化对比。':idea?'摘要陈述了方法，未找到明确量化对比。':'摘要缺少可核对的方法陈述。')+
      '未核查全文、实验或已有工作，不能据此判定首创。',
    quote:idea,comparisonQuote:strong?result:null};
}

const commands=/\b(?:python(?:3(?:\.\d+)?)?|torchrun|accelerate launch|bash|sh|make)\s+(?:[-\w./=]+\s+){0,5}[\w./-]{1,100}/i;
const rules=[
  ['环境安装',/\b(?:pip3? install (?:-r\s+[\w./-]+|-e\s+\.|[\w.-]+)|conda (?:env create -f|create -n)\s+\S+|uv sync|poetry install|npm ci)\b|pip install -e \./i],
  ['数据准备',/\b(?:download|prepare|place|extract|obtain|fetch|load)[\s_/-][^\n.]{0,60}\b(?:dataset|data|datasets|images)\b|(?:download|prepare|fetch)_(?:data|dataset)\.py|下载.{0,20}数据/i],
  ['训练命令',/\b(?:train(?:ing)?|finetune|fine_tune|pretrain)(?:\b|_)/i,commands],
  ['模型权重',/\b(?:download|load|fetch|obtain)\b.{0,60}\b(?:weights?|checkpoints?|pretrained models?)\b|(?:weights|checkpoints?)\]\(https:|[\w.-]+\.(?:ckpt|pth|safetensors)\b|下载.{0,20}权重/i],
  ['评估命令',/\b(?:eval(?:uate|uation)?|benchmark|test|reproduce)(?:\b|_)/i,commands]
];
const impl=/\b(?:(?:official|unofficial|third.party|reference|pytorch|jax|tensorflow) (?:code|implementation)|(?:code|implementations?|repository|reproduction|implementation of the method) (?:of|for|from|accompanying|to reproduce)|(?:we |this (?:repo|repository) )?implements?)\b|代码实现|配套代码|复现了/i;
const bibliography=/^(?:references?|bibliography|related work|citations?|acknowledg\w*|papers?|resources?|参考文献|引用)(?:\b|$)/i;
const deny=/\b(?:no (?:source )?code|(?:not|never) (?:an? |the )?(?:implementation|repository)|does not (?:contain|provide|implement)|(?:source code|code|implementation|repository) (?:is |will be )?(?:coming soon|not (?:yet )?(?:available|released)|unavailable|to be released|will be released)|placeholder repository)\b|暂无代码|代码(?:即将|尚未)|并非.{0,20}实现/i;
function references(academic,line){
  const {id,version}=academic;
  if(typeof id!=='string'||!/^(?:[a-z][a-z.-]{0,29}\/\d{7}|\d{4}\.\d{4,5})$/i.test(id))return null;
  const ref=/(?:^|[\s([<{|])(?:https?:\/\/arxiv\.org\/(?:abs|pdf)\/|arxiv\s*:\s*|eprint\s*=\s*[{"]?)([\w.-]+\/\d{7}|\d{4}\.\d{4,5})(?:v([1-9]\d*))?(?:\.pdf)?(?=$|[)\]}\s>"|,;]|[.!](?:\s|$))/ig;
  const ids=Array.from(line.matchAll(ref));
  if(!ids.some(match=>match[1].toLowerCase()===id.toLowerCase()))return null;
  return ids.every(match=>match[1].toLowerCase()===id.toLowerCase()&&
    (!match[2]||!version||Number(match[2])===Number(version)))?'match':'ambiguous';
}
function validReceipt(readme,repo) {
  if(!repo||repo.toLowerCase()!==repoName(readme?.repo)?.toLowerCase()||
     typeof readme.text!=='string'||!readme.text.trim()||readme.text.length>1000000||
     typeof readme.sha!=='string'||!/^[a-f0-9]{40}$/i.test(readme.sha))return false;
  const at=readme.capturedAt;
  return typeof at==='string'&&/^\d{4}(-\d\d){2}T\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(at)&&
    Number.isFinite(Date.parse(at))&&new Date(at).toISOString().slice(0,19)===at.slice(0,19);
}
// A long matching title in the project's own heading plus concrete usage
// instructions can support a repository's claim, never author identity.
const cleanTitle=value=>value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
// Treat HTML as text. Only exact heading text and actual anchor targets
// qualify, never img alt/src values, arbitrary attributes or redirect URLs.
function headingOf(line) {
  const markdown=/^(#{1,6})\s+(.+)/.exec(line);
  if(markdown)return markdown;
  const h=/^<h([1-6])(?:\s+align=["'](?:left|right|center)["'])?\s*>([^<>]{1,300})<\/h\1>$/i.exec(line);
  return h?[line,'#'.repeat(Number(h[1])),h[2].trim()]:null;
}
function badgeRef(academic,line) {
  const anchors=/<a\s+href\s*=\s*(["'])(https:\/\/arxiv\.org\/abs\/[a-z0-9./-]{1,60})\1\s*>|\]\((https:\/\/arxiv\.org\/abs\/[a-z0-9./-]{1,60})\)/ig;
  let matched=false;
  for(const link of line.matchAll(anchors)){
    if(references(academic,link[2]||link[3])!=='match')return 'ambiguous';
    matched=true;
  }
  return matched?'match':null;
}
const collection=/\b(?:awesome|collection of|list of (?:papers|projects)|reading list|paper list|curated|paper[s]? catalog|survey of)\b|论文合集|论文列表/i;
const installExtras=/^(?:uv )?pip3? install -e ["']?\.\[[\w,.-]{1,100}\]["']?(?: -c [\w./-]+)?$/i;
const fetchData=/^[\w.-]{2,40} (?:assets|datasets?|data) (?:download|fetch|prepare|sync)(?: --[\w-]+(?: [\w.-]+)?){0,2}$/i;
function inspect(academic,text,title,repo) {
  const target=typeof title==='string'&&title.length<=300&&!unsafe.test(title)?cleanTitle(title):'';
  const distinctive=(target.length>=25&&target.split(' ').length>=4)||/\p{Script=Han}{12}/u.test(target);
  // A short project title is only usable as an exact, distinctive prefix
  // shared by paper, repository slug and the README's principal heading.
  const prefix=distinctive?title.match(/^(.{4,60}?)(?:[:：]|\s[-–—]\s)/u)?.[1]:'';
  const project=prefix&&cleanTitle(prefix).replaceAll(' ','');
  const named=project&&project.length>=8&&/[a-z]/.test(project)&&/[\d_.‐‑–—-]/.test(prefix)&&
    project===cleanTitle(repo.split('/')[1]).replaceAll(' ','');
  let titleHeading=false,conflictingRef=false,front=true,projectHeading=false,paperBadge=false;
  let catalogue=false,dataSection=false,coverHeadings=0;
  const evidence=new Map();
  let cites=false,describes=false,denied=false,blockedSection=0;
  const lines=text.replace(/<!--[\s\S]*?(?:-->|$)/g,'\n').split(/\r?\n/);
  for(const [index,raw] of lines.entries()){
    const line=raw.trim();
    if(!line||line.length>3000||unsafe.test(line)||line.startsWith('>'))continue;
    const heading=headingOf(line);
    if(index>=30||(heading&&heading[1].length>1))front=false;
    if(heading)dataSection=/\b(?:data|datasets?)\b|数据/i.test(heading[2]);
    if(front&&heading?.[1]==='#')coverHeadings++;
    if(index<30&&collection.test(line))catalogue=true;
    if(front&&/\b(?:coming soon|placeholder|to be released|under construction)\b/i.test(line))denied=true;
    if(heading&&heading[1].length<=blockedSection)blockedSection=0;
    if(heading&&(bibliography.test(heading[2])||pending.test(heading[2])))blockedSection||=heading[1].length;
    if(!blockedSection&&deny.test(line))denied=true;
    if(/^(?:\*{0,2}(?:todo|coming soon|tbd|not yet available|待发布|即将发布))[:!.*\s]*$/i.test(line))blockedSection||=6;
    if(heading?.[1]==='#'&&front&&!blockedSection&&!pending.test(line)){
      if(distinctive&&cleanTitle(heading[2])===target)titleHeading=true;
      if(named&&cleanTitle(heading[2]).replaceAll(' ','')===project)projectHeading=true;
    }
    for(const sentence of clauses(line)){
      const badge=badgeRef(academic,sentence);
      const ref=references(academic,sentence)??(badge==='match'?'match':null);
      if(ref)cites=true;
      if(blockedSection||pending.test(sentence)||bibliography.test(sentence))continue;
      const own=!unrelated.test(sentence)&&!/\b(?:cites?|citation|references?|related work|bibtex|title\s*=|other projects?|see also|mentioned by)\b/i.test(sentence);
      if(front&&own&&badge==='match')paperBadge=true;
      if(front&&badge==='ambiguous')conflictingRef=true;
      const otherRef=ref!=='match'&&/arxiv(?:\.org|:)/i.test(sentence);
      if(otherRef&&own&&(impl.test(sentence)||ref==='ambiguous'))conflictingRef=true;
      const hasTitle=distinctive&&index<70&&own&&!otherRef&&(' '+cleanTitle(sentence)+' ').includes(' '+target+' ');

      if((hasTitle||ref==='match')&&own&&impl.test(sentence))describes=true;
      if(/[;&|<>]|\$\(|\b(?:curl|wget|sudo)\b/i.test(sentence))continue;
      if(sentence.length<=175&&installExtras.test(sentence)&&!evidence.has('环境安装'))evidence.set('环境安装',sentence);
      if(dataSection&&sentence.length<=175&&fetchData.test(sentence)&&!evidence.has('数据准备'))evidence.set('数据准备',sentence);
      for(const [label,pattern,command] of rules){
        if(evidence.has(label)||!pattern.test(sentence))continue;
        const prompt=command?sentence.match(command)?.[0]:sentence;
        if(!prompt||!pattern.test(prompt))continue;
        const quote=excerpt(prompt,pattern);
        if(quote)evidence.set(label,quote);
      }
    }
  }
  const trainOrEval=evidence.has('训练命令')||evidence.has('评估命令');
  const byBadge=coverHeadings===1&&projectHeading&&paperBadge&&evidence.has('环境安装')&&(evidence.has('数据准备')||trainOrEval);
  const byTitle=coverHeadings===1&&titleHeading&&evidence.has('环境安装')&&trainOrEval;
  return {cites,describes:(describes||byBadge||byTitle)&&!conflictingRef&&!catalogue,byBadge,denied,evidence};
}

// Constraints are cited separately from positive evidence. A particular
// experiment requiring a physical system doesn't make every experiment in
// the paper impossible. Keep the distinction when suggesting a first test.
const checks=[
 ['专有资源',/\b(?:proprietary|closed[- ]source|not (?:publicly )?available|private (?:dataset|data|simulator|engine))\b/i,
  '核实该资源是否参与目标实验，优先检查可公开下载的输入能否替代生成步骤。'],
 ['算力条件',/\b(?:\d+\s*(?:x\s*)?(?:H100|H200|A100|B200|V100|GPUs?)|\d+\s*GPU[- ]hours?)\b/i,
  '区分训练与推理所需资源，先核实单样本运行的最低配置。'],
 ['实体实验',/\b(?:physical robots?|real[- ]robots?|real[- ]world (?:robot|experiments?|trials?)|dual[- ]arm robot|fabrication|tactile fingertip)\b/i,
  '把仿真与实物结果分开，先检查公开数据或仿真能否验证核心指标。']
];
function constraints(body) {
  const material=clauses(body);
  return checks.flatMap(([label,pattern,action])=>{
    for(const line of material){
      if(!pattern.test(line)||/\b(?:without|instead of|no need for|does not (?:use|require)|not dependent on)\b/i.test(line))continue;
      const quote=excerpt(line,pattern);
      if(quote&&pattern.test(quote))return [{label,quote,action}];
    }
    return [];
  });
}
function firstStep(bound,missing,flags){
  if(!bound)return '先核对论文项目页、实现版本与许可，再考虑复现实验。';
  if(flags.length)return flags[0].action;
  if(missing.includes('环境安装'))return '先确认运行环境、依赖锁定文件和支持的平台。';
  if(missing.includes('数据准备'))return '先确认样例数据是否可下载，并核对评估划分。';
  if(missing.includes('评估命令'))return '先定位最小评估入口，核实数据版本、指标定义和对照组。';
  if(missing.includes('模型权重'))return '先确认可用权重及其版本，再核对单个示例的输出。';
  return '先用公开样例核对一个基线指标，再决定是否开展完整训练。';
}

export function assessPaper(item,readme=null) {
  const {repo=null,explicit,contradicted}=candidates(item);
  const academic=item?.academic??{};
  const innovation=originality(academic.type==='paper'&&typeof item.body==='string'?item.body.slice(0,16000):'');
  const accepted=validReceipt(readme,repo);
  const {cites,describes,denied,evidence,byBadge}=accepted?inspect(academic,readme.text,item.title,repo):{};
  const bound=Boolean(accepted&&!denied&&!contradicted&&describes);
  const hint=repo&&academic.repoHint;
  let linkStatus='unverified',linkReason='未找到唯一且可验证的配套仓库。';
  if(denied||contradicted)linkReason='材料包含否定、待发布或其他项目线索，暂不关联。';
  else if(bound&&explicit){
    linkStatus='reciprocal';linkReason='摘要给出仓库直链，README 的实现说明或操作步骤与论文对应。';
  }else if(cites||bound){
    linkStatus='readme_cites';linkReason=bound?'仓库自述，作者未核实。README 中的实现说明或操作步骤与论文对应，未见摘要反向确认。':'README 提及该论文，未确认对应版本的实现。';
  }else if(explicit){
    linkStatus='paper_link';linkReason='摘要给出仓库直链，未核对到 README 对应实现声明。';
  }else if(hint){
    linkStatus='index_hint';linkReason='检索得到的候选仓库，尚无实现对应证据。';
  }
  if(bound&&byBadge)linkReason=(explicit?'摘要给出仓库直链。':'仓库自述，作者未核实。')+'首页项目名与论文标题前缀一致，arXiv 链接和操作步骤相符。';
  if(repo)linkReason+='不代表作者官方发布。';
  const signals=[],missing=[],quotes={};
  for(const [label] of rules){
    if(bound&&evidence.has(label)){signals.push(label);quotes[label]=evidence.get(label);}
    else missing.push(label);
  }
  const detailed=signals.length>=4&&['环境安装','数据准备','评估命令'].every(k=>signals.includes(k));
  const strength=detailed?3:signals.length>=3?2:signals.length?1:0;
  const flags=constraints(academic.type==='paper'&&typeof item.body==='string'?item.body.slice(0,16000):'');
  const reproduction={
    flags,nextStep:firstStep(bound,missing,flags),
    level:['证据不足','少量步骤','部分步骤','步骤较齐'][strength],
    reason:(!bound?'论文与实现尚未可靠对应。':strength?'README 给出了可核对的操作线索。':'未找到具体操作步骤。')+
      '未下载、运行或验证实验结果。',
    signals,missing,quote:quotes['评估命令']??Object.values(quotes)[0]??null,quotes
  };
  return {repo,repoUrl:repo?'https://github.com/'+repo:null,linkStatus,linkReason,bound,
    readmeSha:accepted?readme.sha:null,readmeCapturedAt:accepted?readme.capturedAt:null,
    innovation,reproduction,bonus:strength+Number(Boolean(innovation.quote))+Number(Boolean(innovation.comparisonQuote))};
}
