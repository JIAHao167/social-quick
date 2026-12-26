import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { discoverySession } from '../skills/information-discovery/scripts/social-personal-browser.mjs';
const script = fileURLToPath(new URL('../skills/information-discovery/scripts/social-personal.mjs', import.meta.url));

test('driver rejects a changed plan before opening any external tab', async () => {
  const origin = 'http://127.0.0.1:1234/';
  const ui = {
    url: async () => origin,
    playwright: {
      locator: (selector) => ({
        count: async () => 0,
        innerText: async () =>
          JSON.stringify({
            step: 'search',
            sequence: 1,
            request: { route: 0, keyword: 'changed', region: 'DE', platform: 'zhihu', purpose: 'base' },
          }),
      }),
    },
  };
  const plan = {
    fields: ['math'],
    menu: [{ region: 'DE', platform: 'zhihu', purpose: 'base', keyword: '德国 数学 PhD 经验' }],
  };
  const batch = await discoverySession({}, ui, origin, plan);
  await assert.rejects(batch.advance(), /scope/);
  await assert.rejects(discoverySession({}, ui, 'https://example.org', plan), /origin/);
});

test(
  'CLI isolates loopback requests and replays an empty search without a model or remote sites',
  { timeout: 15000 },
  async (t) => {
    const cwd = mkdtempSync(join(tmpdir(), 'search-test ')),
      args = ['master', 'math', 'UK', 'unknown', 'phd'];
    const launch = (mode) => [script, mode, ...args];
    const plan = JSON.parse(
      execFileSync(process.execPath, launch('--plan'), { cwd, windowsHide: true, encoding: 'utf8' }),
    );
    assert.equal(plan.menu.length, 2);
    const p = spawn(process.execPath, launch('--start'), { cwd, windowsHide: true });
    const exit = once(p, 'exit');
    t.after(async () => {
      if (p.exitCode === null) {
        p.kill();
        await exit;
      }
      rmSync(cwd, { recursive: true, force: true });
    });
    const [line] = await once(createInterface({ input: p.stdout }), 'line');
    const home = line.split(' ')[0],
      dir = line.slice(home.length + 1),
      origin = new URL(home).origin;
    assert.equal(new URL(home).hostname, '127.0.0.1');
    let html = await (await fetch(home)).text();
    const post = (nonce, from = origin) =>
      fetch(home, {
        method: 'POST',
        headers: { origin: from },
        body: new URLSearchParams({ nonce, data: JSON.stringify({ status: 'empty', cards: [] }) }),
      });
    for (const route of plan.menu) {
      assert.ok(html.includes(route.keyword));
      const nonce = html.match(/name=nonce value="([^"]+)"/)[1];
      assert.equal((await post(nonce, 'https://example.org')).status, 403);
      assert.equal((await post('stale')).status, 409);
      html = await (await post(nonce)).text();
    }
    assert.ok(html.includes('0 篇'));
    assert.equal((await exit)[0], 0);
    const check = JSON.parse(
      execFileSync(process.execPath, [script, '--check', dir], {
        cwd,
        windowsHide: true,
        encoding: 'utf8',
      }),
    );
    assert.deepEqual(check.selected, []);
  },
);
