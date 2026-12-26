import test from 'node:test';
import assert from 'node:assert/strict';
import { discoverySession } from '../skills/information-discovery/scripts/social-personal-browser.mjs';

const origin = 'http://127.0.0.1:3210/';
const target = 'https://www.zhihu.com/question/101/answer/200';
const other = 'https://www.zhihu.com/question/101/answer/199';
const title = '硕士怎么准备科研实习？';
const body = '用大模型智能体演示和实验分析申请实习。';
const menu = ['科研实习', '大模型实习'].map((keyword, route) => ({
  keyword,
  platform: 'zhihu',
  purpose: route ? 'ra' : 'base',
  region: 'US',
}));

// Restricted, in-memory locator fixture. No external navigation or Playwright dependency.
function loc(rows = [], extra = {}) {
  const values = () => typeof rows === 'function' ? rows() : rows;
  return {
    filter() { return this; },
    first() { return this.nth(0); },
    nth(i) { return values()[i]?.scope ?? loc(() => values().slice(i, i + 1)); },
    count: async () => values().length,
    innerText: async () => values()[0].innerText,
    evaluate: async (fn) => fn(values()[0]),
    evaluateAll: async (fn, arg) => fn(values(), arg),
    waitFor: async ({ state }) => {
      if ((state === 'visible') !== !!values().length) throw Error('unavailable');
    },
    or() { return this; },
    locator: () => loc(),
    ...extra,
  };
}

async function fixture(opts = {}) {
  const submitted = [], visited = [], closed = [], clicks = [];
  let sequence = 1, field, status = 'search', route = 0;
  const request = () => {
    if (status === 'focus') return { available: menu.map((r,i) => ({route:i,...r})), ...opts.swap };
    if (status === 'read') return { route, picks: [{ index: 0, title, url: target }] };
    return { route, ...menu[route] };
  };
  const send = async () => {
    const receipt = JSON.parse(field);
    submitted.push(receipt);
    sequence++;
    if (status === 'focus') { route = receipt.route; status = 'search'; }
    else if (status === 'search' && receipt.cards[0]?.[0] === '101/200') status = 'read';
    else status = opts.focus && !route ? 'focus' : 'done';
  };
  const ui = {
    url: async () => origin,
    playwright: {
      locator(name) {
        if (name === 'pre') return loc([{ innerText: JSON.stringify({ sequence, step: status, request: request() }) }]);
        return loc(name === 'h1' || status === 'done' ? [{}] : []);
      },
      getByRole: () => ({ fill: async (input) => { field = input; }, click: send }),
      getByText: () => loc(),
    },
  };
  const rows = [
    { href: target + '?ref=search', innerText: title },
    { href: target + '#fragment', innerText: title },
    { href: other, innerText: title },
    { href: 'https://www.zhihu.com/question/101', innerText: title },
    { href: 'https://www.zhihu.com/question/101/answer/0', innerText: title },
    { href: target.replace('www.', 'not-www.'), innerText: title },
    { href: target + '/suffix', innerText: title },
    { href: 'https://zhuanlan.zhihu.com/p/201', innerText: '研究经历' },
  ];
  let address, typed, active = menu[0].keyword;
  const search = {
    url: async () => address,
    title: async () => active + ' - 搜索结果',
    goto: async (url) => { visited.push(url); address = url; },
    close: async () => closed.push('search'),
    playwright: {
      getByText: () => loc(),
      getByRole: () => loc([{}], {
        fill: async (s) => { typed = s; },
        press: async () => {
          active = typed;
          address = 'https://www.zhihu.com/search?q=' + encodeURIComponent(typed);
        },
      }),
      locator: () => loc(rows),
    },
  };
  let modal = opts.preexisting ?? false, collapsed = opts.expand ?? false;
  const items = (opts.items ?? [other, target]).map((url) => {
    const href = url + '?from=result';
    const item = {
      querySelectorAll: () => url ? [{href, closest: () => item, getClientRects: () => [{}]}] : [],
      scope: loc([{}], {
        getByRole: (role, {name}) => {
          if (name.test('阅读全文')) return loc(() => collapsed ? [{}] : [], {
            click: async () => { if (!opts.stuck) collapsed = false; },
          });
          return loc([{innerText:'2 条评论'}], {
            click: async () => {
              clicks.push(url);
              if (!opts.inline) modal = true;
            },
          });
        },
        locator: (s) => {
          if (s === '.RichContent-inner') return loc([{innerText:url === other ? '另一条回答' : (opts.body ?? body)}]);
          if (s === '.CommentContent' && opts.inline) return loc([{innerText:'行内评论'}]);
          return loc();
        },
      }),
    };
    return item;
  });
  const detail = {
    goto: async (url) => visited.push(url),
    url: async () => opts.redirect ?? target,
    close: async () => closed.push('answer'),
    playwright: {
      getByText: () => loc(opts.wall ? [{}] : []),
      getByRole: () => { throw Error('Question controls are outside the answer'); },
      locator: (s) => {
        if (s === 'h1') return loc([{innerText:opts.heading ?? '  ' + title}]);
        if (s === '.AnswerItem') return loc(items);
        if (s === '.CommentListModal') return loc(() => modal ? [{innerText:'2 条评论'}] : [], {
          locator: () => loc(() => modal ? [{innerText:'目标回答评论'}] : []),
        });
        return loc();
      },
    },
  };
  const session = await discoverySession({ tabs: { new: async () => visited.length ? detail : search } },
    ui, origin, { version:opts.version ?? 2, fields:['agent','llm'],menu });
  return { session, submitted, visited, closed, clicks };
}

