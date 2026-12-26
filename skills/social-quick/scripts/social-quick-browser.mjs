function previewNeeded(body, figures) {
  return (
    figures > 0 &&
    (body.length < 180 ||
      /(?:放在?|见|看|参考|请翻|详见|都在|写在|附在|列在)(?:第?[一二三四五六七八九0-9]+张)?(?:图|[pP]\d)|图(?:里|中|上|片里|片中|文里)|滑动查看/.test(
        body,
      ))
  );
}
function bindEvidence(choices, request, packets) {
  if (choices.length !== request.length) throw Error('wrong_batch');
  return Array.from(choices, (item, i) => {
    if (item === null) return null;
    const a = packets[i],
      v = request[i];
    if (!Array.isArray(item)) throw Error('wrong_review');
    const [, , , page, quote, reply] = item;
    if (
      !a ||
      !v ||
      a.url !== v.url ||
      a.at !== v.at ||
      (page ? !a.photos[page - 1] : !a.body.includes(quote)) ||
      (reply && !a.texts[reply[0] - 1]?.includes(reply[2]))
    )
      throw Error('invalid quote ' + i);
    return [v.url, v.at, item];
  });
}
async function dispatchQuick(browser, ui, home, terms, review = false) {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/$/.test(home)) throw Error('origin');
  const p = ui.playwright,
    tabs = [],
    lists = [],
    halt = new Set(),
    history = [],
    packets = [];
  const visible = { visible: true },
    wait = async (l, ms = 3800) => l.waitFor({ state: 'visible', timeoutMs: ms });
  const state = async () => {
    if ((await ui.url()) !== home) throw Error('origin');
    if (await p.locator('ol').count()) return { step: 'done' };
    return JSON.parse(await p.locator('pre').innerText({ timeoutMs: 3000 }));
  };
  let step = await state();
  const routes = step.request;
  const expected = ['xiaohongshu', 'zhihu'].flatMap((platform) =>
    terms.map((keyword) => ({ platform, keyword })),
  );
  if (
    step.step !== 'search' ||
    step.sequence !== 1 ||
    !terms.length ||
    terms.length > 4 ||
    JSON.stringify(routes) !== JSON.stringify(expected)
  )
    throw Error('scope');
  async function send(v) {
    if (JSON.stringify(step) !== JSON.stringify(await state())) throw Error('stale');
    await p.getByRole('textbox', { name: '本步回执' }).fill(JSON.stringify(v), { timeoutMs: 8000 });
    if ((await ui.url()) !== home) throw Error('moved');
    await p.getByRole('button', { name: '校验并继续' }).click({ timeoutMs: 4500 });
    await wait(
      p
        .locator('h1')
        .filter({ hasText: new RegExp('· ' + (step.sequence + 1) + '$') })
        .or(p.locator('ol'))
        .or(p.locator('strong').filter({ hasText: '校验失败' }))
        .first(),
      7000,
    );
    const next = await state();
    if (next.step !== 'done' && next.sequence !== step.sequence + 1)
      throw Error('invalid receipt ' + step.sequence);
    step = next;
  }
  async function guard(t, url) {
    if ((await t.url()).split(/[?#]/)[0] !== url) throw Error('mismatch');
    if (
      await t.playwright
        .getByText(
          /^(登录后查看(?:搜索结果|全文|评论|笔记)|请完成验证|安全验证|操作频繁|访问异常|请验证|访问频繁)$/,
        )
        .filter(visible)
        .count()
    )
      throw Error('blocked');
  }
  async function search(route) {
    const x = route.platform === 'xiaohongshu',
      t = await browser.tabs.new();
    tabs.push(t);
    if (halt.has(route.platform)) return [];
    const root = x ? 'https://www.xiaohongshu.com/search_result' : 'https://www.zhihu.com/search';
    await t.goto(root + (x ? '?keyword=' : '?type=content&q=') + encodeURIComponent(route.keyword));
    const links = t.playwright
      .locator(x ? '.footer a.title' : 'a[href*="zhuanlan.zhihu.com/p/"],a[href*="/answer/"]')
      .filter(visible);
    await wait(links.first(), 9000).catch(() => {});
    await guard(t, root);
    if (new URL(await t.url()).searchParams.get(x ? 'keyword' : 'q') !== route.keyword)
      throw Error('mismatch');
    const arr = await links.evaluateAll((es) =>
      es.map((e) => [e.href.split(/[?#]/)[0], e.innerText.trim()]),
    );
    return [
      ...new Map(
        arr.filter(
          ([u, s]) =>
            s &&
            (x
              ? /^https:\/\/www\.xiaohongshu\.com\/search_result\/[a-f0-9]{24}$/
              : /^https:\/\/(?:zhuanlan\.zhihu\.com\/p|www\.zhihu\.com\/question\/\d+\/answer)\/\d+$/
            ).test(u),
        ),
      ),
    ]
      .slice(0, 30)
      .map(([u, s]) => ({
        u,
        card: [x ? 'note' : u.includes('/answer/') ? 'answer' : 'article', u.split('/').pop(), s],
      }));
  }
  async function discussion(t, url, x, probe = true) {
    const q = t.playwright,
      pane = q.locator(x ? '#noteContainer .comments-el' : '.CommentListModal'),
      rows = pane.locator(x ? '.comment-item' : '.CommentContent').filter(visible);
    const btn = q.getByRole('button', { name: /^[\u200b\s]*\d+\s*条评论\s*$/ });
    let reported = null;
    if (!x && (await btn.count()) === 1) {
      reported = +(await btn.innerText({ timeoutMs: 2200 })).match(/\d+/)[0];
      if (!(await pane.isVisible())) await btn.click({ timeoutMs: 3200 });
    }
    if (x || reported) await wait(rows.first(), 3500).catch(() => {});
    await guard(t, url);
    if ((await pane.count()) === 1) {
      const n = await pane.evaluate((e) => e.innerText.match(/^\s*(?:共\s*)?(\d+)\s*条评论/m)?.[1]);
      if (n) reported = +n;
    }
    const read = () =>
      rows.evaluateAll(
        (es, x) =>
          es.map((e) => {
            let b = x ? e.querySelector('.content') : e;
            return [b?.innerText?.trim() || '', !!b?.querySelector('img')];
          }),
        x,
      );
    const fold = (
      x
        ? pane.getByText(/^展开\s*(?:\d+\s*条|更多)\s*回复$/)
        : pane.getByRole('button', { name: /^展开其他\s*\d+\s*条回复/ })
    ).filter(visible);
    const branches = pane.getByRole('button', { name: /^查看全部\s*\d+\s*条回复/ }).filter(visible),
      scroll = q
        .locator(x ? '#noteContainer .note-scroller' : '.CommentListModal .css-34podr')
        .filter(visible);
    const end = async () =>
      !!(await pane
        .getByText(/^\s*(?:- THE END -|没有更多评论了|已显示全部评论|没有更多内容了)\s*$/)
        .filter(visible)
        .count());
    let all = (await read()).slice(0, 300),
      pages = [all.length],
      folds = 0,
      stop = all.length ? 'stable' : 'unavailable',
      nested = [];
    async function advance(old, expand) {
      await guard(t, url);
      if (expand) await fold.first().click({ timeoutMs: 3200 });
      else {
        if ((await scroll.count()) !== 1) return old;
        if ((await scroll.evaluate((e) => e.scrollHeight - e.clientHeight - e.scrollTop)) < 2) return old;
        await scroll.press('End', { timeoutMs: 3300 });
      }
      await wait(rows.nth(old.length), 2300).catch(() => {});
      const next = await read();
      let k = 0;
      for (const [s] of next) if (k < old.length && s === old[k][0]) k++;
      if (k !== old.length) {
        stop = 'replaced';
        return old;
      }
      return next;
    }
    for (const expand of [false, true])
      for (
        let i = 0;
        i < (expand ? 35 : 16) && all.length && all.length < 300 && stop !== 'replaced';
        i++
      ) {
        if (expand && !(await fold.count())) break;
        if (!expand && (await end())) {
          stop = 'end';
          break;
        }
        const more = await advance(all, expand);
        if (more.length <= all.length) break;
        all = more.slice(0, 300);
        pages.push(all.length);
        if (expand) folds++;
      }
    if (stop !== 'replaced' && all.length && (await end())) stop = 'end';
    const count = x ? 0 : await branches.count(),
      baseline = JSON.stringify(all);
    let left = count + (await fold.count());
    for (let i = 0; i < Math.min(count, 20) && all.length < 300 && stop !== 'replaced'; i++) {
      await guard(t, url);
      const b = branches.nth(i),
        group = await b.evaluate((e) =>
          [...e.parentElement.querySelectorAll('.CommentContent')].map((c) => c.innerText.trim()),
        );
      if (!group[0]) continue;
      const num = +(await b.innerText({ timeoutMs: 2000 })).match(/\d+/)[0];
      await b.click({ timeoutMs: 3500 });
      const back = pane.locator('.ZDI--ArrowLeftSmall24').filter(visible);
      await wait(back);
      await wait(rows.nth(1)).catch(() => {});
      let sub = await read();
      for (let j = 0; j < 8 && sub.length <= num; j++) {
        const more = await advance(sub, false);
        if (more.length <= sub.length) break;
        sub = more;
      }
      await back.click({ timeoutMs: 3500 });
      await back.waitFor({ state: 'hidden', timeoutMs: 3500 });
      if (JSON.stringify(await read()) !== baseline) {
        stop = 'replaced';
        break;
      }
      if (sub.length > num + 1 || sub[0]?.[0] !== group[0]) continue;
      const extra = sub.slice(1);
      let ok = true;
      for (const preview of group.slice(1)) {
        const j = extra.findIndex((r) => r[0] === preview);
        if (j < 0) {
          ok = false;
          break;
        }
        extra.splice(j, 1);
      }
      if (!ok || all.length + extra.length > 300) continue;
      nested.push([num, sub.length, group.length]);
      if (sub.length === num + 1) left--;
      if (extra.length) {
        all.push(...extra);
        folds++;
        pages.push(all.length);
      }
    }
    if (all.length >= 300) stop = 'budget';
    const texts = all.map((r) => r[0]).filter(Boolean),
      thread = {
        pages,
        folds,
        remaining: all.length ? left : null,
        stop,
        reported,
        texts: texts.length,
        empty: all.length - texts.length,
        nested,
        clipped: texts.filter((s) => /完整回答$|展开全文$/.test(s)).length,
        mediaOnly: all.filter((r) => !r[0] && r[1]).length,
      };
    if (probe && !x && reported > all.length && all.length && left === 0 && stop === 'stable') {
      const latest = pane.getByText('最新', { exact: true }).filter(visible);
      if ((await latest.count()) === 1) {
        await latest.click({ timeoutMs: 3200 });
        await wait(rows.first(), 5000);
        const alt = await discussion(t, url, x, false),
          pending = texts.slice();
        let extra = 0;
        for (const s of alt.texts) {
          const k = pending.indexOf(s);
          if (k < 0) extra++;
          else pending.splice(k, 1);
        }
        thread.alternate = { texts: alt.texts.length, extra, absent: pending.length };
      }
    }
    return { texts, thread };
  }
  async function inspect(t, url, n, out) {
    const q = t.playwright,
      close = q.locator('.preview-modal .close-icon-wrapper').filter(visible);
    try {
      await q
        .locator('#noteContainer .media-container .swiper-slide-active img')
        .first()
        .click({ timeoutMs: 3800 });
      const pager = q.locator('.preview-toolbar-pager-num'),
        modal = q
          .locator('.preview-modal img.preview-interactive,.preview-modal img.xhs-live-cover-img')
          .filter(visible);
      for (let j = 1; j <= Math.min(6, n); j++) {
        await guard(t, url);
        if (j > 1)
          await q
            .locator('.preview-toolbar-pager .popover-container')
            .filter({ hasText: '下一张' })
            .locator('span')
            .first()
            .click({ timeoutMs: 3300 });
        if (n > 1) await wait(pager.filter({ hasText: new RegExp('^' + j + '/' + n + '$') }));
        await wait(modal.first());
        let good = 0;
        for (let k = 0; k < 45; k++) {
          let ok = await modal.evaluateAll((es) => {
            if (es.length !== 1) return false;
            let e = es[0],
              r = e.getBoundingClientRect();
            return (
              e.naturalWidth > 0 &&
              r.left >= -3 &&
              r.top >= -3 &&
              r.width > 0 &&
              r.height > 0 &&
              r.right <= innerWidth + 3 &&
              r.bottom <= innerHeight + 3 &&
              !e.closest('[class*="enter-active"],[class*="leave-active"]')
            );
          });
          good = ok ? good + 1 : 0;
          if (good >= 4) break;
        }
        if (good < 4) break;
        out.push(await t.screenshot({}));
      }
    } finally {
      if ((await close.count()) === 1) {
        await close.click({ timeoutMs: 3000 });
        await close.waitFor({ state: 'hidden', timeoutMs: 3000 });
      }
    }
  }
  async function detail(pick) {
    const { route, position, kind, id, title, url } = pick,
      hit = lists[route]?.[position - 1];
    if (
      !hit ||
      JSON.stringify(hit.card) !== JSON.stringify([kind, id, title]) ||
      !['note', 'article'].includes(kind)
    )
      throw Error('mismatch');
    const x = kind === 'note',
      t = x ? tabs[route] : await browser.tabs.new(),
      q = t.playwright;
    try {
      if (x) {
        const link = q
          .locator('.footer a.title')
          .filter(visible)
          .and(q.getByRole('link', { name: title, exact: true }));
        if ((await link.count()) !== 1 || (await link.evaluate((e) => e.href.split(/[?#]/)[0])) !== hit.u)
          throw Error('mismatch');
        await link.click({ timeoutMs: 4000 });
      } else await t.goto(hit.u);
      const h = q.locator(x ? '#noteContainer #detail-title' : 'article h1.Post-Title');
      await wait(h, 8500).catch(() => {});
      await guard(t, url);
      if ((await h.innerText({ timeoutMs: 2000 })).trim() !== title) throw Error('mismatch');
      const bodyEl = q.locator(x ? '#noteContainer #detail-desc' : 'article .Post-RichTextContainer');
      await wait(bodyEl, 3200).catch(() => {});
      const body = await bodyEl.evaluateAll((es) => (es[0]?.innerText || '').trim().slice(0, 60000)),
        figures = await q
          .locator(
            x
              ? '#noteContainer .media-container .swiper-slide:not(.swiper-slide-duplicate)'
              : 'article .Post-RichTextContainer figure',
          )
          .count();
      const photos = [];
      if (review && x && previewNeeded(body, figures))
        await inspect(t, url, figures, photos).catch((e) => {
          if (['blocked', 'mismatch'].includes(e.message)) throw e;
        });
      await guard(t, url);
      const { texts, thread } = await discussion(t, url, x).catch((e) => {
        if (['blocked', 'mismatch'].includes(e.message)) throw e;
        return {
          texts: [],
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
        };
      });
      await guard(t, url);
      const at = new Date().toISOString();
      if (review) packets[history.length] = { body, texts, photos, url, title, at, figures };
      const tags = [
        /套[瓷磁]|导师|联系教授|联系老师|发邮件|cold email/i,
        /研究计划|proposal|\bRP\b/i,
        /面试|interview/i,
        /奖学金|资助|经费|全奖|funding|CSC/i,
        /材料|简历|推荐信|\bCV\b|文书/i,
        /时间线|截止|\d+月|deadline/i,
        /录取|拒信|被拒|offer|录了/i,
        /科研|背景|实验室|论文|项目经历/i,
        /我在|我是|我的|我申请|本人|我自己|我当时|我也|我觉得|我自己|我从|拿到|我被|亲身|我有/,
        /美国|北美|美博|美本|美研|🇺🇸/,
        /德国|赴德|留德|🇩🇪/,
        /扫码|私信我|付费|咨询服务|欢迎咨询|我们团队|我们可以|一对一|关注我|主页联系|加微/,
        /比利时.{0,10}(?:鲁汶|录取)|(?:最后|最终|拿到).{0,14}(?:鲁汶|比利时)/,
        /博士|ph\.?d|读博|申博|德博|美博/i,
      ].flatMap((r, i) => (r.test(body) ? [i] : []));
      const commentSignals = texts.filter(
        (s) =>
          s.length >= 12 &&
          /建议|补充|经验|导师|时间|申请|面试|材料|经费|套[瓷磁]|推荐信|注意|不同|纠正|不一定/.test(s),
      ).length;
      return {
        url,
        observedAt: at,
        bodyChars: body.length,
        figures: x && !figures ? null : figures,
        tags,
        commentSignals,
        thread,
      };
    } finally {
      if (x) {
        const close = q.locator('.close-circle').filter(visible);
        if ((await close.count()) === 1) {
          await close.click({ timeoutMs: 3000 });
          await q.locator('#noteContainer').waitFor({ state: 'hidden', timeoutMs: 4000 });
        }
      } else await t.close();
    }
  }
  try {
    for (const route of routes) {
      try {
        lists.push(await search(route));
      } catch (e) {
        if (e.message === 'blocked') halt.add(route.platform);
        lists.push([]);
      }
    }
    await send(lists.map((row) => row.map((v) => v.card)));
    while (step.step === 'read' && history.length < 16) {
      const pick = step.request,
        site = routes[pick.route].platform;
      let result;
      try {
        if (halt.has(site)) throw Error('blocked');
        result = await detail(pick);
      } catch (e) {
        if (e.message === 'blocked') halt.add(site);
        result = { skip: ['mismatch', 'blocked'].includes(e.message) ? e.message : 'unavailable' };
      }
      history.push([
        pick.title,
        result.skip || result.thread.pages.at(-1),
        result.thread?.reported,
        result.thread?.alternate,
      ]);
      await send(result);
    }
    if (step.step === 'review')
      return {
        packets,
        history,
        sizes: lists.map((a) => a.length),
        request: step.request,
        submit: async (choices) => {
          const input = bindEvidence(choices, step.request, packets);
          await send(input);
          return step.step;
        },
      };
    if (step.step !== 'done') throw Error('incomplete');
    return {
      sizes: lists.map((a) => a.length),
      history,
      top: await p.locator('ol li a').allTextContents({ timeoutMs: 3000 }),
    };
  } finally {
    await Promise.allSettled(tabs.map((t) => t.close()));
  }
}
export { dispatchQuick, previewNeeded, bindEvidence };
