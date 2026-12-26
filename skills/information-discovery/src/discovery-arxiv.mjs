// Public search/Atom decoding only. The caller owns request accounting,
// throttling and transport. Never follow article URLs or embedded content.
// https://info.arxiv.org/help/api/user-manual.html
// Category codes from https://arxiv.org/category_taxonomy
const categoriesAllowed=new Set(`cs.AI cs.AR cs.CC cs.CE cs.CG cs.CL cs.CR cs.CV cs.CY cs.DB
cs.DC cs.DL cs.DM cs.DS cs.ET cs.FL cs.GL cs.GR cs.GT cs.HC
cs.IR cs.IT cs.LG cs.LO cs.MA cs.MM cs.MS cs.NA cs.NE cs.NI
cs.OH cs.OS cs.PF cs.PL cs.RO cs.SC cs.SD cs.SE cs.SI cs.SY
econ.EM econ.GN econ.TH eess.AS eess.IV eess.SP eess.SY math.AC math.AG math.AP
math.AT math.CA math.CO math.CT math.CV math.DG math.DS math.FA math.GM math.GN
math.GR math.GT math.HO math.IT math.KT math.LO math.MG math.MP math.NA math.NT
math.OA math.OC math.PR math.QA math.RA math.RT math.SG math.SP math.ST astro-ph.CO
astro-ph.EP astro-ph.GA astro-ph.HE astro-ph.IM astro-ph.SR cond-mat.dis-nn cond-mat.mes-hall cond-mat.mtrl-sci cond-mat.other cond-mat.quant-gas
cond-mat.soft cond-mat.stat-mech cond-mat.str-el cond-mat.supr-con gr-qc hep-ex hep-lat hep-ph hep-th math-ph
nlin.AO nlin.CD nlin.CG nlin.PS nlin.SI nucl-ex nucl-th physics.acc-ph physics.ao-ph physics.app-ph
physics.atm-clus physics.atom-ph physics.bio-ph physics.chem-ph physics.class-ph physics.comp-ph physics.data-an physics.ed-ph physics.flu-dyn physics.gen-ph
physics.geo-ph physics.hist-ph physics.ins-det physics.med-ph physics.optics physics.plasm-ph physics.pop-ph physics.soc-ph physics.space-ph quant-ph
q-bio.BM q-bio.CB q-bio.GN q-bio.MN q-bio.NC q-bio.OT q-bio.PE q-bio.QM q-bio.SC q-bio.TO
q-fin.CP q-fin.EC q-fin.GN q-fin.MF q-fin.PM q-fin.PR q-fin.RM q-fin.ST q-fin.TR stat.AP
stat.CO stat.ME stat.ML stat.OT stat.TH`.split(/\s+/));
const check=(ok,code='source_invalid_response')=>{
  if(!ok) throw Object.assign(new Error(code),{code});
};
const input=ok=>check(ok,'source_not_allowed');
const sensitive=/\b(?:github_pat_|gh[opusr]_|glpat-|sk-)[a-z0-9_-]{12,}|\bbearer\s+\S+|\b\d{10,}\b/i;

export function arxivURL(options) {
  input(options && Object.getPrototypeOf(options)===Object.prototype &&
    Object.hasOwn(options,'query') && Object.keys(options).every(k=>k==='query' || k==='categories'));
  const {query,categories=[]}=options;
  input(typeof query==='string' && query.length<=120 && !sensitive.test(query) && /^[a-zA-Z0-9 ._+'/-]+$/.test(query) &&
    /[a-zA-Z]/.test(query) && Array.isArray(categories) && categories.length<=5);
  const terms=[...new Set(categories)].sort();
  input(terms.every(c=>categoriesAllowed.has(c)));
  const phrase='"'+query.trim().replace(/ +/g,' ')+'"';
  const filter=terms.length?' AND ('+terms.map(c=>'cat:'+c).join(' OR ')+')':'';
  const url=new URL('https://export.arxiv.org/api/query');
  url.search=new URLSearchParams({search_query:'(ti:'+phrase+' OR abs:'+phrase+')'+filter,
    start:'0',max_results:'25',sortBy:'lastUpdatedDate',sortOrder:'descending'});
  return url.href;
}

export function arxivRSSURL(options) {
  input(options && Object.getPrototypeOf(options)===Object.prototype &&
    Object.keys(options).length===1 && Object.hasOwn(options,'category') && categoriesAllowed.has(options.category));
  return 'https://rss.arxiv.org/atom/'+options.category;
}

const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};
function unescapeXML(text) {
  return text.replace(/&(?:#x[0-9a-fA-F]{1,6};|#\d{1,7};|[a-z]+;)?/g,key=>{
    check(key.endsWith(';'));
    const t=key.slice(1,-1);
    if(Object.hasOwn(entities,t))return entities[t];
    check(t[0]==='#');
    const cp=t[1]==='x'?parseInt(t.slice(2),16):Number(t.slice(1));
    check((cp>=32 || [9,10,13].includes(cp)) && cp<=0x10ffff &&
      !(cp>=0xd800 && cp<=0xdfff) && cp!==0xfffe && cp!==0xffff);
    return String.fromCodePoint(cp);
  });
}
const atom='http://www.w3.org/2005/Atom';
const search='http://a9.com/-/spec/opensearch/1.1/';
const arxiv='http://arxiv.org/schemas/atom';
const dc='http://purl.org/dc/elements/1.1/';

