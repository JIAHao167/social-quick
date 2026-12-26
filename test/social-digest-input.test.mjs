import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {importDigestItems} from '../skills/information-discovery/src/social-digest-input.mjs';
import {hash, rankOpportunities} from '../skills/information-discovery/src/social-opportunities.mjs';

function sandbox(t) {
  const root = mkdtempSync(join(tmpdir(), 'digest-input-'));
  t.after(() => rmSync(root, {recursive:true, force:true}));
  return root;
}
function save(root, dir, name, data) {
  const folder = join(root, dir);
  mkdirSync(folder, {recursive:true});
  const file = join(folder, name+'.json');
  writeFileSync(file, JSON.stringify(data));
  return file;
}
const at = '2026-12-26T03:00:00.000Z', url = 'https://zhuanlan.zhihu.com/p/12345';
function quick(link=url) {
  const pick = {title:'科研岗位申请', url:link};
  const row = {url:link, observedAt:at, bodyChars:250, figures:0, tags:[]};
  const evidence = ['guide', 2, '列出了申请步骤。', 0, '先联系课题组', null];
  return {session:{mode:'quick_browser',began:at,finished:at,picks:[pick],reads:[row],
    decisions:[[link,at,evidence]]}, recommendations:[{...pick,index:0,keyword:'private-query'}]};
}

test('integrated and standalone search outputs project cited picks and distinguish unreviewed records', t => {
  const root = sandbox(t);
  const file = save(root,'search-abcd12','run',quick());
  const raw = quick('https://www.xiaohongshu.com/explore/'+'c'.repeat(24));
  raw.session.decisions = null;
  save(root,'social-session-abcd13','run',raw);
  save(root,'fit-abcd12','run',quick());
  save(root,'search-abcd19/fit-abcd18','run',quick());
  const {items,issues} = importDigestItems(root,['articles']);
  assert.deepEqual(issues, []);
  assert.equal(items.length, 2);
  assert.equal(items[0].quote, '先联系课题组');
  assert.equal(items[0].capturedAt, at);
  assert.equal(items[0].publishedAt, null);
  assert.equal(items[1].quote, null);
  assert.ok(items[1].quality < items[0].quality);
  assert.equal(JSON.stringify(items).includes('private-query'),false);
  assert.equal(readFileSync(file,'utf8'), JSON.stringify(quick()));
  assert.deepEqual(importDigestItems(root, ['authors']), {items:[],issues:[]});
});

test('fresh import is restricted to the requested reviewed session, plan and time window', t => {
  const root = sandbox(t), plan = [{platform:'zhihu',keyword:'研究岗位'}];
  const opts = {sessionName:'search-Ab1234',plan,started:at,finished:at};
  save(root,opts.sessionName,'run',{...quick(),plan});
  const other = 'social-session-1ab234';
  save(root,other,'run',{...quick(url+'6'),plan});
  const load = overrides => importDigestItems(root,['articles','authors'],{...opts,...overrides});
  const {items,issues} = load();
  assert.deepEqual(issues,[]);
  assert.deepEqual(items.map(i => i.url),[url]);
  assert.equal(items[0].freshBrowser,true);
  assert.match(items[0].coverage,/^本轮/);
  assert.deepEqual(load({sessionName:other}).items.map(i => i.url),[url+'6']);
  assert.ok(importDigestItems(root).items.every(i => !i.freshBrowser && i.coverage.startsWith('历史')));
  const invalid = {items:[],issues:['invalid_articles']};
  for (const bad of [{sessionName:'search-aaaaaa'},{sessionName:'../search-Ab1234'},{sessionName:''},
    {plan:[]},{plan:[{platform:'zhihu',keyword:'other'}]}, {started:'2026-12-26T03:00:00.001Z'},
    {finished:'2026-12-26T02:59:59.999Z'},{finished:'invalid'}]) assert.deepEqual(load(bad),invalid);
  assert.deepEqual(importDigestItems(root,['articles'],{}),invalid);
  assert.deepEqual(importDigestItems(root,['authors'],opts),invalid);
  assert.deepEqual(importDigestItems(join(root,'missing'),['articles'],opts),invalid);
});

test('unreviewed, skipped-only or empty fresh sessions never fall back to historical results', t => {
  const root = sandbox(t), plan = [{platform:'zhihu',keyword:'研究岗位'}];
  const opts = {sessionName:'social-session-abc123',plan,started:at,finished:at};
  save(root,'search-123abc','run',{...quick(),plan});
  for (const mutate of [
    r => {r.session.decisions = null;}, r => {r.session.decisions = {};},
    r => {r.session.decisions[0][1] = 'wrong';}, r => {r.session.decisions[0] = null;},
    r => {r.session.reads[0].skip = true; r.session.decisions = [null]; r.recommendations = [];},
    r => {r.session.reads = []; r.session.picks = []; r.session.decisions = []; r.recommendations = [];},
    r => {for (const field of ['reads','picks','decisions']) r.session[field] = Array(17).fill(r.session[field][0]);},
    r => {r.recommendations = [];}, r => {r.session.reads[0].bodyChars = 0;}
  ]) {
    const run = {...quick(),plan};
    mutate(run);
    save(root,opts.sessionName,'run',run);
    assert.deepEqual(importDigestItems(root,['articles'],opts),{items:[],issues:['invalid_articles']});
  }
});

