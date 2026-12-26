import {createHash} from 'node:crypto';
import {officialLink} from './social-opportunities.mjs';

// Serialized as a single CSP-pinned script. No application data is written back.
function questionnaire(items, sourceDate, evaluateFit) {
  const get = id => document.getElementById(id);
  const el = (tag, parent, value, cls) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (value != null) node.textContent = value;
    parent.append(node);
    return node;
  };
  function choice(parent, label, options, blank = '未确定') {
    const box = el('label', parent, label);
    const select = el('select', box);
    const values = [[null, blank], ...options];
    for (const [value, text] of values) el('option', select, text).value = String(value ?? '');
    return () => values[select.selectedIndex][0];
  }
  const basic = get('basics');
  const yesNo = [[true, '可以'], [false, '无法按期提交']];
  const years=Number(sourceDate.slice(0,4));
  const fields = {
    targetYear: choice(basic, '希望入学的年份', Array.from({length:6},(_,i)=>[years+i,String(years+i)])),
    ielts: choice(basic,'雅思总分',Array.from({length:19},(_,i)=>[9-i/2,String(9-i/2)])),
    currentDegree: choice(basic, '已经取得的最高学位', [['bachelor','本科'],['master','硕士或以上']]),
    degree: choice(basic, '目标入学或到岗前预计学位', [['bachelor', '本科'], ['master', '硕士或同等及以上']]),
    references: choice(basic, '可落实的推荐人数', [[0,'0 位'], [1,'1 位'], [2,'2 位'], [3,'至少 3 位']]),
    country: choice(basic, '仅考虑的国家', [['US','仅美国'], ['DE','仅德国']], '均可'),
    researchJob: choice(basic, '接受独立科研岗', [[true, '接受'], [false, '仅考虑博士']]),
    gre: choice(basic, '按期提交有效 GRE', yesNo),
    gmat: choice(basic, '按期提交有效 GMAT', yesNo)
  };
  const gpa = el('input', el('label', basic, '本科 GPA（美制 4 分）'));
  Object.assign(gpa, {type:'number', min:'0', max:'4', step:'any', placeholder:'无可靠折算请留空'});
  fields.gpa4 = () => gpa.value === '' ? null : gpa.valueAsNumber;
  const month=el('input',el('label',basic,'预计毕业年月'));
  month.type='month';
  fields.completionMonth=()=>month.value||null;
  const graduate=el('input',el('label',basic,'硕士 GPA（4 分制）'));
  Object.assign(graduate,{type:'number',min:'0',max:'4',step:'any',placeholder:'未出分请留空'});
  fields.masterGpa4=()=>graduate.value===''?null:graduate.valueAsNumber;
  const kind = {funded_phd:'全奖博士', paid_phd:'带薪博士', research:'独立科研岗'};
  const checks = items.map((item, i) => {
    const card = el('article', get('items'));
    card.id = 'item-' + i;
    const facts = [
      item.country === 'DE' ? '德国' : '美国', kind[item.kind], '截止 ' + item.deadline,
      item.minRefs ? item.minRefs + ' 位推荐人' : '',
      item.test === 'gre' ? '须 GRE' : item.test === 'either' ? '须 GRE 或 GMAT' : '',
      item.minGpa4 != null ? '本科 GPA ≥ ' + item.minGpa4 : ''
    ];
    el('small', card, facts.filter(Boolean).join('  ·  '));
    const name = item.institution + ' · ' + item.title;
    const h = el('h3', card, (i+1) + '  ' + name);
    h.id = 'name-' + i;
    card.setAttribute('aria-labelledby',h.id);
    el('p', card, item.requirements);
    const more = el('details', card);
    el('summary', more, '申请材料与官网');
    for (const text of [item.apply, item.deadlineNote, item.caution]) if (text) el('p', more, text);
    for (const link of item.sources) {
      const a = el('a', more, (link.label || '项目公告') + ' ↗');
      Object.assign(a, {href:link.url, rel:'noopener noreferrer', target:'_blank'});
    }
    el('p', card, item.prompt, 'prompt');
    const group = el('div', card, null, 'choices');
    group.setAttribute('role','group');
    group.setAttribute('aria-labelledby',h.id);
    const direction = choice(group, '研究意向', [['direct','目标方向'], ['adjacent','接受相近方向'], ['other','不在意向内']]);
    const experience = choice(group, '相关科研经历', [['direct','直接相关'], ['adjacent','相近可迁移'], ['none','没有相关经历']]);
    const conditions = choice(group, '其余必要条件', [['met','已确认满足'], ['missing','可补齐或待核实'], ['blocked','明确无法满足']]);
    return () => [item.id, {direction: direction(), experience: experience(), conditions: conditions()}];
  });

  function render() {
    const list = get('results');
    list.replaceChildren();
    const asOf = new Date(Date.now() + 8*3600000).toISOString().slice(0,10);
    get('date').textContent = '公告核读 ' + sourceDate + '　评估日期 ' + asOf + '（北京）';
    const status = get('status');
    if (!gpa.validity.valid||!graduate.validity.valid||!month.validity.valid) {
      status.textContent = '请核对日期，绩点应在 0 至 4 之间。未确认请留空。';
      return;
    }
    const profile = Object.fromEntries(Object.entries(fields).map(([key, read]) => [key, read()]));
    const answers = Object.fromEntries(checks.map(read => read()));
    const count = Object.values(answers).filter(a => Object.values(a).every(v => v != null)).length;
    const any = Object.values(profile).some(v => v != null) ||
      Object.values(answers).some(a => Object.values(a).some(v => v != null));
    const rows = evaluateFit(items, profile, answers, asOf, sourceDate);
    status.textContent = any ? ('已填写 ' + count + ' / ' + items.length + ' 项的全部自评。排序随填写更新。') :
      '尚未填写背景。下方仅展示原清单，暂不作个人分档。';
    for (const row of rows) {
      const article = el('article', list);
      const i = row.originalRank - 1;
      const item = items[i];
      const info = el('div', article, null, 'line');
      const tier = any ? row.tier : '待核实';
      const badge = el('b', info, tier);
      badge.dataset.tier = tier;
      if(row.eligible)el('small',info,row.eligible);
      el('small', info, '原第 ' + row.originalRank + ' 项　' + kind[item.kind] + '　截止 ' + row.deadline);
      el('h3', article, (any ? row.rank : row.originalRank) + '  ' + row.institution + ' · ' + row.title);
      for (const [label, values] of [['依据',row.strengths], ['限制',row.gaps], ['待核',row.unknowns]]) {
        if (!values?.length) continue;
        const detail = el('p', article);
        el('strong', detail, label + '　');
        el('span', detail, values.join('。').replace(/。+/g,'。'));
      }
      if (row.next) el('p', article, row.next, 'prompt');
      el('a', article, '修改本项 ↑', 'edit').href = '#item-' + i;
      if (item.sources[0]) {
        const a = el('a', article, '官方公告 ↗');
        Object.assign(a, {href:item.sources[0].url, rel:'noopener noreferrer', target:'_blank'});
      }
    }
  }
  const form = get('questions');
  form.addEventListener('input', render);
  form.addEventListener('submit', event => event.preventDefault());
  get('reset').addEventListener('click', () => { form.reset(); render(); });
  get('print').addEventListener('click', () => {
    if (form.reportValidity()) { render(); window.print(); }
  });
  window.addEventListener('pageshow', render);
  render();
}

