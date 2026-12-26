import test from 'node:test';
import assert from 'node:assert/strict';
import {
  nextRoute,
  profileOf,
  replay,
  routesFor,
  runPersonal,
  selectCards,
  verifiedRows,
} from '../skills/information-discovery/src/social-personal.mjs';

const args = ['bachelor', 'transport', 'DE', '2031', 'phd'];
const profile = profileOf(args);
const start = '2024-02-01T00:00:00.000Z';
const at = '2024-02-01T00:00:01.000Z';
const xhsID = 'ab'.repeat(12);
const article = 'https://zhuanlan.zhihu.com/p/71';
const note = 'https://www.xiaohongshu.com/explore/' + xhsID;
const comment = [1, 'addition', '还需说明客流数据来源', '补充了数据来源要求'];

function reading(url) {
  const image = url === note;
  return {
    url,
    at,
    chars: image ? 179 : 320,
    figures: image ? 4 : 0,
    photos: image ? 2 : 0,
    reported: null,
    nodes: 3,
    texts: 1,
    direct: image,
    useful: true,
    ra: false,
  };
}

function answer(url) {
  const image = url === note;
  return [
    url,
    at,
    [
      'firsthand',
      'DE',
      image ? 3 : 2,
      'bachelor',
      3,
      image ? 'interview' : 'application',
      null,
      image ? 2 : 0,
      image ? '面试要求解释客流预测模型' : '我用统计课的作业展示建模能力',
      '有本科阶段的建模项目准备细节',
      '仅代表一所院校的经历',
      image ? comment : null,
    ],
  ];
}

test('only bounded public categories reach search, never free text, duplicates or extra profile data', async () => {
  assert.deepEqual(profileOf(['other', 'math,ee', 'AU,HK', 'unknown', 'ra']), {
    stage: 'other',
    fields: ['math', 'ee'],
    regions: ['AU', 'HK'],
    year: null,
    ra: true,
  });
  const invalid = [
    [...args, 'private'],
    ['master', 'math,name@example.invalid', 'UK', '2031', 'phd'],
    ['other', 'ml,ml', 'HK', 'unknown', 'phd'],
    ['other', 'data', 'CA,CA', 'unknown', 'ra'],
    ['other', 'data', '__proto__', 'unknown', 'ra'],
    ['master', 'math', 'HK', '2031-11-01', 'phd'],
    ['master', 'ee,math,data,ml', 'AE', '2031', 'phd'],
    ['master', 'business', 'HK,UK,US,DE,SG', '2031', 'phd'],
  ];
  for (const input of invalid) {
    await assert.rejects(
      runPersonal(input, () => assert.fail('invalid profile reached exchange')),
      /profile/,
    );
  }
});

test('queries reflect stage, subject and region without transmitting the target year', () => {
  const master = profileOf(['master', 'systems,vision,math', 'US,CA,AE,SA', '2034', 'ra']);
  const routes = routesFor(master);
  for (const region of master.regions) {
    const group = routes.filter((r) => r.region === region);
    assert.deepEqual(new Set(group.map((r) => r.platform)), new Set(['zhihu', 'xiaohongshu']));
    assert.ok(group.some((r) => r.purpose === 'base'));
  }
  assert.match(routes.find((r) => r.region === 'US' && r.purpose === 'field').keyword, /美国.*硕/);
  assert.ok(routes.some((r) => r.region === 'SA' && r.purpose === 'ra' && /VSRP/.test(r.keyword)));
  assert.ok(routes.some((r) => r.region === 'AE' && /MBZUAI/.test(r.keyword)));
  assert.ok(routes.some((r) => r.purpose === 'field' && /数学|math/.test(r.keyword)));
  assert.ok(routes.every((r) => !r.keyword.includes('2034')));
  const transport = routesFor(profile);
  assert.ok(transport.every((r) => r.region === 'DE' && /德国/.test(r.keyword) && r.purpose !== 'ra'));
  assert.ok(transport.some((r) => /交通运输|transportation/.test(r.keyword)));
  const bachelor = routesFor({ ...profile, regions: ['DE', 'UK'] });
  assert.ok(bachelor.some((r) => r.region === 'UK' && /本科/.test(r.keyword)));
});

test('follow-up targets a missing region, respects blocked platforms and stops at the read budget', () => {
  const p = profileOf(['other', 'business', 'HK,SG', 'unknown', 'phd']);
  const menu = routesFor(p);
  const events = [];
  for (const region of p.regions) {
    const route = nextRoute(p, events, menu);
    assert.equal(menu[route].purpose, 'base');
    assert.equal(menu[route].region, region);
    events.push({ type: 'search', route });
    events.push({ type: 'read', route, read: { direct: region === 'HK', useful: true } });
  }
  const follow = nextRoute(p, events, menu);
  assert.equal(menu[follow].purpose, 'field');
  assert.equal(menu[follow].region, 'SG');
  const blocked = [...events, { type: 'read', route: follow, read: { skip: 'blocked' } }];
  assert.notEqual(menu[nextRoute(p, blocked, menu)].platform, menu[follow].platform);
  assert.equal(nextRoute(p, [...events, ...Array(26).fill(events[1])], menu), null);
});

