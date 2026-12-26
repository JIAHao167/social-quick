import { similarTitles, validateReview } from './social-quality.mjs';
import { rankPersonal } from './social-personal-rank.mjs';
import { enrichProfile, focusMenu, focusOptions } from './social-personal-focus.mjs';

// The only values that can leave the browser as search queries are built
// from this vocabulary. No personal strings, dates or page text are interpolated.
const areas = {
  llm: ['CS', '大模型', 'LLM', /大模型|大语言模型|LLM|自然语言处理|NLP\b|智能体|Agent/i],
  agent: ['CS', '智能体', 'Agent', /智能体|Agent|工具调用|大模型|LLM/i],
  robotics: [
    'CS',
    '机器人',
    'robot learning',
    /robot|robo\b|机器人|SLAM|智能驾驶|自动驾驶|具身|VLA|导航|操作策略/i,
  ],
  embodied: ['CS', '具身智能', 'embodied AI', /具身|机器人|robot|VLA|embodied|操作学习/i],
  vision: ['CS', '计算机视觉', 'CV', /视觉|三维|3D|CV\b|vision/i],
  ml: ['CS', '机器学习', 'ML', /机器学习|强化学习|ml\b|大模型|LLM|人工智能/i],
  systems: ['CS', '计算机系统', 'systems', /系统|架构|分布式|system|编译/i],
  transport: ['交通', '交通运输', 'transportation', /交通|出行|运输|物流|transport/i],
  data: ['统计', '数据科学', 'data science', /数据科学|统计|data science/i],
  ee: ['ECE', '电子工程', 'EE', /电子工程|ECE|通信|芯片|\bEE\b/i],
  cs: ['CS', '计算机', 'CS', /CS\b|计算机|软件工程|人工智能|AI\b/i],
  math: ['数学', '应用数学', 'math', /数学|math|优化/i],
  business: ['商科', '管理学', 'business', /商科|管理|会计|商学院|business/i],
};
const places = {
  US: ['美国', '美国', /美国|北美|美博|美phd|🇺🇸|U\.?S\.?\s*PhD/i],
  CA: ['加拿大', '加拿大', /加拿大|多伦多|多大|滑铁卢|麦吉尔|UofT|McGill|Waterloo|UBC|🇨🇦/i],
  AE: ['阿联酋', 'MBZUAI', /阿联酋|阿布扎比|MBZUAI|UAEU|NYUAD|迪拜/i],
  SA: ['沙特', 'KAUST', /沙特|KAUST|KFUPM/i],
  DE: ['德国', '德国', /德国|德博|赴德|🇩🇪/],
  UK: ['英国', '英国', /英国|英博|伦敦|🇬🇧/],
  HK: ['香港', '香港', /香港|港校|港博|港三/],
  SG: ['新加坡', '新加坡', /新加坡|NUS|NTU/i],
  AU: ['澳洲', '澳大利亚', /澳洲|澳大利亚|澳博/],
};
const check = (v, msg = 'invalid_input') => {
  if (!v) throw Error(msg);
};
const choices = (a, dict, n) =>
  Array.isArray(a) &&
  a.length > 0 &&
  a.length <= n &&
  new Set(a).size === a.length &&
  a.every((s) => typeof s === 'string' && Object.hasOwn(dict, s));
export function profileOf(args) {
  const [stage, f, r, y, mode] = args,
    fields = f?.split(','),
    regions = r?.split(',');
  check(
    (args.length === 5 || args.length === 6) &&
      ['master', 'bachelor', 'other'].includes(stage) &&
      choices(fields, areas, 3) &&
      choices(regions, places, 4) &&
      /^(?:20[2-9]\d|unknown)$/.test(y) &&
      ['ra', 'phd'].includes(mode),
    'profile',
  );
  const base = { stage, fields, regions, year: y === 'unknown' ? null : +y, ra: mode === 'ra' };
  if (args.length === 5 && fields.some((v) => ['llm', 'agent'].includes(v))) throw Error('profile');
  return args.length === 6 ? enrichProfile(base, args[5]) : base;
}
const study = /Ph\.?D|博士|申博|美博|德博|读博/iu;
const ra = /暑研|实习|访问学生|访问研究|科研助理|科研助手|VSRP|MGRIP|UGRIP|(?:^|[^a-z])RA(?![a-z])/i;
const reflection =
  /经历|经验|复盘|总结|记录|面经|面试|时间线|timeline|录取|offer|全聚德|陶瓷|套磁|上岸|拒信/i;
