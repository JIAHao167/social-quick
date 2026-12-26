// Only user keywords select a profile. A title cannot change the search intent.
const profiles = {
  career: {
    label: '求职',
    focus: /面试|面经|校招|春招|秋招|实习|求职|社招|简历|找工作|招聘|应聘|投递|转行|笔试|跳槽/,
    aspects: [
      ['面试与真题', /面试|面经|一面|二面|三面|终面|笔试|真题|手撕|技术面|业务面/],
      ['项目与能力', /项目|案例|SQL|指标|业务分析|算法|代码|作品集/i],
      ['投递与简历', /投递|简历|网申|筛选/],
      ['反馈与结果', /反思|复盘|挂了|通过|拒信|offer|上岸|失败/i],
    ],
    prompt: '对照岗位和轮次看实际问题、回答思路和面试反馈。',
  },
  research: {
    label: '科研',
    focus: /科研|检索文献|文献|论文|学术|研究方法|实验设计|复现|综述|投稿|定性研究|定量研究|meta分析/i,
    aspects: [
      ['检索与筛选', /检索|数据库|关键词|筛选|搜索式|纳入|排除|查文献|搜文献/],
      ['综合与写作', /写作|怎么写|如何写|撰写|框架|提纲|结构|分类|对比|归纳|整合|矩阵/],
      ['验证与局限', /复现|评价|偏差|局限|缺陷|验证|对照|误差|盲审|审稿/],
      ['实例与工具', /案例|示例|举例|步骤|实操|Zotero|EndNote|流程|代码|实例/i],
    ],
    prompt: '核对方法步骤、可复用的示例和适用条件，必要时追溯原始研究。',
  },
  product: {
    label: '产品调研',
    focus:
      /调研|竞品|选购|测评|评测|横评|对比|使用体验|使用感受|值得买|实测|长测|避坑|耐用|工学椅|用户访谈|需求分析/,
    aspects: [
      [
        '使用周期',
        /长期|长测|用了|用后|用过|使用.{0,5}[年月]|[一二三四五六七八九十半\d]+个?[年月周天]|耐用/,
      ],
      ['横向比较', /横评|对比|比较|竞品|区别|实测|横测|对照|VS/i],
      ['不足与售后', /缺点|不足|退货|翻车|异响|维修|售后|坏了|踩坑|避坑|不适合|不舒服/],
      ['需求和场景', /场景|访谈|用户|需求|样本|身高|体重|预算|适合|办公|久坐|实际使用/],
    ],
    prompt: '核对真实使用条件、比较对象和缺点，留意推广和样本局限。',
  },
  generic: { label: '主题', focus: /$a/, aspects: [], prompt: '核对具体情境、实际做法与适用限制。' },
};
const filler =
  /面试题|怎么写|如何写|工作经验|经验分享|经验总结|求职|招聘|面经|面试|实习|校招|秋招|春招|社招|笔试|简历|转行|科研|学术|写作|撰写|方法|流程|产品调研|长期|真实|使用体验|使用感受|测评|评测|横评|实测|对比|选购|推荐|经验|总结|分享|技巧|攻略|如何|怎么|入门|教程|避坑|指南|复盘|案例|分析方法|步骤|有哪些|值得买|的|与|和/g;