test('empty results trigger bounded, distinct follow-ups including a missing research pathway', async () => {
  const requests = [];
  const run = await runPersonal(
    ['master', 'ml,vision', 'CA,UK,AE,SA', 'unknown', 'ra'],
    async (type, request, validate) => {
      assert.equal(type, 'search');
      requests.push(request);
      return validate({ status: 'empty', cards: [] });
    },
    start,
  );
  assert.equal(requests.length, 9);
  assert.equal(new Set(requests.map((r) => r.route)).size, requests.length);
  assert.deepEqual(
    requests.slice(0, 4).map((r) => r.region),
    ['CA', 'UK', 'AE', 'SA'],
  );
  assert.equal(requests[4].purpose, 'ra');
  assert.ok(requests.some((r) => r.purpose === 'field'));
  assert.deepEqual(await replay(run), run);
});

test('candidate selection rejects malformed IDs and sensitive titles, suppresses repeats and non-target requests', () => {
  const route = routesFor(profile).find((r) => r.platform === 'zhihu');
  const title = '德国本科交通博士申请项目准备经验';
  const cards = [
    ['71', title],
    ['72', title + '！'],
    ['73', '德国交通博士申请求推荐'],
    ['74', '英国交通博士面试经验'],
    ['75', '德国交通博士保录咨询'],
    ['71', '德国交通博士面试复盘'],
  ];
  const picks = selectCards(profile, route, cards, []);
  assert.deepEqual(
    picks.map((p) => p.url),
    [article, 'https://zhuanlan.zhihu.com/p/72'],
  );
  assert.deepEqual(selectCards(profile, route, cards, picks), []);
  for (const card of [
    [xhsID, title],
    ['71?token=value', title],
    ['71', title + ' @reader'],
  ]) {
    assert.throws(() => selectCards(profile, route, [card], []), /card/);
  }
});

test('short image posts need a reviewed picture, not the declared figure count', () => {
  const item = {
    pick: { url: note, title: '德国交通模型面试复盘' },
    read: reading(note),
    platform: 'xiaohongshu',
  };
  const verify = (page, entry = item) => {
    const value = answer(entry.pick.url);
    value[2][7] = page;
    return verifiedRows(profile, [entry], [value]);
  };
  assert.equal(verify(2)[0].comment, comment[2]);
  assert.throws(() => verify(3), /page/);
  assert.throws(() => verify(0), /page/);
  assert.equal(verify(0, { ...item, read: { ...item.read, chars: 180 } })[0].page, 0);
  assert.throws(
    () =>
      verify(1, {
        pick: { url: article, title: '德国交通统计申请' },
        platform: 'zhihu',
        read: { ...reading(article), figures: 2, photos: 1 },
      }),
    /page/,
  );
});

test('verdict must bind to a read, remain within scope and cite an observed comment', () => {
  const item = {
    pick: { url: article, title: '德国交通统计申请' },
    read: reading(article),
    platform: 'zhihu',
  };
  const verify = (v) => verifiedRows(profile, [item], [v]);
  assert.deepEqual(verify(null), []);
  assert.throws(() => verify(answer(note)), /stale/);
  assert.throws(() => verify([article, start, answer(article)[2]]), /stale/);
  assert.throws(
    () => verifiedRows(profile, [{ ...item, read: reading(note) }], [answer(article)]),
    /stale/,
  );
  for (const [index, value] of [
    [1, 'AU'],
    [2, 0],
    [4, 1],
    [6, 2100],
    [10, 'name@example.invalid'],
  ]) {
    const invalid = answer(article);
    invalid[2][index] = value;
    assert.throws(() => verify(invalid), /rubric/);
  }
  const forged = answer(article);
  forged[2][11] = [2, ...comment.slice(1)];
  assert.throws(() => verify(forged), /invalid_comment/);
  assert.throws(
    () => verifiedRows(profile, [{ ...item, read: { skip: 'blocked' } }], [answer(article)]),
    /stale/,
  );
});

