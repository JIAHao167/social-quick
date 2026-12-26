// Public, one-shot deep review. No subscription store, keys or arbitrary URL fetches.
import {existsSync,readFileSync, writeFileSync} from 'node:fs';
import {digestProfile, requireDigest} from '../src/social-digest.mjs';
import {discoverResearch} from '../src/social-digest-store.mjs';
import {readResearch} from '../src/discovery-research.mjs';

const [action, from, output, poolPath, ...extra] = process.argv.slice(2);
const help = {commands:['--collect profile.json pool.json','--shortlist host.json result.json pool.json',
  '--review host.json result.json|result.html pool.json'],stdin:'Use - for UTF-8 JSON. Outputs never overwrite files.',
  network:'Only --collect reads the configured public paper indexes. Web and paper excerpts are supplied by the host.'};
function input(path) {
  const raw = readFileSync(path==='-'?0:path,'utf8');
  requireDigest(Buffer.byteLength(raw)<=4000000,'packet_too_large');
  return JSON.parse(raw.replace(/^\uFEFF/,''));
}
function checkOutput(){
  requireDigest(!output || !existsSync(output),'output_exists');
  requireDigest(action==='--review'||!output?.endsWith('.html'),'invalid_output');
}
async function run(){
  if(!action||action==='--help')return help;
  requireDigest(!extra.length && from && ['--collect','--shortlist','--review'].includes(action),'invalid_command');
  checkOutput();
  const request=input(from);
  if(poolPath){
    requireDigest(action!=='--collect'&&!request.pool,'invalid_pool');
    request.pool=input(poolPath);
  }
  if(action==='--collect'){
    const profile=digestProfile(request);
    requireDigest(profile.academic?.length && profile.academic.every(s=>['arxiv','openalex'].includes(s.source))
      && !profile.feeds.length && !profile.kinds.length,'paper_sources_only');
    const items=[];
    // Hold code checks until the host has identified the final papers. Reuse
    // the same rate gates, fixed routes and cache semantics as --discover.
    const {sources,report}=await discoverResearch({...profile,codeChecks:0},{
      fetchResearch:async(spec,options)=>{
        const rows=await readResearch(spec,options);
        items.push(...rows);
        return rows;
      }
    });
    const issues=[...report.issues];
    const originalCount=items.length;
    let bytes=0;
    const retained=items.filter((row,i)=>{
      const size=Buffer.byteLength(JSON.stringify(row))+1;
      if(i>=1200||bytes+size>3500000)return false;
      bytes+=size;
      return true;
    });
    if(originalCount>retained.length)issues.push('候选数据过大，截取 '+retained.length+'/'+originalCount+' 条。');
    return {profile,asOf:report.asOf,sources,issues,items:retained};
  }
  const {shortlist,review}=await import('../src/discovery-deep.mjs');
  return action==='--shortlist'?shortlist(request):review(request);
}
try{
  const result=await run();
  if(output){
    const content=output.endsWith('.html')?(await import('../src/discovery-review-html.mjs')).reviewHTML(result):JSON.stringify(result)+'\n';
    writeFileSync(output,content,{mode:0o600,flag:'wx'});
    console.log(JSON.stringify({output,counts:result.counts??{records:result.items?.length},sources:result.sources}));
  }else console.log(JSON.stringify(result));
}catch(e){
  console.error(JSON.stringify({error:e.digestError??(e.code==='EEXIST'?'output_exists':'invalid_input')}));
  process.exitCode=1;
}
