import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { cpSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Only loopback traffic and a synthetic source. Neither site needs a login.
test(
  'a clean copy accepts task receipts, escapes markup and replays offline',
  { timeout: 18000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'social-quick-test-'));
    const install = join(dir, 'installed skill');
    cpSync(new URL('../skills/social-quick/', import.meta.url), install, { recursive: true });
    const script = (s) => join(install, 'scripts', s);
    const child = spawn(process.execPath, [script('social-host.mjs'), '示例主题'], {
      cwd: dir,
      windowsHide: true,
    });
    const exited = once(child, 'exit');
    t.after(async () => {
      if (child.exitCode === null) {
        child.kill();
        await exited;
      }
      rmSync(dir, { recursive: true, force: true });
    });
    const [line] = await once(createInterface({ input: child.stdout }), 'line');
    const home = line.split(' ')[0],
      origin = new URL(home).origin,
      folder = line.slice(home.length + 1);
    assert.equal(new URL(home).hostname, '127.0.0.1');
    let form = await (await fetch(home)).text();
    const submit = (data, source = origin) =>
      fetch(home, {
        method: 'POST',
        headers: { origin: source },
        body: new URLSearchParams({
          nonce: form.match(/name=nonce value="([^"]+)"/)[1],
          data: JSON.stringify(data),
        }),
      });
    assert.equal((await submit([], 'https://example.org')).status, 403);
    const title = '示例主题 <script>example</script>';
    const page = await submit([[], [['article', '123', title]]]);
    assert.equal((await submit([])).status, 409);
    form = await page.text();
    assert.ok(form.includes('原文与讨论'));
    const response = await submit({
      url: 'https://zhuanlan.zhihu.com/p/123',
      observedAt: new Date().toISOString(),
      bodyChars: 120,
      figures: 0,
      tags: [8],
      commentSignals: 0,
      thread: {
        pages: [0],
        folds: 0,
        remaining: null,
        stop: 'unavailable',
        reported: null,
        texts: 0,
        empty: 0,
        nested: [],
        clipped: 0,
        mediaOnly: 0,
      },
    });
    const html = await response.text();
    assert.ok(!html.includes('<script>') && html.includes('&lt;script&gt;'));
    assert.match(html, /总量未知/);
    assert.equal((await exited)[0], 0);
    assert.equal(html, readFileSync(join(folder, 'reading-list.html'), 'utf8'));
    const checked = JSON.parse(
      execFileSync(process.execPath, [script('social-quick-check.mjs'), join(folder, 'run.json')], {
        cwd: dir,
        windowsHide: true,
      }),
    );
    assert.deepEqual(checked.top, [[title, 'https://zhuanlan.zhihu.com/p/123']]);
  },
);
