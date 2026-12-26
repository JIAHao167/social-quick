import test from 'node:test';
import assert from 'node:assert/strict';
import {githubURL,parseGithub} from '../skills/information-discovery/src/discovery-github.mjs';

const search={query:'Robot Learning'}, releases={repo:'Lab/RL'};
const at='2025-07-15T09:00:00.000Z', created='2025-03-12T00:00:00Z';
const project={
  full_name:'Lab/RL',html_url:'https://github.com/Lab/RL',owner:{login:'ignored'},
  private:false,fork:false,archived:false,disabled:false,visibility:'public',
  description:'Benchmarks for robot learning.',topics:['robotics','benchmark','robotics'],
  language:'C++',license:{spdx_id:'Apache-2.0'},stargazers_count:17,created_at:created,
  updated_at:'2025-07-01T00:00:00Z',pushed_at:'2025-06-30T00:00:00Z'
};
const version={
  name:'Simulation benchmarks',draft:false,prerelease:false,tag_name:'v1.0',
  html_url:project.html_url+'/releases/tag/v1.0',created_at:created,published_at:'2025-03-15T00:00:00Z',
  body:'Adds a robot learning benchmark.\n\nDetails https://example.invalid/files',
  author:{login:'ignored'},assets:[{name:'ignored'}]
};
const page=(...items)=>JSON.stringify({total_count:items.length,incomplete_results:false,items});
const parse=(...items)=>parseGithub(page(...items),at,search);
const parseVersions=(...items)=>parseGithub(JSON.stringify(items),at,releases);
const invalid={code:'source_invalid_response'};

test('GitHub URLs use a single normalized phrase or repository, a fixed origin and one bounded page',()=>{
  const url=new URL(githubURL({query:'Robot    Learning '}));
  assert.equal(url.href,githubURL(search));
  assert.equal(url.origin+url.pathname,'https://api.github.com/search/repositories');
  assert.deepEqual(Object.fromEntries(url.searchParams),{
    q:'"robot learning" in:name,description,topics is:public archived:false',sort:'updated',order:'desc',per_page:'25'
  });
  assert.ok(new URL(githubURL({query:'C++'})).searchParams.get('q').startsWith('"c++" '));
  assert.equal(githubURL(releases),'https://api.github.com/repos/lab/rl/releases?per_page=25');
  for(const options of [null,{},[],{...search,...releases},{...search,headers:{}},
    ...['',' ',123,'a'.repeat(101),'robot" OR "other','robot user:someone','api_key=123','token&per_page=99',
      '中文','https://elsewhere.invalid','foo\nbar','ghp_'+'x'.repeat(36)].map(query=>({query})),
    ...['lab','lab/.','lab/..','lab/r/../x','lab/a?b','u@host/a','a/b#1','a/%2e','a'.repeat(40)+'/b'].map(repo=>({repo}))]){
    assert.throws(()=>githubURL(options),{code:'source_not_allowed'});
  }
});

test('Repository summaries preserve evidence and provenance without using star counts for scoring or fingerprints',()=>{
  const [item]=parse(project);
  assert.equal(item.kind,'feed');
  assert.equal(item.source,'GitHub');
  assert.equal(item.url,project.html_url);
  assert.equal(item.title,project.full_name);
  assert.equal(item.quote,project.description);
  assert.equal(item.author,'Lab');
  assert.equal(item.publishedAt,new Date(created).toISOString());
  assert.equal(item.capturedAt,at);
  assert.equal(item.deadline,null);
  assert.match(item.coverage,/元数据/);
  assert.deepEqual(item.academic,{
    type:'repository',repo:'Lab/RL',stars:17,language:'C++',license:'Apache-2.0',
    topics:['benchmark','robotics'],tag:null,prerelease:null,
    updatedAt:'2025-07-01T00:00:00.000Z',pushedAt:'2025-06-30T00:00:00.000Z'
  });
  assert.ok(item.body.includes('benchmark') && item.body.includes(item.quote));
  const [later]=parse({...project,stargazers_count:999999,pushed_at:at,updated_at:at,topics:['robotics','benchmark']});
  assert.equal(later.quality,item.quality);
  assert.equal(later.body,item.body);
  assert.equal(later.publishedAt,item.publishedAt);
  assert.doesNotMatch(JSON.stringify(item),/ignored/);
  const [sparse]=parse({...project,description:null,topics:[],language:null,license:{spdx_id:'NOASSERTION'},stargazers_count:undefined});
  assert.equal(sparse.academic.stars,null);
  assert.equal(sparse.academic.license,null);
  assert.equal(sparse.quote,null);
  assert.equal(sparse.quality,0);
});

