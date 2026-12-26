import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {arxivSnapshot,retryUntil,providerGate,codeURL,researchStatus} from '../skills/information-discovery/src/discovery-research.mjs';
import {selectRepo,readmeReceipt,reviewPapers} from '../skills/information-discovery/src/discovery-code.mjs';
import {digestProfile,selectDigest} from '../skills/information-discovery/src/social-digest.mjs';
import {openDigest,discoverResearch} from '../skills/information-discovery/src/social-digest-store.mjs';
import {digestHTML} from '../skills/information-discovery/src/social-digest-report.mjs';

const at=Date.parse('2026-01-24T12:15:00.000Z'),hour=3600000,day=24*hour;
const iso=t=>new Date(t).toISOString();
function temp(t) {
 const folder=mkdtempSync(join(tmpdir(),'research-delivery-'));
 const handles=[];
 t.after(()=>{for(const db of handles)db.close();rmSync(folder,{recursive:true,force:true});});
 return {folder,open:options=>{const db=openDigest({directory:folder,sourceRoot:folder,...options});handles.push(db);return db;}};
}
const query={source:'arxiv',query:'robot learning'};
const plan={title:'Robot Learning',keywords:['robot'],academic:[query],frequency:'once',runAt:iso(at),limit:3};
const atom='<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>http://arxiv.org/abs/2601.12345v2</id>'+
 '<title>RobotMap: Open Benchmark for Robot Learning</title><published>2026-01-11T09:00:00Z</published>'+
 '<updated>2026-01-22T02:00:00Z</updated><summary>We propose a method to transfer motion to a robot. It improves accuracy by 12% compared to a baseline.</summary></entry></feed>';
function paper(time=at,version=2){
 return {kind:'feed',title:'RobotMap: Open Benchmark for Robot Learning',source:'arXiv',coverage:'sample',author:null,
    publishedAt:iso(at-day),capturedAt:iso(time),quality:0.7,quote:'We propose',deadline:null,
    body:'We propose a method to transfer motion to a robot. It improves accuracy by 12% compared to a baseline.',
    url:'https://arxiv.org/abs/2601.12345'+(version?'v'+version:''),
    academic:{type:'paper',id:'2601.12345',version,updatedAt:iso(at-day)}};
}
const repo='Example/RobotMap';
const entry=full_name=>({full_name,html_url:'https://github.com/'+full_name,private:false,archived:false,fork:false});
const payload=(...rows)=>JSON.stringify({incomplete_results:false,total_count:rows.length,items:rows});
function readme(text){
 const bytes=Buffer.from(text);
 return {name:'README.md',type:'file',encoding:'base64',content:bytes.toString('base64'),size:bytes.length,
   sha:createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),
   html_url:'https://github.com/'+repo+'/blob/main/README.md'};
}
const read=readme('# RobotMap\nOfficial implementation of https://arxiv.org/abs/2601.12345\n## Installation\npip install -r requirements.txt\n## Training\npython train.py --data demo\n');

