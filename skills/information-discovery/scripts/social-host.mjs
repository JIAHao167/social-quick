import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { quickRun, quickHTML } from '../src/social-quick.mjs';
const keywords = process.argv.slice(2);
const review = keywords[0] === '--review';
if (review) keywords.shift();
const limit = keywords[0]?.startsWith('--limit=') ? Number(keywords.shift().slice(8)) : 16;
if (!Number.isInteger(limit) || limit < 1 || limit > 16) throw Error('invalid_limit');
if (!keywords.length || keywords.includes('--help')) {
  console.log(
    'Usage: node scripts/social-host.mjs [--review] [--limit=8] "美国、德国博士申请经验"\nRun inside a browser-enabled Codex session. This process waits for the Skill driver.',
  );
  process.exit(keywords.length ? 0 : 1);
}
const path = resolve('social-quick-results');
mkdirSync(path, { recursive: true, mode: 0o700 });
const dest = mkdtempSync(join(path, 'search-'));
const save = (name, body) => writeFileSync(join(dest, name), body, { flag: 'wx', mode: 0o600 });
const events = [];
let step,
  busy = false,
  complete = null,
  problem = '';
const escape = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
function render() {
  const label = { search: '站内检索', read: '原文与讨论', review: '宿主评价' };
  return (
    complete ??
    `<!doctype html><meta charset=utf-8><title>Information Discovery · 双站速读</title>
 <style>body{max-width:760px;margin:8vh auto;padding:20px;background:#fafaf5;color:#153c39;font:16px/1.65 system-ui}pre{white-space:pre-wrap;overflow-wrap:anywhere}textarea{width:100%;display:block;margin:18px 0;padding:10px}button{padding:10px 24px;background:#164e4a;color:white;border:none;border-radius:8px}</style>
 <h1>${label[step.type]} · ${events.length + 1}</h1>
 <p>仅本机 · 当前 GPT 宿主 · 不含账户凭据</p>
 <pre>${escape(JSON.stringify({ step: step.type, sequence: events.length + 1, request: step.request }))}</pre>
 <strong>${escape(problem)}</strong>
 <form method=post><input type=hidden name=nonce value="${step.nonce}"><label>本步回执<textarea rows=5 name=data autocomplete=off required></textarea></label><button>校验并继续</button></form>`
  );
}
const server = createServer(async (req, res) => {
  const host = '127.0.0.1:' + server.address().port;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  );
  if (req.headers.host !== host || req.url !== '/' || !step || complete) {
    res.writeHead(404);
    return res.end();
  }
  if (req.method === 'GET') return res.end(render());
  if (
    req.method !== 'POST' ||
    req.headers.origin !== 'http://' + host ||
    req.headers['content-type']?.split(';')[0].trim() !== 'application/x-www-form-urlencoded' ||
    busy
  ) {
    res.writeHead(403);
    return res.end();
  }
  busy = true;
  try {
    let len = 0;
    const chunks = [];
    for await (const chunk of req) {
      len += chunk.length;
      if (len > 900000) throw Error('capacity');
      chunks.push(chunk);
    }
    const form = new URLSearchParams(Buffer.concat(chunks).toString());
    if (step.nonce !== form.get('nonce')) {
      res.writeHead(409);
      return res.end('Expired step');
    }
    const result = await step.validate(JSON.parse(form.get('data')));
    const event = {
      ...(step.type === 'search' ? { picks: result.picks, lists: result.lists } : {}),
      sequence: events.length + 1,
      type: step.type,
      at: new Date().toISOString(),
      ...(['read', 'review'].includes(step.type) ? { receipt: result } : {}),
    };
    save('step-' + event.sequence + '.json', JSON.stringify(event));
    events.push(event);
    problem = '';
    step.resolve(result);
    await new Promise((resolve) => setImmediate(resolve));
  } catch (e) {
    problem = '校验失败，请检查本步回执。';
  } finally {
    busy = false;
  }
  res.end(render());
  if (complete) server.close();
});
server.listen(0, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port + '/', dest));
const timer = setTimeout(() => {
  server.close();
  step?.reject(Error('expired'));
}, 1800000);
try {
  const run = await quickRun(keywords, {
    limit,
    review,
    exchange: (type, request, validate) =>
      new Promise((resolve, reject) => {
        step = { type, request, validate, resolve, reject, nonce: randomUUID() };
      }),
  });
  run.session.events = events;
  const html = quickHTML(run);
  save('run.json', JSON.stringify(run, null, 2));
  save('reading-list.html', html);
  if (run.version === 3 || (run.session?.mode === 'quick_browser' && run.session.decisions)) {
    try {
      const { autoReadingList } = await import('../src/social-learning.mjs');
      autoReadingList(run, save);
    } catch {
      console.error('Feedback unavailable. Original list preserved. Check with social-learning.mjs --show.');
    }
  }
  complete = html;
  console.log('Complete', run.recommendations.length);
} catch {
  process.exitCode = 1;
  server.close();
  console.error('Stopped without a complete run');
} finally {
  clearTimeout(timer);
}
