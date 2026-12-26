import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { learnRank, signalsFor, storyId, validSignals } from '../skills/information-discovery/src/social-learning-rank.mjs';

const item = (n, overrides = {}) => ({
  url: 'https://example.org/story/' + n, title: '指南' + n, depth: 3,
  action: 3, fit: 'direct', kind: 'guide', outcome: 'process', use: 'application',
  ...overrides,
});
const feedback = (row, action) => ({id: storyId(row.url), action, signals: signalsFor(row)});
const group = (n = 5) => Array.from({length: n}, (_, i) => item(i + 1));
const order = (rows, entries) => learnRank(rows, entries).map(r => r.before);

test('a correction limits promotion in both reviewed formats', () => {
  for (const meta of [{reply:[1,'correction','不是原价','核对优惠']},{discussion:{kind:'correction'}}]) {
    const rows = [item(1), item(2,meta)];
    assert.deepEqual(order(rows,[feedback(rows[1],'save')]),[1,2]);
  }
});

test('identity ignores tracking, fragments and trailing slashes, but retains answer identity', () => {
  const base = 'https://example.org/question/7/answer/9';
  const expected = createHash('sha256').update(base).digest('hex');
  assert.equal(storyId(base + '/?utm=xyz#part'), expected);
  assert.equal(storyId(base + '#part'), expected);
  assert.notEqual(storyId(base + '0'), expected);
  assert.throws(() => storyId('file:///directory'), /story_url/);
  assert.throws(() => storyId('https://name@example.org'), /story_url/);
});

test('stored features are enums, independent of applicant, text payload, source and geography', () => {
  const row = item(1, {title:'硕士论文投稿', quote:'口令 #42', facets:['匿名信息'], region:'LOCAL',
    platform:'zhihu', field:1, reason:'姓名和邮箱', outcome:'paper', use:'research'});
  const tags = signalsFor(row);
  assert.deepEqual(tags, ['guide', 'research', 'paper']);
  assert.deepEqual(signalsFor({...row, title:'例子', quote:'另一个例子', region:'AU', platform:'other'}), tags);
  assert.equal(validSignals(tags), true);
  assert.equal(validSignals([]), true);
  for (const bad of ['paper', ['__proto__'], ['title'], ['guide','guide'], ['toString'], Array(1),
    [{}], [['paper']], null, ['未知内容'], Array(17).fill('guide')]) assert.equal(validSignals(bad), false);
});

test('no feedback is a stable prefix of the upstream queue and never edits the review', () => {
  const rows = Object.freeze(group(14).map(row => Object.freeze(row)));
  const baseline = learnRank(rows, []);
  assert.equal(baseline.length, 10);
  assert.deepEqual(baseline, rows.slice(0,10).map((row,i) =>
    ({row, before:i+1, after:i+1, delta:0, reasons:[]})));
  assert.deepEqual(learnRank(rows, [], 0), []);
  assert.deepEqual(learnRank([], []), []);
  assert.deepEqual(learnRank(rows, [], 11).map(x => x.row), rows.slice(0,11));
});

test('exact saves outrank approvals with equal evidence, and actions cannot be counted twice', () => {
  const rows = group();
  const saved = learnRank(rows, [feedback(rows[4], 'save')]).find(x => x.before === 5);
  const approved = learnRank(rows, [feedback(rows[4], 'approve')]).find(x => x.before === 5);
  assert.ok(saved.delta > approved.delta && saved.after < approved.after);
  assert.ok(saved.reasons[0].includes('收藏') && approved.reasons[0].includes('认可'));
  const a = feedback(rows[1], 'approve');
  for (const bad of [[a,a], [a,feedback(rows[1], 'skip')], [{...a,id:'x'}],
      [{...a,signals:['private']}], [{...a,action:'like'}]]) {
    assert.throws(() => learnRank(rows, bad), /learning_feedback/);
  }
});

test('skip hides that URL including tracked aliases, refills from below the cutoff, and can be undone', () => {
  const rows = group(11);
  const copy = {...rows[0],url:rows[0].url + '/?from=old'};
  const skipped = feedback(copy, 'skip');
  assert.deepEqual(order(rows,[skipped]), [2,3,4,5,6,7,8,9,10,11]);
  assert.ok(learnRank(rows,[skipped]).every(v => v.delta === 0));
  assert.deepEqual(learnRank([rows[0],copy],[skipped]), []);
  assert.deepEqual(order([rows[0],copy],[]), [1]);
  assert.deepEqual(order(rows,[]), [1,2,3,4,5,6,7,8,9,10]);
});

test('learns transferable evidence for new URLs across platforms, with diminishing returns', () => {
  const example = item(90, {kind:'lab', use:'ra', outcome:'experiment', title:'实验室招 robot 实习生'});
  const related = item(2, {title:'具身方向的实习体验', platform:'xiaohongshu', region:'UK'});
  const unrelated = item(1, {platform:example.platform, region:example.region});
  const rows = [unrelated, related];
  const saved = feedback(example,'save');
  const ranked = learnRank(rows,[saved]);
  assert.equal(ranked[0].row, related);
  assert.ok(ranked[0].reasons[0].includes('机器人'));
  assert.equal(ranked[1].delta, 0);
  const many = group(120).map(x => feedback({...example,url:x.url+'9'}, 'save'));
  const saturated = learnRank(rows, many);
  assert.ok(saturated[0].delta <= 2.15);
  assert.deepEqual(saturated, learnRank(rows,many.toReversed()));
  assert.ok(saturated.every(x => Number.isFinite(x.delta)));
});

