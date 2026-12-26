import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { planSources, nextSources } from '../skills/information-discovery/src/research-routes.mjs';
import { compileSources, publicURL, socialSnapshot } from '../skills/information-discovery/src/research-sources.mjs';
import { feedbackView } from '../skills/information-discovery/src/social-learning.mjs';
import { storyId } from '../skills/information-discovery/src/social-learning-rank.mjs';

const args=['master','robotics,vision','SG,UK','unknown','phd','v3'];
const context={scope:'public',args,prior:[],social:[]};
const article={
  route:'SG-author-robotics',url:'https://sample.example.org/story',title:'Robotics research experience',
  kind:'firsthand',field:3,stage:'master',fit:'direct',action:3,depth:3,year:2024,region:'SG',
  quote:'实验中重做基线',passage:'第一次实验中重做基线并分析了失败原因。',readAt:'2025-02-03T00:00:00.000Z',
  coverage:'partial',reason:'对照实验与初始假设',caution:'方法仅适用于相同任务。',caseId:null,use:'application'
};
const body=articles=>({attempts:[...new Set(articles.map(a=>a.route))].map(id=>({id,status:'read'})),articles});
const evaluate=(articles,c=context)=>compileSources(c,body(articles),'2025-02-03');
const alt={...article,url:'https://other.example.org/notes',region:'UK',route:'UK-author-vision'};

test('preset profiles select distinct subject communities without exporting identifiers',()=>{
  const departments=new Set();
  for (const key of ['cs','systems','ml','agent','llm','vision','embodied','robotics','ee','transport','math','data','business']) {
    const plan=planSources('public',['master',key,'US,HK,SA,DE','2089','ra','v3:nus,firstpaper']);
    assert.equal(new Set(plan.routes.map(r=>r.id)).size,plan.routes.length);
    assert.deepEqual(new Set(plan.routes.map(r=>r.region)),new Set(['US','HK','SA','DE']));
    assert.ok(plan.routes.every(r=>!/2089|\bnus\b|新加坡国立|firstpaper|\bCV\b/i.test(r.query)));
    departments.add(plan.routes.find(r=>r.channel==='community').query.split(' ')[0]);
  }
  assert.ok(departments.size>=3);
  assert.throws(()=>planSources('open',args));
  assert.throws(()=>planSources('public',['master','site:example.org','US','unknown','ra','v3']));
  assert.deepEqual(planSources('social',args).routes,[]);
  assert.throws(()=>evaluate([article],{...context,scope:'social'}));
});

test('missing regions, missing paths, blocks and exhausted budgets change the next search',()=>{
  const p=planSources('public',args);
  const first=nextSources(p,[],[]);
  assert.equal(new Set(first.map(r=>r.region)).size,2);
  assert.equal(new Set(first.map(r=>r.channel)).size,2);
  const second=nextSources(p,[{...article,stage:'bachelor'}],[{id:'UK-forum-robotics',status:'blocked'}]);
  assert.equal(second[0].region,'UK');
  assert.ok(second.some(r=>r.id==='SG-path-robotics'));
  assert.ok(!second.some(r=>r.domain==='1point3acres.com'));
  assert.deepEqual(nextSources(p,[],p.routes.slice(0,12)),[]);
  const enough=evaluate([article,alt,{...article,url:'https://forum.example.org/second'},
    {...alt,url:'https://forum.example.org/third'}]);
  assert.deepEqual(enough.gaps,[]);
  assert.ok(evaluate([{...article,coverage:'discussion',kind:'guide',use:'context'}]).gaps.length===2);
});

test('explicit priorities are searched before generic queries and stay open until evidenced',()=>{
  const focus=['funding','mentor'];
  const p=planSources('public',['master','transport','DE,SG','unknown','phd','v3'],focus);
  const queries=nextSources(p,[],[]);
  assert.deepEqual(queries.map(r=>r.channel),['funding','funding','mentor','mentor']);
  const r=compileSources({...context,focus},body([{...article,topics:['funding']},alt]),'2025-02-03');
  assert.ok(r.gaps.some(s=>s.startsWith('SG') && s.includes('导师')));
  assert.ok(!r.gaps.some(s=>s.startsWith('SG') && s.includes('资助')));
  assert.ok(r.next.some(a=>a.id==='SG-mentor-robotics'));
  assert.throws(()=>planSources('mixed',args,['mentor','mentor']));
  assert.throws(()=>evaluate([{...article,topics:['free text']}]));
});