const byStage = {
  master: /陆硕|港硕|硕士|硕申|本硕|授课硕|英硕|美硕|转方向|研究生/,
  bachelor: /直博|本科|陆本|大三|大四/,
  other: /$^/,
};
const unsafe = /https?:|xsec.token|cookie|bearer |access.secret|@|\d{11,}|[\x00-\x1f]/i;
const clean = (s, n) =>
  typeof s === 'string' && s.trim() === s && s.length > 0 && s.length <= n && !unsafe.test(s);
const validYear = (y) => y === null || (Number.isInteger(y) && y >= 1990 && y <= 2099);
export function routesFor(p, menuRevision = 2) {
  if (p.version >= 2) return focusMenu(p, areas, places, menuRevision);
  const [broad] = areas[p.fields[0]],
    alt = areas[p.fields[1] ?? p.fields[0]][1];
  const routes = [];
  for (const [i, region] of p.regions.entries()) {
    const [name, school] = places[region],
      named = name !== school && broad === 'CS';
    const primary = named
      ? school + ' 博士申请'
      : name + ' ' + broad + ' PhD ' + (region === 'CA' ? 'offer ' : '') + '经验';
    const focus = areas[p.fields[i % p.fields.length]];
    const qualifier = p.stage === 'master' ? '硕士' : p.stage === 'bachelor' ? '本科' : '';
    const secondary =
      region === 'US' && p.stage === 'master'
        ? '美国 ' + (p.regions.length === 1 ? '硕士 ' + focus[1] : '陆本陆硕 ' + broad) + ' PhD 申请'
        : (named ? school : name) +
          ' ' +
          (i % 2 ? focus[2] : focus[1]) +
          ' PhD ' +
          (i % 2 ? qualifier + '申请' : (p.regions.length === 1 ? qualifier : '') + '面试');
    const sources = i % 2 ? ['xiaohongshu', 'zhihu'] : ['zhihu', 'xiaohongshu'];
    const add = (platform, keyword, purpose) => routes.push({ region, platform, keyword, purpose });
    add(sources[0], primary, 'base');
    add(sources[1], secondary, 'field');
    if (p.ra)
      add(
        'zhihu',
        (named ? school : name) + ' ' + alt + ' ' + (region === 'SA' ? 'VSRP' : '暑研 RA'),
        'ra',
      );
  }
  return routes;
}
// Select the next distinct search using observed article coverage. Unseen
// regions come first, then specialist searches and one research pathway.
export function nextRoute(p, events, menu = routesFor(p)) {
  if (p.version >= 2) return focusOptions(p, events, menu)[0]?.route ?? null;
  const done = events.filter((e) => e.type === 'search').map((e) => e.route);
  const seen = events.filter((e) => e.type === 'read' && !e.read.skip);
  const blocked = new Set(
    events.filter((e) => e.blocked || e.read?.skip === 'blocked').map((e) => menu[e.route].platform),
  );
  if (done.length >= Math.min(menu.length, 9) || seen.length >= 28) return null;
  const available = menu
    .map((r, i) => ({ ...r, i }))
    .filter((r) => !done.includes(r.i) && !blocked.has(r.platform));
  const initial = available.find((r) => r.purpose === 'base');
  if (initial) return initial.i;
  const missingRA = p.ra && !seen.some((e) => e.read.ra);
  const noRA = missingRA && !done.some((i) => menu[i].purpose === 'ra');
  const quality = seen.filter((e) => e.read.direct && e.read.useful);
  const gaps = p.regions.filter((region) => !quality.some((e) => menu[e.route].region === region));
  if (!gaps.length && !missingRA && quality.length >= 12 && done.length >= p.regions.length + 1)
    return null;
  const weight = (r) => {
    const group = seen.filter((e) => menu[e.route].region === r.region);
    if (r.purpose === 'ra')
      return noRA ? (r.region === 'SA' ? 40 : 30) : missingRA || group.length < 2 ? 1 : -1;
    return 15 + 4 * gaps.includes(r.region) - group.filter((e) => e.read.useful).length;
  };
  const selected = available
    .sort((a, b) => weight(b) - weight(a) || a.i - b.i)
    .find((r) => weight(r) >= 0);
  return selected?.i ?? null;
}
export function selectCards(p, route, cards, previous, browse = false, excluded = []) {
  check(Array.isArray(cards) && cards.length <= 30);
  const x = route.platform === 'xiaohongshu',
    seen = new Set([...excluded, ...previous.map((a) => a.url)]),
    pool = [];
  for (const [index, card] of cards.entries()) {
    check(Array.isArray(card) && card.length === 2);
    const [id, title] = card;
    const v2 = p.version >= 2;
    const answer = v2 && !x && typeof id === 'string' && /^[1-9]\d{0,19}\/[1-9]\d{0,19}$/.test(id);
    check(
      typeof id === 'string' && (answer || (x ? /^[a-f0-9]{24}$/ : /^[1-9]\d{0,19}$/).test(id)) && clean(title, 240),
      'card',
    );
    const url = answer ? 'https://www.zhihu.com/question/' + id.replace('/', '/answer/') :
      (x ? 'https://www.xiaohongshu.com/explore/' : 'https://zhuanlan.zhihu.com/p/') + id;
    if (seen.has(url)) continue;
    seen.add(url);
    if (p.version === 3 && /加微|保录|代写|代投论文|论文买卖/.test(title)) continue;
    if (browse && p.version === 3) {
      // A neutral headline can hide a good lead. Only expose verified card
      // identities for a host decision, still excluding obvious abuse.
      pool.push({ index, url, title });
      continue;
    }
    if (v2 && /加微|保录|代写|签证|安调|学签|求定位|求捞|找搭子|求骂/.test(title) && !answer) continue;
    if (!answer && !(v2 && /论文|科研|套磁|进组|实习/.test(title)) &&
      /求助|求定位|真诚求|求经验|求骂|求问|请问|求推荐|求分享|求捞|加微|中介|保录|签证|安调|学签|求选校|移民|一对一|帮选|找搭子|求个|求建议|怎么样[？?]|有没有|[？?]\s*$/.test(
        title,
      )
    )
      continue;
    const matches = p.fields.some((k) => areas[k][3].test(title)),
      local = route.region === 'LOCAL' ? title.includes(route.keyword.split(' ')[0]) :
        route.region === 'GENERAL' ? false : places[route.region][2].test(title);
    const lab = ra.test(title) && p.ra,
      phd = study.test(title),
      caseStudy = reflection.test(title);
    const research = v2 && /进组|科研|研究助理|实习|招募|招生|课题组|发文|文章发表|无发表|论文|推荐信|套磁|暑研/i.test(title);
    if (!phd && !lab && !(local && caseStudy) && !research && !(answer && local)) continue;
    if (
      !local && route.region !== 'LOCAL' &&
      Object.entries(places).some(([k, [, , re]]) => !p.regions.includes(k) && re.test(title))
    )
      continue;
    const score =
      11 * matches +
      5 * local +
      4 * phd +
      5 * caseStudy +
      4 * byStage[p.stage].test(title) +
      3 * /CS\b|ECE\b|EE\b|计算机|人工智能/i.test(title) * (areas[p.fields[0]][0] === 'CS') +
      4 * /复盘|总结|经验分享|回忆录|经验谈|全聚德|面经/.test(title) +
      Number(lab) * (route.purpose === 'ra' ? 12 : 2) +
      (v2 ? (research ? 7 : 0) + (answer ? 3 : 0) +
        (route.purpose === 'campus' && local && (lab || research) ? 12 : 0) +
        (p.goals.includes('firstpaper') && /第一篇|论文|无发表|零科研|无科研|发文|一作/.test(title) ? 7 : 0) +
        (p.goals.includes('taught') && /授课|港硕|一年硕/.test(title) ? 6 : 0) -
        (/求助|求推荐|求个|求捞|找搭子/.test(title) && !answer ? 12 : 0) : 0) -
      6 * /万能|中介|汇总|申请条件|薪资|津贴|保姆|指南|福利|何必|太简单|没难度|申请要求/.test(title) -
      4 * (!matches && /计算生物|Comp Bio|医学|化学|生物|物理|药学|CBB|DBBS/i.test(title)) -
      3 * (p.stage === 'master' && /直博|本科生/.test(title));
    if (score >= 7) pool.push({ index, url, title, score });
  }
  if (browse && p.version === 3) return pool;
  // A title shared by two applicants is not proof of a repost.
  // Read distinct titles first, then compare the evidence if capacity permits.
  const chosen = [],
    deferred = [],
    budget = p.version >= 2 ? 3 : route.purpose === 'base' ? 4 : 3;
  for (const item of pool.sort((a, b) => b.score - a.score || a.index - b.index)) {
    if ([...previous, ...chosen].some((a) => !a.failed && similarTitles(a.title, item.title)))
      deferred.push(item);
    else chosen.push(item);
    if (chosen.length === budget) break;
  }
  return [...chosen, ...deferred]
    .slice(0, Math.min(budget, Math.max(0, 28 - previous.length)))
    .sort((a, b) => a.index - b.index);
}

