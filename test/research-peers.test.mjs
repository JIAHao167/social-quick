import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { backgroundOf, peerPlan, comparePeer } from '../skills/information-discovery/src/research-background.mjs';
import { compareCases, emptyPeerInput } from '../skills/information-discovery/src/research-peers.mjs';

const day='2025-10-25', readAt=day+'T00:00:00.000Z';
const bg={school:'cuhksz',program:'mphil-ai',months:24,undergrad:'sjtu',major:'ee',
  fields:['reasoning','inference'],research:'yes',output:'none'};
const entry={url:'https://study.example.org/article',region:'UK',kind:'firsthand',origin:'public',
  source:'study.example.org',stage:'master',field:3,depth:3,action:3,fit:'direct',use:'application',
  readAt,coverage:'本轮检索 · 原文全文',quote:'这是我的硕士论文研究案例',title:'一份申请复盘',reason:'参考研究计划的准备步骤',caution:'个人经历仅供参考'};
const base={profile:{stage:'master',regions:['UK','SG'],focus:[]},scope:'mixed',items:[entry]};
const claim=(key,value,quote,passage=quote)=>({key,value,quote,passage});
const facts=(...claims)=>({url:entry.url,readAt,claims});
const assess=(...claims)=>comparePeer(bg,facts(...claims),entry);
const degree='I completed an MPhil in AI at CUHK-Shenzhen.';
const school=claim('school','cuhksz',degree),program=claim('program','mphil-ai',degree);

test('only allowlisted background dimensions affect planning, single-source scopes remain local',()=>{
  const {routes}=peerPlan(base,bg);
  assert.equal(new Set(routes.map(r=>r.id)).size,routes.length);
  assert.ok(routes.some(r=>r.id==='SG-program' && r.query.includes('MPhil')));
  assert.ok(routes.some(r=>r.query.includes('LLM inference')));
  assert.ok(routes.some(r=>r.query.includes('large language model reasoning')));
  assert.ok(routes.every(r=>!r.query.includes('SJTU')||!r.query.includes('CUHK')));
  assert.deepEqual(peerPlan({...base,scope:'social'},bg).routes,[]);
  for(const extra of [{grade:91},{name:'hidden'},{months:2},{fields:['unlisted']},{school:'__proto__'},
    {program:'msc-scene'},{fields:['ml','ml']},{output:'no info'}])
    assert.throws(()=>backgroundOf({...bg,...extra}));
  assert.throws(()=>backgroundOf({program:'mphil-ai'}));
  assert.throws(()=>peerPlan({...base,profile:{stage:'bachelor'}},bg));
});

test('campus and programme must be supported by one degree, not a second student or staff affiliation',()=>{
  assert.equal(assess(school,program).level,'program');
  assert.equal(assess(school).level,'school');
  assert.throws(()=>assess(program));
  assert.throws(()=>assess(school,claim('program','mphil-ai','MPhil in AI at another university')));
  for(const text of ['I completed a master at CUHK','港中深本科，外校硕士','申请港中深硕士',
    'MS student visiting CUHK-Shenzhen','PhD at CUHK-Shenzhen, master elsewhere','任职港中深的硕士讲师'])
    assert.throws(()=>assess(claim('school','cuhksz',text)));
  assert.throws(()=>assess(claim('school','cuhk',degree)));
  assert.throws(()=>comparePeer(bg,facts(school),{...entry,stage:'bachelor'}));
  assert.throws(()=>assess(claim('school','cuhksz',degree,'unrelated excerpt')));
  assert.throws(()=>assess(school,school));
  const taught='I completed an MSc in AI at CUHK-Shenzhen.';
  assert.throws(()=>assess(claim('school','cuhksz',taught),claim('program','mphil-ai',taught)));
  assert.equal(assess(claim('school','cuhksz',taught),claim('program','msc-ai',taught)).level,'school');
  const different='My MPhil in AI at HKUST';
  assert.equal(assess(claim('school','hkust',different),claim('program','mphil-ai',different)).level,'transfer');
});

test('unknown output, publication status and no research output have distinct evidence',()=>{
  const research=claim('research','yes','I had research experience');
  const field=claim('fields','reasoning','large language model reasoning');
  assert.equal(assess(research,field).states.output,'unknown');
  assert.equal(assess(research,field).similar,false);
  const a=assess(field,research,claim('output','unpublished','I had no publications'));
  assert.equal(a.states.output,'adjacent');
  assert.equal(a.level,'similar');
  const b=assess(field,research,claim('output','none','目前尚无成果'));
  assert.equal(b.states.output,'match');
  assert.ok(b.points>a.points);
  assert.throws(()=>assess(claim('output','published','unpublished paper')));
  assert.throws(()=>assess(claim('output','none','no publications')));
  assert.throws(()=>assess(claim('fields','reasoning','LLM inference systems')));
  assert.throws(()=>assess(claim('fields','inference','statistical inference')));
  assert.equal(assess(claim('fields','inference','LLM inference serving')).states.fields,'match');
  assert.equal(assess(claim('undergrad','sjtu','BSc from SJTU')).states.school,'unknown');
  assert.equal(assess(claim('months',24,'two-year master program')).states.months,'match');
  assert.throws(()=>assess(claim('months',24,'two years as an RA')));
});

