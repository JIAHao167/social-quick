import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {evaluateFit} from '../skills/information-discovery/src/social-fit.mjs';
import {fitHTML} from '../skills/information-discovery/src/social-fit-report.mjs';
import {fitForm} from '../skills/information-discovery/src/social-fit-form.mjs';

// Synthetic, entirely offline. No dependency on a particular applicant or scan.
const sourceDate='2030-10-01';
const base={
  id:'sample',country:'US',kind:'funded_phd',institution:'示例大学',title:'示例博士',
  deadline:'2030-11-25',intakeYear:2031,requirements:'示例条件',prompt:'请核对条件',
  sources:[{label:'项目简章',url:'https://example.edu/call?id=10&lang=en'}]
};
const report={topic:'示例',sourceDate,asOf:sourceDate,hasProfile:true};
const worksheet=items=>fitForm({items,sourceDate},evaluateFit);

test('blank worksheet serializes only public criteria, never the previous applicant',()=>{
  const marker='NEVER_SERIALIZE_PRIVATE_CANARY';
  const withPrivateFields={
    ...base,profile:{degree:marker},facts:[marker],answers:{sample:{experienceNote:marker}},
    strengths:[marker],gaps:[marker],unknowns:[marker],next:marker,
    sources:[{...base.sources[0],fragments:[marker]}]
  };
  const html=fitForm({items:[withPrivateFields],sourceDate,background:[marker],profile:{note:marker}},evaluateFit);
  assert.equal(html,worksheet([base]));
  assert.doesNotMatch(html,/NEVER_SERIALIZE_PRIVATE_CANARY|localStorage|sessionStorage|indexedDB|document\.cookie|fetch\s*\(|XMLHttpRequest|sendBeacon/);
  assert.match(html,/<form[^>]+autocomplete="off"/);
  assert.match(html,/尚未填写背景/);
  assert.match(html,/项目简章/);
});

test('worksheet pins the actual inline script and style with CSP and forbids uploads',()=>{
  const html=worksheet([base]);
  const policy=html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  for(const directive of ['default-src','base-uri','form-action','connect-src'])
    assert.ok(policy.includes(directive+" 'none'"),directive);
  for(const tag of ['script','style']){
    const blocks=[...html.matchAll(new RegExp('<'+tag+'>([\\s\\S]*?)</'+tag+'>','g'))];
    assert.equal(blocks.length,1);
    const digest=createHash('sha256').update(blocks[0][1].replace(/\r\n?/g,'\n')).digest('base64');
    assert.ok(policy.split('; ').includes(tag+"-src 'sha256-"+digest+"'"),tag);
  }
  assert.doesNotMatch(html,/<script\s+src=|<link\s|unsafe-inline|unsafe-eval/i);
});

test('worksheet escapes closing tags and filters unsafe or unverified links',()=>{
  const html=worksheet([{...base,title:'</script><img src=x onerror=alert(1)>',
    sources:[...base.sources,{label:'BAD_URL',url:'javascript:alert(1)'},{label:'BAD_SITE',url:'https://example.invalid/'}]}]);
  assert.equal(html.match(/<\/script>/gi).length,1);
  assert.doesNotMatch(html,/<img\s|BAD_URL|BAD_SITE|javascript:|\.innerHTML\s*=/i);
  assert.match(html,/\\u003c\/script\\u003e/i);
  assert.match(html,/https:\/\/example\.edu\/call/);
});

test('static report escapes both sources and applicant text, retaining safe visible links',()=>{
  const row={...base,rank:1,originalRank:1,tier:'匹配',strengths:['<svg>'],next:'A&B',
    sources:[...base.sources,{label:'<img>',url:'https://example.edu/info'},
      {url:'javascript:alert(1)'},{url:'https://user:pass@example.edu/'}]};
  const html=fitHTML({...report,topic:'</title><script>',background:['<iframe>'],rows:[row]});
  assert.doesNotMatch(html,/<script|<img|<svg|<iframe|javascript:|user:pass/i);
  for(const text of ['&lt;svg&gt;','&lt;iframe&gt;','&lt;img&gt;','A&amp;B','项目简章',
    'href="https://example.edu/call?id=10&amp;lang=en"','rel="noopener noreferrer"',
    'href="#item-0"','id="item-0"','href="#overview"'])
    assert.ok(html.includes(text),text);
  assert.equal(html.match(/<a class="source"/g).length,2);
});

test('target-year planning remains distinct from eligibility, with an empty safety tier',()=>{
  const items=[{...base,id:'job',kind:'research'},{...base,id:'degree'}];
  const targetYear=2032;
  const rows=evaluateFit(items,{targetYear,researchJob:false,degree:'master'},{
    degree:{direction:'direct',experience:'direct',conditions:'met'}
  },sourceDate,sourceDate);
  assert.equal(rows[0].id,'degree');
  const html=fitHTML({...report,rows,targetYear});
  assert.match(html,/2032 入学规划/);
  assert.match(html,/原公告截止　2030-11-25/);
  assert.match(html,/目标年度未核实/);
  assert.match(html,/方向或路径优先级低/);
  assert.match(html,/独立科研岗/);
  assert.match(html,/<dt>匹配<\/dt><dd>1<\/dd>/);
  assert.match(html,/<dt>相对保底<\/dt><dd>0<\/dd>/);
  assert.match(html,/上升 1/);
  assert.match(html,/下降 1/);
  assert.match(html,/原第 2 位/);
});

test('without a profile the report shows original ranks only and hides any stale assessment',()=>{
  const row={...base,rank:1,originalRank:3,tier:'匹配',strengths:['STALE'],gaps:['STALE']};
  const html=fitHTML({...report,hasProfile:false,background:['STALE'],rows:[row]});
  assert.match(html,/原始推荐顺序/);
  assert.match(html,/<span class="number">03<\/span>/);
  assert.match(html,/<dt>待核实<\/dt><dd>1<\/dd>/);
  assert.match(html,/<dt>匹配<\/dt><dd>0<\/dd>/);
  assert.doesNotMatch(html,/STALE|上升|下降|不变|原第 3 位/);
});