// A strict XML subset for arXiv Atom. Sticky tokens consume every byte, with
// limits on document size, nesting, attributes and nodes. Reject DTDs, custom
// entities and processing instructions. No DOM, scripts, or network access.
function parseFeed(raw,limit) {
  check(typeof raw==='string' && Buffer.byteLength(raw)<=limit &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/.test(raw) && raw.isWellFormed());
  const xml=raw.trim().replace(/^<\?xml\s+[^<>?]*\?>/,'');
  const doc={children:[],ns:new Map()}, stack=[doc];
  const open=/<([a-zA-Z_][\w.:-]*)/y, close=/<\/([a-zA-Z_][\w.:-]*)\s*>/y;
  const attr=/\s+([a-zA-Z_][\w.:-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y, end=/\s*(\/?)>/y;
  let i=0,nodes=0;
  function take(pattern) {
    pattern.lastIndex=i;
    const m=pattern.exec(xml);
    if(m)i=pattern.lastIndex;
    return m;
  }
  while(i<xml.length) {
    const parent=stack.at(-1);
    if(xml.startsWith('<!--',i)) {
      const stop=xml.indexOf('--',i+4);
      check(stop>=0 && xml[stop+2]==='>');i=stop+3;continue;
    }
    if(xml.startsWith('<![CDATA[',i)) {
      const stop=xml.indexOf(']]>',i+9);
      check(stop>=0 && parent!==doc);
      parent.text+=xml.slice(i+9,stop);i=stop+3;continue;
    }
    if(xml[i]!=='<') {
      let stop=xml.indexOf('<',i);
      if(stop<0)stop=xml.length;
      const value=xml.slice(i,stop);
      check(!value.includes(']]>') && (parent!==doc || !value.trim()));
      if(parent!==doc)parent.text+=unescapeXML(value);
      i=stop;continue;
    }
    const closing=take(close);
    if(closing){check(parent.tag===closing[1]);stack.pop();continue;}
    const start=take(open);
    check(start && ++nodes<=35000 && stack.length<=16);
    const tag=start[1],attrs=new Map(),ns=new Map(parent.ns);
    let m;
    while((m=take(attr))) {
      const name=m[1],value=unescapeXML(m[2]??m[3]);
      check(attrs.size<32 && !attrs.has(name));
      attrs.set(name,value);
      if(name==='xmlns')ns.set('',value);
      if(name.startsWith('xmlns:'))ns.set(name.slice(6),value);
    }
    const closed=take(end);
    check(closed);
    const parts=tag.split(':'),name=parts.pop(),scope=ns.get(parts[0]??'');
    check(parts.length<=1 && name && (!parts.length || scope));
    const node={ns,scope,tag,name,attrs,text:'',children:[]};
    parent.children.push(node);
    if(!closed[1])stack.push(node);
  }
  const [feed]=doc.children;
  check(stack.length===1 && doc.children.length===1 && feed.name==='feed' && feed.scope===atom);
  return feed;
}

const children=(node,name,scope=atom)=>node.children.filter(c=>c.scope===scope && c.name===name);
const clip=(value,max)=>value.replace(/\s+/g,' ').trim().slice(0,max).toWellFormed();
function field(node,name,scope=atom) {
  const matches=children(node,name,scope);
  check(matches.length<=1 && !matches[0]?.children.length);
  return matches[0]?.text.trim() || '';
}
function stamp(value) {
  check(typeof value==='string' && /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value.slice(0,10)).toISOString().slice(0,10)===value.slice(0,10));
  return new Date(value).toISOString();
}

// Atom category announcements can use OAI ids and unversioned alternate
// links. Never supply a guessed version or turn an arbitrary link into a URL.
const abstractURL=/^https?:\/\/arxiv\.org\/abs\/((?:[a-z][a-z.-]{0,29}\/\d{2}(?:0[1-9]|1[0-2])\d{3}|\d{2}(?:0[1-9]|1[0-2])\.\d{4,5}))(?:v([1-9]\d{0,5}))?$/;
function identity(entry,rss) {
  const id=field(entry,'id');
  const refs=[abstractURL.exec(id)];
  if(rss) {
    for(const link of children(entry,'link')) {
      if((link.attrs.get('rel')||'alternate')!=='alternate')continue;
      refs.push(abstractURL.exec(link.attrs.get('href')));
    }
    if(!refs[0] && id) {
      check(id.startsWith('oai:arXiv.org:'));
      refs[0]=abstractURL.exec('https://arxiv.org/abs/'+id.slice('oai:arXiv.org:'.length));
      check(refs[0]);
    }
  }
  const ids=refs.filter(Boolean);
  const match=ids.find(m=>m[2]) || ids[0];
  check(match && ids.every(m=>m[1]===match[1] && (!m[2] || m[2]===match[2])));
  return {id:match[1],version:match[2]?Number(match[2]):null};
}

function paper(entry,capturedAt,rss) {
  const {id,version}=identity(entry,rss);
  const url='https://arxiv.org/abs/'+id+(version?'v'+version:'');
  const title=clip(field(entry,'title'),200);
  let summary=field(entry,'summary');
  if(rss) {
    summary ||= field(entry,'content');
    // Some category feeds prepend an announcement line to the abstract.
    summary=summary.replace(/^arXiv:\S+\s+Announce Type:\s*\S+\s+Abstract:\s*/i,'');
  }
  const body=clip(summary,2000);
  const published=field(entry,'published');
  const publishedAt=published?stamp(published):null;
  // https://info.arxiv.org/help/atom_specifications.html
  // Category Atom "updated" dates the generated feed. Only "published"
  // dates this announcement, which can be a cross-list or a replacement.
  const updated=stamp(field(entry,'updated'));
  check(title && body && (rss || (publishedAt && publishedAt<=updated)));
  const updatedAt=rss?publishedAt:updated;
  const action=rss?field(entry,'announce_type',arxiv):'';
  const announcement=rss?{feedGeneratedAt:updated,
    announceType:['new','cross','replace','replace-cross'].includes(action)?action:null}:{};
  const names=children(entry,'author').map(a=>field(a,'name')).filter(Boolean);
  if(!names.length && rss)names.push(...children(entry,'creator',dc).map(a=>a.text));
  const author=clip(names.join(', '),100)||null;
  const primary=children(entry,'primary_category',arxiv)[0]?.attrs.get('term');
  const terms=[primary,...children(entry,'category').map(c=>c.attrs.get('term'))];
  const categories=[...new Set(terms.filter(c=>c && categoriesAllowed.has(c)))];
  // Match the other digest feeds' evidence-availability score.
  const quality=(Math.min(4,Math.floor(body.length/80))+1+Number(!!author)+Number(!!publishedAt))/10;
  return {kind:'feed',title,url,body,quote:clip(body,100),publishedAt,capturedAt,author,deadline:null,quality,
    coverage:'arXiv 预印本标题与摘要，未读全文'+(rss?'，日期为分类公告时间':''),source:'arXiv',
    academic:{type:'paper',id,version,updatedAt,category:categories[0]??null,categories,...announcement}};
}

function decode(raw,capturedAt,rss) {
  const captured=stamp(capturedAt), feed=parseFeed(raw,rss?2000000:1000000);
  const entries=children(feed,'entry');
  if(rss)check(!/^Feed error for query:/i.test(field(feed,'title')));
  const total=field(feed,'totalResults',search);
  if(total || !rss && !entries.length) {
    check(/^(?:0|[1-9]\d{0,10})$/.test(total) && Number(total)>=entries.length &&
      Boolean(entries.length)===Boolean(Number(total)));
  }
  if(!entries.length && rss) {
    check(field(feed,'title') && field(feed,'id') && stamp(field(feed,'updated')));
  }
  check(rss || entries.length<=25);
  return entries.map(entry=>paper(entry,captured,rss));
}

export async function parseArxiv(raw,capturedAt) {
  return decode(raw,capturedAt,false);
}

export async function parseArxivRSS(raw,capturedAt) {
  return decode(raw,capturedAt,true);
}
