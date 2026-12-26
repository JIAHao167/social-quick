import test from 'node:test';
import assert from 'node:assert/strict';
import {arxivURL,arxivRSSURL,parseArxiv,parseArxivRSS} from '../skills/information-discovery/src/discovery-arxiv.mjs';

const at='2026-01-11T02:31:00.000Z';
const denied={code:'source_not_allowed'},invalid={code:'source_invalid_response'};
const feed=entries=>`<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:a="http://arxiv.org/schemas/atom"
 xmlns:os="http://a9.com/-/spec/opensearch/1.1/" xmlns:dc="http://purl.org/dc/elements/1.1/">
 <id>https://rss.arxiv.org/atom/cs.RO</id><title>arXiv cs.RO</title>
 <updated>2026-01-11T02:00:00Z</updated>
 ${entries}
</feed>`;
const api=(entries,total=1)=>feed(`<os:totalResults>${total}</os:totalResults>${entries}`);
const entry=`<entry>
 <id>http://arxiv.org/abs/2601.12345v2</id>
 <title>Fixture: maps &amp; actions</title>
 <published>2026-01-02T12:15:00-04:00</published>
 <updated>2026-01-03T16:00:00Z</updated>
 <summary>Test &lt; 8, &#x3b1; <!-- nothing --> + &#946;.\n   Second line.</summary>
 <author><name>Author A</name><a:affiliation>Test</a:affiliation></author>
 <author><name>Author B</name></author>
 <category term="cs.AI"/><category term="cs.RO"/>
 <a:primary_category term="cs.RO" />
 <link rel="related" href="https://arxiv.org/pdf/2601.12345v2"/>
</entry>`;
const rss=`<entry>
 <id>oai:arXiv.org:2601.12345</id><title>Fixture</title>
 <link href='https://arxiv.org/abs/2601.12345' rel="alternate"/>
 <updated>2026-01-03T16:00:00+00:00</updated>
 <summary><![CDATA[arXiv:2601.12345 Announce Type: new
 Abstract: A & B.]]></summary>
 <dc:creator>Author C</dc:creator>
</entry>`;

test('arXiv routes are fixed, canonical, bounded and scoped to reviewed category codes',()=>{
  const query='  robot   learning ',categories=['cs.RO','cs.AI','cs.RO'];
  const url=new URL(arxivURL({query,categories}));
  assert.equal(url.origin+url.pathname,'https://export.arxiv.org/api/query');
  assert.deepEqual(Object.fromEntries(url.searchParams),{
    search_query:'(ti:"robot learning" OR abs:"robot learning") AND (cat:cs.AI OR cat:cs.RO)',
    start:'0',max_results:'25',sortBy:'lastUpdatedDate',sortOrder:'descending'
  });
  assert.equal(new URL(arxivURL({query:'C++'})).searchParams.get('search_query'),'(ti:"C++" OR abs:"C++")');
  assert.equal(arxivRSSURL({category:'cs.RO'}),'https://rss.arxiv.org/atom/cs.RO');
  for(const bad of [null,{}, {query,categories:'cs.RO'}, {query,secret:'test'},
    {query,categories:Array(6).fill('cs.AI')},{query,categories:['cs.ZZ']},
    ...['  ','123','ghp_testfixture01234','bearer example','arxiv\r\n','x'.repeat(121),'x" OR au:"a','cat:cs.AI','x&max_results=500'].map(query=>({query}))]){
    assert.throws(()=>arxivURL(bad),denied);
  }
  for(const category of ['cs.RO/../../','cs.RO?url=x','cs.BAD','cs.RO+cs.AI',null]){
    assert.throws(()=>arxivRSSURL({category}),denied);
  }
});

test('arXiv API keeps the original submission, current version and reading time distinct',async()=>{
  const [row]=await parseArxiv(api(entry),at);
  assert.equal(row.source,'arXiv');
  assert.equal(row.kind,'feed');
  assert.equal(row.title,'Fixture: maps & actions');
  assert.equal(row.url,'https://arxiv.org/abs/2601.12345v2');
  assert.equal(row.body,'Test < 8, α + β. Second line.');
  assert.equal(row.quote,row.body);
  assert.equal(row.author,'Author A, Author B');
  assert.equal(row.publishedAt,'2026-01-02T16:15:00.000Z');
  assert.equal(row.capturedAt,at);
  assert.match(row.coverage,/摘要，未读全文/);
  assert.deepEqual(row.academic,{type:'paper',id:'2601.12345',version:2,
    updatedAt:'2026-01-03T16:00:00.000Z',category:'cs.RO',categories:['cs.RO','cs.AI']});
  const [legacy]=await parseArxiv(api(entry.replace('2601.12345v2','hep-ex/0307015v1')),at);
  assert.equal(legacy.url,'https://arxiv.org/abs/hep-ex/0307015v1');
});

