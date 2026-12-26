import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {reviewPapers} from '../skills/information-discovery/src/discovery-code.mjs';
import {digestProfile} from '../skills/information-discovery/src/social-digest.mjs';
import {discoverResearch,openDigest} from '../skills/information-discovery/src/social-digest-store.mjs';

const now=Date.parse('2026-01-21T01:00:00Z'),day=86400000;
const iso=t=>new Date(t).toISOString();
const profile={title:'Robot papers',academic:[{source:'arxiv',query:'robot'}],keywords:['robot','motion'],
  prefer:['tactile'],limit:5,codeChecks:5};
const none=JSON.stringify({items:[],total_count:0,incomplete_results:false});
const paper=(id,extra={})=>({
  url:'https://arxiv.org/abs/'+id,academic:{id,type:'paper',version:1},kind:'feed',source:'arXiv',
  title:'Robot motion '+id,body:'A tactile sensor',quality:0.8,author:null,coverage:'sample',
  capturedAt:iso(now),publishedAt:iso(now-day),...extra
});
function readme(id){
  const bytes=Buffer.from('Official implementation of https://arxiv.org/abs/'+id+
    '\npip install -r requirements.txt\nDownload the dataset\npython train.py\npython evaluate.py');
  return JSON.stringify({type:'file',name:'README.md',encoding:'base64',size:bytes.length,
    content:bytes.toString('base64'),sha:createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),
    html_url:'https://github.com/lab/robot/blob/main/README.md'});
}

test('discovery spends its five checks on the returned papers, regardless of distracting repo hints',async()=>{
  const top=['2601.10001','2601.10002','2601.10003','2601.10004','2601.10005'];
  const distractors=['2601.10006','2601.10007','2601.10008'].map(id=>paper(id,{
    title:'Robot simulation',body:'Open-source code at https://github.com/lab/robot'
  }));
  const calls=[];
  const {report}=await discoverResearch(profile,{clock:()=>now,fetchResearch:async()=>[...distractors,...top.map(id=>paper(id))],
    fetchCode:async(mode,value)=>{calls.push([mode,value]);return none;}});
  assert.deepEqual(report.picks.map(p=>p.academic.id),top);
  assert.deepEqual(calls,top.map(id=>['lookup',id]));
  assert.equal(report.counts.remaining,3);
  assert.ok(report.picks.every(p=>p.assessment.checkStatus==='no_unique_repo'));
});

test('format quotas and duplicate winner use the same ranking as publication',async()=>{
  const plan={...profile,academic:[...profile.academic,{source:'github',query:'robot'}],limit:2};
  const id='2601.10001',calls=[];
  const {report}=await discoverResearch(plan,{clock:()=>now,fetchResearch:async spec=>spec.source==='arxiv'?
    [paper(id,{quality:0.1}),paper(id),paper('2601.10002')]:
    [paper('unused',{academic:{type:'repository'},title:'Robot toolkit',url:'https://github.com/lab/robot',source:'GitHub'})],
    fetchCode:async(mode,value)=>{calls.push(value);return none;}});
  assert.deepEqual(calls,[id]);
  assert.equal(report.picks[0].assessment.checkStatus,'no_unique_repo');
  assert.equal(report.picks[1].academic.type,'repository');
  assert.equal(report.counts.duplicates,1);
  assert.equal(report.counts.remaining,1);
});

test('a smaller verification budget checks only the leading eligible paper',async()=>{
  const id='2601.10003',calls=[];
  const rows=[paper('2601.10001',{title:'Robot motion excluded'}),
    paper('2601.10002',{publishedAt:iso(now-10*day)}),paper(id),
    paper('2601.10004',{body:'Open-source code at https://github.com/lab/robot'})];
  const {report}=await discoverResearch({...profile,limit:2,codeChecks:1,exclude:['excluded'],maxAgeDays:3},
    {clock:()=>now,fetchResearch:async()=>rows,fetchCode:async(mode,value)=>{calls.push(value);return none;}});
  assert.deepEqual(calls,[id]);
  assert.deepEqual(report.picks.map(p=>p.assessment.checkStatus),['no_unique_repo','outside_budget']);
  assert.equal(report.counts.excluded,2);
});

