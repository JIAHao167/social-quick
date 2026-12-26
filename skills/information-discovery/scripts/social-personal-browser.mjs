// Define this single function in a browser-enabled host. Only plan entries
// from the locally reviewed --plan output can become search terms.
async function discoverySession(browser, ui, home, plan) {
  const { menu: approved, fields } = plan;
  const v2 = plan.version === 2;
  const subjects = {
    llm: /大模型|大语言模型|LLM|自然语言处理|NLP\b|智能体|Agent/i,
    agent: /智能体|Agent|工具调用|大模型|LLM/i,
    robotics: /robot|robo\b|机器人|SLAM|智能驾驶|自动驾驶|具身|VLA|导航|操作策略/i,
    embodied: /具身|机器人|robot|VLA|embodied|操作学习/i,
    vision: /视觉|三维|3D|CV\b|vision/i,
    ml: /机器学习|强化学习|ml\b|大模型|LLM|人工智能/i,
    systems: /系统|架构|分布式|system|编译/i,
    transport: /交通|出行|运输|物流|transport/i,
    data: /数据科学|统计|data science/i,
    ee: /电子工程|ECE|通信|芯片|\bEE\b/i,
    cs: /CS\b|计算机|软件工程|人工智能|AI\b/i,
    math: /数学|math|优化/i,
    business: /商科|管理|会计|商学院|business/i,
  };
  if (!Array.isArray(approved) || !fields?.length || !fields.every((k) => Object.hasOwn(subjects, k)))
    throw Error('invalid plan');
  if (!/^http:\/\/127\.0\.0\.1:\d+\/$/.test(home)) throw Error('origin');
  const p = ui.playwright,
    tabs = {},
    blocked = new Set(),
    used = new Set(),
    packets = [],
    log = [],
    vis = { visible: true };
  const wait = async (l, timeoutMs = 4000) => l.waitFor({ state: 'visible', timeoutMs });
  const state = async () => {
    if ((await ui.url()) !== home) throw Error('origin');
    if (await p.locator('details').count()) return { step: 'done' };
    return JSON.parse(await p.locator('pre').innerText({ timeoutMs: 3200 }));
  };
  let step = await state();
  const send = async (v) => {
    if (JSON.stringify(step) !== JSON.stringify(await state())) throw Error('stale');
    await p.getByRole('textbox', { name: '本步回执' }).fill(JSON.stringify(v), { timeoutMs: 8000 });
    if ((await ui.url()) !== home) throw Error('origin');
    await p.getByRole('button', { name: '校验并继续' }).click({ timeoutMs: 4800 });
    await wait(
      p
        .locator('h1')
        .filter({ hasText: new RegExp('· ' + (step.sequence + 1) + '$') })
        .or(p.locator('details'))
        .or(p.getByText(/^校验失败/))
        .first(),
      6000,
    );
    const next = await state();
    if (next.step !== 'done' && next.sequence !== step.sequence + 1)
      throw Error('invalid receipt ' + step.sequence);
    step = next;
  };
  async function guard(t, base) {
    let u = new URL(await t.url());
    if (
      /(unhuman|passport|captcha|signin|\/login|verify)/i.test(u.pathname) ||
      /^(?:passport|captcha|verify)\./i.test(u.hostname) ||
      (await t.playwright
        .getByText(
          /^(登录后(?:查看|阅读)(?:搜索结果|全文|评论|笔记|回答|更多回答)|请完成验证|安全验证|操作频繁|访问异常|请验证|访问频繁|请求过于频繁)$/,
        )
        .filter(vis)
        .count())
    )
      throw Error('blocked');
    if (u.username || u.password || u.origin + u.pathname !== base) throw Error('mismatch');
  }
  async function inspect(t, url, n, out) {
    const q = t.playwright,
      close = q.locator('.preview-modal .close-icon-wrapper').filter(vis);
    try {
      await q
        .locator('#noteContainer .media-container .swiper-slide-active img')
        .first()
        .click({ timeoutMs: 2400 });
      const pager = q.locator('.preview-toolbar-pager-num'),
        modal = q
          .locator('.preview-modal img.preview-interactive,.preview-modal img.xhs-live-cover-img')
          .filter(vis);
      for (let j = 1; j <= Math.min(6, n); j++) {
        await guard(t, url);
        if (j > 1)
          await q
            .locator('.preview-toolbar-pager .popover-container')
            .filter({ hasText: '下一张' })
            .locator('span')
            .first()
            .click({ timeoutMs: 2500 });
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

  const answerPath = /^https:\/\/www\.zhihu\.com\/question\/([1-9]\d{0,19})\/answer\/([1-9]\d{0,19})$/;
  const zhLinks = 'a[href*="zhuanlan.zhihu.com/p/"]' +
    (v2 ? ', a[href*="/question/"][href*="/answer/"]' : '');
  const links = (q, x) => q.locator(x ? '.footer a.title' : zhLinks).filter(vis);
  const cardsOf = (list) =>
    list.evaluateAll((es) =>
      es.map((e) => [e.href.split(/[?#]/)[0], e.innerText.trim()]),
    );
  async function search(r) {
    const { platform, keyword } = r,
      x = platform === 'xiaohongshu',
      base = x ? 'https://www.xiaohongshu.com/search_result' : 'https://www.zhihu.com/search',
      param = x ? 'keyword' : 'q';
    let t = tabs[platform];
    let previous;
    if (!t) {
      tabs[platform] = t = await browser.tabs.new();
      await t.goto(base + (x ? '?keyword=' : '?type=content&q=') + encodeURIComponent(keyword));
    } else {
      const q = t.playwright,
        field = q
          .getByRole(x ? 'textbox' : 'combobox', { name: x ? '搜索小红书' : '搜索', exact: true })
          .filter(vis);
      await guard(t, base);
      previous = await cardsOf(links(q, x));
      const old = previous[0]?.[1];
      await field.fill(keyword, { timeoutMs: 3500 });
      await field.press('Enter', { timeoutMs: 3000 });
      if (old)
        await links(q, x)
          .filter({ hasText: old })
          .first()
          .waitFor({ state: 'hidden', timeoutMs: 4800 })
          .catch(() => {});
    }
    const list = links(t.playwright, x);
    await wait(list.first(), 6500).catch(() => {});
    await guard(t, base);
    if (
      decodeURIComponent(new URL(await t.url()).searchParams.get(param) || '') !== keyword ||
      !(await t.title()).includes(keyword)
    )
      throw Error('mismatch');
    const data = await cardsOf(list);
    // Some single-page result lists update the title and URL before the cards.
    if (previous?.length && JSON.stringify(previous) === JSON.stringify(data)) throw Error('mismatch');
    return [
      ...new Map(
        data.filter(
          ([u, s]) =>
            s &&
            s.length <= 240 &&
            !/https?:|xsec.token|cookie|bearer |access.secret|@|\d{11,}|[\x00-\x1f]/i.test(s) &&
            (x
              ? /^https:\/\/www\.xiaohongshu\.com\/search_result\/[a-f0-9]{24}$/.test(u)
              : /^https:\/\/zhuanlan\.zhihu\.com\/p\/[1-9]\d{0,19}$/.test(u) ||
                (v2 && answerPath.test(u))),
        ),
      ),
    ]
      .slice(0, 30)
      .map(([url, title]) => ({
        url: url.replace('/search_result/', '/explore/'),
        title,
        card: [answerPath.exec(url)?.slice(1).join('/') ?? url.split('/').pop(), title],
      }));
  }
  // Match the visible publication-time link, never an answer quoted inside the body.
  // The canonical detail URL alone does not identify an arbitrary card on a multi-answer page.
  async function answerRoot(q, url) {
    const items = q.locator('.AnswerItem').filter(vis);
    await wait(items.first(), 3600);
    const ids = await items.evaluateAll((es) =>
      es.map((e) =>
        [...e.querySelectorAll('.ContentItem-time a[href*="/answer/"]')]
          .filter((a) => a.getClientRects().length && a.closest('.AnswerItem') === e)
          .map((a) => a.href.split(/[?#]/)[0]),
      ),
    );
    const matched = ids.flatMap((a, i) => (a.length && a.every((u) => u === url) ? [i] : []));
    if (matched.length === 1) return items.nth(matched[0]);
    if (ids.length === 1 && !ids[0].length) return items.first();
    throw Error('mismatch');
  }
  async function read(r, hit) {
    const x = r.platform === 'xiaohongshu',
      t = x ? tabs[r.platform] : await browser.tabs.new(),
      q = t.playwright,
      { title, url } = hit;
    try {
      if (x) {
        const l = links(q, true).and(q.getByRole('link', { name: title, exact: true }));
        if (
          (await l.count()) !== 1 ||
          (await l.evaluate((e) => e.href.split(/[?#]/)[0].replace('/search_result/', '/explore/'))) !==
            url
        )
          throw Error('mismatch');
        await l.click({ timeoutMs: 3400 });
      } else await t.goto(url);
      const answer = v2 && answerPath.test(url);
      const heading = q
        .locator(x ? '#noteContainer #detail-title' : answer ? 'h1' : 'article h1.Post-Title')
        .filter(vis)
        .first();
      await wait(heading, 5000).catch(() => {});
      await guard(t, url);
      const norm = (s) => s.replace(/[\s\u200b]+/g, '');
      if (norm(await heading.innerText({ timeoutMs: 1700 })) !== norm(title)) throw Error('mismatch');
      let root = answer ? await answerRoot(q, url) : q;
      if (answer) {
        const more = root.getByRole('button', { name: /^[\s\u200b]*(?:阅读全文|展开全文|查看完整回答)/ }).filter(vis);
        if ((await more.count()) === 1) {
          await more.click({ timeoutMs: 2500 });
          await more.waitFor({ state: 'hidden', timeoutMs: 3000 });
          await guard(t, url);
          root = await answerRoot(q, url);
        }
        if (await root.locator('.RichContent.is-collapsed,.RichContent-expandButton').filter(vis).count())
          throw Error('unavailable');
      }
      const content = root
        .locator(x ? '#noteContainer #detail-desc' : answer ? '.RichContent-inner' : 'article .Post-RichTextContainer')
        .filter(vis);
      await wait(content, 2200).catch(() => {});
      if (answer && (await content.count()) !== 1) throw Error('mismatch');
      const body = await content.evaluateAll((es) => (es[0]?.innerText || '').trim().slice(0, 60000)),
        figures = await root
          .locator(
            x
              ? '#noteContainer .media-container .swiper-slide:not(.swiper-slide-duplicate)'
              : answer ? '.RichContent-inner figure' : 'article .Post-RichTextContainer figure',
          )
          .count(),
        photos = [];
      if (answer && (!body || /^(?:该回答已被|回答已删除|暂无回答)|(?:阅读全文|展开全文|查看完整回答)$/.test(body)))
        throw Error('unavailable');
      if (x && figures && (body.length < 180 || /如图|见图|看图|图中|如P\d/i.test(body)))
        await inspect(t, url, figures, photos).catch((e) => {
          if (['blocked', 'mismatch'].includes(e.message)) throw e;
        });
      await guard(t, url);
      let reported = null;
      const pane = q.locator(x ? '#noteContainer .comments-el' : '.CommentListModal').filter(vis),
        button = root.getByRole('button', { name: /^[\u200b\s]*\d+\s*条评论\s*$/ }).filter(vis);
      let nodes = pane.locator(x ? '.comment-item' : '.CommentContent').filter(vis);
      let acceptModal = !answer;
      if (!x && (await button.count()) === 1) {
        reported = +(await button.innerText({ timeoutMs: 1800 })).match(/\d+/)[0];
        if (reported && !(await pane.count())) {
          acceptModal = await button.click({ timeoutMs: 2200 }).then(() => true, () => false);
        }
      }
      if (answer) {
        const inline = root.locator('.CommentContent').filter(vis);
        nodes = acceptModal ? inline.or(nodes) : inline;
      }
      if (x || reported) await wait(nodes.first(), 1800).catch(() => {});
      const panes = await pane.count();
      if (answer && acceptModal && panes > 1) throw Error('mismatch');
      if (acceptModal && panes === 1) {
        if (answer) nodes = pane.locator('.CommentContent').filter(vis);
        const n = await pane.evaluate((e) => e.innerText.match(/^\s*(?:共\s*)?(\d+)\s*条评论/m)?.[1]);
        if (n) reported = +n;
      }
      const lines = await nodes.evaluateAll(
        (es, x) =>
          es.slice(0, 300).map((e) => ((x ? e.querySelector('.content') : e)?.innerText || '').trim()),
        x,
      );
      await guard(t, url);
      if (answer) {
        const current = await answerRoot(q, url);
        const check = await current
          .locator('.RichContent-inner')
          .filter(vis)
          .evaluateAll((es) => es.length === 1 && es[0].innerText.trim().slice(0, 60000));
        if (check !== body) throw Error('mismatch');
      }
      const texts = lines.filter(Boolean),
        at = new Date().toISOString(),
        receipt = {
          url,
          at,
          chars: body.length,
          figures,
          photos: photos.length,
          reported,
          nodes: lines.length,
          texts: texts.length,
          direct: fields.some((k) => subjects[k].test(body)),
          useful: body.length >= 280 && /申请|PhD|导师|面试|录取|实习/i.test(body),
          ra: /访问学生|实习生|招收RA|暑研|VSRP/i.test(body),
        };
      return { body, texts, photos, title, url, at, receipt };
    } catch (e) {
      // A verification wall may replace the page while a scoped locator is waiting.
      if (e.message !== 'blocked') await guard(t, url);
      throw e;
    } finally {
      if (!x) await t.close();
      else {
        const c = q.locator('.close-circle').filter(vis);
        if ((await c.count()) === 1) {
          await c.click({ timeoutMs: 3200 });
          await q.locator('#noteContainer').waitFor({ state: 'hidden', timeoutMs: 3500 });
        }
      }
    }
  }
  const inScope = (r) => {
    const a = approved[r?.route];
    return (
      Number.isInteger(r?.route) &&
      a &&
      a.region === r.region &&
      a.purpose === r.purpose &&
      a.platform === r.platform &&
      a.keyword === r.keyword &&
      !used.has(r.route) &&
      used.size < 9
    );
  };
  const available = () => {
    if (!v2 || step.step !== 'focus') return [];
    return step.request.available
      .filter((r) => inScope(r) && !blocked.has(r.platform))
      .map(({ route }) => ({ route, ...approved[route] }));
  };
  const focus = async (route) => {
    if (v2 && step.step === 'focus' && step.request.canFinish && route === null) {
      await send({route: null});
      if (!['review', 'done'].includes(step.step)) throw Error('scope');
      await Promise.allSettled(Object.values(tabs).map((t) => t.close()));
      return step.step;
    }
    if (available().filter((r) => r.route === route).length !== 1) throw Error('scope');
    await send({ route });
    if (step.step !== 'search' || step.request.route !== route || !inScope(step.request))
      throw Error('scope');
    return step.step;
  };
  const advance = async (max = 9) => {
    for (let k = 0; k < max && step.step === 'search'; k++) {
      const r = step.request;
      if (!inScope(r)) throw Error('scope');
      used.add(r.route);
      let list = [],
        status = 'empty';
      try {
        if (blocked.has(r.platform)) throw Error('blocked');
        list = await search(r);
        if (list.length) status = 'ok';
      } catch (e) {
        status = e.message === 'blocked' ? 'blocked' : 'unavailable';
        if (status === 'blocked') blocked.add(r.platform);
      }
      await send({ status, cards: list.map((v) => v.card) });
      log.push([r.keyword, status, list.length]);
      if (step.step === 'read') {
        if (step.request.route !== r.route) throw Error('scope');
        const receipts = [];
        for (const h of step.request.picks) {
          const item = list[h.index];
          if (!item || item.url !== h.url || item.title !== h.title || packets.length >= 28)
            throw Error('pick');
          try {
            if (blocked.has(r.platform)) throw Error('blocked');
            let v = await read(r, item);
            packets.push(v);
            receipts.push(v.receipt);
          } catch (e) {
            if (e.message === 'blocked') blocked.add(r.platform);
            packets.push({ title: h.title, skip: true });
            receipts.push({
              skip: ['mismatch', 'blocked'].includes(e.message) ? e.message : 'unavailable',
            });
          }
        }
        await send(receipts);
      }
    }
    if (step.step === 'review' || step.step === 'done')
      await Promise.allSettled(Object.values(tabs).map((t) => t.close()));
    return [step.step, log, packets.map((a, i) => [i, a.title, a.skip ? 'skip' : a.body.length])];
  };
  const submit = async (answers) => {
    if (step.step !== 'review' || answers.length !== step.request.length) throw Error('review');
    const data = Array.from(answers, (v, i) => {
      if (v === null) return null;
      const a = packets[i],
        u = step.request[i];
      if (
        !u ||
        a.url !== u.url ||
        a.at !== u.at ||
        (v[7] ? !a.photos[v[7] - 1] : !a.body.includes(v[8])) ||
        (v[11] && !a.texts[v[11][0] - 1]?.includes(v[11][2]))
      )
        throw Error('invalid quote ' + i);
      return [a.url, a.at, v];
    });
    await send(data);
    return step.step;
  };
  return {
    advance,
    focus,
    get canFinish() { return step.step === 'focus' && step.request.canFinish === true; },
    get available() {
      return available();
    },
    submit,
    packets,
    log,
    close: () => Promise.allSettled(Object.values(tabs).map((t) => t.close())),
  };
}

export { discoverySession };
