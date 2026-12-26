import test from 'node:test';
import assert from 'node:assert/strict';
import { digestProfile, digestURL, localDay, nextDigest, selectDigest } from '../skills/information-discovery/src/social-digest.mjs';

// All timestamps and candidates are synthetic. Checking a reviewed feed identifier
// below exercises profile validation only, without opening the feed.
const feed = 'https://rss.arxiv.org/atom/cs';
const now = Date.parse('2026-11-28T16:00:00Z'); // Sunday, 00:00 in Shanghai
const base = {title:'  观测简报  ', keywords:[' ＡＩ ', 'ai']};
const profile = (extra = {}) => digestProfile({...base, ...extra});
const item = (id, extra = {}) => ({
  kind:'articles', title:'AI 野外观测', body:'实测记录', source:'观测站', author:null,
  url:'https://example.org/notes/' + id, coverage:'历史正文摘录', quality:0.5,
  capturedAt:'2026-11-28T15:59:00Z', publishedAt:null, deadline:null, quote:null, ...extra
});
const select = (rows, config = {}, options = {}) => selectDigest(profile(config), rows, {now, ...options});
const urls = result => result.report.picks.map(p => p.url);

test('profile folds keywords, defaults to a local weekly digest and bounds reviewed feed requests', () => {
  assert.deepEqual(profile(), {
    title:'观测简报', keywords:['ai'], requireAll:[], exclude:[], prefer:[], kinds:['articles'], feeds:[],
    frequency:'weekly', weekday:1, at:'09:00', timezone:'Asia/Shanghai', limit:5, maxAgeDays:null, monthlyRequests:0
  });
  const remote = profile({kinds:[], feeds:[feed,feed], prefer:['  Field   Study ', 'FIELD STUDY']});
  assert.deepEqual(remote.feeds, [feed]);
  assert.deepEqual(remote.kinds, []);
  assert.deepEqual(remote.prefer, ['field study']);
  assert.equal(remote.monthlyRequests, 32);
  assert.equal(profile({feeds:[feed], monthlyRequests:1}).monthlyRequests, 1);
});

test('profile rejects conflicting filters, unsafe sources, unknown fields and invalid limits', () => {
  for (const [expected, changes] of [
    ['invalid_fields', [{autoFollow:true}, {cookie:'not-used'}]],
    ['invalid_text', [{title:' '}, {keywords:['a\nb']}, {prefer:['token=sample']}, {exclude:['https://example.org']}]],
    ['invalid_list', [{keywords:'AI'}, {prefer:Array(17).fill('word')}]],
    ['check_keywords', [{keywords:[]}, {exclude:['AI']}, {requireAll:['Study'], exclude:['study']}]],
    ['invalid_kind', [{kinds:['fit']}]],
    ['check_sources', [{kinds:[]}, {feeds:[feed,feed,feed,feed]}]],
    ['unapproved_feed', [{feeds:['https://example.org/news']}, {feeds:[feed+'?q=1']}]],
    ['invalid_schedule', [{at:'24:00'}, {at:'00:60'}, {at:'9:00'}, {frequency:'hourly'}, {timezone:'UTC'}]],
    ['number_out_of_range', [{weekday:0}, {weekday:8}, {limit:0}, {limit:11}, {limit:'2'}, {maxAgeDays:366},
      {maxAgeDays:0}, {monthlyRequests:1}, {feeds:[feed],monthlyRequests:0}, {feeds:[feed],monthlyRequests:101}]]
  ]) {
    for (const change of changes) assert.throws(() => profile(change), {digestError:expected}, JSON.stringify(change));
  }
});

test('Shanghai day and next run use strict future scheduling across Sunday, midnight and year end', () => {
  assert.equal(localDay(now-1), '2026-11-28');
  assert.equal(localDay(now), '2026-11-29');
  assert.equal(nextDigest(profile(), now), '2026-11-30T01:00:00.000Z');
  const sunday = profile({weekday:7, at:'00:00'});
  assert.equal(nextDigest(sunday, now-1), '2026-11-28T16:00:00.000Z');
  assert.equal(nextDigest(sunday, now), '2026-12-05T16:00:00.000Z');
  assert.equal(nextDigest(profile({frequency:'daily',at:'23:59'}), Date.parse('2026-12-31T15:59:00Z')),
    '2027-01-01T15:59:00.000Z');
});

test('canonical article URLs retain identity parameters and collapse trackers, social aliases and paper versions', () => {
  const canonical = 'https://example.org/notes/1/?b=3&a=2';
  assert.equal(digestURL('https://EXAMPLE.org/notes/1/?b=3&UTM_Source=mail&a=2&fbclid=test&spm=xx#reply'), canonical);
  assert.equal(digestURL(canonical), canonical);
  assert.equal(digestURL('https://xiaohongshu.com/discovery/item/abc/?xsec_token=demo&share_id=1'),
    'https://www.xiaohongshu.com/explore/abc');
  assert.equal(digestURL('https://www.arxiv.org/pdf/2411.01010v3.pdf/'), digestURL('https://arxiv.org/abs/2411.01010v1'));
  for (const bad of ['file:///tmp/notes', 'http://example.org/a', 'https://localhost/path',
    'https://127.0.0.1/', 'https://user:pass@example.org/', 'https://example.org/?API%5FKey=sample',
    'https://example.org/?access_token=sample', 'https://example.org/' + 'x'.repeat(2048)]) {
    assert.throws(() => digestURL(bad));
  }
});