test('source boundary, original page and exact quote must agree with the host record',()=>{
  for (const changes of [{quote:'一句不存在的证据'},{region:'US'},{kind:'advert'},{fit:'conflict'},
    {route:'SG-forum-robotics'},{coverage:'search'},{coverage:'discussion'},{depth:1},
    {readAt:'2030-01-01T00:00:00.000Z'},{email:'hidden'},{caseId:'person'}])
    assert.throws(()=>evaluate([{...article,...changes}]));
  for(const url of ['http://a.com/page','https://a.com/page?token=1','https://a.com/page#first',
    'https://user@a.com/page','https://127.0.0.1/a','https://www.zhihu.com/p/12','https://xhslink.com/a'])
    assert.throws(()=>publicURL(url));
  const b=body([article]);
  for(const status of ['blocked','empty']) assert.throws(()=>compileSources(context,
    {...b,attempts:[{id:article.route,status}]},'2025-02-03'));
  assert.throws(()=>evaluate([{...article,route:'revisit-1'}],{...context,prior:[alt.url]}));
  assert.ok(evaluate([{...article,route:'revisit-1'}],{...context,prior:[article.url]}).stats.revisits===1);
});

test('cross-posts and forum pages collapse, distinct applicants with similar titles survive',()=>{
  const forum={...article,url:'https://www.1point3acres.com/bbs/thread-123-1-1.html',route:'SG-forum-robotics'};
  const report=evaluate([{...article,caseId:'case-1'},alt,{...alt,caseId:'case-1',field:1,url:'https://elsewhere.example.org/reprint'},
    forum,{...forum,url:'https://www.1point3acres.com/bbs/thread-123-2-1.html'},
    {...alt,url:alt.url+'/'}]);
  assert.equal(report.stats.duplicates,3);
  assert.equal(report.items.length,3);
  assert.equal(report.items[1].region,'UK');
  assert.ok(report.items.every(x=>x.field===3));
  const candidates=Array.from({length:15},(_,i)=>({...article,url:article.url+i,field:i===14?3:1}));
  assert.equal(evaluate(candidates).items.length,10);
  assert.equal(evaluate(candidates).items[0].url,article.url+14);
});

test('only visible v3 rows survive, with no promotion of skipped or uncertain stories',()=>{
  const rows=[101,102].map(n=>({...article,url:'https://zhuanlan.zhihu.com/p/'+n,platform:'zhihu',outcome:'process',
    read:{at:article.readAt,texts:2,reported:null},availability:'historical'}));
  const batch={rows,ref:'abc'};
  const view=feedbackView(batch,{revision:1,enabled:true,entries:[{id:storyId(rows[0].url),action:'skip',signals:[]}]});
  const social=socialSnapshot(batch,view);
  assert.equal(social.length,1);
  assert.equal(social[0].url,rows[1].url);
  assert.match(social[0].coverage,/未知/);
  assert.throws(()=>evaluate([],{...context,social}));
  const merged=evaluate([{...article,fit:'uncertain'}],{...context,scope:'mixed',social});
  assert.equal(merged.items[0].origin,'social');
  assert.throws(()=>socialSnapshot(batch,{...view,ref:'bad'}));
});

test('CLI always recomputes the plan, preserves output and detects post-run edits offline',t=>{
  const cwd=mkdtempSync(join(tmpdir(),'source plan '));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const path=fileURLToPath(new URL('../skills/information-discovery/scripts/research-sources.mjs',import.meta.url));
  const call=(...argv)=>JSON.parse(execFileSync(process.execPath,[path,...argv],{cwd,encoding:'utf8',windowsHide:true,stdio:'pipe'}));
  const {dir}=call('--start','public',...args);
  const input=join(dir,'input.json');
  writeFileSync(input,JSON.stringify(body([article])));
  assert.equal(call('--gaps',dir).stats.public,1);
  const result=call('--finish',dir);
  assert.deepEqual(call('--check',dir),result);
  assert.throws(()=>call('--finish',dir));
  const html=join(dir,'reading-list.html'), original=readFileSync(html);
  writeFileSync(html,'wrong');
  assert.throws(()=>call('--check',dir));
  writeFileSync(html,original);
  writeFileSync(input,JSON.stringify(body([{...article,passage:article.passage+'更新'}])));
  assert.throws(()=>call('--check',dir));
  const menu=join(dir,'plan.json');
  writeFileSync(menu,readFileSync(menu,'utf8').replace('robotics PhD','other PhD'));
  assert.throws(()=>call('--gaps',dir));
});
