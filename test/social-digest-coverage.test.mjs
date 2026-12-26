import test from 'node:test';
import assert from 'node:assert/strict';
import {browserCoverage,describeCoverage} from '../skills/information-discovery/src/social-digest-coverage.mjs';

// Synthetic, in-memory fixtures. Neither a search nor a browser is used.
function batch() {
  const xh='xiaohongshu', zh='zhihu';
  const plan=[xh,zh].flatMap(platform=>['美国博士申请经验','德国博士申请经验'].map(keyword=>({platform,keyword})));
  const picks=[0,1,2,3].map(route=>({route,title:'hidden title',url:'https://example.org/'+route}));
  const reads=[
    {url:picks[0].url,bodyChars:5,figures:6,thread:{pages:[1,3],reported:5,texts:2,empty:1,clipped:1,
      alternate:{texts:2,extra:1,absent:1}}},
    {url:picks[1].url,bodyChars:0,figures:null,thread:{pages:[0],reported:null,texts:0,empty:0,clipped:0}},
    {url:picks[2].url,bodyChars:310,figures:0,thread:{pages:[2],reported:1,texts:2,empty:0,clipped:0}},
    {skip:'blocked'}
  ];
  const decisions=[[picks[0].url,'time',['guide',2,'sensitive reason',6,'quoted text',[1,'addition','private reply','note']]],
    null,[picks[2].url,'time',['firsthand',3,'user name',0,'hidden phrase',null]],null];
  return {plan,uniqueCandidates:5,lists:[['a','b'],['a','c'],['d'],['e']],
    session:{mode:'quick_browser',picks,reads,decisions},recommendations:[0,2].map(index=>({...picks[index],index}))};
}

test('counts search cards, deduplicated candidates, skips and recorded evidence separately',()=>{
  const run=batch(),copy=structuredClone(run),s=browserCoverage(run);
  assert.deepEqual(run,copy);
  assert.equal(s.routesWithCandidates,4);
  assert.equal(s.uniqueCandidates,5);
  assert.deepEqual(s.routes.map(r=>r.candidates),[2,2,1,1]);
  assert.deepEqual([s.read,s.skipped,s.bodyArticles],[3,1,2]);
  assert.equal(s.routes[3].skipped,1);
  assert.deepEqual(s.images,{detected:6,unknownTotals:1,citedPages:1});
  assert.deepEqual(s.comments,{nodes:5,visibleTexts:4,nonText:1,clipped:1,knownGap:2,
    unknownTotals:1,counterConflicts:1,completeVisibleThreads:0,cited:1});
  assert.deepEqual(s.byPlatform,{xiaohongshu:1,zhihu:1});
  assert.deepEqual(s.bySearchRegion,{US:2,DE:0,other:0});
  assert.match(describeCoverage(s),/已知评论节点缺口 2 条，1 篇总数未知，1 篇计数冲突/);
});

test('a final digest subset changes recommendations only and rejects unknown, duplicated or skipped rows',()=>{
  const run=batch(), subset=browserCoverage(run,[{url:run.session.reads[2].url}]);
  assert.equal(subset.recommended,1);
  assert.equal(subset.byPlatform.xiaohongshu,0);
  assert.equal(subset.routes[2].recommended,1);
  assert.equal(subset.read,3);
  assert.equal(browserCoverage(run,[]).recommended,0);
  for (const selected of [[{url:'other'}],[run.recommendations[0],run.recommendations[0]],[run.session.picks[3]]]) {
    assert.throws(()=>browserCoverage(run,selected),/invalid_browser_coverage/);
  }
});

test('never echoes arbitrary search terms, authors, quotes, comments or references',()=>{
  const run=batch();
  run.plan[0].keyword=run.plan[2].keyword='untrusted private name user@example.org';
  const s=browserCoverage(run);
  assert.equal(s.routes[0].keyword,s.routes[2].keyword);
  assert.equal(s.bySearchRegion.other,2);
  assert.doesNotMatch(JSON.stringify(s)+describeCoverage(s),/https|example|name|private|hidden|quoted|sensitive/i);
});

test('empty lists and zero visible comments do not prove successful searches or complete coverage',()=>{
  const run=batch();
  run.lists=run.plan.map(()=>[]);
  run.uniqueCandidates=0;
  Object.assign(run.session,{reads:[],picks:[],decisions:null});
  run.recommendations=[];
  const s=browserCoverage(run);
  assert.equal(s.routesWithCandidates,0);
  assert.equal(s.comments.completeVisibleThreads,0);
  assert.match(describeCoverage(s),/检索未能核实/);
});

test('counter agreement alone is insufficient to label a visible thread complete',()=>{
  const run=batch();
  run.session.reads[0].thread.reported=3;
  run.session.reads[2].thread.reported=2;
  run.session.reads[2].status={completeVisibleText:true};
  const s=browserCoverage(run);
  assert.equal(s.comments.completeVisibleThreads,1);
  assert.equal(s.comments.knownGap,0);
  assert.equal(s.comments.counterConflicts,0);
  assert.equal(s.comments.unknownTotals,1);
});