function readBatch(value, picks, start, v3) {
  check(Array.isArray(value) && picks.length === value.length, 'batch');
  return value.map((r, i) => {
    if (r?.skip) {
      check(['blocked', 'unavailable', 'mismatch'].includes(r.skip), 'skip');
      return { skip: r.skip };
    }
    const { url, at, chars, figures, photos, reported, nodes, texts, direct, useful, ra } = r;
    const n = (v, m) => Number.isSafeInteger(v) && v >= 0 && v <= m;
    check(
      url === picks[i].url &&
        new Date(at).toISOString() === at &&
        at >= start &&
        Date.parse(at) <= Date.now() + 30000,
      'origin',
    );
    check(
      n(chars, 60000) &&
        n(figures, 1000) &&
        n(photos, Math.min(figures, 6)) &&
        n(nodes, 300) &&
        n(texts, nodes) &&
        (reported === null || n(reported, 10000000)) &&
        [direct, useful, ra].every((a) => typeof a === 'boolean'),
      'counts',
    );
    const record = { url, at, chars, figures, photos, reported, nodes, texts, direct, useful, ra };
    if (v3) {
      const { initial, more, expands, stop } = r.paging ?? {};
      check(n(initial,nodes) && n(more,32) && n(expands,55) && initial + more + expands <= nodes &&
        (nodes === initial || (initial > 0 && more + expands > 0)) &&
        ['end','total','stalled','limit','unavailable','unknown'].includes(stop) &&
        (stop !== 'total' || nodes === reported), 'paging');
      record.paging = { initial, more, expands, stop };
    }
    return record;
  });
}
export function verifiedRows(p, items, answers) {
  check(Array.isArray(answers) && answers.length === items.length, 'length');
  return answers.flatMap((a, i) => {
    if (a === null) return [];
    const { pick, read, platform } = items[i];
    check(
      !read.skip &&
        read.url === pick.url &&
        Array.isArray(a) &&
        a.length === 3 &&
        a[0] === pick.url &&
        a[1] === read.at,
      'stale',
    );
    const v = a[2];
    const advanced = p.version >= 2;
    check(Array.isArray(v) && v.length === (p.version === 3 ? 16 : advanced ? 14 : 12), 'verdict');
    if (p.version === 3) {
      check(['direct','transfer','uncertain','conflict'].includes(v[14]) &&
        ['experiment','paper','letter','process','none'].includes(v[15]), 'applicability');
    }
    const [kind, region, field, stage, depth, use, year, page, quote, reason, caution, reply, availability, action] = v;
    if (advanced) {
      check(['recruiting', 'unknown', 'historical', 'closed', 'na'].includes(availability) &&
        [1, 2, 3].includes(action) && (p.ra || use !== 'ra') &&
        (availability !== 'recruiting' || kind === 'lab') &&
        (kind !== 'lab' || availability !== 'na') && clean(quote, 80) && clean(reason, 200) &&
        (reply === null || (Array.isArray(reply) && clean(reply[2], 60) && clean(reply[3], 150))), 'fit');
    }
    check(
      ['firsthand', 'guide', 'lab'].includes(kind) &&
        (p.regions.includes(region) ||
          (advanced && region === 'LOCAL' && items[i].campus === true &&
            p.campus && p.ra && ['ra','research'].includes(use)) ||
          (advanced && region === 'GENERAL' && p.goals.includes('general') && kind !== 'lab' && use !== 'ra')) &&
        Number.isInteger(field) &&
        field >= 1 &&
        field <= 3 &&
        ['master', 'bachelor', 'other', 'unknown'].includes(stage) &&
        [2, 3].includes(depth) &&
        ['research', 'application', 'interview', 'funding', 'ra'].includes(use) &&
        validYear(year) &&
        clean(caution, 170) &&
        caution.length >= 3,
      'rubric',
    );
    check(
      page <= read.photos &&
        (!page || platform === 'xiaohongshu') &&
        (page || read.chars > 0) &&
        !(platform === 'xiaohongshu' && !page && read.chars < 180),
      'page',
    );
    validateReview(
      [[a[0], a[1], [kind === 'lab' ? 'guide' : kind, depth, reason, page, quote, reply]]],
      [
        {
          url: pick.url,
          observedAt: read.at,
          bodyChars: read.chars,
          figures: platform === 'xiaohongshu' ? read.figures : 0,
          thread: { texts: read.texts },
        },
      ],
    );
    return [
      {
        title: pick.title,
        url: pick.url,
        platform,
        kind,
        region,
        field,
        stage,
        depth,
        use,
        year,
        quote,
        page,
        reason,
        caution,
        comment: reply?.[2] ?? null,
        reply,
        read,
        ...(advanced ? { availability, action } : {}),
        ...(p.version === 3 ? { fit: v[14], outcome: v[15] } : {}),
      },
    ];
  });
}
export function exclusionList(value) {
  check(Array.isArray(value) && value.length <= 1000 && value.every(u =>
    typeof u === 'string' && /^https:\/\/(?:www\.xiaohongshu\.com\/explore\/[a-f0-9]{24}|zhuanlan\.zhihu\.com\/p\/[1-9]\d{0,19}|www\.zhihu\.com\/question\/[1-9]\d{0,19}\/answer\/[1-9]\d{0,19})$/.test(u)
  ), 'exclude');
  return [...new Set(value)];
}

