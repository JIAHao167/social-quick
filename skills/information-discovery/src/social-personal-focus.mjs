// Only catalogued school names and topics may enter a public search. The
// local university is a research venue, never a new PhD destination.
const campuses = {
  cuhksz: '港中深', cuhk: '香港中文大学', hkust: '香港科技大学',
  hku: '香港大学', sustech: '南方科技大学', sjtu: '上海交大',
  zju: '浙江大学', nus: '新加坡国立大学', ntu: '南洋理工大学',
  uoft: '多伦多大学', ubc: '英属哥伦比亚大学', kaust: 'KAUST', mbzuai: 'MBZUAI',
};
export function enrichProfile(base, flags) {
  if (typeof flags === 'string' && /^v3(?:$|:)/.test(flags))
    return { ...enrichProfile(base, 'v2' + flags.slice(2)), version: 3 };
  if (typeof flags !== 'string' || !/^v2(?::[a-z]+(?:,[a-z]+)*)?$/.test(flags))
    throw Error('profile');
  const options = flags === 'v2' ? [] : flags.slice(3).split(',');
  const schools = options.filter((key) => Object.hasOwn(campuses, key));
  const goals = options.filter((key) => !schools.includes(key));
  if (new Set(options).size !== options.length || schools.length > 1 ||
      (schools.length && !base.ra) || (goals.includes('taught') && base.stage !== 'master') ||
      goals.some((v) => !['taught', 'firstpaper', 'general', 'switch'].includes(v)))
    throw Error('profile');
  return { ...base, version: 2, goals, campus: schools[0] ?? null };
}

export function focusMenu(p, areas, places, revision = 2) {
  const menu = [], seen = new Set();
  const add = (region, platform, keyword, purpose) => {
    const id = platform + '/' + keyword;
    if (!seen.has(id)) menu.push({ region, platform, keyword, purpose });
    seen.add(id);
  };
  const x = 'xiaohongshu', z = 'zhihu';
  const [broad, cn, en] = areas[p.fields[0]];
  const stage = p.goals.includes('taught') ? '授课硕' :
    p.stage === 'master' ? '硕士' : p.stage === 'bachelor' ? '本科' : '';
  const join = (...words) => words.filter(Boolean).join(' ');
  for (const [i, region] of p.regions.entries()) {
    const [name, school] = places[region];
    const target = name !== school && broad === 'CS' ? school : name;
    const base = i % 2 ? x : z;
    const intent = p.version === 3 && broad === 'CS'
      ? target === name ? join(target, 'AI PhD', '申请总结') :
        join(target, p.ra ? (region === 'SA' ? 'VSRP' : '科研实习') : 'PhD 面试', '经验')
      : null;
    add(region, base, intent ?? (target === name ?
      join(name, broad, 'PhD', region === 'CA' ? 'offer' : '', '经验') :
      join(target, '博士申请')), 'base');
    add(region, base === x ? z : x, join(target, broad, 'PhD', stage, '申请'), 'stage');
    for (const [j, code] of p.fields.entries()) {
      add(region, (i+j)%2 ? z : x, join(target, areas[code][j%2 ? 1 : 2], 'PhD', '经验'), 'field');
    }
    if (p.ra) {
      add(region, x, join(target, region === 'SA' ? 'VSRP' : '暑研', '经验'), 'ra');
      add(region, z, join(target, en, '科研实习'), 'ra');
    }
    if (p.goals.includes('firstpaper'))
      add(region, z, join(target, broad, 'PhD', '无论文'), 'firstpaper');
    if (p.goals.includes('switch'))
      add(region, x, join(target, broad, '转方向', '申博'), 'switch');
  }
  if (p.campus) {
    const campus = campuses[p.campus];
    const level = revision === 1 || p.stage === 'master' ? '硕士' : stage;
    add('LOCAL', x, join(campus, level, '进组', '科研'), 'campus');
    add('LOCAL', z, join(campus, stage, '科研'), 'campus');
    for (const k of p.fields) add('LOCAL', x, join(campus, areas[k][1], 'RA'), 'campus');
  }
  if (p.goals.includes('general')) {
    if (p.goals.includes('firstpaper')) {
      add('GENERAL', z, join(broad, '博士申请', '没有论文'), 'firstpaper');
      add('GENERAL', x, join(cn, '第一篇论文', '科研'), 'firstpaper');
    }
    if (p.ra) {
      add('GENERAL', x, join(cn, 'RA', '科研实习', '发论文'), 'ra');
      add('GENERAL', z, join(stage, '科研实习', '进组'), 'ra');
    }
    add('GENERAL', z, join(stage, en, '申博', '推荐信'), 'stage');
  }
  // A placement is not always a summer internship. Let the host look for
  // research assistant roles and writing experience within the requested region
  // even when a user has not opted into cross-region methods.
  if (revision >= 2) {
    for (const region of p.regions) {
      const [name, school] = places[region];
      const target = name !== school && broad === 'CS' ? school : name;
      if (p.ra) add(region, x, join(target, cn, 'RA', '科研助理'), 'ra');
      if (p.goals.includes('firstpaper'))
        add(region, x, join(target, cn, '第一篇论文', '投稿经验'), 'firstpaper');
    }
  }
  if (p.version === 3) {
    // Broad lab vocabulary surfaces posts that omit field names in headlines.
    if (p.campus) {
      add('LOCAL', x, join(campuses[p.campus], '实验室', '招新'), 'campus');
      add('LOCAL', x, join(campuses[p.campus], '访问学生', '科研实习'), 'campus');
      add('LOCAL', z, join(campuses[p.campus], cn, '研究助理'), 'campus');
    }
    if (p.goals.includes('general')) {
      if (p.goals.includes('firstpaper')) {
        add('GENERAL', z, join(stage, '科研', '第一篇论文', '经验'), 'firstpaper');
        add('GENERAL', x, join(cn, '科研', '复现', '投稿'), 'firstpaper');
      }
      if (p.ra) {
        add('GENERAL', x, join(cn, '科研实习', '远程'), 'ra');
        add('GENERAL', z, join(broad, '暑研', '强推', '经验'), 'ra');
      }
    }
  }
  return menu;
}

