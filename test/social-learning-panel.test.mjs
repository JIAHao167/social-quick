import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runPersonal } from '../skills/information-discovery/src/social-personal.mjs';
import { personalHTML } from '../skills/information-discovery/src/social-personal-report.mjs';

const script = fileURLToPath(new URL('../skills/information-discovery/scripts/social-learning.mjs', import.meta.url));
const learning = new URL('../skills/information-discovery/src/social-learning.mjs', import.meta.url).href;

async function fixture() {
  const args = ['master', 'transport', 'AU', '2029', 'phd', 'v3'];
  const at = '2025-01-02T00:05:00.000Z';
  return runPersonal(args, (type, req, validate) => {
    switch (type) {
      case 'search': return validate({ status: 'ok', cards: [
        ['41', '交通模型复现实验'], ['42', '交通运输准备研究计划'],
      ] });
      case 'choose': return validate([0, 1]);
      case 'read': return validate(req.picks.map(({ url }) => ({
        url, at, chars: 260, figures: 0, photos: 0, direct: true, useful: true, ra: false,
        reported: 1, nodes: 1, texts: 1, paging: { initial: 1, more: 0, expands: 0, stop: 'total' },
      })));
      case 'focus': return validate({ route: null });
      case 'review': return validate(req.map(({ url }, i) => [url, at, [
        'firsthand', 'AU', 3, 'master', 3, 'research', 2024, 0,
        i ? '写出研究计划' : '复现预测基线', '核对可行性', '只供参考', null,
        'historical', 3, 'direct', i ? 'paper' : 'experiment',
      ]]));
      default: assert.fail('unexpected operation');
    }
  }, '2025-01-02T00:00:00.000Z');
}

function isolatedHome(dir) {
  const options = {
    cwd: dir, windowsHide: true,
    env: {
      HOME: dir, USERPROFILE: dir, TEMP: dir, TMP: dir, TMPDIR: dir,
      ...(process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {}),
    },
  };
  // Never launch a panel if Node resolves either the home or the feedback
  // destination outside the isolated test directory.
  const probe = spawnSync(process.execPath, ['--input-type=module', '-e',
    `import { homedir } from 'node:os';
     const { feedbackFile } = await import(process.argv[1]);
     console.log(JSON.stringify([homedir(),feedbackFile()]));`, learning],
    { ...options, timeout: 15000, encoding: 'utf8' });
  assert.equal(probe.status, 0, probe.stderr);
  const file = join(dir, '.cache', 'information-discovery', 'social-feedback-v1.sqlite');
  assert.deepEqual(JSON.parse(probe.stdout), [dir, file]);
  assert.equal(existsSync(file), false);
  return { options, file };
}

async function startPanel(dir, options, registerCleanup) {
  const child = spawn(process.execPath, [script, '--panel', dir], options);
  const closed = once(child, 'close');
  registerCleanup(async () => {
    if (child.exitCode == null && child.signalCode == null) child.kill();
    await closed;
  });
  const port = await new Promise((resolve, reject) => {
    let output = '', errors = '';
    const timer = setTimeout(() => reject(Error('panel timeout')), 15000);
    function done() { clearTimeout(timer); }
    child.stderr.on('data', chunk => { errors += chunk; });
    child.on('error', e => { done(); reject(e); });
    child.on('close', () => { done(); reject(Error('panel exited ' + errors)); });
    child.stdout.on('data', chunk => {
      output += chunk;
      if (!output.includes('\n')) return;
      done();
      const match = /^http:\/\/127\.0\.0\.1:(\d+)\/$/.exec(output.trim());
      if (!match) return reject(Error('invalid loopback address'));
      resolve(Number(match[1]));
    });
  });
  assert.ok(port > 0 && port <= 65535);
  const origin = 'http://127.0.0.1:' + port;
  // No redirects or proxies. This helper can contact only the spawned panel.
  return (fields, from = origin) => new Promise((resolve, reject) => {
    const headers = fields ? { origin: from, 'content-type': 'application/x-www-form-urlencoded' } : {};
    const req = request({
      host: '127.0.0.1', port, path: '/', agent: false, headers,
      method: fields ? 'POST' : 'GET', signal: AbortSignal.timeout(5000),
    }, res => {
      let html = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { html += chunk; });
      res.on('error', reject);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, html }));
    });
    req.on('error', reject);
    req.end(fields?.toString());
  });
}

