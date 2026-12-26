import test from 'node:test';
import assert from 'node:assert/strict';
import { profileOf, routesFor, runPersonal, replay, selectCards } from '../skills/information-discovery/src/social-personal.mjs';
import { personalHTML } from '../skills/information-discovery/src/social-personal-report.mjs';

const args = ['master','llm,agent','CA,UK','2031','ra','v2:taught,firstpaper,general,hkust'];
const p = profileOf(args);
const menu = routesFor(p);
const start = '2025-01-02T10:00:00.000Z';
const now = '2025-01-02T10:01:00.000Z';

test('bounded campus, goals and destinations are separate from each other and the year', () => {
  assert(menu.some(r=>r.region==='LOCAL'&&r.keyword.includes('香港科技大学')));
  assert(menu.some(r=>r.keyword.includes('LLM')));
  assert(menu.some(r=>r.keyword.includes('授课硕')));
  assert(menu.every(r=>[...p.regions,'LOCAL','GENERAL'].includes(r.region)&&!r.keyword.includes('2031')));
  for(const f of ['v2:private','v2:hkust,ntu','v2:firstpaper,firstpaper','v2:姓名','v2:__proto__','v2:a@b.c'])
    assert.throws(()=>profileOf([...args.slice(0,5),f]),/profile/);
  assert.throws(()=>profileOf([...args.slice(0,4),'phd','v2:hkust']),/profile/);
  assert.throws(()=>profileOf(['bachelor',...args.slice(1)]),/profile/);
});
test('campus stage and destination-specific RA and publication searches respect strict scope', () => {
  const school = profileOf(['bachelor','vision','DE','unknown','ra','v2:nus,firstpaper']);
  const options = routesFor(school);
  assert(options.every(r => r.region === 'DE' || r.region === 'LOCAL'));
  assert(options.filter(r => r.region === 'LOCAL').every(r => !/硕士/.test(r.keyword)));
  assert(options.some(r => /本科 进组/.test(r.keyword)));
  assert(options.some(r => /德国.*RA 科研助理/.test(r.keyword)));
  assert(options.some(r => /德国.*第一篇论文/.test(r.keyword)));
  assert.equal(new Set(options.map(r => r.platform + r.keyword)).size, options.length);
  assert(routesFor(school, 1).length < options.length);
  const basic = profileOf(['other','vision','DE','unknown','phd','v2']);
  assert(routesFor(basic).every(r => !/科研助理|第一篇|硕士|本科/.test(r.keyword)));
});

test('question titles do not remove independent answers, malformed IDs cannot become URLs', () => {
  const route=menu[0], title='加拿大大模型方向博士如何准备科研？';
  const picked=selectCards(p,route,[['1/2',title],['1/3',title],['1/2',title]],[]);
  assert.deepEqual(picked.map(h=>h.url),['https://www.zhihu.com/question/1/answer/2','https://www.zhihu.com/question/1/answer/3']);
  for(const id of ['abc/1','0/2','1/2#x','1/2/3','1/2?token=foo','http://host','1/0'])
    assert.throws(()=>selectCards(p,route,[[id,title]],[]),/card/);
  assert.throws(()=>selectCards(p,menu.find(r=>r.platform==='xiaohongshu'),[['1/2',title]],[]),/card/);
});

async function sample(change, stop=false) {
  const read=[], order=[], choices=[];
  const run=await runPersonal(args,(type,req,validate)=>{
    let value;
    if(type==='search'){
      order.push(req.purpose);
      const cards=req.route===0?[['123/456','加拿大大模型博士如何准备科研？']]:[];
      value={cards,status:cards.length?'ok':'empty'};
    }else if(type==='read'){
      value=req.picks.map(({url})=>({url,at:now,chars:500,figures:0,photos:0,reported:2,nodes:1,texts:1,direct:true,useful:true,ra:true}));
      read.push(...value);
    }else if(type==='focus'){
      const options=req.available;
      const next=stop&&req.canFinish?null:options.at(-1).route;
      choices.push(next);
      value={route:next};
    }else {
      value=read.map(({url,at})=>[url,at,['firsthand','CA',3,'master',3,'research',2025,0,'对照三个基线评估模型','归纳研究方法并解释个人贡献','只能参考这段材料',null,'historical',3]]);
    }
    return validate(change?.(type,value,req)??value);
  },start);
  return {run,order,choices};
}
test('even a positive RA text flag does not suppress a dedicated internship query, campus or first paper', async ()=>{
  const {run,order,choices}=await sample();
  assert.equal(order.length,9);
  assert.equal(new Set(choices).size,choices.length);
  assert(order.includes('ra')&&order.includes('campus')&&order.includes('firstpaper'));
  assert.equal(run.version,2);
  assert.equal(run.rankRevision,2);
  assert.equal(run.menuRevision,2);
  await assert.rejects(replay({...run,menuRevision:42}), /menu_revision/);
  const legacy=structuredClone(run);
  delete legacy.rankRevision;
  assert.deepEqual(await replay(legacy),legacy);
  await assert.rejects(replay({...legacy,rankRevision:42}), /rank_revision/);
  assert.equal(run.recommendations[0].url,'https://www.zhihu.com/question/123/answer/456');
  assert.deepEqual(await replay(run),run);
  assert.match(personalHTML(run),/知乎回答/);
  const bad=structuredClone(run);
  bad.events.find(e=>e.type==='focus').route=0;
  await assert.rejects(replay(bad));
});
test('no duplicate or unsolicited focus, no unverifiable scope, score or status',async()=>{
  for(const route of [0,-1,999,null,'1'])await assert.rejects(sample((t,v)=>t==='focus'?{route}:v),/focus/);
  for(const [idx,value] of [[1,'AE'],[1,'LOCAL'],[13,4],[12,'OPEN'],[12,'recruiting'],[9,'test@example.invalid']])
    await assert.rejects(sample((t,v)=>{if(t==='review')v[0][2][idx]=value;return v;}),/fit|rubric/);
});
test('host stop after requested pathways is recorded and replayed without extra searches',async()=>{
  const {run,order,choices}=await sample((t,v,r)=>{
    if(t!=='focus'||r.canFinish)return v;
    return {route:r.available[0].route};
  },true);
  assert.deepEqual(new Set(order),new Set(['base','campus','ra','firstpaper']));
  assert.equal(choices.at(-1),null);
  assert.deepEqual(await replay(run),run);
});
test('a blocked site is not offered again, a different site can still complete',async()=>{
  let stopped=false;
  await runPersonal(args,(t,r,validate)=>{
    if(t==='focus'){
      assert(r.available.every(q=>q.platform!=='zhihu'));
      return validate({route:r.available[0].route});
    }
    assert(!stopped||r.platform!=='zhihu');
    if(r.platform==='zhihu')stopped=true;
    return validate({status:r.platform==='zhihu'?'blocked':'empty',cards:[]});
  },start);
  assert(stopped);
});
