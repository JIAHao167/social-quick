// A historical replay must reproduce the archived bytes and its existing
// receipt hashes. The only allowed difference is the literal masthead.
const headings={
 'authors.html':'<div class="meta">INFORMATION DISCOVERY　 /　作者发现',
 'fit.html':'<strong>INFORMATION DISCOVERY</strong>',
 'opportunities.html':'<strong>INFORMATION DISCOVERY</strong>',
 'worksheet.html':'<title>申请背景自评 · Information Discovery</title>',
 'reading-list.html':'<span>INFORMATION DISCOVERY</span>'
};
export function replayEdition(name,rendered,saved) {
 const heading=headings[name];
 if(!heading || rendered===saved)return rendered;
 const legacy=heading.replace('INFORMATION DISCOVERY','SOCIAL QUICK').replace('Information Discovery','Social Quick');
 const prior=rendered.replace(heading,legacy);
 return saved===prior?prior:rendered;
}
