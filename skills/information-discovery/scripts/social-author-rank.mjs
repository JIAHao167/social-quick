import {replayEdition} from '../src/discovery-brand.mjs';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {rankAuthors,snapshotId,validateAuthors} from '../src/social-authors.mjs';
import {authorHTML} from '../src/social-author-report.mjs';
const [dir,mode]=process.argv.slice(2);
if(!dir||![undefined,'--check','--template'].includes(mode))throw Error('usage: social-author-rank.mjs <dir> [--template|--check]');
const read=name=>JSON.parse(readFileSync(join(dir,name),'utf8'));
const save=(name,body)=>writeFileSync(join(dir,name),body,{flag:'wx',mode:0o600});
const data=validateAuthors(read('authors.json'));
if(mode==='--template'){
 const ratings=data.profiles.filter(a=>a.works.some(w=>w.quote)).map(a=>({author:a.url,kind:'uncertain',focus:'',reason:'',caution:'',
  assessments:a.works.filter(w=>w.quote).map(w=>({url:w.url,quality:null,practical:null}))}));
 save('reviews.json',JSON.stringify({snapshot:snapshotId(data),ratings},null,2));
}else{
 const ranked=rankAuthors(data,read('reviews.json')),out={'ranking.json':JSON.stringify(ranked,null,2),'authors.html':authorHTML(ranked)};
 if(mode!=='--check'&&Object.keys(out).some(n=>existsSync(join(dir,n))))throw Error('existing_result');
 for(const [name,text] of Object.entries(out)){
  if(mode==='--check'){const prior=readFileSync(join(dir,name),'utf8');if(prior!==replayEdition(name,text,prior))throw Error('replay_mismatch')}
  else save(name,text);
 }
 console.log(mode==='--check'?'Replay OK':'Created',ranked.recommendations.length,'of',ranked.candidates);
}