test('answers keep both IDs, strip tracking and bind expansion, text and comments to the target', async () => {
  const {session,submitted,visited,clicks} = await fixture({expand:true});
  assert.equal((await session.advance())[0],'done');
  assert.deepEqual(submitted[0].cards, [['101/200',title],['101/199',title],['201','研究经历']]);
  assert.deepEqual(clicks,[target]);
  assert.equal(visited[1],target);
  const [packet] = session.packets;
  assert.equal(packet.body,body);
  assert.equal(packet.receipt.direct,true);
  assert.deepEqual(packet.texts,['目标回答评论']);
  assert.equal(packet.receipt.reported,2);
  assert.equal(packet.receipt.nodes,1);
});

test('a verified single answer can use inline comments but never reads a pre-existing dialog', async () => {
  for (const inline of [true,false]) {
    const {session,clicks} = await fixture({items:[null],inline,preexisting:true});
    await session.advance();
    assert.deepEqual(clicks,[]);
    assert.deepEqual(session.packets[0].texts,inline ? ['行内评论'] : []);
  }
});

test('ambiguous, wrong, partial and gated answers never contribute a reviewable packet', async () => {
  for (const [opts,skip] of [
    [{items:[null,null]},'mismatch'],
    [{items:[other]},'mismatch'],
    [{items:[target,target]},'mismatch'],
    [{heading:'另一问题'},'mismatch'],
    [{redirect:other},'mismatch'],
    [{body:' '},'unavailable'],
    [{expand:true,stuck:true},'unavailable'],
    [{wall:true},'blocked'],
    [{redirect:'https://www.zhihu.com/signin'},'blocked'],
  ]) {
    const {session,submitted,clicks} = await fixture(opts);
    await session.advance();
    assert.equal(session.packets[0].skip,true);
    assert.deepEqual(submitted[1],[{skip}]);
    assert.deepEqual(clicks,[]);
  }
});

test('legacy plans remain column-only',async()=>{
  const {session,submitted}=await fixture({version:1});
  await session.advance();
  assert.deepEqual(submitted[0].cards,[['201','研究经历']]);
});

test('focus consumes one matching unused route, preserves tabs and rejects stale results',async()=>{
  const {session,submitted,closed}=await fixture({focus:true});
  assert.equal((await session.advance())[0],'focus');
  assert.deepEqual(closed,['answer']);
  assert.deepEqual(session.available,[{route:1,...menu[1]}]);
  for (const bad of [0,-1,2,'1']) await assert.rejects(session.focus(bad),/scope/);
  assert.equal(await session.focus(1),'search');
  await assert.rejects(session.focus(1),/scope/);
  assert.equal((await session.advance())[0],'done');
  assert.deepEqual(submitted.slice(2),[{route:1},{status:'unavailable',cards:[]}]);
  assert.deepEqual(closed,['answer','search']);
});

test('a substituted focus keyword cannot leave the host',async()=>{
  const {session,visited}=await fixture({focus:true,swap:{available:[{route:1,...menu[1],keyword:'changed'}]}});
  await session.advance();
  assert.deepEqual(session.available,[]);
  await assert.rejects(session.focus(1),/scope/);
  assert.equal(visited.length,2);
  await session.close();
});
