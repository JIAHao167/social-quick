import test from 'node:test';
import assert from 'node:assert/strict';
import {openalexURL,parseOpenAlex} from '../skills/information-discovery/src/discovery-openalex.mjs';

const at='2026-04-15T03:00:00.000Z',options={query:'robot learning'};
const invalid={code:'source_invalid_response'},denied={code:'source_not_allowed'};
const location={source:{id:'https://openalex.org/S4306400194'},landing_page_url:'https://arxiv.org/abs/2604.12345'};
const record={id:'https://openalex.org/W1234567890',title:'Robot learning test',publication_date:'2026-04-11',
  authorships:[{author:{display_name:'Test Author',orcid:'unshared'}}],
  locations:[location],abstract_inverted_index:{tasks:[1],work:[3],Robot:[0],for:[2]}};
const wrap=(results,count=results.length)=>JSON.stringify({meta:{page:1,per_page:25,count},results});
const parse=rows=>parseOpenAlex(wrap(rows),at,options);

test('OpenAlex uses one bounded anonymous query scoped to OA works with arXiv locations and abstracts',()=>{
  const url=new URL(openalexURL({query:'robot   learning '}));
  assert.equal(url.origin+url.pathname,'https://api.openalex.org/works');
  assert.deepEqual(Object.fromEntries(url.searchParams),{
    filter:'has_abstract:true,is_oa:true,locations.source.id:S4306400194,title_and_abstract.search:"robot learning"',
    sort:'publication_date:desc',per_page:'25',select:'id,title,publication_date,authorships,locations,abstract_inverted_index'
  });
  for(const opt of [null,{},[],{...options,api_key:'unshared'}, {...options,url:'x'}, ...[
    1,'','x'.repeat(101),'x,y','robot:learning','"robot"','A|B','t&q=abc','x\n','ghp_testfixture123456','Bearer secret',
    'me@example.org','20230123456'].map(query=>({query}))]){
    assert.throws(()=>openalexURL(opt),denied);
    assert.throws(()=>parseOpenAlex(wrap([]),at,opt),denied);
  }
});

test('OpenAlex restores abstract order, deduplicates by arXiv ID and keeps only index evidence',()=>{
  const items=parse([record,{...record,id:'https://openalex.org/W42'}]);
  assert.equal(items.length,1);
  const [r]=items;
  assert.equal(r.source,'OpenAlex');
  assert.equal(r.kind,'feed');
  assert.equal(r.url,'https://arxiv.org/abs/2604.12345');
  assert.equal(r.body,'Robot tasks for work');
  assert.equal(r.quote,r.body);
  assert.equal(r.author,'Test Author');
  assert.equal(r.capturedAt,at);
  assert.equal(r.publishedAt,'2026-04-11T00:00:00.000Z');
  assert.match(r.coverage,/索引所列出版日/);
  assert.deepEqual(r.academic,{type:'paper',id:'2604.12345',version:null,category:null,updatedAt:null,
    provider:'openalex',indexUrl:record.id,indexPublishedDate:'2026-04-11',repoHint:null});
  assert.doesNotMatch(JSON.stringify(r),/unshared/);
});

test('OpenAlex does not imply a preprint date from a journal date, a future day or missing data',()=>{
  for(const changes of [{publication_date:null},{publication_date:'2027-01-12'},
    {locations:[{landing_page_url:'https://doi.org/test'},location]}]){
    const [r]=parse([{...record,...changes}]);
    assert.equal(r.publishedAt,null);
    assert.equal(r.academic.updatedAt,null);
    assert.equal(r.academic.indexPublishedDate,({...record,...changes}).publication_date);
  }
});

test('bad abstracts, conflicting IDs and unsafe links are isolated, all-invalid pages fail closed',()=>{
  const broken=[null,{},...[
    null,{},[],{x:[]},{x:[0,2]},{x:[-1]},{x:[1.5]},{x:[0],y:[0]},{x:[0,100000000]},
    {'\u202ebad':[0]},{'token=unshared':[0]}
  ].map(abstract_inverted_index=>({...record,abstract_inverted_index})),
    ...[[],[{...location,landing_page_url:'https://arxiv.org.example/abs/2604.12345'}],
      [{...location,landing_page_url:'https://arxiv.org/abs/2604.12345?ref=test'}],
      [{...location,source:{id:'https://openalex.org/S123'}}],
      [location,{...location,landing_page_url:'https://arxiv.org/abs/2604.12346'}]
    ].map(locations=>({...record,locations})),
    {...record,id:'https://example.org/W42'},{...record,publication_date:'2026-02-31'}];
  assert.deepEqual(parse([...broken,record]),parse([record]));
  for(const row of broken)assert.throws(()=>parse([row]),invalid);
});

test('a unique direct repository link is an unverified hint only, never inferred from a website',()=>{
  for(const [link,expected] of [['https://github.com/Project/Test.git','Project/Test'],
    ['https://project.github.io/Test/',null],['https://github.com.evil.example/Org/Repo',null],
    ['https://github.com/orgs/Project',null],
    ['https://github.com/Org/Repo/tree/main',null],['https://github.com/Org/Repo?token=bad',null]]){
    const index={...record.abstract_inverted_index,[link]:[4]};
    const [r]=parse([{...record,abstract_inverted_index:index}]);
    assert.equal(r.academic.repoHint,expected);
    assert.equal(r.body,'Robot tasks for work');
    assert.equal(r.quote,r.body);
  }
  const index={...record.abstract_inverted_index,'https://github.com/org/A':[4],'https://github.com/org/B':[5]};
  assert.equal(parse([{...record,abstract_inverted_index:index}])[0].academic.repoHint,null);
});

test('only an explicit empty OpenAlex result is quiet, never a budget or parser error',()=>{
  assert.deepEqual(parse([]),[]);
  for(const raw of ['not json','{}','[]',wrap([],1),wrap([record],0),wrap(Array(26).fill(record)),
    JSON.stringify({error:'rate limit exceeded',...JSON.parse(wrap([]))}),wrap([]).replace('"page":1','"page":2'),
    ' '.repeat(2000000)+wrap([])]){
    assert.throws(()=>parseOpenAlex(raw,at,options),invalid);
  }
  assert.throws(()=>parseOpenAlex(wrap([record]),'2026-02-31T00:00:00Z',options),invalid);
});