test('matching uses exact Latin tokens and folded text across title, body, author and quote', () => {
  const primary = item(1, {title:'ＡＩ 方案', author:'观测组', quote:'标定流程', body:'Field   Study'});
  const secondary = item(2, {title:'US 观测组', body:'标定流程'});
  const {report} = select([
    secondary, item(3, {title:'Paid campus 观测组', body:'标定流程'}), primary,
    item(4, {title:'US 观测组'}), item(5, {title:'AI 观测组', body:'标定流程 广告'}),
    item(6, {title:'AI', body:'标定流程'})
  ], {keywords:['AI','US'], requireAll:['标定','观测组'], exclude:['广告'], prefer:['field study']});
  assert.deepEqual(report.picks.map(x=>x.url), [primary.url,secondary.url]);
  assert.match(report.picks[0].reason, /标题.*ai.*field study.*摘录/);
  assert.equal(report.picks[0].summary, 'Field Study');
  assert.deepEqual(report.counts, {scanned:6,matched:2,excluded:4,duplicates:0,remaining:0});
});

test('archive capture time cannot replace publication time or refresh an old item', () => {
  const unknown = item(1), old = item(2,{publishedAt:'2025-11-29'}),
    threshold = item(3,{publishedAt:'2026-11-28'}),
    newer = item(4,{publishedAt:'2026-11-28T22:00:00+08:00'}),
    future = item(5,{publishedAt:'2026-11-28T16:00:01Z'}),
    malformed = item(6,{publishedAt:'2026-02-30'});
  const all = [old, unknown, threshold, newer, future, malformed];
  const initial = select(all);
  assert.equal(initial.report.picks.length, 5);
  for (const row of [unknown, malformed]) {
    const pick = initial.report.picks.find(p=>p.url===row.url);
    assert.equal(pick.publishedAt, null);
    assert.equal(pick.capturedAt, row.capturedAt);
    assert.equal(pick.change, 'first');
  }
  assert.deepEqual(urls(select(all,{maxAgeDays:1})), [newer.url,threshold.url]);
});

test('opportunities honor Shanghai calendar deadlines and surface urgency for rechecking', () => {
  const opening = (id, deadline) => item(id,{kind:'opportunities',deadline});
  const due = opening(1,'2026-11-29'), later = opening(2,'2026-12-31');
  const {report} = select([later,opening(3,'2026-11-28'),opening(4,'2026-11-31'),due],{kinds:['opportunities']});
  assert.deepEqual(report.picks.map(p=>p.url), [due.url,later.url]);
  assert.match(report.picks[0].reason, /截止日临近.*核实/);
  assert.doesNotMatch(report.picks[1].reason, /截止日临近/);
});

test('future observations cannot displace valid snapshots, and zone-less instants stay unknown', () => {
  const valid = item(1), future = item(1,{capturedAt:'2099-01-01T00:00:00Z',body:'future'});
  const floating = item(2,{capturedAt:'2026-11-28T01:02:03',publishedAt:'2026-11-28T03:04:05'});
  const {report} = select([future,valid,floating]);
  assert.equal(report.counts.excluded, 1);
  assert.equal(report.picks[0].summary, valid.body);
  assert.equal(report.picks[1].capturedAt, null);
  assert.equal(report.picks[1].publishedAt, null);
  assert.deepEqual(urls(select([floating], {maxAgeDays:7})), []);
});

test('canonical URL groups retain the newest observation and best evidence at equal times', () => {
  const best = item(1,{quality:0.7,body:'new'});
  const rows = [
    item(1,{quality:1,capturedAt:'2026-11-28T12:00Z',body:'old'}),
    item('1?utm_source=demo',{quality:0.1,body:'thin'}), best,
    item('2?fbclid=test'), item(3,{url:'javascript:alert(1)'}), item(4,{title:'   '})
  ];
  const options = {hidden:new Set([item(2).url])};
  for (const ordered of [rows, rows.toReversed()]) {
    const result = select(ordered, {}, options);
    assert.deepEqual(urls(result), [best.url]);
    assert.equal(result.report.picks[0].summary, best.body);
    assert.deepEqual(result.report.counts,{scanned:6,matched:1,excluded:3,duplicates:2,remaining:0});
  }
  // The older match must not resurface after a newer snapshot goes off topic.
  assert.deepEqual(urls(select([rows[0], item(1,{title:'Other topic'})])), []);
});