test('arXiv category Atom supplies announcement metadata without inventing a publication or version',async()=>{
  const [row]=await parseArxivRSS(feed(rss),at);
  assert.equal(row.body,'A & B.');
  assert.equal(row.author,'Author C');
  assert.equal(row.url,'https://arxiv.org/abs/2601.12345');
  assert.equal(row.publishedAt,null);
  assert.equal(row.academic.updatedAt,null);
  assert.equal(row.academic.feedGeneratedAt,'2026-01-03T16:00:00.000Z');
  assert.equal(row.academic.version,null);
  assert.equal(row.academic.category,null);
  await assert.rejects(parseArxivRSS(feed(rss.replace('abs/2601.12345','abs/2601.12344')),at),invalid);
  await assert.rejects(parseArxiv(feed(rss),at),invalid);
});

test('arXiv category Atom dates announcements separately from feed generation and respects versioned OAI IDs',async()=>{
  // Structure from the official Atom specification and arXiv/arxiv-feed serializer.
  const announcement=feed(`<entry>
    <id>oai:arXiv.org:2601.12345v3</id><title>Fixture</title>
    <updated>2026-01-03T16:00:00.941605+00:00</updated>
    <link href="https://arxiv.org/abs/2601.12345" rel="alternate" type="text/html"/>
    <summary>arXiv:2601.12345v3 Announce Type: replace-cross
    Abstract: A test abstract.</summary>
    <category term="cs.RO"/><category term="cs.AI"/>
    <published>2026-01-03T00:00:00-05:00</published>
    <a:announce_type>replace-cross</a:announce_type>
    <dc:creator>Author A, Author B</dc:creator></entry>`);
  const [row]=await parseArxivRSS(announcement,at);
  assert.equal(row.author,'Author A, Author B');
  assert.equal(row.body,'A test abstract.');
  assert.equal(row.url,'https://arxiv.org/abs/2601.12345v3');
  assert.equal(row.publishedAt,'2026-01-03T05:00:00.000Z');
  assert.equal(row.academic.updatedAt,row.publishedAt);
  assert.equal(row.academic.feedGeneratedAt,'2026-01-03T16:00:00.941Z');
  assert.equal(row.academic.announceType,'replace-cross');
  assert.deepEqual(row.academic.categories,['cs.RO','cs.AI']);
  await assert.rejects(parseArxivRSS(feed('').replace('arXiv cs.RO','Feed error for query: bad'),at),invalid);
});

test('quiet days require a valid empty response while HTTP 200 error entries and truncation fail',async()=>{
  assert.deepEqual(await parseArxiv(api('',0),at),[]);
  assert.deepEqual(await parseArxivRSS(feed(''),at),[]);
  for(const raw of [api(''),feed(''),api(entry,0),api(entry,-1),api(entry.repeat(26),26),
    api(entry.replace('http://arxiv.org/abs/2601.12345v2','http://arxiv.org/api/errors#bad_query')),
    api(entry.replace('arxiv.org/abs','arxiv.org.example.org/abs')),
    api(entry.replace('2026-01-02','2026-02-31')),api(entry.replace('2026-01-02','2026-01-04')),
    api(entry.replace('</entry>','')),api(entry).slice(0,-1),'<html>retry</html>']){
    await assert.rejects(parseArxiv(raw,at),invalid);
  }
  await assert.rejects(parseArxiv(api(entry),null),invalid);
});

test('Atom parsing rejects DTDs, foreign namespaces, malformed entities, duplicate values and oversized data',async()=>{
  for(const raw of [
    '<!DOCTYPE x [<!ENTITY example SYSTEM "file:///nonexistent">]>'+api(entry),
    api(entry).replace('www.w3.org/2005/Atom','example.org/Atom'),
    api(entry.replace('&amp;','&unknown;')),api(entry.replace('&amp;','&#0;')),
    api(entry.replace('</title>','</title><title>duplicate</title>')),
    api(entry.replace('<entry>','<entry attr="x" attr="y">')),
    api(entry.replace('<entry>','<entry><x>'.repeat(20))),
    api(entry.replace('Fixture','x'.repeat(1000000)))
  ])await assert.rejects(parseArxiv(raw,at),invalid);
});
