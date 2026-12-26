import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { cpSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Only loopback traffic and a synthetic source. Neither site needs a login.
for (const review of [false, true])
  test(`clean install and offline replay, review=${review}`, { timeout: 18000 }, async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'social-quick-test-'));
    const install = join(dir, 'installed skill');
    cpSync(new URL('../skills/information-discovery/', import.meta.url), install, { recursive: true });
    const script = (s) => join(install, 'scripts', s);
    const child = spawn(
      process.execPath,
      [script('social-host.mjs'), ...(review ? ['--review'] : []), '示例主题'],
      {
        cwd: dir,
        windowsHide: true,
      },
    );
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
    const formPage = await fetch(home);
    assert.equal(formPage.headers.get('referrer-policy'), 'same-origin');
    let form = await formPage.text();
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
    // Use the server's search receipt as the synthetic clock across test processes.
    const observedAt = JSON.parse(readFileSync(join(folder, 'step-1.json'), 'utf8')).at;
    let response = await submit({
      url: 'https://zhuanlan.zhihu.com/p/123',
      observedAt,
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
    if (review) {
      form = await response.text();
      assert.ok(form.includes('宿主评价'));
      response = await submit([
        [
          'https://zhuanlan.zhihu.com/p/123',
          observedAt,
          ['firsthand', 2, '示例依据', 0, '示例短句', null],
        ],
      ]);
    }
    const html = await response.text();
    if (review) assert.ok(html.includes('核对依据') && html.includes('示例短句'));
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
  });