export async function runPersonal(args, exchange, started = new Date().toISOString(), rankRevision = 2, menuRevision = 2, exclude = []) {
  check(rankRevision === 1 || rankRevision === 2, 'rank_revision');
  check(menuRevision === 1 || menuRevision === 2, 'menu_revision');
  check(
    typeof started === 'string' &&
      new Date(started).toISOString() === started &&
      Date.parse(started) <= Date.now() + 30000,
    'time',
  );
  const profile = profileOf(args),
    menu = routesFor(profile, menuRevision),
    events = [],
    items = [],
    previous = [];
  const v3 = profile.version === 3;
  const excluded = exclusionList(exclude);
  check(v3 || !excluded.length, 'exclude');
  const excludedSet = new Set(excluded.map(url => (url.includes('xiaohongshu') ? 'xiaohongshu/' : 'zhihu/') +
    (url.includes('/answer/') ? url.split('/question/')[1].replace('/answer/', '/') : url.split('/').pop())));
  let route;
  while (previous.length < 28 && (route = nextRoute(profile, events, menu)) !== null) {
    if (profile.version >= 2 && menu[route].purpose !== 'base') {
      const available = focusOptions(profile, events, menu);
      const tried = new Set(events.filter(e => e.type === 'search').map(e => menu[e.route].purpose));
      const canFinish = items.some(({read}) => !read.skip) &&
        (!profile.campus || tried.has('campus')) && (!profile.ra || tried.has('ra')) &&
        (!profile.goals.includes('firstpaper') || tried.has('firstpaper'));
      const selected = await exchange('focus', { available, canFinish }, (v) => {
        if (canFinish && v?.route === null) return { route: null };
        check(available.some((r) => v?.route === r.route), 'focus');
        return { route: v.route };
      });
      route = selected.route;
      events.push({ type: 'focus', route });
      if (route === null) break;
    }
    const task = menu[route];
    const search = await exchange('search', { route, ...task }, (v) => {
      const { cards, status } = v;
      check(
        ['ok', 'empty', 'blocked', 'unavailable'].includes(status) &&
          Array.isArray(cards) &&
          !!cards.length === (status === 'ok'),
        'status',
      );
      const picks = selectCards(profile, task, cards, previous, false, excluded);
      if (v3) {
        const fresh = selectCards(profile, task, cards, previous, true, excluded);
        const pool = fresh.map(c => ({ ...c, suggested: picks.some(t => t.index === c.index) }));
        return { status, cards, pool };
      }
      return { status, cards, picks };
    });
    if (v3) {
      const { pool, cards, status } = search;
      const limit = Math.min(3, pool.length, 28 - previous.length);
      const picks = limit ? await exchange('choose', {route, pool, limit}, (indices) => {
        check(Array.isArray(indices) && indices.length <= limit &&
          new Set(indices).size === indices.length, 'choose');
        return indices.map(index => {
          const card = pool.find(c => c.index === index);
          check(card, 'choose');
          return card;
        });
      }) : [];
      search.picks = picks;
      events.push({type:'search', route, blocked:status === 'blocked', status, cards, picks,
        eligible:pool.length, prior:cards.filter(([id]) => excludedSet.has(task.platform + '/' + id)).length});
    } else events.push({ type: 'search', route, blocked: search.status === 'blocked', ...search });
    if (!search.picks.length) continue;
    const batch = await exchange('read', { route, picks: search.picks }, (v) =>
      readBatch(v, search.picks, started, v3),
    );
    batch.forEach((read, i) => {
      const pick = search.picks[i];
      previous.push({ ...pick, failed: !!read.skip });
      events.push({ type: 'read', route, read });
      items.push({ platform: task.platform, pick, read, campus: task.purpose === 'campus' });
    });
  }
  const requests = items.map(({ pick, read }) =>
    read.skip ? null : { url: pick.url, at: read.at, title: pick.title },
  );
  const reviews = requests.some(Boolean)
    ? await exchange('review', requests, (v) => {
        verifiedRows(profile, items, v);
        return v;
      })
    : requests;
  const rows = verifiedRows(profile, items, reviews),
    recommendations = rankPersonal(profile, rows, 10, rankRevision);
  // Preserve the exact shape and ordering of existing reports during --check.
  return { version: profile.version ?? 1,
    ...(v3 ? {excluded} : {}),
    ...(profile.version >= 2 && rankRevision > 1 ? {rankRevision} : {}),
    ...(profile.version >= 2 && menuRevision > 1 ? {menuRevision} : {}),
    started, args, menu, events, reviews, recommendations };
}
export async function replay(run) {
  const queue = run.events.filter((e) => e.type === 'search').slice();
  const decisions = run.events.filter((e) => e.type === 'focus').slice();
  let batch = [];
  let picks;
  const restored = await runPersonal(
    run.args,
    async (type, request, validate) => {
      if (type === 'focus') return validate(decisions.shift());
      if (type === 'choose') return validate(picks.map(t => t.index));
      if (type === 'search') {
        const entry = queue.shift();
        check(entry?.route === request.route, 'route');
        picks = entry.picks;
        batch = run.events
          .filter((e) => e.type === 'read' && e.route === request.route)
          .map((e) => e.read);
        return validate({ status: entry.status, cards: entry.cards });
      }
      return validate(type === 'read' ? batch : run.reviews);
    },
    run.started,
    run.rankRevision ?? 1,
    run.menuRevision ?? 1,
    run.excluded ?? [],
  );
  check(JSON.stringify(restored) === JSON.stringify(run), 'replay');
  return restored;
}

// Use a replayed run only. Reuse the same eligibility and de-duplication
// decisions over the full list, leaving the frozen reading list untouched.
export function rankedPool(run) {
  if (run.version !== 3) return [];
  const profile = profileOf(run.args);
  const picks = run.events.filter(e => e.type === 'search').flatMap(e => e.picks);
  const items = run.events.filter(e => e.type === 'read').map(({ route, read }, i) => ({
    pick: picks[i], read, platform: run.menu[route].platform, campus: run.menu[route].purpose === 'campus',
  }));
  const rows = verifiedRows(profile, items, run.reviews);
  return rankPersonal(profile, rows, rows.length, run.rankRevision);
}

export function leadsToVerify(run) {
  if (run.version !== 3 || !profileOf(run.args).ra) return [];
  return rankedPool(run)
    .slice(run.recommendations.length)
    .filter(r => r.kind === 'lab' && r.field >= 2 && r.action >= 2 &&
      (r.fit === 'uncertain' || r.availability === 'unknown'))
    .slice(0, 3)
    .map(({ title, url, reason, caution, page, quote }) => ({ title, url, reason, caution, page, quote }));
}