test('rate gate respects delta, HTTP date and shared cooldown while preserving request budget',async t=>{
 const {folder}=temp(t);let now=at;
 assert.equal(retryUntil({'retry-after':'65'},now),now+65000);
 assert.equal(retryUntil({'retry-after':new Date(now+120000).toUTCString()},now),now+120000);
 assert.equal(retryUntil({'retry-after':'10','x-ratelimit-remaining':'0','x-ratelimit-reset':String(now/1000+53)},now),now+53000);
 assert.equal(retryUntil({'retry-after':'bogus'},now),now+hour);
 const opt={folder,clock:()=>now,search:true};
 for(let i=0;i<9;i++)await assert.rejects(providerGate('github',()=>assert.fail(),{...opt,beforeGet:()=>{throw Error('paused');}}),/paused/);
 await assert.rejects(providerGate('github',()=>{throw Object.assign(Error('429'),{code:'source_rate_limited',retryAt:now+65000});},opt));
 await assert.rejects(providerGate('github',()=>0,opt),{code:'source_cooldown',retryAt:at+65000});
 assert.equal(await providerGate('github',()=>2,{...opt,search:false}),2);
 now+=65001;
 assert.equal(await providerGate('github',()=>1,opt),1);
});
test('cache survives reopen, preserves capture time and flags stale fallback without automatic retry',async t=>{
 const {folder}=temp(t);let now=at,n=0,reserved=0;
 const opts={folder,clock:()=>now,beforeGet:()=>reserved++,transport:async()=>{
    if(++n===1)return atom;
    throw Object.assign(Error('rate'),{code:'source_rate_limited',retryAt:now+hour});
 }};
 const live=await arxivSnapshot(query,opts);
 assert.equal(live.access.access,'live');
 now+=day-1;
 const cached=await arxivSnapshot(query,opts);
 assert.equal(cached.access.access,'cache');assert.equal(cached[0].capturedAt,iso(at));
 assert.equal(n,1);assert.equal(reserved,1);
 now+=1;
 const old=await arxivSnapshot(query,opts);
 assert.equal(old.access.access,'stale_cache');
 assert.equal(researchStatus(old,query).retryAt,iso(now+hour));
 now+=15000;
 const found=await discoverResearch(plan,{clock:()=>now,fetchResearch:s=>arxivSnapshot(s,opts)});
 assert.equal(found.report.status,'partial');
 assert.match(found.report.issues[0],/历史快照/);assert.equal(found.sources[0].error,'source_cooldown');
 assert.equal(n,2);assert.equal(reserved,2);
 await assert.rejects(arxivSnapshot({...query,query:'different'},opts),{code:'source_cooldown'});
 now+=7*day;
 await assert.rejects(arxivSnapshot(query,opts),{code:'source_rate_limited'});
});
test('private/no-cache response is not kept, invalid XML never cached',async t=>{
 const {folder}=temp(t);let now=at,n=0;
 const opts={folder,clock:()=>now,transport:async(url,signal,meta)=>{meta.cacheable=false;return ++n===2?'broken':atom;}};
 await arxivSnapshot(query,opts);now+=4000;
 await assert.rejects(arxivSnapshot(query,opts),{code:'source_invalid_response'});
 now+=4000;
 assert.equal((await arxivSnapshot(query,opts)).access.access,'live');assert.equal(n,3);
});
test('GitHub search excludes catalogues, ambiguous, private, archived and fake repository URLs',()=>{
 const p=paper();
 assert.equal(selectRepo(p,payload(entry('owner/awesome-robot'),entry(repo))),repo);
 assert.equal(selectRepo(p,payload(entry('A/RobotMap'),entry('B/RobotMap'))),null);
 for(const diff of [{private:true},{fork:true},{archived:true},{html_url:'https://example.com/fake'}])
   assert.equal(selectRepo(p,payload({...entry(repo),...diff})),null);
 assert.throws(()=>codeURL('lookup','2601.12345?q=private'));
 assert.throws(()=>codeURL('readme','owner/repo/../../x'));
 assert.equal(codeURL('readme',repo),'https://api.github.com/repos/example/robotmap/readme');
 assert.throws(()=>readmeReceipt(repo,JSON.stringify({...read,content:read.content+'abc'}),iso(at)));
 assert.throws(()=>readmeReceipt('Another/Project',JSON.stringify(read),iso(at)));
 assert.throws(()=>readmeReceipt(repo,JSON.stringify({...read,sha:'0'.repeat(40)}),iso(at)));
});
test('enrichment requires explicit public budget, literal evidence and renders only escaped content',async()=>{
 const raw={...plan,codeChecks:1};
 for(const diff of [{codeChecks:6},{codeChecks:1.5},{monthlyRequests:2},{kinds:['articles']},{academic:[{source:'github',query:'test'}]}])
   assert.throws(()=>digestProfile({...raw,...diff}));
 const input={items:[paper()],sources:[],issues:[]};
 await reviewPapers(digestProfile(raw),input,{clock:()=>at,fetchCode:async mode=>mode==='lookup'?payload(entry(repo)):JSON.stringify(read)});
 const a=input.items[0].assessment;
 assert.equal(a.bound,true);assert.equal(a.readmeSha,read.sha);
 assert.equal(input.sources[0].received,1);
 assert.ok(a.innovation.quote&&a.innovation.comparisonQuote);
 assert.ok(a.reproduction.signals.length);
 a.linkReason='<script>unsafe</script>';a.repoUrl='javascript:alert(1)';
 const {report}=selectDigest(digestProfile(raw),input.items,{now:at});
 const html=digestHTML(report);
 assert.match(html,/创新线索/);assert.match(html,/复现准备/);assert.doesNotMatch(html,/<script>|javascript:/);
});
test('scheduled one-shot claims only the approved revision once, records the actual network calls and is read back exactly',async t=>{
 const {open}=temp(t);let time=at-5000;
 const store=open({clock:()=>time,fetchResearch:async()=>[paper()],fetchCode:async(mode,value,{beforeGet})=>{
   beforeGet();return mode==='lookup'?payload(entry(repo)):JSON.stringify(read);
 }});
 const p=store.propose({...plan,codeChecks:1});
 const {id,rev}=store.change(p.id,'activate',p.approval);
 await assert.rejects(store.run(id),/wrong_runner/);
 assert.deepEqual(await store.tick({id,expectedRev:rev}),[]);
 time=at;
 assert.equal((await store.tick({id,expectedRev:rev+1}))[0].reason,'plan_changed');
 assert.equal(store.history(id).requests.length,0);
 const [r]=await store.tick({id,expectedRev:rev});
 assert.equal(r.state,'ok');assert.equal(store.show(id).state,'completed');
 assert.equal(r.report.picks[0].assessment.bound,true);assert.equal(store.history(id).requests.length,3);
 assert.deepEqual(store.inbox(r.run).report,r.report);
 assert.deepEqual(await store.tick({id}),[]);
});
test('a control change or deadline during retrieval prevents follow-up I/O and publication',async t=>{
 const {open}=temp(t);let time=at;
 let charge=0;
 const store=open({clock:()=>time,fetchResearch:async()=>{time+=1800001;return [paper()];},
   fetchCode:async(mode,value,{beforeGet})=>{beforeGet();charge++;return payload(entry(repo));}});
 const p=store.propose({...plan,codeChecks:1});
 store.change(p.id,'activate',p.approval);
 const [r]=await store.tick({id:p.id});
 assert.equal(charge,0);assert.equal(r.state,'interrupted');
 assert.equal(store.history(p.id).requests.length,1);
 assert.throws(()=>store.inbox(r.run),/no_report/);
});
test('a later secondary index cannot downgrade a versioned record, nor masquerade as an update',async t=>{
 const {open}=temp(t);let time=at;
 const profile={title:'Weekly',keywords:['robot'],academic:[query,{source:'openalex',query:'robot'}],frequency:'daily'};
 const db=open({clock:()=>time,fetchResearch:async s=>s.source==='arxiv'?time===at?[paper()]:[]:
   [{...paper(time,null),source:'OpenAlex',academic:{...paper(time,null).academic,provider:'openalex'}}]});
 const p=db.propose(profile);
 db.change(p.id,'activate',p.approval);
 const r=await db.run(p.id);
 assert.equal(r.report.picks[0].source,'arXiv');
 time+=day;
 assert.deepEqual((await db.run(p.id)).report.picks,[]);
});