test('Public releases use publication time, label previews, exclude drafts, ignore assets and deduplicate by tag',()=>{
  const preview={...version,prerelease:true,tag_name:'rc/2',html_url:project.html_url+'/releases/tag/rc%2F2'};
  const items=parseGithub(JSON.stringify([version,version,{draft:true},preview]),at,{repo:'lab/rl'});
  assert.equal(items.length,2);
  const [item,rc]=items;
  assert.equal(item.source,'GitHub Releases');
  assert.equal(item.academic.type,'release');
  assert.equal(item.academic.tag,'v1.0');
  assert.equal(item.academic.stars,null);
  assert.equal(item.publishedAt,'2025-03-15T00:00:00.000Z');
  assert.equal(item.quote,'Adds a robot learning benchmark.');
  assert.ok(version.body.includes(item.quote));
  assert.match(item.title,/Lab\/RL.*v1\.0.*Simulation benchmarks/);
  assert.doesNotMatch(JSON.stringify(item),/ignored|example\.invalid/);
  assert.equal(rc.academic.prerelease,true);
  assert.match(rc.coverage,/预发布/);
});

test('Only public canonical repository and release references are accepted',()=>{
  assert.equal(parse(project,project,{...project,archived:true},{...project,disabled:true},{...project,fork:true}).length,1);
  assert.deepEqual(parse({...project,fork:true}),[]);
  for(const change of [{private:true},{visibility:'internal'},{html_url:'http://github.com/Lab/RL'},
    {html_url:project.html_url+'?redirect=1'},{full_name:'lab/..'},{stargazers_count:-1},{created_at:'2025-02-30T00:00:00Z'}]){
    assert.throws(()=>parse({...project,...change}),invalid);
  }
  for(const change of [{html_url:'https://github.com@evil.invalid/Lab/RL/releases/tag/v1.0'},
    {html_url:'https://github.com/Other/RL/releases/tag/v1.0'},{tag_name:'v2'},
    {html_url:version.html_url+'?token=abc'},{tag_name:'../v1.0'},{published_at:null}]){
    assert.throws(()=>parseVersions({...version,...change}),invalid);
  }
});

test('Failed or truncated responses are distinguishable from a successful empty search',()=>{
  assert.deepEqual(parse(),[]);
  assert.deepEqual(parseVersions(),[]);
  for(const raw of ['<html>error</html>','{"message":"rate limited"}','[]','null',' '.repeat(2000001),page(null),page(...Array(26).fill(project))]){
    assert.throws(()=>parseGithub(raw,at,search),invalid);
  }
  assert.throws(()=>parseGithub('{"message":"not found"}',at,releases),invalid);
  assert.throws(()=>parseGithub(page(),null,search),invalid);
  assert.throws(()=>parseGithub(JSON.stringify({...JSON.parse(page()),errors:['truncated']}),at,search),invalid);
  for(const doc of [{total_count:1,incomplete_results:false,items:[]},{total_count:1,incomplete_results:true,items:[project]}]){
    assert.throws(()=>parseGithub(JSON.stringify(doc),at,search),{code:'source_incomplete'});
  }
});

test('Projected text is bounded and excludes contact details, handles, tokens and pasted links',()=>{
  const body='Intro.\nContact research+lab@example.invalid or @username.\nsecret=do-not-print\n'+
    'https://example.invalid/secret\n'+'🧪研究'.repeat(1200);
  const [item]=parseVersions({...version,body});
  assert.equal(item.quote,'Intro.');
  assert.doesNotMatch(JSON.stringify(item),/research\+lab|example\.invalid|username|do-not-print/);
  assert.ok(item.body.length<=1800 && item.body.isWellFormed());
  const [repo]=parse({...project,description:body,topics:Array.from({length:20},(_,i)=>'x'.repeat(48)+i)});
  assert.ok(repo.body.length<=2000 && repo.body.isWellFormed());
});
