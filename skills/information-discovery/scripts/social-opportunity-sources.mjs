// The host reads each public page and calls this with that page's visible lines.
// Never send account headers, session URLs or whole pages to the saved batch.
function bindSource(source,page){
 if(source.url!==page.url||!Array.isArray(page.lines)||source.at!==page.at)throw Error('wrong_page');
 const lines=page.lines.map(s=>s.replace(/\s+/g,' ').trim());
 const locations=source.fragments.map(([,fragment])=>{
  const i=lines.findIndex(l=>l.includes(fragment));
  if(i<0)throw Error('missing_quote');
  return i+1;
 });
 return {...source,locations};
}
async function checkKnownPages(sources,readPage){
 const checks=[];
 for(const old of sources){
  try{
   const page=await readPage(old.url);
   if(!page||page.url!==old.url||!page.lines?.length)throw Error('unavailable');
   const current=bindSource({...old,at:page.at},page);
   checks.push({url:old.url,status:'quoted_text_found',current});
  }catch(e){
   checks.push({url:old.url,status:e.message==='missing_quote'?'recheck_fields':'unavailable'});
  }
 }
 return checks;
}
export {bindSource,checkKnownPages};