test('source and author diversity break close scores without outranking much stronger matches', () => {
  const best = item(1,{quality:1, author:'Team A'});
  const repeat = item(2,{quality:0.98,author:'ＴＥＡＭ   Ａ'});
  const otherAuthor = item(3,{quality:0.9,author:'Team B'});
  const otherSource = item(4,{quality:0.95,author:'Team A',source:'另一站'});
  const fresh = item(5,{quality:0.8,author:'Team C',source:'第三站'});
  const weak = item(6,{quality:1,title:'笔记',body:'AI',source:'第四站'});
  const rows = [repeat,otherSource,otherAuthor,best,weak,fresh];
  const expected = [best,fresh,otherAuthor,otherSource,repeat,weak].map(row=>row.url);
  for (const order of [rows, rows.toReversed()]) {
    assert.deepEqual(urls(select(order,{limit:6})), expected);
  }
  const constrained = select(rows, {limit:2});
  assert.deepEqual(urls(constrained), expected.slice(0,2));
  assert.equal(constrained.report.counts.remaining, 4);
});

test('preferred terms, evidence and publication recency can change the outcome independently', () => {
  const baseline = item(1);
  for (const row of [item(2,{body:'实操细节'}),item(3,{quote:'操作顺序'}),item(4,{publishedAt:'2026-11-28'})]) {
    assert.deepEqual(urls(select([baseline,row], {prefer:['实操'],limit:1})), [row.url]);
  }
  assert.deepEqual(urls(select([item(2),baseline],{limit:1})), [baseline.url]);
});

test('seen suppresses old snapshots and repeated versions, allowing only later material changes', () => {
  const original = item(1,{body:'Field study',capturedAt:'2026-11-27T12:00:00Z'});
  const [entry] = select([original]).chosen;
  const history = {versions:new Set([entry.fingerprint]),last:entry.observed};
  const seen = new Map([[original.url,history]]);
  for (const row of [
    item('1?utm_source=site',{body:'FIELD    STUDY', quality:1}),
    item(1,{body:'Edited',capturedAt:original.capturedAt}),
    item(1,{body:'Edited',capturedAt:'2026-11-26T12:00:00Z'}),
    item(1,{body:'Edited',capturedAt:null})
  ]) {
    const result = select([row], {}, {seen});
    assert.deepEqual(urls(result), []);
    assert.equal(result.report.counts.duplicates, 1);
  }
  const edit = item(1,{body:'Edited'});
  const [updated] = select([edit], {}, {seen}).chosen;
  assert.equal(updated.pick.change, 'updated');
  assert.notEqual(updated.fingerprint, entry.fingerprint);
  assert.equal(history.versions.size,1);
  assert.equal(select([edit]).report.picks[0].change, 'first');
  history.versions.add(updated.fingerprint);
  history.last = updated.observed;
  const reverted = {...original,capturedAt:new Date(now).toISOString()};
  assert.deepEqual(urls(select([reverted], {}, {seen})), []);
});

test('only unselected feed entries enter the backlog, preserving capture time and evidence scope', () => {
  const cfg = {feeds:[feed], limit:1};
  const entry = item(1,{kind:'feed',quality:1,coverage:'feed_summary_only',body:'a'.repeat(239)+'🌱全文'});
  const pending = item(2,{kind:'feed',quality:0.6,coverage:'title_only',body:''});
  const result = select([entry, pending, item(3), item(4,{kind:'feed',title:'Other'})],cfg);
  assert.deepEqual(result.backlog,[pending]);
  assert.equal(result.report.counts.remaining,2);
  const [pick] = result.report.picks;
  assert.equal(pick.coverage,'订阅源摘要');
  assert.ok(pick.summary.isWellFormed() && pick.summary.endsWith('…'));
  const [later] = select(result.backlog,cfg,{now:now+86400000}).report.picks;
  assert.equal(later.coverage,'仅标题');
  assert.equal(later.capturedAt,pending.capturedAt);
  assert.equal(later.publishedAt,null);
});

test('empty success, partial coverage and failure are distinct even with zero picks', () => {
  const issues = ['input_limit','input_limit'];
  const nextAt = nextDigest(profile(),now);
  assert.equal(select([]).report.status,'ok');
  const {report} = select([], {}, {mode:'scheduled',issues,nextAt});
  assert.equal(report.status,'partial');
  assert.deepEqual(report.issues,['input_limit']);
  assert.equal(report.nextAt,nextAt);
  assert.equal(report.mode,'scheduled');
  assert.equal(report.asOf,new Date(now).toISOString());
  assert.equal(select([], {}, {success:false,issues}).report.status,'failed');
});

test('a paper retains its version URL and a changed explicit version has distinct evidence',()=>{
  const paper=v=>item(1,{url:'https://arxiv.org/abs/2401.10001v'+v});
  const [v1]=select([paper(1)]).chosen,[v2]=select([paper(2)]).chosen;
  assert.equal(v1.key,v2.key);
  assert.equal(v1.pick.url,paper(1).url);
  assert.notEqual(v1.fingerprint,v2.fingerprint);
  assert.notEqual(digestURL('https://example.org/#/1'),digestURL('https://example.org/#/2'));
  assert.notEqual(digestURL('https://example.org/x'),digestURL('https://example.org/x/'));
});
test('strict publication windows explain omissions without implying source failure',()=>{
  const r=select([item(1)],{maxAgeDays:7}).report;
  assert.equal(r.status,'ok');
  assert.equal(r.picks.length,0);
  assert.match(r.notes[0],/1 条.*日期/);
});
