import {AccessError,fetchPublicDocument,validatePublicSource,publicSourceRegistry} from './social-digest-feed-http.mjs';
import {validateSourceUrl} from './source-url.mjs';

// A subscription selects a reviewed route. It cannot provide credentials,
// override the access review, or turn an article URL into a network request.
function reviewedFeed(value){
 const denied=()=>new AccessError('source_not_allowed','Select an enabled free feed from social-digest-feed-sources.json');
 if(typeof value!=='string'||value.length>2048||!/^https:\/\/[^/?#@\\\s]+\//i.test(value)||/[?#\\\s\x00-\x1f\x7f]/.test(value))throw denied();
 let href;
 try{href=validateSourceUrl(value).href;}catch{throw denied();}
 const source=publicSourceRegistry.sources.find(s=>s.kind==='feed'&&s.url===href);
 if(!source)throw denied();
 validatePublicSource(source);
 return source;
}

export function validateDigestFeed(url){
 return reviewedFeed(url).url;
}

function articleUrl(value,publisher){
 // parsePublicFeed already validates each entry. Keep only public HTTPS
 // references on the publisher's host (arXiv publishes on a separate root).
 const link=validateSourceUrl(value);
 if(link.hostname!==publisher&&!(publisher==='rss.arxiv.org'&&link.hostname==='arxiv.org'))return null;
 if(link.protocol!=='https:'||link.href.includes('?')||link.href.length>2048)return null;
 link.hash='';
 return link.href;
}

const clip=(text,max)=>text.replace(/[\s\x00-\x1f\x7f]+/g,' ').trim().slice(0,max).toWellFormed();

// The caller reserves the request and enforces the registry cooldown.
// This path reads one feed document, never follows links or pagination.
export async function readDigestFeed(url,{signal}={}){
 const source=reviewedFeed(url);
 if(signal?.aborted)throw new AccessError('source_cancelled','Feed request cancelled');
 // Avoid any network access if this optional parser is unavailable.
 const {parsePublicFeed}=await import('./social-digest-feed-parser.mjs').catch(error=>{
  if(error.code!=='ERR_MODULE_NOT_FOUND')throw error;
  throw new AccessError('feed_parser_unavailable','Public feed reads require linkedom@0.18.15 in the skill directory. Offline digests need no dependencies.');
 });
 if(signal?.aborted)throw new AccessError('source_cancelled','Feed request cancelled');
 const receipt=await fetchPublicDocument(source,{signal});
 if(receipt.url!==source.url||receipt.decodingLossDetected)throw new AccessError('source_invalid_response','Invalid feed capture');
 const feed=parsePublicFeed(receipt.raw,{url:source.url,contentType:receipt.contentType,limit:30});
 const publisher=new URL(source.url).hostname,seen=new Set(),items=[];
 for(const entry of feed.entries){
  const url=articleUrl(entry.url,publisher),title=clip(entry.title,200);
  if(!url||!title||url===source.url||seen.has(url))continue;
  seen.add(url);
  const body=clip(entry.body,2000),author=clip(entry.authors.map(a=>a.name).join(', '),100)||null;
  // A bounded proxy for available evidence, never a claim of verified quality.
  const quality=(Math.min(4,Math.floor(body.length/80))+(body?1:0)+(author?1:0)+(entry.publishedAt?1:0))/10;
  items.push({kind:'feed',title,url,body,quote:clip(body,100)||null,publishedAt:entry.publishedAt,
   capturedAt:receipt.capturedAt,author,deadline:null,quality,
   coverage:body?entry.bodyScope:'title_only',source:source.name});
 }
 // A feed full of rejected links is a failed read, not a verified quiet day.
 if(feed.reportedEntries&&!items.length)throw new AccessError('source_invalid_response','No usable feed entries');
 return items;
}
