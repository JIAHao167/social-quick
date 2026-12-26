import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { replay } from '../src/social-personal.mjs';
import { personalHTML } from '../src/social-personal-report.mjs';
import { feedbackFile, learningBatch, feedbackView, updateFeedback } from '../src/social-learning.mjs';
import { feedbackState } from '../src/social-learning-store.mjs';
import { feedbackHTML } from '../src/social-learning-html.mjs';

const requireThat = (ok, code = 'invalid_feedback') => { if (!ok) throw Error(code); };
const usage = 'Use --show D, --export D, --panel D, --rate D REF REV 1=save 2=approve 3=skip 4=clear [--recent|--balanced], or --control D REF REV pause|resume|reset|recent|balanced';
function revisionOf(s) {
  requireThat(/^(?:0|[1-9]\d{0,14})$/.test(s));
  return Number(s);
}
async function loadBatch(dir) {
  const location = join(dir,'run.json');
  const raw = readFileSync(location,'utf8');
  const data = JSON.parse(raw);
  if (data.session?.mode === 'quick_browser') {
    const check = fileURLToPath(new URL('./social-quick-check.mjs',import.meta.url));
    const result = spawnSync(process.execPath,[check,location],{
      stdio:'ignore', windowsHide:true, timeout:15000
    });
    requireThat(result.status === 0 && readFileSync(location,'utf8') === raw,'archive_check_failed');
    const {quickHTML} = await import('../src/social-quick.mjs');
    requireThat(readFileSync(join(dir,'reading-list.html'),'utf8') === quickHTML(data),'archive_check_failed');
    return learningBatch(data);
  }
  const run = await replay(data);
  requireThat(readFileSync(join(dir,'reading-list.html'),'utf8') === personalHTML(run),'archive_check_failed');
  return learningBatch(run);
}

// A short-lived local UI. The only write operation maps one button on one
// verified card to a single state transition. Never accept client-supplied features.
function panel(batch, file, current) {
  const nonce = randomUUID();
  const server = createServer(async (req,res) => {
    const host = '127.0.0.1:' + server.address().port;
    res.setHeader('Content-Type','text/html; charset=utf-8');
    res.setHeader('Referrer-Policy','same-origin');
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    const fail = (n,text) => { res.statusCode=n; res.end(text); };
    if (req.headers.host !== host || req.url !== '/') return fail(404,'');
    try {
      if (req.method === 'GET') return res.end(feedbackHTML(current(),nonce));
      if (req.method !== 'POST' || req.headers.origin !== 'http://' + host ||
          req.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded')
        return fail(403,'');
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 1024) return fail(413,'');
      }
      const form = new URLSearchParams(body);
      requireThat(form.size === 4 && ['revision','nonce','action','key'].every(k=>form.has(k)));
      if (form.get('nonce') !== nonce) return fail(403,'');
      const view = current();
      const item = view.items.find(x=>x.key === form.get('key'));
      requireThat(view.enabled && item);
      updateFeedback(file,batch,view.ref,revisionOf(form.get('revision')),[{
        before:item.before, action:form.get('action')
      }]);
      res.writeHead(303,{Location:'/'});
      res.end();
    } catch {
      fail(409,'<p>标记没有保存，请<a href="/">刷新阅读单</a>后再试。</p>');
    }
  });
  server.requestTimeout = 10000;
  server.listen(0,'127.0.0.1',() => console.log('http://127.0.0.1:' + server.address().port + '/'));
  setTimeout(()=>{server.close(); server.closeAllConnections();}, 30*60*1000).unref();
}

async function main([op,source,...args]) {
  requireThat(source && ['--show','--export','--panel','--rate','--control'].includes(op),usage);
  const dir = resolve(source);
  const batch = await loadBatch(dir), file = feedbackFile();
  const current = () => feedbackView(batch,feedbackState(file,batch.topic));
  let view;
  if (op === '--rate' || op === '--control') {
    const [ref,version,...codes] = args;
    const revision = revisionOf(version);
    if (op === '--control') {
      requireThat(codes.length===1,usage);
      view = updateFeedback(file,batch,ref,revision,codes[0]);
    } else {
      const preference = ['--recent','--balanced'].includes(codes.at(-1)) ? codes.pop().slice(2) : undefined;
      const changes = codes.map(code=>{
        const m = /^([1-9]\d?)=(save|approve|skip|clear)$/.exec(code);
        requireThat(m,usage);
        return {before:Number(m[1]),action:m[2]};
      });
      view = updateFeedback(file,batch,ref,revision,changes,preference);
    }
  } else {
    requireThat(!args.length,usage);
    view = current();
    if (op === '--panel') return panel(batch,file,current);
    if (op === '--export') {
      const path = join(dir,'for-you-' + view.revision + '-' + randomUUID().slice(0,8) + '.html');
      writeFileSync(path,feedbackHTML(view),{flag:'wx',mode:0o600});
      view.path = path;
    }
  }
  console.log(JSON.stringify(view));
}
main(process.argv.slice(2)).catch(e=>{
  console.error(e.message === usage || /^[a-z_]+$/.test(e.message) ? e.message : 'feedback_check_failed');
  process.exitCode=1;
});
