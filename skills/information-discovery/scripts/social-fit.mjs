import {replayEdition} from '../src/discovery-brand.mjs';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync,existsSync} from 'node:fs';
import {resolve,join,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {beijing,hash,requireValue} from '../src/social-opportunities.mjs';
import {fitItems,fitTemplate,evaluateFit,rankFit} from '../src/social-fit.mjs';
import {fitHTML} from '../src/social-fit-report.mjs';
import {fitForm} from '../src/social-fit-form.mjs';

const [action,arg]=process.argv.slice(2);
requireValue(arg&&['--start','--new','--finish','--check','--verify-archive'].includes(action),'use --start SCAN or --new|--finish|--check|--verify-archive FIT_DIR');
const target=resolve(arg),scan=action==='--start'?target:dirname(target);
requireValue(/^scan-[A-Za-z0-9_-]{6}$/.test(basename(scan))&&(action==='--start'||/^fit-[A-Za-z0-9_-]{6}$/.test(basename(target))),'invalid_path');
const read=f=>JSON.parse(readFileSync(f,'utf8'));
const create=(name,content)=>writeFileSync(name,content,{flag:'wx',mode:0o600});
const json=v=>JSON.stringify(v,null,2);
execFileSync(process.execPath,[fileURLToPath(new URL('./social-opportunities.mjs',import.meta.url)),'--check',scan],{windowsHide:true,stdio:'pipe'});
const report=read(join(scan,'report.json'));
const today=beijing(Date.now());
if(action==='--verify-archive'){
 const receipt=read(join(target,'fit-receipt.json'));
 const input=read(join(target,'review.json')),result=read(join(target,'fit.json'));
 const outputs={'fit.json':null,'fit.html':null,'worksheet.html':null};
 for(const name of Object.keys(outputs))outputs[name]=hash(readFileSync(join(target,name),'utf8'));
 requireValue(['social-fit-v1','social-fit-v1.1'].includes(result.version) &&
   result.assessmentDigest===hash(input) && result.sourceDigest===hash(report) &&
   hash(receipt)===hash({version:result.version,asOf:result.asOf,source:hash(report),input:hash(input),outputs}),
   'archive_checksum_mismatch');
 console.log(JSON.stringify({version:result.version,checksumsMatch:true,recomputed:false}));
}else if(action==='--start'||action==='--new'){
 const t=fitTemplate(report);
 if(action==='--new'){
  const last=read(join(target,'review.json'));
  requireValue(t.snapshot===last.snapshot,'wrong_snapshot');
  fitItems(report,last.rules);
  t.rules=last.rules;
 }
 const d=mkdtempSync(join(scan,'fit-'));
 create(join(d,'review.json'),json(t));console.log(d);
}else{
 const check=action==='--check';
 const input=read(join(target,'review.json'));
 const asOf=check?read(join(target,'fit.json')).asOf:today;
 const result=rankFit(report,input,asOf);
 const files={'fit.json':json(result),'fit.html':fitHTML(result),
   'worksheet.html':fitForm({items:fitItems(report,input.rules),sourceDate:report.asOf},evaluateFit)};
 if(check)for(const name of ['fit.html','worksheet.html'])files[name]=replayEdition(name,files[name],readFileSync(join(target,name),'utf8'));
 const receipt={version:result.version,asOf,source:hash(report),input:hash(input),
    outputs:Object.fromEntries(Object.entries(files).map(([k,v])=>[k,hash(v)]))};
 files['fit-receipt.json']=json(receipt);
 if(!check)requireValue(Object.keys(files).every(k=>!existsSync(join(target,k))),'use_new_for_another_result');
 for(const [name,content] of Object.entries(files)){
  const f=join(target,name);
  if(check)requireValue(readFileSync(f,'utf8')===content,'replay_mismatch');
  else create(f,content);
 }
 console.log(check?'Fit replay OK':'Saved',result.mode,result.rows.length);
}