test('rejects stale evidence, sensitive text, unsafe URLs, oversized and malformed files without path leakage', t => {
  const root = sandbox(t);
  const stale = quick(), unsafe = quick();
  stale.session.decisions[0][1] = 'wrong';
  unsafe.session.decisions[0][2][4] = 'token=private-test';
  save(root,'search-abcd11','run',stale);
  save(root,'search-abcd12','run',unsafe);
  save(root,'search-abcd13','run',quick(url+'?cookie=private-test'));
  save(root,'search-abcd14','run',quick('https://localhost/private-test'));
  save(root,'search-abcd15','run','a'.repeat(2*1024*1024));
  writeFileSync(save(root,'search-abcd16','run',{}),'{private-test');
  const {items,issues} = importDigestItems(root);
  assert.equal(items.length,0);
  assert.ok(issues.includes('input_limit') && issues.includes('invalid_articles') && issues.includes('unsafe_input'));
  assert.doesNotMatch(JSON.stringify(issues),/private-test|digest-input-/);
  assert.throws(() => importDigestItems(root,['__proto__']));
});

test('directory links cannot turn a private folder into a search result', t => {
  const root = sandbox(t);
  save(root,'private','run',quick());
  try { symlinkSync(join(root,'private'), join(root,'search-abcdef'), 'junction'); }
  catch (e) { if (e.code === 'EPERM') return t.skip('directory links unavailable'); throw e; }
  assert.deepEqual(importDigestItems(root), {items:[], issues:['unsafe_input']});
  assert.equal(importDigestItems(join(root,'search-abcdef')).items.length,0);
});

test('author watch binds the public work and rating to a committed visit, preserving unknown publication year', t => {
  const root = sandbox(t);
  const source = hash('seed'), parent = 'social-watch-'+source.slice(0,16), visit = 'visit-abcdef';
  const dir = join(parent, visit), author = 'https://www.zhihu.com/people/test';
  const plan = {baseline:hash('baseline'),baselineAt:'2026-12-01T00:00:00.000Z',days:90,authors:[{url:author}]};
  const work = {url,owner:author,title:'岗位经验',date:'12-20',at,chars:240,quote:'面试分两轮',page:null};
  const data = {baseline:plan.baseline,observedAt:at,profiles:[{url:author,listed:[url],status:'ok',works:[work]}]};
  const rating = {url,kind:'guide',quality:3,relevance:3,practical:3,reason:'包含面试过程'};
  const review = {authors:[{url:author,reviews:[rating]}]};
  const state = {source, observedAt:at, authors:[{url:author,name:'示例作者',delivered:[url]}]};
  const stamp = {parent:plan.baseline,visit,state,digest:hash(state),input:hash({plan,data,review})};
  const report = {version:'social-watch-v1',mode:'host_judgment',observedAt:at,recommendations:[{author,url}]};
  for (const [key,value] of Object.entries({report,plan,visit:data,reviews:review})) save(root,dir,key,value);
  save(root,parent,'next-'+plan.baseline,stamp);
  const {items,issues} = importDigestItems(root);
  assert.deepEqual(issues,[]);
  assert.equal(items[0].author,'示例作者');
  assert.equal(items[0].publishedAt,null);
  assert.equal(items[0].quote,work.quote);
  work.quote='替换引文';
  save(root,dir,'visit',data);
  assert.deepEqual(importDigestItems(root), {items:[],issues:['invalid_authors']});
});

test('verifies official opportunity recommendations, refuses tampering and retires removed calls', t => {
  const root = sandbox(t), dir = 'opportunities-abcdef';
  const source = {url:'https://dept.example.edu/phd',authority:'official',at,label:'院系',locations:[1,2,3,4],
    fragments:[['deadline','January 2, 2027'],['funding','full tuition and stipend'],['requirements','MS'],['apply','online']]};
  const record = {id:'sample',kind:'funded_phd',institution:'示例大学',title:'研究岗位',country:'US',status:'call',
    sources:[source],deadline:'2027-01-02',deadlineType:'final',deadlineNote:'未标时区',funding:'学费与津贴',
    fundingConfirmed:true,requirements:'硕士',apply:'网申',reason:'提供资助',caution:'金额待核'};
  const scan = {topic:'博士',asOf:'2026-12-26',items:[record]};
  const report = rankOpportunities(scan);
  function publish(name,r) {
    save(root,join(dir,name),'report',r);
    save(root,dir,'next-'+(r.previous || 'first'),{name,digest:hash(r)});
  }
  publish('scan-abcd12',report);
  const {items,issues} = importDigestItems(root);
  assert.deepEqual(issues,[]);
  assert.equal(items[0].quote,'January 2, 2027');
  assert.equal(items[0].deadline,record.deadline);
  assert.equal(items[0].url,source.url);
  save(root,join(dir,'scan-abcd12'),'report',{...report, recommendations:[]});
  assert.deepEqual(importDigestItems(root),{items:[],issues:['invalid_opportunities']});
  publish('scan-abcd12',report);
  publish('scan-abcd13',rankOpportunities({...scan,parent:hash(report),items:[]},report));
  assert.deepEqual(importDigestItems(root),{items:[],issues:[]});
});
