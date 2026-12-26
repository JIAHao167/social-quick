// Pure projection of a single public GitHub REST response. The caller owns
// pacing, transport and all I/O. Never follow homepage, asset or API links.
const pageSize=25;
const repository=/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?\/(?!\.{1,2}$)[a-z0-9_.-]{1,100}$/i;
const sensitive=/\b(?:github_pat_|gh[opusr]_|glpat-|sk-)[a-z0-9_-]{12,}|\bbearer\s+\S+|\b(?:token|secret|password|api[_-]?key)\s*[:=]|\b[\w.+-]+@[\w.-]+\.\w+|\b\d{10,}\b/i;
const controls=/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/;
const object=v=>v!==null && typeof v==='object' && !Array.isArray(v);
const repoOK=s=>typeof s==='string' && repository.test(s) && !sensitive.test(s);
const clip=(s,n)=>s.slice(0,n).toWellFormed();

function check(ok,code='source_invalid_response') {
  if(!ok) throw Object.assign(new Error(code),{code});
}

export function githubURL(options) {
  const denied='source_not_allowed';
  check(object(options) && Object.getPrototypeOf(options)===Object.prototype && Object.keys(options).length===1,denied);
  if(Object.hasOwn(options,'repo')) {
    check(repoOK(options.repo),denied);
    return 'https://api.github.com/repos/'+options.repo.toLowerCase()+'/releases?per_page='+pageSize;
  }
  const q=options.query;
  check(Object.hasOwn(options,'query') && typeof q==='string' && q.length<=100 &&
    /^[a-z0-9][a-z0-9 ._+#-]*$/i.test(q) && /[a-z]/i.test(q) && !sensitive.test(q),denied);
  const phrase=q.trim().replace(/ +/g,' ').toLowerCase();
  const params=new URLSearchParams({
    q:'"'+phrase+'" in:name,description,topics is:public archived:false',
    sort:'updated',order:'desc',per_page:String(pageSize)
  });
  return 'https://api.github.com/search/repositories?'+params;
}

function instant(value) {
  if(value==null) return null;
  check(typeof value==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,19)===value.slice(0,19));
  return new Date(value).toISOString();
}

function snippet(value) {
  if(value==null) return {body:'',quote:null};
  check(typeof value==='string');
  // Quoted text must remain a literal fragment. Exclude contact details,
  // remote links, HTML and contributor handles before projecting any text.
  const parts=value.slice(0,12000).split(/\r?\n|https?:\/\/\S+|<[^>\n]{1,1024}>|[\w.+-]{1,128}@[\w.-]+|@\w[\w-]*/i)
    .map(s=>s.trim()).filter(s=>s && !controls.test(s) && !sensitive.test(s) && /[\p{L}\p{N}]/u.test(s));
  return {body:clip(parts.join(' '),1800),quote:parts.length?clip(parts[0],100):null};
}

function project(row,at) {
  const repo=row.full_name;
  check(repoOK(repo) && row.html_url==='https://github.com/'+repo);
  check(row.private===false && (row.visibility==null || row.visibility==='public'));
  if(row.archived || row.disabled || row.fork) return null;
  const {body,quote}=snippet(row.description);
  const tags=row.topics??[];
  check(Array.isArray(tags) && tags.length<=100);
  const topics=[...new Set(tags.filter(t=>typeof t==='string' && /^[a-z0-9-]{1,50}$/i.test(t) && !sensitive.test(t)))].sort().slice(0,20);
  const language=typeof row.language==='string' && /^[\p{L}\d +.#_()-]{1,60}$/u.test(row.language) &&
    !sensitive.test(row.language)?row.language:null;
  const licenseId=row.license?.spdx_id;
  const license=typeof licenseId==='string' && /^[\w.+-]{1,80}$/.test(licenseId) &&
    !['NOASSERTION','NONE'].includes(licenseId) && !sensitive.test(licenseId)?licenseId:null;
  const stars=row.stargazers_count??null;
  check(stars===null || (Number.isSafeInteger(stars) && stars>=0));
  // Only descriptive fields enter the content fingerprint. Neither push
  // timestamps nor popularity counters make an existing project a new item.
  const text=clip([body,topics.length?'主题标签 '+topics.join(' '):'',language,license].filter(Boolean).join(' · '),2000);
  return {kind:'feed',source:'GitHub',title:repo,url:row.html_url,body:text,quote,
    publishedAt:instant(row.created_at),capturedAt:at,deadline:null,author:repo.split('/')[0],
    coverage:'公开仓库元数据，未核读代码或 README',
    quality:(Math.min(4,Math.ceil(body.length/70)) + Number(!!topics.length) + Number(!!language) + Number(!!license))/10,
    academic:{type:'repository',repo,updatedAt:instant(row.updated_at),pushedAt:instant(row.pushed_at),
      stars,language,license,topics,tag:null,prerelease:null}};
}

function release(row,at,repo) {
  if(row.draft===true) return null;
  check(row.draft===false && typeof row.prerelease==='boolean');
  const publishedAt=instant(row.published_at);
  const tag=row.tag_name;
  check(publishedAt && typeof tag==='string' && tag.length<=160 && !sensitive.test(tag) &&
    tag.split('/').every(s=>/^[a-z0-9_+-][a-z0-9._+-]*$/i.test(s)));
  const link=row.html_url;
  check(typeof link==='string' && link.length<=1024 && link.startsWith('https://github.com/'));
  const path=link.slice('https://github.com/'.length);
  const name=path.split('/').slice(0,2).join('/');
  check(repoOK(name) && name.toLowerCase()===repo.toLowerCase());
  const prefix=name+'/releases/';
  const target=path.slice(prefix.length);
  check(path.startsWith(prefix) && [tag,'tag/'+tag,'tag/'+encodeURIComponent(tag)].includes(target));
  const {body,quote}=snippet(row.body);
  const heading=snippet(row.name).body;
  const title=clip(name+' · '+tag+(heading && heading!==tag?' · '+heading:''),200);
  return {kind:'feed',source:'GitHub Releases',title,url:link,body,quote,
    publishedAt,capturedAt:at,deadline:null,author:name.split('/')[0],
    coverage:row.prerelease?'公开预发布说明，未核读代码或附件':'公开版本说明，未核读代码或附件',
    quality:(Math.min(5,Math.ceil(body.length/120)) + 1)/10,
    academic:{type:'release',repo:name,updatedAt:instant(row.updated_at),pushedAt:null,stars:null,
      language:null,license:null,topics:[],tag,prerelease:row.prerelease}};
}

export function parseGithub(raw,capturedAt,options) {
  githubURL(options);
  const at=instant(capturedAt);
  check(at && typeof raw==='string' && Buffer.byteLength(raw,'utf8')<=2000000);
  let document;
  try {document=JSON.parse(raw);} catch {check(false);}
  const search=Object.hasOwn(options,'query');
  if(search) {
    check(object(document) && !document.message && !document.errors && Array.isArray(document.items) && typeof document.incomplete_results==='boolean' &&
      Number.isSafeInteger(document.total_count) && document.total_count>=document.items.length);
    check(!document.incomplete_results && (!document.total_count || document.items.length>0),'source_incomplete');
  }
  const rows=search?document.items:document;
  check(Array.isArray(rows) && rows.length<=pageSize);
  const seen=new Set(),result=[];
  for(const row of rows) {
    check(object(row));
    const item=search?project(row,at):release(row,at,options.repo);
    if(!item) continue;
    const key=item.academic.repo.toLowerCase()+'#'+(item.academic.tag??'');
    if(!seen.has(key)) result.push(item);
    seen.add(key);
  }
  return result;
}
