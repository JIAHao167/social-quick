// Portable parser subset of public-feeds.mjs. Loaded only for opted-in feed reads.
import {DOMParser,parseHTML} from 'linkedom';
import {AccessError} from './social-digest-feed-http.mjs';
import {validateSourceUrl} from './source-url.mjs';

const fail=()=>{throw new AccessError('source_invalid_response','Invalid or unsupported feed');};
const local=node=>(node.localName??node.nodeName??'').split(':').at(-1);
const children=(node,name)=>[...node.children].filter(n=>local(n)===name);
const child=(node,name)=>children(node,name)[0];
const text=(node,name)=>child(node,name)?.textContent?.trim()??'';
const date=value=>typeof value==='string'&&/(Z|[+-]\d{2}:?\d{2}|GMT|UTC)$/i.test(value.trim())&&Number.isFinite(Date.parse(value))?new Date(value).toISOString():null;
function url(value,base){if(typeof value!=='string'||!value.trim())return null;try{return validateSourceUrl(new URL(value,base).href).href;}catch{return null;}}
function plain(value){const {document}=parseHTML('<html><body>'+value+'</body></html>');for(const n of document.querySelectorAll('script,style,iframe,object'))n.remove();return document.body.textContent.trim();}
function validateXml(xml){
 if(/<!DOCTYPE|<!ENTITY/i.test(xml))fail();
 const tokens=xml.match(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<\/?[A-Za-z_][\w:.-]*(?:"[^"]*"|'[^']*'|[^'">])*\/?\s*>|[^<]+/g)??[];
 if(tokens.join('')!==xml||tokens.length>30000)fail();
 const stack=[];let roots=0;
 for(const token of tokens){
  if(token.startsWith('<!--')||token.startsWith('<?'))continue;
  if(token.startsWith('<![CDATA[')){if(!stack.length)fail();continue;}
  if(!token.startsWith('<')){if(!stack.length&&token.trim())fail();continue;}
  const name=/^<\/?([\w:.-]+)/.exec(token)?.[1];if(!name)fail();
  if(token.startsWith('</')){if(stack.pop()!==name)fail();}
  else {if(!stack.length)roots++;if(!/\/\s*>$/.test(token))stack.push(name);if(stack.length>64)fail();}
 }
 if(stack.length||roots!==1)fail();
}
function entry(raw,feedUrl,index){
 const link=url(raw.url,feedUrl);
 if(!link||!raw.id||typeof raw.title!=='string')return null;
 const body=raw.html?plain(raw.body??''):String(raw.body??'');
 if(body.length>200000)fail();
 const authors=(raw.authors??[]).filter(a=>typeof a?.name==='string'&&a.name.trim()).map(a=>({name:a.name.slice(0,300),url:a.url?url(a.url,feedUrl):null})).slice(0,50);
 const result={id:String(raw.id),url:link,title:raw.title.slice(0,2000),body,authors,publishedAt:date(raw.publishedAt),updatedAt:date(raw.updatedAt),categories:(raw.categories??[]).filter(x=>typeof x==='string').slice(0,50),declaredRights:typeof raw.rights==='string'?raw.rights:null,bodyScope:raw.summary?'feed_summary_only':'feed_entry_only',articleComplete:false,sourceIndex:index};
 return result;
}
export function parsePublicFeed(raw,{url:feedUrl,contentType='',limit=30}={}){
 validateSourceUrl(feedUrl);
 if(typeof raw!=='string'||Buffer.byteLength(raw)>1000000||!Number.isInteger(limit)||limit<1||limit>500)fail();
 raw=raw.replace(/^\uFEFF/,'').trim();let title='',format='',items=[],nextUrl=null;
 if(raw.startsWith('{')){
  let doc;try{doc=JSON.parse(raw);}catch{fail();}
  if(!['https://jsonfeed.org/version/1','https://jsonfeed.org/version/1.1'].includes(doc.version)||typeof doc.title!=='string'||!Array.isArray(doc.items)||doc.items.length>5000)fail();
  title=doc.title;format='json_feed';nextUrl=doc.next_url?url(doc.next_url,feedUrl):null;
  items=doc.items.map(i=>({id:i.id,url:i.url??i.external_url,title:i.title??'',body:i.content_text??i.content_html??i.summary??'',html:!i.content_text&&!!i.content_html,summary:!i.content_text&&!i.content_html,authors:i.authors??(i.author?[i.author]:doc.authors??[]),publishedAt:i.date_published,updatedAt:i.date_modified,categories:i.tags}));
 }else{
  validateXml(raw);const doc=new DOMParser().parseFromString(raw,'text/xml'),root=doc.documentElement;
  if(local(root)==='rss'&&root.getAttribute('version')==='2.0'){
   const channel=child(root,'channel');if(!channel)fail();title=text(channel,'title');format='rss2';
   items=children(channel,'item').map(i=>({id:text(i,'guid')||text(i,'link'),url:text(i,'link'),title:text(i,'title'),body:text(i,'encoded')||text(i,'description'),html:true,summary:!text(i,'encoded'),authors:[{name:text(i,'creator')||text(i,'author')}],publishedAt:text(i,'pubDate'),updatedAt:text(i,'updated'),categories:children(i,'category').map(c=>c.textContent)}));
  }else if(local(root)==='feed'&&(root.getAttribute('xmlns')==='http://www.w3.org/2005/Atom'||root.getAttribute('xmlns:atom')==='http://www.w3.org/2005/Atom')){
   title=text(root,'title');format='atom';nextUrl=url(children(root,'link').find(l=>l.getAttribute('rel')==='next')?.getAttribute('href')??'',feedUrl);
   const authors=node=>{const standard=children(node,'author').map(a=>({name:text(a,'name'),url:text(a,'uri')||null}));return standard.length?standard:children(node,'creator').map(a=>({name:a.textContent.trim(),url:null}));};
   items=children(root,'entry').map(i=>{const content=child(i,'content')??child(i,'summary'),type=content?.getAttribute('type')??'text';return {id:text(i,'id'),url:children(i,'link').find(l=>['alternate',null].includes(l.getAttribute('rel')))?.getAttribute('href'),title:text(i,'title'),body:content?.getAttribute('src')?'':type==='xhtml'?content?.innerHTML:content?.textContent??'',html:['html','xhtml'].includes(type),summary:!child(i,'content'),authors:authors(i).length?authors(i):authors(root),publishedAt:text(i,'published'),updatedAt:text(i,'updated'),rights:text(i,'rights')||null,categories:children(i,'category').map(c=>c.getAttribute('term'))};});
  }else fail();
 }
 if(items.length>5000)fail();const parsed=items.map((i,n)=>entry(i,feedUrl,n)),valid=parsed.filter(Boolean),unique=[...new Map(valid.map(i=>[i.id,i])).values()];
 return {format,title,feedUrl,entries:unique.slice(0,limit),returned:Math.min(unique.length,limit),reportedEntries:items.length,invalidEntries:parsed.filter(x=>!x).length,duplicatesRemoved:valid.length-unique.length,truncated:unique.length>limit,nextUrl:nextUrl===feedUrl?null:nextUrl,paginationFollowed:false,scope:'current_feed_document_only',contentType};
}