// Play both sides of the in-memory exchange. Only validator outputs may enter
// the run, and review requests should contain no raw body or comments.
async function simulate(edit = () => {}) {
  return runPersonal(
    args,
    async (type, request, validate) => {
      let response;
      if (type === 'search') {
        const cards =
          request.platform === 'zhihu'
            ? [
                ['71', '德国统计博士本科申请经验'],
                ['72', '德国博士交通规划项目面试总结'],
              ]
            : [[xhsID, '德国交通运输博士客流建模经历']];
        response = { status: 'ok', cards, raw: 'discard-this' };
      } else if (type === 'read') {
        response = request.picks.map(({ url }) =>
          url.endsWith('/72')
            ? { skip: 'unavailable', raw: 'discard-this' }
            : { ...reading(url), rawBody: 'discard-this', rawComments: ['discard-this'] },
        );
      } else {
        assert.equal(type, 'review');
        assert.equal(request[1], null);
        for (const entry of request.filter(Boolean)) {
          assert.deepEqual(Object.keys(entry).sort(), ['at', 'title', 'url']);
        }
        response = request.map((entry) => (entry ? answer(entry.url) : null));
      }
      edit(type, response);
      return validate(response);
    },
    start,
  );
}

test('two-platform exchange drops raw data, preserves skips, reranks by topic and replays from JSON', async () => {
  const run = await simulate();
  assert.deepEqual(
    run.events.map((e) => e.type),
    ['search', 'read', 'read', 'search', 'read'],
  );
  assert.equal(run.reviews[1], null);
  assert.deepEqual(
    run.recommendations.map((r) => r.url),
    [note, article],
  );
  assert.doesNotMatch(JSON.stringify(run), /discard-this/);
  assert.deepEqual(await replay(JSON.parse(JSON.stringify(run))), run);
});

test('exchange validation rejects inconsistent search, batch, origin, clock and coverage before ranking', async () => {
  for (const [type, mutate, message] of [
    [
      'search',
      (value) => {
        value.status = 'empty';
      },
      /status/,
    ],
    ['read', (batch) => batch.pop(), /batch/],
    [
      'read',
      (batch) => {
        batch[0].url = note;
      },
      /origin/,
    ],
    [
      'read',
      (batch) => {
        batch[0].at = '2024-01-31T23:59:59.999Z';
      },
      /origin/,
    ],
    [
      'read',
      (batch) => {
        batch[0].at = new Date(Date.now() + 3600000).toISOString();
      },
      /origin/,
    ],
    [
      'read',
      (batch) => {
        batch[0].texts = 4;
      },
      /counts/,
    ],
    [
      'read',
      (batch) => {
        batch[0].photos = 1;
      },
      /counts/,
    ],
    [
      'review',
      (batch) => {
        batch[0][1] = start;
      },
      /stale/,
    ],
  ]) {
    await assert.rejects(
      simulate((step, value) => {
        if (step === type) mutate(value);
      }),
      message,
    );
  }
});

test('replay rejects reordered rankings, missing observations, changed routes and rewrites of skipped rows', async () => {
  const run = await simulate();
  for (const mutate of [
    (copy) => copy.recommendations.reverse(),
    (copy) => copy.events.splice(1, 1),
    (copy) => {
      copy.events[0].route = 1;
    },
    (copy) => {
      copy.reviews[1] = answer(article);
    },
    (copy) => {
      copy.reviews[0][1] = start;
    },
    (copy) => {
      copy.events[0].picks[0].title = '伪造标题';
    },
  ]) {
    const copy = structuredClone(run);
    mutate(copy);
    await assert.rejects(replay(copy), /replay|batch|route|stale/);
  }
});

test('a forged start time cannot disable the read window or move it to the future', async () => {
  const run = await simulate();
  for (const started of ['', '2024-02-01', '2024-02-01T00:00:01.001Z', '2099-01-01T00:00:00.000Z']) {
    await assert.rejects(replay({ ...run, started }), /Invalid time value|time|origin/);
  }
});

test('a blocked or empty platform yields no invented reviews or recommendations', async () => {
  const run = await runPersonal(
    args,
    async (type, request, validate) => {
      assert.equal(type, 'search');
      return validate({ status: request.platform === 'zhihu' ? 'blocked' : 'empty', cards: [] });
    },
    start,
  );
  assert.deepEqual(run.reviews, []);
  assert.deepEqual(run.recommendations, []);
  assert.deepEqual(await replay(run), run);
});

test('an unsuccessful internship query does not mask another region with unrelated results', () => {
  const p = profileOf(['master', 'transport,ml', 'DE,CA', 'unknown', 'ra']);
  const menu = routesFor(p);
  const events = [0, 3, 2, 1, 4].map((route) => ({ type: 'search', route }));
  events.push(
    ...[3, 4].map((route) => ({ type: 'read', route, read: { ra: false, direct: true, useful: true } })),
  );
  const r = menu[nextRoute(p, events, menu)];
  assert.equal(r.region, 'CA');
  assert.equal(r.purpose, 'ra');
});

test('a single destination retains both stage and specialist vocabulary', () => {
  const p = profileOf(['master', 'vision', 'US', 'unknown', 'phd']);
  assert.ok(routesFor(p).some((r) => /硕士.*计算机视觉/.test(r.keyword)));
  assert.ok(routesFor(profile).some((r) => /交通运输.*本科/.test(r.keyword)));
});
