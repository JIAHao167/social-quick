import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {review,shortlist} from '../skills/information-discovery/src/discovery-deep.mjs';
import {reviewHTML} from '../skills/information-discovery/src/discovery-review-html.mjs';

const now=Date.parse('2025-02-22T02:00:00Z');
const id='2502.02010',abs='https://arxiv.org/abs/'+id,url='https://arxiv.org/html/'+id+'v2';
const repo='https://github.com/example/control',observedAt='2025-02-22T01:00:00Z';
const cite=(url,location,quote)=>({url,location,quote,passage:'Context: '+quote+'.'});
function packet(){
  const profile={title:'Robots',keywords:['robot'],academic:[{source:'arxiv',category:'cs.RO'}],limit:1,codeChecks:1,maxAgeDays:3};
  const web={id,title:'Improving robot control',version:2,submittedAt:'2025-02-19T17:00:00Z',
    excerpt:'New robot control with matched trials on several test platforms.',observedAt};
  const code={repo:'example/control',from:abs,targets:[repo],role:'implementation',
    link:cite(abs,'Header','Training code'),entry:'eval.py',scope:'Simulation tests',
    readme:cite(repo,'README','Run eval.py locally')};
  return {pool:{profile,items:[],issues:[],sources:[]},web:[web],reviews:[{
    id,format:'html',url,observedAt,task:'control',fit:'Matched tasks',
    method:cite(url,'§2','Modulate force'),result:cite(url,'Table 2','From 52% to 70% on task A'),
    comparison:'Task A increased from 52% to 70%.',contribution:'Force control',
    limitation:'A single lab',firstStep:'Try task A',minimum:'simulation',code
  }]};
}
test('first submission uses Beijing calendar, version and experimental evidence travel together',()=>{
  const input=packet(),out=review(input,now);
  assert.equal(out.picks[0].submitted,'2025-02-20');
  assert.equal(out.picks[0].points,5);
  assert.equal(out.picks[0].reproduction.executed,false);
  assert.equal(out.picks[0].innovation.priorityEstablished,false);
  assert.equal(out.picks[0].method.digest.length,64);
  input.web[0].submittedAt='2025-02-19T15:59:59Z';
  assert.equal(shortlist(input,now).counts.eligible,0);
  assert.throws(()=>review(input,now),/unconfirmed_or_excluded/);
});
test('duplicate and conflicting paper identities, unconfirmed picks and wrong versions fail',()=>{
  for(const mutate of [x=>x.web.push(x.web[0]),x=>x.reviews.push(x.reviews[0]),
    x=>x.web[0].version=1,x=>x.web=[],x=>x.reviews[0].result.url=abs,
    x=>x.reviews[0].result.location='Abstract',x=>x.reviews[0].method.quote='not present',
    x=>x.web[0].observedAt='2025-02-23T00:00:00Z',x=>x.pool.profile.exclude=['control']]){
    const input=packet();mutate(input);assert.throws(()=>review(input,now));
  }
});
test('reject numbers not found in text and table numbers masquerading as data',()=>{
  const x=packet(),r=x.reviews[0];
  r.comparison='Reached 72% from 52%';
  assert.throws(()=>review(x,now),/comparison_numbers/);
  r.result=cite(url,'Section 4','See Table 2 for results');
  r.comparison='A gain of 2';
  assert.throws(()=>review(x,now),/comparison_numbers/);
  r.comparison=null;
  assert.equal(review(x,now).picks[0].innovation.level,'方法线索');
});
test('no substitution of a third-party repository or an unallocated code check',()=>{
  for(const mutate of [x=>x.pool.profile.codeChecks=0,x=>x.reviews[0].code.readme.url=abs,
    x=>x.reviews[0].code.repo='owner/awesome-robot',x=>x.reviews[0].code.entry='absent',
    x=>x.reviews[0].code.repo='org/name?token=x',x=>x.reviews[0].code.project='https://localhost/']){
    const input=packet();mutate(input);assert.throws(()=>review(input,now));
  }
});
test('ambiguous, pending or incidental links do not add reproduction credit',()=>{
  for(const mutate of [c=>c.targets.push('https://github.com/example/other'),c=>c.targets=[],
    c=>c.link=cite(abs,'Text','Baseline code'),c=>c.role='dependency',
    c=>c.readme.passage+=' Code coming soon.']){
    const input=packet();mutate(input.reviews[0].code);
    const out=review(input,now);
    assert.equal(out.counts.linked,0);
    assert.equal(out.picks[0].points,3);
    assert.equal(out.status,'partial');
  }
});
test('two-hop project path, then unpublished status, remains distinct from ready-to-run',()=>{
  const x=packet(),c=x.reviews[0].code,project='https://example.github.io/robot/';
  Object.assign(c,{project,targets:[project],projectTargets:[repo],link:cite(project,'Top','Source code')});
  assert.equal(review(x,now).counts.linked,1);
  x.reviews[0].code={project,targets:[project],from:abs,reason:'Not yet released',statusNote:cite(project,'Top','Code soon')};
  const out=review(x,now);
  assert.equal(out.counts.checked,1);
  assert.equal(out.counts.linked,0);
  assert.equal(out.picks[0].code.evidence.url,project);
  delete x.reviews[0].code;
  assert.equal(review(x,now).counts.checked,0);
});
test('RSS pools over 75, normalized ID merging and cross-source conflicts',()=>{
  const x=packet(),web=x.web[0];
  x.pool.items=Array.from({length:80},(_,i)=>{
    const pid='2502.'+String(i+2010).padStart(5,'0');
    return {title:web.title,kind:'feed',url:'https://arxiv.org/abs/'+pid,
      academic:{id:pid,type:'paper',provider:'openalex'},capturedAt:observedAt,publishedAt:null,body:web.excerpt};
  });
  assert.equal(shortlist(x,now).counts.unique,80);
  assert.equal(shortlist(x,now).counts.eligible,1);
  x.pool.items[0].title='An unrelated study';
  assert.throws(()=>review(x,now),/paper_identity_conflict/);
});
test('offline HTML escapes host content and displays only confirmed code',()=>{
  const x=packet();
  x.reviews[0].fit='<img src=x onerror=alert(1)>';
  const html=reviewHTML(review(x,now));
  assert(!html.includes('<img'));
  assert(html.includes('&lt;img')&&html.includes(repo)&&html.includes(url));
});
test('CLI accepts standalone packets and never overwrites existing reports',t=>{
  const dir=mkdtempSync(join(tmpdir(),'deep-review-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const run=(...args)=>execFileSync(process.execPath,[fileURLToPath(new URL('../skills/information-discovery/scripts/research-review.mjs',import.meta.url)),...args],
    {cwd:dir,stdio:['ignore','pipe','pipe']});
  const {pool,...host}=packet();delete pool.profile.maxAgeDays;
  writeFileSync(join(dir,'pool.json'),JSON.stringify(pool));
  writeFileSync(join(dir,'host.json'),JSON.stringify(host));
  run('--shortlist','host.json','list.json','pool.json');
  run('--review','host.json','test.html','pool.json');
  const saved=readFileSync(join(dir,'test.html'),'utf8');
  assert(saved.includes('Improving robot control'));
  assert.throws(()=>run('--review','host.json','test.html','pool.json'),/output_exists/);
  assert.throws(()=>run('--collect','missing.json','list.json'),/output_exists/);
  assert.equal(readFileSync(join(dir,'test.html'),'utf8'),saved);
});
