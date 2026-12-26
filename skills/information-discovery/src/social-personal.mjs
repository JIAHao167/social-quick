import { similarTitles, validateReview } from './social-quality.mjs';
import { rankPersonal } from './social-personal-rank.mjs';

// The only values that can leave the browser as search queries are built
// from this vocabulary. No personal strings, dates or page text are interpolated.
const areas = {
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
    args.length === 5 &&
      ['master', 'bachelor', 'other'].includes(stage) &&
      choices(fields, areas, 3) &&
      choices(regions, places, 4) &&
      /^(?:20[2-9]\d|unknown)$/.test(y) &&
      ['ra', 'phd'].includes(mode),
    'profile',
  );
  return { stage, fields, regions, year: y === 'unknown' ? null : +y, ra: mode === 'ra' };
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
export function routesFor(p) {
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
export function selectCards(p, route, cards, previous) {
  check(Array.isArray(cards) && cards.length <= 30);
  const x = route.platform === 'xiaohongshu',
    seen = new Set(previous.map((a) => a.url)),
    pool = [];
  for (const [index, card] of cards.entries()) {
    check(Array.isArray(card) && card.length === 2);
    const [id, title] = card;
    check(
      typeof id === 'string' && (x ? /^[a-f0-9]{24}$/ : /^[1-9]\d{0,19}$/).test(id) && clean(title, 240),
      'card',
    );
    const url = (x ? 'https://www.xiaohongshu.com/explore/' : 'https://zhuanlan.zhihu.com/p/') + id;
    if (seen.has(url)) continue;
    seen.add(url);
    if (
      /求助|求定位|真诚求|求经验|求骂|求问|请问|求推荐|求分享|求捞|加微|中介|保录|签证|安调|学签|求选校|移民|一对一|帮选|找搭子|求个|求建议|怎么样[？?]|有没有|[？?]\s*$/.test(
        title,
      )
    )
      continue;
    const matches = p.fields.some((k) => areas[k][3].test(title)),
      local = places[route.region][2].test(title);
    const lab = ra.test(title) && p.ra,
      phd = study.test(title),
      caseStudy = reflection.test(title);
    if (!phd && !lab && !(local && caseStudy)) continue;
    if (
      !local &&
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
      Number(lab) * (route.purpose === 'ra' ? 12 : 2) -
      6 * /万能|中介|汇总|申请条件|薪资|津贴|保姆|指南|福利|何必|太简单|没难度|申请要求/.test(title) -
      4 * (!matches && /计算生物|Comp Bio|医学|化学|生物|物理|药学|CBB|DBBS/i.test(title)) -
      3 * (p.stage === 'master' && /直博|本科生/.test(title));
    if (score >= 7) pool.push({ index, url, title, score });
  }
  // A title shared by two applicants is not proof of a repost.
  // Read distinct titles first, then compare the evidence if capacity permits.
  const chosen = [],
    deferred = [],
    budget = route.purpose === 'base' ? 4 : 3;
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

function readBatch(value, picks, start) {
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
    return { url, at, chars, figures, photos, reported, nodes, texts, direct, useful, ra };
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
    check(Array.isArray(v) && v.length === 12, 'verdict');
    const [kind, region, field, stage, depth, use, year, page, quote, reason, caution, reply] = v;
    check(
      ['firsthand', 'guide', 'lab'].includes(kind) &&
        p.regions.includes(region) &&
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
      },
    ];
  });
}
export async function runPersonal(args, exchange, started = new Date().toISOString()) {
  check(
    typeof started === 'string' &&
      new Date(started).toISOString() === started &&
      Date.parse(started) <= Date.now() + 30000,
    'time',
  );
  const profile = profileOf(args),
    menu = routesFor(profile),
    events = [],
    items = [],
    previous = [];
  let route;
  while (previous.length < 28 && (route = nextRoute(profile, events, menu)) !== null) {
    const task = menu[route];
    const search = await exchange('search', { route, ...task }, (v) => {
      const { cards, status } = v;
      check(
        ['ok', 'empty', 'blocked', 'unavailable'].includes(status) &&
          Array.isArray(cards) &&
          !!cards.length === (status === 'ok'),
        'status',
      );
      const picks = selectCards(profile, task, cards, previous);
      return { status, cards, picks };
    });
    events.push({ type: 'search', route, blocked: search.status === 'blocked', ...search });
    if (!search.picks.length) continue;
    const batch = await exchange('read', { route, picks: search.picks }, (v) =>
      readBatch(v, search.picks, started),
    );
    batch.forEach((read, i) => {
      const pick = search.picks[i];
      previous.push({ ...pick, failed: !!read.skip });
      events.push({ type: 'read', route, read });
      items.push({ platform: task.platform, pick, read });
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
    recommendations = rankPersonal(profile, rows);
  return { version: 1, started, args, menu, events, reviews, recommendations };
}
export async function replay(run) {
  const queue = run.events.filter((e) => e.type === 'search').slice();
  let batch = [];
  const restored = await runPersonal(
    run.args,
    async (type, request, validate) => {
      if (type === 'search') {
        const entry = queue.shift();
        check(entry?.route === request.route, 'route');
        batch = run.events
          .filter((e) => e.type === 'read' && e.route === request.route)
          .map((e) => e.read);
        return validate({ status: entry.status, cards: entry.cards });
      }
      return validate(type === 'read' ? batch : run.reviews);
    },
    run.started,
  );
  check(JSON.stringify(restored) === JSON.stringify(run), 'replay');
  return restored;
}