test('a README bonus can reorder picks without diversity bringing an unchecked paper into the shortlist',async()=>{
  const target='2601.10003',calls=[];
  // Before review, A and B lead, C beats D after the author/source penalties.
  // With C first, D would beat A in a fresh global ranking.
  const rows=[
    paper('2601.10001',{source:'one',author:'X',quality:1}),
    paper('2601.10002',{source:'two',author:'Y',quality:0.67}),
    paper(target,{source:'three',author:'X',quality:0.96,body:'Tactile code at https://github.com/lab/robot'}),
    paper('2601.10004',{source:'one',author:'Z',quality:0.6})];
  const {report}=await discoverResearch({...profile,limit:3,codeChecks:3},{clock:()=>now,fetchResearch:async()=>rows,
    fetchCode:async(mode,value)=>{calls.push(value);return mode==='readme'?readme(target):none;}});
  assert.deepEqual(calls,['2601.10001','2601.10002','lab/robot']);
  assert.equal(report.picks[0].assessment.bound,true);
  assert.deepEqual(report.picks.map(p=>p.academic.id),[target,'2601.10002','2601.10001']);
  assert.equal(report.counts.remaining,1);
});

test('subscription checks a queued pick before a new lower rank, ignores delivered rows, and retains backlog',async t=>{
  const folder=mkdtempSync(join(tmpdir(),'discovery-queue-'));
  let at=now;
  const calls=[];
  const first=paper('2601.10001'),second=paper('2601.10002'),third=paper('2601.10003',{quality:0.1});
  const db=openDigest({directory:folder,sourceRoot:folder,clock:()=>at,
    fetchResearch:async()=>at===now?[first,second]:at===now+day?[first,third]:[],
    fetchCode:async(mode,value,{beforeGet})=>{beforeGet();calls.push(value);return none;}});
  t.after(()=>{db.close();rmSync(folder,{recursive:true,force:true});});
  const pending=db.propose({...profile,limit:1,codeChecks:1});
  const {id}=db.change(pending.id,'activate',pending.approval);
  for(const paper of [first,second,third]){
    const {run,report}=await db.run(id);
    assert.equal(report.picks[0].url,paper.url);
    assert.equal(report.picks[0].assessment.checkStatus,'no_unique_repo');
    assert.deepEqual(db.inbox(run).report,report);
    at+=day;
  }
  assert.deepEqual(calls,['2601.10001','2601.10002','2601.10003']);
  assert.equal(db.history(id).requests.length,6);
  assert.equal(first.assessment,undefined);
});

test('old queue receipt survives refresh with its real date but does not transfer to changed text',async()=>{
  const id='2601.10001',body='Code at https://github.com/lab/robot';
  const plan=digestProfile({...profile,limit:1,codeChecks:1});
  const fresh=()=>({items:[paper(id,{body})],issues:[],sources:[]});
  const initial=fresh();
  await reviewPapers(plan,initial,{clock:()=>now,fetchCode:async()=>readme(id)});
  assert.equal(initial.items[0].assessment.bound,true);
  const backlog=initial.items;
  let requests=0;
  for(const change of [false,true]){
    const next=fresh();
    next.items[0].capturedAt=iso(now+day);
    if(change)next.items[0].body+=' Updated.';
    await reviewPapers(plan,next,{clock:()=>now+day,backlog,fetchCode:async()=>{requests++;return readme(id);}});
    assert.equal(requests,Number(change));
    assert.equal(next.items[0].assessment.readmeCapturedAt,iso(change?now+day:now));
    assert.equal(next.sources[0].reused,Number(!change));
  }
});

test('search cooldown leaves a direct repo eligible and blocked requests do not inflate lookup counts',async()=>{
  const target='2601.10003',calls=[];
  const {report}=await discoverResearch(profile,{clock:()=>now,fetchResearch:async()=>[
    paper('2601.10001'),paper('2601.10002'),paper(target,{body:'Tactile code at https://github.com/lab/robot'})],
    fetchCode:async(mode,value,{beforeGet})=>{
      calls.push(mode);
      if(mode==='lookup')throw Object.assign(Error(),{code:'source_cooldown',retryAt:now+60000});
      beforeGet();return readme(target);
    }});
  assert.deepEqual(calls,['lookup','readme']);
  assert.equal(report.status,'partial');
  assert.equal(report.sources.at(-1).lookups,0);
  assert.equal(report.sources.at(-1).readmes,1);
  assert.equal(report.picks[0].assessment.bound,true);
  assert.ok(report.picks.slice(1).every(p=>p.assessment.checkStatus==='cooldown'));
});