const aliases = [
  [/\bdata\s+analysts?\b/gi, '数据分析'],
  [/\binterview(?:ing|s)?\b/gi, '面试'],
  [/\b(?:reproduction|reproducing|replication|reproducibility)\b/gi, '复现'],
  [/数据分析师|数据分析|数分|数据分析岗/g, '数据分析'],
  [/人体工学椅|工学椅|人体工程学椅/g, '工学椅'],
  [/文献综述|文献回顾|研究综述|literature\s*review/gi, '综述'],
  [/\breviews?\b/gi, '测评'],
  [/面试经验|面经|面试题|一面|二面|三面|终面|业务面|技术面/g, '面试'],
];
function normalize(s) {
  s = s.normalize('NFKC').toLowerCase();
  for (const [r, x] of aliases) s = s.replace(r, x);
  return s;
}
export function intentFor(k) {
  if (/申博|博士申请|申请.{0,5}博士|美博|德博|ph\.?d.{0,3}申请/i.test(k)) return null;
  if (/用户访谈|产品调研|竞品分析/.test(k) && !/面试|面经|求职/.test(k)) return 'product';
  for (const name of ['career', 'research', 'product']) if (profiles[name].focus.test(k)) return name;
  return /博士|ph\.?d|读博/i.test(k) ? null : 'generic';
}
export const displayIntent = (name) => profiles[name]?.label;
export const hint = (name) => profiles[name]?.prompt;
export function aspects(name, s, version = 6) {
  // Old text-only baselines grouped sitting hours and release years with duration.
  if (name === 'product' && version === 4)
    return profiles.product.aspects
      .filter(([label, rx]) =>
        label === '使用周期'
          ? rx.test(s) || s.includes('久坐')
          : label === '需求和场景'
            ? /场景|访谈|用户|需求|样本|身高|体重|预算|适合|办公|实际使用/.test(s)
            : rx.test(s),
      )
      .map(([label]) => label);
  return profiles[name].aspects
    .filter(([label, rx]) =>
      name === 'product' && version >= 6 && label === '使用周期'
        ? usageDuration(s)
        : rx.test(name === 'product' ? s.replace(/20\d\d年/g, '') : s),
    )
    .map(([label]) => label);
}
// A date, a job tenure or hours per day cannot establish product ownership.
function usageDuration(s) {
  const value = s.normalize('NFKC').replace(/(?:19|20)\d\d年(?:\d{1,2}月)?(?:\d{1,2}日)?|\s/g, '');
  if (/旧款|上一款|上一个|旧型号|前一代|工龄|工作年限|(?:工作|从业)[零一二三四五六七八九十两\d]+年/.test(value)) return false;
  return /(?:入手|买来|买了|购入|用|坐|回访|实测|体验|长测)(?:到现在|至今|已经|了|快|将近|接近|约|整|超过|近|有){0,4}(?:半年|[零一二三四五六七八九十两\d]{1,3}个?[周月年天])(?!款)|(?:半年|[零一二三四五六七八九十两\d]{1,3}个?[周月年天])的?(?:使用|长测|实测|回访|佩戴|体验)/.test(value);
}
function tokens(s) {
  return s.match(/[a-z0-9]+(?:\+\+|#)?|[\u4e00-\u9fff]+/gi) || [];
}
function grams(s) {
  return s.length < 3 ? [s] : Array.from({ length: s.length - 1 }, (_, i) => s.slice(i, i + 2));
}
export function topicPrior(k, title, name = intentFor(k)) {
  const t = normalize(title),
    q = normalize(k),
    p = profiles[name];
  const terms = tokens(q.replace(filler, ' ')).filter((s) => s.length > 1 || /[a-z0-9]/i.test(s));
  // Match standalone Latin terms, e.g. Java vs JavaScript and AI vs paid.
  const latin = /^[a-z0-9+#]+$/;
  const words = new Set(tokens(t));
  const hits = terms.map((term) =>
    latin.test(term)
      ? Number(words.has(term))
      : t.includes(term)
        ? 1
        : grams(term).filter((v) => t.includes(v)).length / (term.length - 1),
  );
  if (terms.length && terms.length <= 3 && latin.test(terms[0]) && !hits[0]) return 0;
  if (name === 'product' && terms.some((term, i) => /^\d+$/.test(term) && !hits[i])) return 0;
  const coverage = hits.length ? hits.reduce((a, b) => a + b, 0) / hits.length : 0;
  const facets = aspects(name, title, 6);
  if (
    terms.length
      ? coverage < 0.45
      : !p.focus.test(t) && !facets.length && !tokens(q).some((v) => t.includes(v))
  )
    return 0;
  if (/招募令|课程报名|限时特惠|代写|内推码|扫码报名|直播预告|招聘公告|领券下单/.test(title)) return 0;
  if (/^(数据分析师|数分|数据分析)/.test(k) && !t.includes('数据分析')) return 0;
  if (/工学椅/.test(q) && !t.includes('工学椅')) return 0;
  if (
    name === 'research' &&
    /复现/.test(q) &&
    !/复现|重现|复刻|复测|复跑|跑通|论文代码|开源实现|重复实验|复验/.test(t)
  ) return 0;
  const specialized =
    name === 'career' && /面试/.test(q)
      ? /面试|笔试|真题|面题|手撕/.test(t)
      : name === 'research' && /综述/.test(q)
        ? /综述/.test(t)
        : true;
  if (!specialized) return 0;
  // Hours per day and model years are not evidence of months of ownership.
  const longevity = name === 'product' && /长期|长测|耐用|用后|使用周期/.test(k);
  const timeHint = usageDuration(t);
  const experience = longevity
    ? timeHint
      ? 9
      : /用后|使用体验|用了|真实感受|体验报告|回访|长测|使用感受|售后|异响/.test(t)
        ? 4
        : 0
    : 0;
  const campaign = longevity && /双十[一二]|618|大促|选购|横评|种草|选哪|谁更|怎么选|测评/.test(t);
  return Math.max(
    1,
    experience -
      5 * Number(campaign) +
      Math.round(6 * coverage) +
      3 * Number(p.focus.test(t)) +
      2 * Math.min(3, facets.length) +
      2 * Number(/复盘|经验|记录|实践|亲测|案例|实战|教程|过程|亲历/.test(title)) -
      4 * Number(/必看|速成|一键|闭眼入|必买|排行榜|合集|好物种草/.test(title)),
  );
}
export function evidenceValue(name, depth, personal, quote, version = 6) {
  const breadth = Math.min(2, aspects(name, quote, version).length);
  const experience = { career: 4, research: 1, product: 4, generic: 3 }[name];
  return depth * 10 + experience * Number(personal) + breadth;
}
