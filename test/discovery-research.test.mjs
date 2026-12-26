import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {reviewResearch,providerGate} from '../skills/information-discovery/src/discovery-research.mjs';
import {digestProfile,selectDigest} from '../skills/information-discovery/src/social-digest.mjs';
import {discoverResearch,openDigest,previewDigest} from '../skills/information-discovery/src/social-digest-store.mjs';
import {digestHTML} from '../skills/information-discovery/src/social-digest-report.mjs';

const specs=[{source:'arxiv',query:'robot learning',categories:['cs.RO']},{source:'github',query:'robot learning'},{source:'github',repo:'example/robot'}];
const plan={title:'研究测试',keywords:['robot'],academic:specs,frequency:'daily',limit:3};
const now=Date.parse('2030-01-09T03:00:00Z'),iso=ms=>new Date(ms).toISOString();
function items(time=now,version=2) {
 const base={kind:'feed',coverage:'metadata',title:'Robot learning',body:'Robot methods',quote:'Robot',capturedAt:iso(time),publishedAt:'2020-01-01T00:00:00.000Z',author:'Example',quality:0.5};
 return [{...base,url:'https://arxiv.org/abs/3001.00001v'+version,source:'arXiv',academic:{type:'paper',version,id:'3001.00001',category:'cs.RO',updatedAt:iso(time)}},
 {...base,url:'https://github.com/example/robot',source:'GitHub',academic:{type:'repository',stars:2,language:'<script>',pushedAt:iso(time)}},
 {...base,url:'https://github.com/example/robot/releases/tag/v3',source:'GitHub Releases',publishedAt:iso(time),academic:{type:'release',prerelease:true}}];
}
const folder=t=>{
 const dir=mkdtempSync(join(tmpdir(),'discovery-test-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 return dir;
};
test('explicit public sources only, no browser, credentials or unbudgeted requests',()=>{
 const profile=digestProfile(plan);
 assert.deepEqual(profile.kinds,[]);
 assert.equal(profile.monthlyRequests,96);
 assert.equal(previewDigest('unused',plan,now).terms.network,'public_academic_api');
 for(const academic of [null,{},[specs[0],specs[0]],[specs[0],{source:'arxiv',category:'cs.RO'}],
 [{source:'github',query:'repo:example/private'}],[{source:'arxiv',url:'http://example.org'}],
 [{source:'github',repo:'example/robot',token:'x'}],[{source:'unknown'}]])assert.throws(()=>reviewResearch(academic));
 for(const extra of [{browserTopic:'test',kinds:['articles']},{monthlyRequests:2},{academic:[]}])assert.throws(()=>digestProfile({...plan,kinds:[],...extra}));
});
test('one-shot search is independent of subscriptions and reports partial sources safely',async()=>{
 let calls=0;
 const result=await discoverResearch(plan,{clock:()=>now,fetchResearch:async spec=>{
   calls++;
   if(spec.source==='arxiv')throw new Error('private transport message');
   return [items()[spec.repo?2:1]];
 }});
 assert.equal(calls,3);
 assert.equal(result.sources[0].error,'source_read_failed');
 assert.equal(result.report.status,'partial');
 assert.equal(result.report.picks.length,2);
 assert.doesNotMatch(JSON.stringify(result),/transport message/);
 const fail=await discoverResearch(plan,{fetchResearch:async()=>{throw Error();}});
 assert.equal(fail.report.status,'failed');
 const none=await discoverResearch(plan,{fetchResearch:async()=>[]});
 assert.equal(none.report.status,'ok');
 assert.deepEqual(none.report.picks,[]);
 await assert.rejects(discoverResearch({...plan,kinds:['articles']}));
});
test('matching formats, actual update fields, safe output, version preference and exclusions',()=>{
 const all=items();
 const extra=[2,3,4].map(n=>({...all[1],url:all[1].url+n,quality:1}));
 const profile=digestProfile({...plan,maxAgeDays:5});
 const {report}=selectDigest(profile,[...all,...extra,items(now,1)[0]],{now});
 assert.equal(report.counts.duplicates,1);
 assert.equal(new Set(report.picks.map(i=>i.academic.type)).size,3);
 assert.equal(report.picks.find(i=>i.source==='arXiv').academic.version,2);
 const html=digestHTML(report);
 assert.match(html,/论文更新/);assert.match(html,/预发布/);assert.doesNotMatch(html,/<script>/);
 assert.equal(selectDigest({...profile,exclude:['methods']},all,{now}).report.picks.length,0);
});
test('scheduled inbox, request budgets, stars, older versions and new revisions',async t=>{
 let time=now,version=2,calls=0;
 let store;
 t.after(()=>store?.close());
 store=openDigest({directory:folder(t),clock:()=>time,fetchResearch:async spec=>{
  const rows=items(time,version);
  rows[1].academic.stars=++calls;
  return [rows[spec.source==='arxiv'?0:spec.repo?2:1]];
 }});

 const p=store.propose({...plan,monthlyRequests:12});
 assert.deepEqual(await store.tick(),[]);
 store.change(p.id,'activate',p.approval);
 async function next() {
  time+=86400000;
  const [result]=await store.tick({id:p.id});
  assert.deepEqual(await store.tick({id:p.id}),[]);
  assert.deepEqual(store.inbox(result.run).report,result.report);
  return result.report;
 }
 const first=await next();
 assert.equal(first.picks.length,3);
 assert.equal(first.sources.length,3);
 assert.deepEqual((await next()).picks,[]);
 version=1;
 assert.deepEqual((await next()).picks,[]);
 version=3;
 const [updated]= (await next()).picks;
 assert.equal(updated.change,'updated');assert.match(updated.url,/v3$/);
 assert.equal((await next()).status,'failed');
 assert.equal(calls,12);
 store.change(p.id,'pause');
 assert.deepEqual(await store.tick(),[]);
});
test('provider gate is shared, serial, and honors cooldown even after a failed request',async t=>{
 let time=now;
 const opts={folder:folder(t),clock:()=>time};
 const read=fn=>providerGate('arxiv',fn,opts);
 await read(async()=>assert.rejects(read(()=>0),/source_cooldown/));
 time+=3100;
 await assert.rejects(read(()=>0),/source_cooldown/);
 time+=200;
 await assert.rejects(read(()=>{throw Object.assign(Error(),{code:'source_rate_limited'});}));
 time+=3500;
 await assert.rejects(read(()=>0),/source_cooldown/);
 time+=3600000;
 assert.equal(await read(()=>1),1);
});