const style = `
:root{--ink:#163d37;--accent:#175f50;--muted:#50685e;--rule:#cddbd3;--paper:#f5f5ec}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.65 system-ui,"Microsoft YaHei",sans-serif;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
main,nav{width:min(92%,980px);margin:auto}
main{padding:18px 0 48px}
header{padding:10px 0;background:var(--paper);border-bottom:1px solid var(--rule);position:sticky;top:0;z-index:1}
nav,.line{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
nav a:first-child{margin-right:auto;font-weight:bold}
a,summary{color:var(--accent);text-underline-offset:4px;cursor:pointer}
nav a,button{text-decoration:none;padding:6px 11px;border-radius:7px;line-height:1.45}
button{color:var(--ink);background:transparent;border:1px solid var(--rule);font:inherit;cursor:pointer}
a:last-child,button{font-size:15px}
nav a:last-child{background:var(--ink);color:white}
:is(a,button,summary):hover{text-decoration:underline}
:focus-visible{outline:3px solid #a64922;outline-offset:3px}
h1,h2,h3{margin:6px 0;line-height:1.45}
h1{font-size:clamp(26px,4vw,38px)}
h2{font-size:23px;margin-top:27px}
h3{font-size:19px}
small,.hint,details,footer{font-size:14px;color:var(--muted)}
p{margin:7px 0}
article,.basics{background:#fffefa;border:1px solid var(--rule);border-radius:13px;padding:20px 23px;margin:14px 0}
article a{display:inline-block;margin-right:18px}
section,article,#top{scroll-margin-top:100px}
.basics,.choices{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}
.choices{grid-template-columns:repeat(3,minmax(0,1fr))}
label{font-size:15px;font-weight:600}
select,input{display:block;width:100%;color:var(--ink);background:white;border:1px solid #92afa3;border-radius:6px;padding:9px;margin-top:6px;font:400 16px/1.5 system-ui,"Microsoft YaHei",sans-serif;min-height:44px}
input:invalid{border-color:#9f3d19}
.prompt{padding:10px 13px;border-left:3px solid #569782;background:#ebf4ef;margin:13px 0}
.line b{padding:2px 11px;background:#e4e9e4;border-radius:18px;font-size:14px}
b[data-tier="匹配"],b[data-tier="相对保底"]{color:#14523e;background:#dbf0dd}
b[data-tier="冲刺"]{color:#7c4306;background:#ffedc7}
b[data-tier="暂不建议"]{color:#8b361d;background:#f7e7dd}
@media(max-width:820px){.basics{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:610px){
  article,.basics{padding:16px}.basics,.choices{grid-template-columns:1fr;gap:10px}
  nav{gap:5px;width:96%}nav a,button,nav a:last-child{padding:7px;font-size:14px}
  header{position:static}section,article,#top{scroll-margin-top:8px}
}
@media print{
  body{background:white;font-size:11pt}main{width:100%;padding:0}
  header,form,.edit,.intro,footer{display:none}
  article{break-inside:avoid;padding:10px;margin:7px 0}
  h1,h2,h3{font-size:14pt}a{color:inherit}
}
`;