function click(html, id, action) {
  const card = html.split('<article id="post-' + id + '">')[1]?.split('</article>')[0];
  assert.match(card, /<form method="post" action="\/"[ >]/);
  const buttons = [...card.matchAll(/<button type="submit" name="action" value="(\w+)"([^>]*)>/g)];
  assert.ok(buttons.some(([, code, flags]) => code === action && !flags.includes('disabled')));
  const form = new URLSearchParams();
  for (const [, key, value] of card.matchAll(/<input type="hidden" name="(\w+)" value="([^"]+)">/g))
    form.append(key, value);
  form.append('action', action);
  assert.equal(form.size, 4);
  return form;
}

test('isolated feedback panel persists real form submissions, rejects invalid and stale votes atomically', {
  timeout: 45000,
}, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'social-feedback-panel-'));
  // Keep removal last, including on Windows where the child may hold a directory handle.
  let stopPanel;
  t.after(async () => {
    try { await stopPanel?.(); }
    finally { rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); }
  });
  const { file, options } = isolatedHome(dir);
  const run = await fixture();
  const raw = JSON.stringify(run), baseline = personalHTML(run);
  writeFileSync(join(dir, 'run.json'), raw);
  writeFileSync(join(dir, 'reading-list.html'), baseline);
  const send = await startPanel(dir, options, stop => { stopPanel = stop; });
  const refresh = async () => {
    const response = await send();
    assert.equal(response.status, 200);
    assert.equal(response.headers['cache-control'], 'no-store');
    return response.html;
  };
  let html = await refresh();
  const save = click(html, 2, 'save');
  assert.equal(save.get('revision'), '0');
  assert.equal((await send(save, 'http://127.0.0.1:0')).status, 403);
  for (const [k, value, code] of [
    ['nonce', 'not-a-nonce', 403], ['key', '0'.repeat(64), 409], ['action', 'other', 409],
  ]) {
    const bad = new URLSearchParams(save);
    bad.set(k, value);
    assert.equal((await send(bad)).status, code);
  }
  const duplicate = new URLSearchParams(save);
  duplicate.append('action', 'approve');
  assert.equal((await send(duplicate)).status, 409);
  assert.equal(existsSync(file), false);
  assert.equal(await refresh(), html);

  let revision = 0;
  for (const action of ['save', 'approve', 'skip', 'clear']) {
    const form = click(html, 2, action);
    assert.equal(form.get('key'), save.get('key'));
    assert.equal(form.get('revision'), String(revision));
    const response = await send(form);
    assert.equal(response.status, 303);
    assert.equal(response.headers.location, '/');
    html = await refresh();
    assert.equal(click(html, 2, 'save').get('revision'), String(++revision));
    const pressed = [...html.matchAll(/name="action" value="(\w+)" aria-pressed="true"/g)];
    assert.deepEqual(pressed.map(m => m[1]), action === 'clear' ? [] : [action]);
    if (action === 'skip') assert.match(html, /优先阅读 · 1 篇[\s\S]*其他候选与已跳过内容[\s\S]*post-2/);
    else assert.match(html, /优先阅读 · 2 篇/);
    if (action === 'save') assert.ok(html.indexOf('id="post-2"') < html.indexOf('id="post-1"'));
    if (action === 'clear') assert.ok(html.indexOf('id="post-1"') < html.indexOf('id="post-2"'));
    assert.equal((await send(save)).status, 409);
    assert.equal(await refresh(), html);
  }
  const competing = await Promise.all([send(click(html, 1, 'save')), send(click(html, 2, 'approve'))]);
  assert.deepEqual(competing.map(r => r.status).sort(), [303, 409]);
  const afterRace = await refresh();
  assert.equal(click(afterRace, 1, 'save').get('revision'), String(revision + 1));
  assert.equal(afterRace.match(/aria-pressed="true"/g).length, 1);
  const shown = spawnSync(process.execPath, [script, '--show', dir], {
    ...options, encoding: 'utf8', timeout: 10000,
  });
  assert.equal(shown.status, 0, shown.stderr);
  const state = JSON.parse(shown.stdout);
  assert.equal(state.revision, revision + 1);
  assert.deepEqual(state.items.map(i => i.mark),
    competing[0].status === 303 ? ['save',null] : [null,'approve']);
  assert.equal(readFileSync(join(dir,'run.json'),'utf8'), raw);
  assert.equal(readFileSync(join(dir,'reading-list.html'),'utf8'), baseline);
});