test('a single skip cannot demote related work, repeated targeted skips can and unrelated work stays put', () => {
  const topic = {outcome:'letter',kind:'firsthand',use:'research'};
  const rows = [item(1,topic),item(2),item(3)];
  const a = feedback(item(80,topic),'skip'), b = feedback(item(81,topic),'skip');
  assert.deepEqual(learnRank(rows,[a]), learnRank(rows,[]));
  const tuned = learnRank(rows,[a,b]);
  assert.deepEqual(tuned.map(r=>r.before), [2,1,3]);
  assert.ok(tuned[1].delta < 0 && tuned[1].reasons[0].includes('推荐信'));
  assert.equal(tuned[0].delta,0);
  assert.ok(learnRank(rows,[a,b,feedback(rows[0],'save')])[0].delta > 0);
});

test('uncertain openings, missing evidence and weak quick results cannot leapfrog usable results', () => {
  for (const extra of [
    {fit:'uncertain'}, {kind:'lab',availability:'unknown'}, {use:'ra',availability:'unknown'},
    {action:1}, {depth:1}, {outcome:'none'}, {ranking:{promotionSignal:true}},
    {discussion:{kind:'correction'}},
  ]) {
    const rows = [item(1),item(2,extra)];
    assert.deepEqual(order(rows,[feedback(rows[1],'save')]),[1,2]);
  }
});

test('ordinary reviewed cards can transfer a specific facet without storing a free-text label', () => {
  const example = {title:'初次测试',url:'https://example.org/old',kind:'note',personal:true,depth:2,
    facets:['使用周期','任意新文字']};
  const next = {...example,url:'https://example.org/new',kind:'article', personal:false};
  const other = {...next,url:'https://example.org/b',facets:['横向比较']};
  const signal = feedback(example,'approve');
  assert.deepEqual(signal.signals,['firsthand','duration']);
  assert.deepEqual(order([other,next],[signal]),[2,1]);
  assert.equal(learnRank([other,next],[signal])[0].reasons[0], '相似内容获认可（使用周期）');
});

test('a streak of inferred boosts leaves room for another perspective without displacing explicit choices', () => {
  const related = n => item(n, {kind:'firsthand', outcome:'experiment', use:'research'});
  const rows = [related(1), item(2), related(3), related(4), related(5)];
  const votes = [feedback(related(11),'save'),feedback(related(12),'save')];
  assert.deepEqual(order(rows,votes),[1,3,2,4,5]);
  assert.deepEqual(order(rows,[...votes,feedback(rows[3],'save')]).slice(0,2), [1,4]);
});

const recent = {freshness:'recent', asOfYear:2031};

test('recent mode uses explicit case years only, never titles, future intakes or lab years', () => {
  const rows = [
    item(1, {title:'2021申博政策', year:null}),
    item(2, {title:'往届经验', year:2032}),
    item(3, {kind:'lab', year:2025, use:'ra', availability:'recruiting'}),
    item(4, {year:'2024'}),
    item(5, {year:2030}),
    item(6, {year:2031}),
  ];
  assert.deepEqual(learnRank(rows,[]),learnRank(rows,[],10,{freshness:'balanced',asOfYear:2031}));
  const tuned = learnRank(rows, [], 10, recent);
  for (const r of tuned) {
    if (r.before <= 4) {
      assert.equal(r.delta, 0);
      assert.deepEqual(r.reasons, []);
    } else {
      assert.ok(r.delta > 0);
      assert.match(r.reasons[0], /近期/);
    }
  }
  assert.ok(tuned.find(r => r.before === 5).after < 5);
  for (const options of [{freshness:'recent'}, {...recent,asOfYear:NaN}, {freshness:'new'}])
    assert.throws(() => learnRank(rows,[],10,options), /learning_freshness/);
});

test('old saves stay saved but lose to current examples, with more caution for stale policy', () => {
  const method = item(1,{year:2029, outcome:'letter', use:'research'});
  const procedure = item(2,{year:2029, use:'application'});
  const policy = item(3,{year:2029, use:'research', outcome:'paper', quote:'查看申请条件'});
  const current = item(4,{year:2030, use:'research', outcome:'letter'});
  const rows = [method,procedure,policy,current];
  const votes = [method,procedure,policy].map(r => feedback(r,'save'));
  const ranked = learnRank(rows,votes,10,recent);
  const [now, older, flow, rule] = ranked;
  assert.equal(now.row,current);
  assert.ok(older.delta < 0 && flow.delta < older.delta && flow.delta === rule.delta);
  assert.match(older.reasons.join(' '), /收藏.*方法/);
  assert.match(flow.reasons.join(' '), /政策/);
  assert.match(rule.reasons.join(' '), /政策/);
  assert.ok(learnRank(rows,votes)[0].delta > 0);
});

test('recent mode cannot elevate an uncertain lead or restore skipped content', () => {
  const rows = [item(1,{year:2027}), item(2,{year:2031,fit:'uncertain'}), item(3,{year:2031})];
  assert.deepEqual(learnRank(rows,[feedback(rows[2],'skip')],10,recent).map(r => r.before), [1,2]);
});

test('a transferable guide may teach a method without inferring an interest in its field', () => {
  const example = item(1,{field:1, title:'机器人和大模型团队如何读文献',use:'research'});
  const tags = signalsFor(example);
  assert.ok(tags.includes('reading') && !tags.includes('robotics') && !tags.includes('agent'));
  const rows = [item(2,{kind:'lab',title:'机器人团队招聘',use:'ra'}),
    item(3,{kind:'firsthand',title:'我的组会汇报',use:'research'})];
  const rated = learnRank(rows,[feedback(example,'approve')],10,recent);
  assert.equal(rated[0].row, rows[1]);
  assert.equal(rated[1].delta, 0);
  assert.match(rated[0].reasons[0], /文献阅读/);
});
