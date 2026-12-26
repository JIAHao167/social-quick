// Portable feed-only subset of public-http.mjs and verification.mjs.
import {lookup} from 'node:dns/promises';
import {request} from 'node:https';
import {validateSourceUrl} from './source-url.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export class AccessError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
export const publicSourceRegistry=JSON.parse(readFileSync(new URL('./social-digest-feed-sources.json',import.meta.url),'utf8'));

export function decodeDocument(bytes,contentType){
 const header=/charset\s*=\s*["']?([^\s;"']+)/i.exec(contentType??'')?.[1];
 const meta=/<meta[^>]+charset\s*=\s*["']?([^\s;"'/>]+)/i.exec(bytes.subarray(0,8192).toString('latin1'))?.[1];
 const encoding=bytes.subarray(0,3).equals(Buffer.from([239,187,191]))?'utf-8':header??meta??'utf-8';
 let html;try{html=new TextDecoder(encoding,{fatal:true}).decode(bytes);}catch{throw new AccessError('source_encoding_error','');}
 return {html,encoding,decodingLossDetected:html.includes('\uFFFD')};
}
export function publicIPv4(ip){
 const p=ip.split('.').map(Number);if(p.length!==4||p.some(x=>!Number.isInteger(x)||x<0||x>255))return false;
 const [a,b,c]=p;return !(a===0||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&(b===168||b===0||b===2)||a===100&&b>=64&&b<=127||a===198&&(b===18||b===19||b===51&&c===100)||a===203&&b===0&&c===113);
}
export function validatePublicSource(source){
 if(!source||source.kind!=='feed'||source.enabled!==true||source.costCny!==0||source.credentials!=='none'||source.accessReview?.status!=='allowed')throw new AccessError('source_not_allowed','Source must have a reviewed free public route');
 const url=validateSourceUrl(source.url);
 if(url.protocol!=='https:'||url.search||url.hash||source.accessReview?.robots==='disallow'||!source.accessReview?.evidence?.length)throw new AccessError('source_not_allowed','');
 if(!Number.isInteger(source.minIntervalMs)||source.minIntervalMs<3000)throw new AccessError('source_not_allowed','');
 return url;
}
// Pinned public IPv4, TLS hostname verification, bounded response, no redirects,
// credentials, automatic subresources, decompression, or retry.
export async function fetchPublicDocument(source,{signal,timeoutMs=15000}={}){
 const url=validatePublicSource(source),controller=new AbortController(),abort=()=>controller.abort();
 signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)controller.abort();
 const timer=setTimeout(abort,timeoutMs);let addresses;
 try{
  addresses=await Promise.race([lookup(url.hostname,{all:true,family:4}),new Promise((_,reject)=>{if(controller.signal.aborted)reject(new AccessError('source_cancelled',''));else controller.signal.addEventListener('abort',()=>reject(new AccessError('source_timeout','')),{once:true});})]);
  if(!addresses.length||addresses.some(a=>!publicIPv4(a.address)))throw new AccessError('source_not_allowed','');
  return await new Promise((resolve,reject)=>{
   const req=request(url,{method:'GET',agent:false,signal:controller.signal,headers:{'User-Agent':'GPT-Information-Discovery/0.7 (bounded public reader)','Accept':'application/rss+xml,application/atom+xml,application/feed+json,application/xml,text/xml,application/json','Accept-Encoding':'identity'},lookup:(_h,o,cb)=>o?.all?cb(null,[{address:addresses[0].address,family:4}]):cb(null,addresses[0].address,4)},res=>{
    const code=res.statusCode,contentType=res.headers['content-type']??'';
    if(code!==200){res.destroy();const error=new AccessError(code===429?'source_rate_limited':code===401||code===403?'source_forbidden':'source_http_error','');error.diagnostics={httpStatus:code,retryAfter:res.headers['retry-after']??null,redirectFollowed:false};reject(error);return;}
    const accepted=/^(application\/(rss\+xml|atom\+xml|feed\+json|xml|json)|text\/xml)(;|$)/i;
    if(!accepted.test(contentType)||res.headers['content-encoding']&&!/^identity$/i.test(res.headers['content-encoding'])){res.destroy();reject(new AccessError('source_content_type',''));return;}
    if(/(?:^|,)\s*(?:no-store|private)\b/i.test(res.headers['cache-control']??'')){res.destroy();reject(new AccessError('source_cache_forbidden','Source prohibits this persistent capture route'));return;}
    const chunks=[];let size=0;
    res.on('data',c=>{size+=c.length;if(size>1000000){req.destroy();reject(new AccessError('source_size_limit',''));}else chunks.push(c);});
    res.on('end',()=>{try{const bytes=Buffer.concat(chunks),decoded=decodeDocument(bytes,contentType);resolve({url:url.href,raw:decoded.html,encoding:decoded.encoding,decodingLossDetected:decoded.decodingLossDetected,contentType,bytes:size,sha256:sha(bytes),capturedAt:new Date().toISOString(),transport:'pinned_free_public_https',cacheControl:res.headers['cache-control']??null,etag:res.headers.etag??null,lastModified:res.headers['last-modified']??null,httpStatus:200,credentialsSent:false,redirectFollowed:false});}catch(e){reject(e);}});
    res.on('error',()=>reject(new AccessError('source_network_error','')));
   });
   req.on('error',()=>reject(new AccessError(controller.signal.aborted?(signal?.aborted?'source_cancelled':'source_timeout'):'source_network_error','')));req.end();
  });
 }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}
