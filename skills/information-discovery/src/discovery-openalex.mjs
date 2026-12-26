// Pure OpenAlex projection. No downloads, following links, keys or pagination.
// https://developers.openalex.org/guides/authentication
const pageSize=25, archive='S4306400194';
const fields='id,title,publication_date,authorships,locations,abstract_inverted_index';
const object=v=>v!==null && typeof v==='object' && !Array.isArray(v);
const clip=(s,n)=>s.slice(0,n).toWellFormed();
const sensitive=/\b(?:github_pat_|gh[opusr]_|glpat-|sk-)[a-z0-9_-]{12,}|\bbearer\s+\S+|\b(?:token|secret|password|api[_-]?key)\s*[:=]|\b[\w.+-]+@[\w.-]+\.\w+|\b\d{10,}\b/i;
const controls=/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/;
function check(ok,code='source_invalid_response'){
  if(!ok)throw Object.assign(new Error(code),{code});
}

export function openalexURL(options){
  const denied='source_not_allowed';
  check(object(options) && Object.getPrototypeOf(options)===Object.prototype &&
    Object.keys(options).length===1 && Object.hasOwn(options,'query'),denied);
  const q=options.query;
  check(typeof q==='string' && q.length<=100 && /^[a-z0-9][a-z0-9 ._+#-]*$/i.test(q) &&
    /[a-z]/i.test(q) && !sensitive.test(q),denied);
  const phrase=q.trim().replace(/ +/g,' ');
  const params=new URLSearchParams({
    filter:'has_abstract:true,is_oa:true,locations.source.id:'+archive+',title_and_abstract.search:"'+phrase+'"',
    sort:'publication_date:desc',per_page:String(pageSize),select:fields
  });
  return 'https://api.openalex.org/works?'+params;
}

function capture(value){
  check(typeof value==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,19)===value.slice(0,19));
  return new Date(value).toISOString();
}

function publicationDay(v){
  if(v==null)return null;
  check(typeof v==='string' && /^\d{4}-\d\d-\d\d$/.test(v) &&
    Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v);
  return v;
}

function paperLocation(row){
  check(Array.isArray(row.locations));
  const ids=new Set();
  let first=false;
  for(const [i,loc] of row.locations.entries()){
    if(loc?.source?.id!=='https://openalex.org/'+archive || typeof loc.landing_page_url!=='string') continue;
    const match=/^https?:\/\/arxiv\.org\/abs\/(\d{2}(?:0[1-9]|1[0-2])\.\d{4,5})(?:v[1-9]\d{0,5})?$/.exec(loc.landing_page_url);
    if(!match)continue;
    ids.add(match[1]);
    if(i===0)first=true;
  }
  check(ids.size===1);
  return {id:[...ids][0],first};
}

// No inferred repository from project sites, author names or paper titles.
function repoHint(words){
  const repos=new Map();
  for(const word of words){
    const match=/^[([]?https:\/\/github\.com\/([a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?\/[a-z0-9_-][a-z0-9_.-]{0,99})\/?[)\],;:]?\.?$/i.exec(word);
    if(!match)continue;
    const repo=match[1].replace(/\.$/,'').replace(/\.git$/i,'');
    if(!sensitive.test(repo) && !/^(?:orgs|users|settings|topics|search|marketplace|sponsors|features)\//i.test(repo))
      repos.set(repo.toLowerCase(),repo);
  }
  return repos.size===1?[...repos.values()][0]:null;
}

// Each original position must occur exactly once. Reject malformed abstracts
// before allocating against untrusted indices or constructing an excerpt.
function abstract(index){
  check(object(index));
  const words=[];
  let count=0,bytes=0;
  for(const [word,positions] of Object.entries(index)){
    check(word && word.length<=2048 && !/\s/.test(word) && !controls.test(word) && word.isWellFormed() &&
      Array.isArray(positions) && positions.length>0);
    for(const n of positions){
      check(Number.isInteger(n) && n>=0 && n<10000 && words[n]===undefined);
      bytes+=word.length;
      check(bytes<=100000);
      words[n]=word;
      count++;
    }
  }
  check(count>0 && words.length===count);
  const parts=words.map(w=>/https?:\/\/|www\.|github\.(?:io|com)\//i.test(w)?'\n':w)
    .join(' ').split(/\n|<[^>]{1,1024}>/)
    .map(x=>x.trim()).filter(x=>x && !sensitive.test(x) && /[\p{L}\p{N}]/u.test(x));
  check(parts.length>0);
  return {body:clip(parts.join(' '),2000),quote:clip(parts[0],100),repoHint:repoHint(words)};
}

function paper(row,capturedAt){
  check(object(row) && typeof row.id==='string' && /^https:\/\/openalex\.org\/W[1-9]\d{0,19}$/.test(row.id));
  const {id,first}=paperLocation(row);
  check(typeof row.title==='string' && row.title.length<=4096 && row.title.trim() &&
    row.title.isWellFormed() && !controls.test(row.title) && !sensitive.test(row.title) && !/https?:\/\/|<[^>]*>/i.test(row.title));
  const title=clip(row.title.trim(),200);
  const {body,quote,repoHint}=abstract(row.abstract_inverted_index);
  const by=row.authorships??[];
  check(Array.isArray(by) && by.length<=500);
  const names=by.map(a=>a?.author?.display_name).filter(s=>typeof s==='string' && s.length<=200 &&
    s.trim() && !controls.test(s) && !sensitive.test(s) && !/[<>@]|https?:\/\//i.test(s));
  const author=clip(names.join(', '),100)||null;
  // A combined journal/preprint record can have the journal's publication day,
  // even one in the future. This index provides no arXiv submission/revision time.
  const indexPublishedDate=publicationDay(row.publication_date);
  const publishedAt=first && indexPublishedDate && indexPublishedDate<=capturedAt.slice(0,10)
    ? indexPublishedDate+'T00:00:00.000Z' : null;
  const quality=(Math.min(4,Math.floor(body.length/80))+1+Number(!!author)+Number(!!publishedAt))/10;
  return {kind:'feed',source:'OpenAlex',title,url:'https://arxiv.org/abs/'+id,body,quote,
    publishedAt,capturedAt,author,deadline:null,quality,
    coverage:'OpenAlex 索引标题和摘要，日期为索引所列出版日，arXiv 首发及全文未核验',
    academic:{type:'paper',id,version:null,category:null,updatedAt:null,provider:'openalex',
      indexUrl:row.id,indexPublishedDate,repoHint}};
}

export function parseOpenAlex(raw,capturedAt,options){
  openalexURL(options);
  const at=capture(capturedAt);
  check(typeof raw==='string' && Buffer.byteLength(raw,'utf8')<=2000000);
  let doc;
  try{doc=JSON.parse(raw);}catch{check(false);}
  check(object(doc) && !doc.error && !doc.errors && !doc.message && object(doc.meta) &&
    doc.meta.page===1 && doc.meta.per_page===pageSize && Array.isArray(doc.results) &&
    Number.isSafeInteger(doc.meta.count) && doc.meta.count>=doc.results.length &&
    doc.results.length<=pageSize && (doc.meta.count===0 || doc.results.length>0));
  const seen=new Set(),items=[];
  for(const row of doc.results){
    try{
      const item=paper(row,at);
      if(!seen.has(item.academic.id))items.push(item);
      seen.add(item.academic.id);
    }catch(error){
      if(error.code!=='source_invalid_response')throw error;
    }
  }
  check(items.length || !doc.results.length);
  return items;
}
