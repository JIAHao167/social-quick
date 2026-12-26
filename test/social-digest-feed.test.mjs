import test from 'node:test';
import assert from 'node:assert/strict';
import dns,{lookup} from 'node:dns/promises';
import https,{request} from 'node:https';
import {syncBuiltinESMExports} from 'node:module';
import {Readable} from 'node:stream';
import {EventEmitter} from 'node:events';
import {readDigestFeed,validateDigestFeed} from '../skills/information-discovery/src/social-digest-feed.mjs';

const mit='https://news.mit.edu/rss/topic/students';
const arxiv='https://rss.arxiv.org/atom/cs';

// Exercise the real pinned transport and parser without DNS or network traffic.
function offline(t,raw,{ip='93.184.216.34',status=200,type='application/rss+xml'}={}){
 const hosts=[],calls=[];
 t.mock.method(dns,'lookup',async host=>{hosts.push(host);return [{address:ip,family:4}];});
 t.mock.method(https,'request',(url,options,respond)=>{
  calls.push({url:url.href,options});
  const req=new EventEmitter();
  req.end=()=>respond(Object.assign(Readable.from([Buffer.from(raw)]),{statusCode:status,headers:{'content-type':type}}));
  return req;
 });
 t.after(()=>{t.mock.restoreAll();syncBuiltinESMExports();});
 syncBuiltinESMExports();
 assert.equal(lookup,dns.lookup);
 assert.equal(request,https.request);
 return {hosts,calls};
}

test('digest selects exact approved feed routes and denies other routes before DNS',async t=>{
 const {hosts,calls}=offline(t,'');
 assert.equal(validateDigestFeed('https://NEWS.MIT.EDU:443/rss/topic/students'),mit);
 for(const url of [arxiv,'https://rss.arxiv.org/atom/math.QA','https://alan.chung-ma.com/blog/feed.xml']){
  assert.equal(validateDigestFeed(url),url);
 }
 for(const url of [undefined,{},'https://127.0.0.1/rss','https://x.internal/feed','https://example.org/rss',
   'https://news.mit.edu/2026/finding-purpose-through-research-0921','https://api.zhihu.com/search',
   mit.replace('https:','http:'),mit.replace('news','test:secret@news'),mit+'?key=value',mit+'#',mit+'?']){
  assert.throws(()=>validateDigestFeed(url),{code:'source_not_allowed'});
  await assert.rejects(readDigestFeed(url),{code:'source_not_allowed'});
 }
 await assert.rejects(readDigestFeed(mit,{signal:AbortSignal.abort()}),{code:'source_cancelled'});
 assert.deepEqual(hosts,[]);
 assert.deepEqual(calls,[]);
});

let available=true;
try{await import('../skills/information-discovery/src/social-digest-feed-parser.mjs');}
catch(error){if(error.code!=='ERR_MODULE_NOT_FOUND'||!error.message.includes("'linkedom'"))throw error;available=false;}

if(!available){
 test('portable missing parser refuses a feed before DNS, while offline validation still works',async t=>{
  const {hosts,calls}=offline(t,'');
  assert.equal(validateDigestFeed(mit),mit);
  await assert.rejects(readDigestFeed(mit),{code:'feed_parser_unavailable'});
  assert.deepEqual(hosts,[]);
  assert.deepEqual(calls,[]);
 });
}else{
test('digest reads one pinned RSS document and keeps only safe, unique evidence',async t=>{
 const raw='<rss version="2.0"><channel><title>Test</title>'+
  '<item><title>Student research</title><link>/one</link><author>Alice</author>'+
  '<description><![CDATA[<p>Research findings</p><script>bad()</script>]]></description>'+
  '<pubDate>Mon, 30 Nov 2026 10:00:00 GMT</pubDate></item>'+
  ['/one#same','http://news.mit.edu/insecure','https://127.0.0.1/','https://outside.example.org/article',
   '/two?key=secret','javascript:alert(1)',mit].map(link=>'<item><title>Skip</title><link>'+link+'</link></item>').join('')+
  '<item><title>Only a headline</title><link>/last</link></item></channel></rss>';
 const {hosts,calls}=offline(t,raw);
 const items=await readDigestFeed(mit);
 assert.deepEqual(hosts,['news.mit.edu']);
 assert.equal(calls.length,1);
 const [{url,options}]=calls;
 assert.equal(url,mit);
 assert.equal(options.method,'GET');
 assert.deepEqual(Object.keys(options.headers).sort(),['Accept','Accept-Encoding','User-Agent']);
 options.lookup('news.mit.edu',{},(error,address)=>{assert.ifError(error);assert.equal(address,'93.184.216.34');});
 assert.equal(items.length,2);
 const [first,last]=items;
 assert.equal(new Date(first.capturedAt).toISOString(),first.capturedAt);
 assert.deepEqual(first,{kind:'feed',title:'Student research',url:'https://news.mit.edu/one',body:'Research findings',
  quote:'Research findings',author:'Alice',publishedAt:'2026-11-30T10:00:00.000Z',capturedAt:first.capturedAt,
  coverage:'feed_summary_only',source:'MIT News — Students',quality:0.3,deadline:null});
 assert.equal(last.coverage,'title_only');
 for(const key of ['publishedAt','author','quote','deadline'])assert.equal(last[key],null);
});

test('digest bounds Atom entries and does not infer publication from updates or follow next',async t=>{
 const raw='<feed xmlns="http://www.w3.org/2005/Atom"><title>Test</title><link rel="next" href="/more"/>'+
  Array.from({length:32},(_,i)=>'<entry><id>'+i+'</id><title>'+'a'.repeat(250)+'</title>'+
   '<link href="https://arxiv.org/abs/'+i+'"/><updated>2026-12-01T00:00:00Z</updated>'+
   '<content>'+'x'.repeat(3000)+'</content></entry>').join('')+'</feed>';
 const {calls}=offline(t,raw,{type:'application/atom+xml'});
 const items=await readDigestFeed(arxiv);
 assert.equal(calls.length,1);
 assert.equal(items.length,30);
 for(const item of items){
  assert.equal(item.publishedAt,null);
  assert.equal(item.coverage,'feed_entry_only');
  assert.equal(item.title.length,200);
  assert.equal(item.body.length,2000);
  assert.equal(item.quote,item.body.slice(0,100));
  assert.ok(item.quality>=0&&item.quality<=1);
 }
});

test('digest distinguishes an empty feed from a feed with no usable links',async t=>{
 const raw='<rss version="2.0"><channel><title>Test</title><item><title>Outside</title>'+
  '<link>https://outside.example.org/url</link></item></channel></rss>';
 offline(t,raw);
 await assert.rejects(readDigestFeed(mit),{code:'source_invalid_response'});
});

test('digest accepts a publisher document with no entries',async t=>{
 offline(t,'<rss version="2.0"><channel><title>Test</title></channel></rss>');
 assert.deepEqual(await readDigestFeed(mit),[]);
});

test('digest blocks private DNS answers before HTTP',async t=>{
 const {calls}=offline(t,'',{ip:'10.0.0.2'});
 await assert.rejects(readDigestFeed(mit),{code:'source_not_allowed'});
 assert.equal(calls.length,0);
});

test('digest does not retry a rate-limited publisher',async t=>{
 const {calls}=offline(t,'',{status:429});
 await assert.rejects(readDigestFeed(arxiv),{code:'source_rate_limited'});
 assert.equal(calls.length,1);
});
}