// After the first pass, the host can change the priority based on what it
// actually read, but it cannot replace a query with untrusted site content.
export function focusOptions(p, events, menu) {
  const searched = events.filter((e) => e.type === 'search');
  const done = new Set(searched.map((e) => e.route));
  const reads = events.filter((e) => e.type === 'read');
  const blocked = new Set(events.filter((e) => e.blocked || e.read?.skip === 'blocked')
    .map((e) => menu[e.route].platform));
  const left = 9 - done.size;
  if (left <= 0 || reads.length >= 28) return [];
  const options = menu.map((r, route) => ({route, ...r}))
    .filter((r) => !done.has(r.route) && !blocked.has(r.platform));
  const needed = [...(p.campus ? ['campus'] : []), ...(p.ra ? ['ra'] : []),
    ...(p.goals.includes('firstpaper') ? ['firstpaper'] : [])]
    .filter((purpose) => options.some((r) => r.purpose === purpose) &&
      !searched.some((e) => menu[e.route].purpose === purpose));
  // A mention in an unrelated post is not a search for internships.
  const covered = new Set(reads.filter((e) => !e.read.skip && e.read.direct && e.read.useful)
    .map((e) => menu[e.route].region));
  const priority = (r) => r.purpose === 'base' ? 100 :
    needed.includes(r.purpose) ? 50 - needed.indexOf(r.purpose) :
      !covered.has(r.region) ? 12 : 0;
  return options.filter((r) => r.purpose === 'base' || left > needed.length || needed.includes(r.purpose))
    .sort((a, b) => priority(b) - priority(a) || a.route - b.route);
}