// Serialize only the public rubric. The applicant's answers live in DOM controls.
export function fitForm({items, sourceDate}, evaluateFit) {
  const publicKeys = ['id','institution','title','kind','country','deadline','deadlineNote',
    'funding','apply','caution','requirements','minDegree','minRefs','test','minGpa4','minMasterGpa4','minIelts','intakeYear','prompt','anchors'];
  const publicItems = items.map(item => ({
    ...Object.fromEntries(publicKeys.map(key => [key,item[key]])),
    sources: item.sources.filter(s => officialLink(s.url)).map(({label,url}) => ({label,url}))
  }));
  const encode = value => JSON.stringify(value).replace(/[<>&\u2028\u2029]/g,
    c => '\\u' + c.charCodeAt(0).toString(16).padStart(4,'0'));
  const script = ('(' + questionnaire.toString() + ')(' + encode(publicItems) + ',' +
    encode(sourceDate) + ',(' + evaluateFit.toString() + '));').replace(/\r\n?/g, '\n');
  const digest = str => createHash('sha256').update(str).digest('base64');
  const policy = "default-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'none'; script-src 'sha256-" +
    digest(script) + "'; style-src 'sha256-" + digest(style) + "'";
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>申请背景自评 · Information Discovery</title><style>${style}</style></head>
<body>
<header><nav aria-label="申请自评"><a href="#top">背景自评</a>
<button id="reset" type="button">清空</button><button id="print" type="button">打印结果</button>
<a href="#ranking">查看排序 ↓</a></nav></header>
<main id="top">
<small id="date"></small>
<h1>博士与科研岗位申请自评</h1>
<p class="intro">先填共同条件，再逐项核对研究方向、经验和要求。可只填确定的信息。填写内容仅在当前页面参与计算，页面不会保存或上传答案。</p>
<noscript>请在允许 JavaScript 的本地浏览器中打开此文件以计算排序。</noscript>
<form id="questions" autocomplete="off">
<section aria-labelledby="global-title"><h2 id="global-title">01　共同条件</h2>
<p class="hint">学位以各项目开始前能取得的最高学历为准。各项到岗时间或送分安排有差异时，请在下方单独标出。勿将百分制成绩直接换算成 GPA。</p>
<div class="basics" id="basics"></div></section>
<section aria-labelledby="local-title"><h2 id="local-title">02　逐项核对</h2>
<p class="hint">请结合英语、课程背景、材料、到岗时间等要求填写最后一栏。确定赶不上或不符合且无法补齐时，选“明确无法满足”。没有把握时可留空。</p>
<div id="items"></div></section></form>
<section id="ranking" aria-labelledby="result-title"><h2 id="result-title">03　申请优先级</h2>
<p role="status" id="status"></p>
<p class="hint">如目标入学年份未获原公告确认，匹配和冲刺只描述研究方向与履历的关联。分档仅用于比较这批机会，无法预测录取概率。缺少稳妥备选的证据时，保底档留空。独立科研岗需另行申请博士。日期沿用原公告，请在投递前复查官网。</p>
<div id="results"></div></section>
<footer><a href="#top">返回共同条件 ↑</a></footer></main>
<script>${script}</script></body></html>\n`;
}