test('auxiliary evidence cannot cover application gaps or change priority, real matches can',()=>{
  const extra={...entry,url:'https://other.example.org/alum',source:'other.example.org',field:2};
  const snapshot={...base,items:[entry,extra]};
  const input=emptyPeerInput();
  input.support.push({url:'https://example.edu/track',title:'硕士项目介绍',category:'campus',region:'LOCAL',
    passage:degree,quote:degree,reason:'核实学位名称',caution:'没有个人申请过程',readAt});
  const before=compareCases(snapshot,bg,input,day);
  assert.equal(before.stats.exactSchool,0);
  assert.ok(before.next.some(r=>r.id==='UK-program'));
  input.checks=[{...facts(school,program),url:extra.url}];
  const result=compareCases(snapshot,bg,input,day);
  assert.equal(result.items[0].url,extra.url);
  assert.equal(result.items[0].before,2);
  assert.equal(result.items[0].coverage,'原榜记录 · 原文全文');
  assert.equal(result.stats.exactProgram,1);
  assert.equal(result.stats.exactSchool,1);
  assert.ok(!result.next.some(r=>r.id==='UK-program'));
  assert.equal(result.support.length,1);
  assert.throws(()=>compareCases({...snapshot,scope:'social'},bg,input,day));
  assert.throws(()=>compareCases(base,bg,input,day));
  input.checks.push(input.checks[0]);
  assert.throws(()=>compareCases(snapshot,bg,input,day));
});

test('new articles stay within a read route and can displace a weaker entry without mutating the original',()=>{
  const input=emptyPeerInput(), original=JSON.stringify(base);
  const {origin,source,...data}=entry;
  const added={...data,url:'https://other.example.org/new',coverage:'partial',year:null,route:'SG-program',
    caseId:null,region:'SG',passage:'这是我的硕士论文研究案例，整理如何申请博士。'};
  input.articles=[added];
  assert.throws(()=>compareCases(base,bg,input,day));
  input.attempts=[{id:'SG-program',status:'read'}];
  assert.equal(compareCases(base,bg,input,day).stats.added,1);
  input.articles[0].region='UK';
  assert.throws(()=>compareCases(base,bg,input,day));
  input.articles[0].region='SG';
  input.articles[0].url=entry.url+'/';
  assert.throws(()=>compareCases(base,bg,input,day));
  assert.equal(JSON.stringify(base),original);
});

test('CLI verifies an existing round and detects changes to the snapshot, input and reading list',t=>{
  const cwd=mkdtempSync(join(tmpdir(),'profile study '));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const call=(file,...argv)=>JSON.parse(execFileSync(process.execPath,[fileURLToPath(
    new URL('../skills/information-discovery/scripts/research-'+file+'.mjs',import.meta.url)),...argv],
    {cwd,windowsHide:true,encoding:'utf8',stdio:'pipe'}));
  const {dir}=call('sources','--start','public','master','llm','UK,SG','unknown','phd','v3');
  call('sources','--finish',dir);
  const profile=join(cwd,'example.json');
  writeFileSync(profile,JSON.stringify(bg));
  const batch=call('peers','--start',dir,profile);
  const results=call('peers','--finish',batch.dir);
  assert.deepEqual(call('peers','--check',batch.dir),results);
  assert.throws(()=>call('peers','--finish',batch.dir));
  const html=join(batch.dir,'reading-list.html'),saved=readFileSync(html);
  writeFileSync(html,'different');
  assert.throws(()=>call('peers','--check',batch.dir));
  writeFileSync(html,saved);
  writeFileSync(join(dir,'reading-list.html'),'different');
  assert.throws(()=>call('peers','--plan',dir,profile));
  assert.deepEqual(call('peers','--check',batch.dir),results);
  writeFileSync(join(batch.dir,'input.json'),JSON.stringify(emptyPeerInput()));
  assert.throws(()=>call('peers','--check',batch.dir));
});

test('unrequested degrees are displayed without ranking credit, and topics cannot rename a degree',()=>{
  const m=comparePeer({research:'yes'},facts(school,program),entry);
  assert.equal(m.points,0);
  assert.equal(m.level,'transfer');
  assert.equal(m.details.filter(x=>x.state==='observed').length,2);
  const text='I completed an MPhil in computer science at CUHK-Shenzhen, researching AI.';
  const fromCampus=claim('school','cuhksz',text);
  assert.throws(()=>assess(fromCampus,claim('program','mphil-ai',text)));
  assert.equal(assess(fromCampus,claim('program','mphil-cs',text)).level,'school');
  const cn='我毕业于港中深人工智能哲学硕士项目';
  assert.equal(assess(claim('school','cuhksz',cn),claim('program','mphil-ai',cn)).level,'program');
});

test('denial of research and no-paper statements never prove research experience',()=>{
  for (const excerpt of ['我只上过大模型推理能力课程，从未做过科研，没有论文。','没有论文','no research output',
    'I never did research, and I have no publications','I had no prior research experience'])
    assert.throws(()=>assess(claim('research','yes',excerpt)));
  assert.throws(()=>assess(claim('research','yes','research experience','no prior research experience')));
  assert.equal(assess(claim('research','no','从未做过科研')).states.research,'different');
});

test('different authors cannot jointly close a regional similarity gap',()=>{
  const other={...entry,url:'https://others.example.org/experience',quote:'他人独立的另一份复盘'};
  const input=emptyPeerInput();
  input.checks=[facts(claim('fields','reasoning','LLM reasoning'),claim('research','yes','prior research experience')),
    {...facts(claim('output','unpublished','I had no publications')),url:other.url}];
  const result=compareCases({...base,items:[entry,other]},{research:'yes',output:'unpublished',fields:['reasoning']},input,day);
  assert.equal(result.stats.similar,0);
  assert.ok(result.gaps.some(s=>s.includes('UK') && s.includes('同一申请人')));
  assert.ok(result.next.some(r=>r.id==='UK-output'));
});
