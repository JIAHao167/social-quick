import { createHash } from 'node:crypto';

// Only categorical evidence can cross the boundary into the feedback store.
// Never include the applicant, source, region, search terms or free text.
const labels = {
  lab: '课题组线索', firsthand: '个人经历', guide: '方法指南',
  ra: '科研实习', research: '科研准备', interview: '面试', funding: '经费',
  application: '申请材料', experiment: '研究实验与复现', paper: '论文', letter: '推荐信',
  agent: '大模型与智能体', robotics: '机器人', remote: '远程合作', visiting: '访问与暑研',
  reading: '文献阅读与组会汇报', mentor: '导师沟通',
  questions: '面试与真题', project: '项目与能力', resume: '投递与简历', result: '反馈与结果',
  search: '检索与筛选', writing: '综合与写作', validation: '验证与局限', tools: '实例与工具',
  duration: '使用周期', comparison: '横向比较', repair: '不足与售后', context: '需求和场景',
};
const topics = [
  ['agent', /大模型|智能体|\b(?:LLMs?|agents?|agentic)\b/i],
  ['robotics', /机器人|具身|导航|路径规划|\b(?:robot(?:ics|s)?|VLA|SLAM)\b/i],
  ['remote', /线上课题|线上科研|线上实习|远程|\bremote\b/i],
  ['visiting', /访问学生|暑研|访学|\bVSRP\b/i],
  ['reading', /读论文|读文献|文献综述|文献调研|组会汇报/],
  ['mentor', /套[磁瓷]|联系导师|导师沟通|选导师/],
  ['experiment', /复现实验|实验复现|跑通实验|论文复现|对照实验/],
  ['letter', /推荐信|强推信/],
  ['paper', /发论文|篇论文|论文投稿|论文写作|投稿经历/],
];

export function storyId(url) {
  const u = new URL(url);
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) throw Error('story_url');
  return createHash('sha256').update(u.origin + u.pathname.replace(/\/+$/, '')).digest('hex');
}

export function signalsFor(row) {
  const tags = new Set();
  if (['firsthand', 'guide', 'lab'].includes(row.kind)) tags.add(row.kind);
  else if (typeof row.personal === 'boolean') tags.add(row.personal ? 'firsthand' : 'guide');
  if (['ra', 'research', 'interview', 'funding', 'application'].includes(row.use)) tags.add(row.use);
  if (['experiment', 'letter', 'paper'].includes(row.outcome)) tags.add(row.outcome);
  for (const [key, label] of Object.entries(labels)) {
    if (Array.isArray(row.facets) && row.facets.includes(label)) tags.add(key);
  }
  const text = [row.title, row.quote].filter(t => typeof t === 'string').join(' ').normalize('NFKC');
  for (const [key, pattern] of topics) if (pattern.test(text)) tags.add(key);
  // Borrowing a method from another field is not an endorsement of that field.
  if (row.field === 1) {
    tags.delete('agent');
    tags.delete('robotics');
  }
  return [...tags].slice(0, 16);
}

export function validSignals(tags) {
  return Array.isArray(tags) && tags.length <= 16 && new Set(tags).size === tags.length &&
    Array.from(tags).every(tag => typeof tag === 'string' && Object.hasOwn(labels, tag));
}

function indexFeedback(entries) {
  const byId = new Map(), counts = new Map();
  for (const {id, action, signals} of entries) {
    if (typeof id !== 'string' || !/^[0-9a-f]{64}$/.test(id) || byId.has(id) ||
        !['save', 'approve', 'skip'].includes(action) ||
        !validSignals(signals)) throw Error('learning_feedback');
    byId.set(id, action);
    for (const tag of signals) {
      if (!counts.has(tag)) counts.set(tag, {save: 0, approve: 0, skip: 0});
      counts.get(tag)[action]++;
    }
  }
  return {byId, counts};
}

// Scores are in units of one position on the original list, after skips.
// Use the strongest signal rather than stacking correlated tags from a single
// story. Saturation and weaker format-only weights limit feedback loops.
function adjustment(action, signals, counts) {
  if (action === 'save') return {delta: 3.25, reasons: ['已收藏这篇']};
  if (action === 'approve') return {delta: 2.25, reasons: ['已认可这篇']};
  let up = 0, down = 0, positive, negative;
  for (const tag of signals) {
    const c = counts.get(tag);
    if (!c) continue;
    const broad = ['firsthand', 'guide', 'research', 'application'].includes(tag);
    const support = 1.45 * c.save + 1.1 * c.approve;
    const penalty = c.skip >= 2 && !broad ? 0.6 * c.skip : 0;
    const net = broad ? Math.min(1.1, support * 0.08) : support - penalty;
    if (net > up) {
      up = net;
      positive = '相似内容获' + (c.save ? '收藏' : '认可') + '（' + labels[tag] + '）';
    }
    if (net < down) {
      down = net;
      negative = '多次跳过相似内容（' + labels[tag] + '）';
    }
  }
  const delta = Math.round((Math.min(2.15, up) + Math.max(-1.5, down)) * 100) / 100;
  return {delta, reasons: [positive, negative].filter(Boolean)};
}

// Reviewers attach a case year. It is neither a publication timestamp nor a
// recruiting deadline. Ignore dates in headlines and never infer missing years.
function recentCase(row, action, base, asOfYear) {
  const {year} = row;
  if (row.kind === 'lab' || row.availability === 'recruiting' ||
      !Number.isInteger(year) || year < 1990 || year > asOfYear) return base;
  const age = asOfYear - year;
  const reasons = [...base.reasons];
  let delta;
  if (age < 2) {
    // Preserve explicit votes and avoid turning repeated skips into a bonus.
    delta = action || base.delta < 0 ? base.delta : Math.min(2.15, base.delta + 1.1);
    reasons.push(year + ' 年案例，属于近期');
  } else {
    const volatile = ['application', 'funding', 'interview'].includes(row.use) ||
      /政策|新规|签证|截止日|申请条件|语言要求|奖学金标准/.test([row.title, row.quote].join(' '));
    const practical = !volatile && ['experiment', 'paper', 'letter'].includes(row.outcome);
    // A saved old story can teach us a useful topic without overpowering a
    // current example. Keep only a fraction of its positive score on the story.
    delta = Math.min(0, base.delta) + Math.max(0, base.delta) * 0.25 - (practical ? 2 : 4);
    reasons.push(year + (practical
      ? ' 年科研案例，降低时效权重，方法仍可参考'
      : ' 年案例，申请政策或流程可能已变，优先核实当季规则'));
  }
  return {delta: Math.round(delta * 100) / 100, reasons};
}

// Freeze boundaries between consecutive blocks of equally usable evidence.
// Upstream eligibility and de-duplication always take precedence.
function band(row) {
  if (row.depth < 2 || row.action < 2 || row.outcome === 'none' ||
      row.ranking?.promotionSignal || row.discussion?.kind === 'correction' ||
      row.reply?.[1] === 'correction') return 'weak';
  if (row.fit === 'uncertain' || ((row.kind === 'lab' || row.use === 'ra') &&
      row.availability === 'unknown')) return 'pending';
  return 'usable';
}

export function learnRank(rows, entries, limit = 10, {freshness = 'balanced', asOfYear} = {}) {
  if (!Number.isSafeInteger(limit) || limit < 1) return [];
  if (!['balanced', 'recent'].includes(freshness) || (freshness === 'recent' &&
      (!Number.isInteger(asOfYear) || asOfYear < 1990 || asOfYear > 2099))) throw Error('learning_freshness');
  const {byId, counts} = indexFeedback(entries);
  const pool = [], seen = new Set();
  let group = 0, last;
  for (const [i, row] of rows.entries()) {
    const id = storyId(row.url), action = byId.get(id);
    if (action === 'skip' || seen.has(id)) continue;
    seen.add(id);
    const current = band(row);
    if (current !== last) group++;
    last = current;
    const base = adjustment(action, signalsFor(row), counts);
    const {delta, reasons} = freshness === 'recent' ? recentCase(row, action, base, asOfYear) : base;
    pool.push({row, before: i + 1, group, score: pool.length - delta, delta, reasons,
      inferred: !action && base.delta > 0 && delta > 0});
  }
  pool.sort((a, b) => a.group - b.group || a.score - b.score || a.before - b.before);
  // Reserve an opening for a different perspective when consecutive inferred
  // boosts would crowd out an earlier, neutral candidate. Never push a direct
  // save/approval aside or pull a weaker evidence block across its boundary.
  const result = [];
  let streak = 0;
  while (pool.length && result.length < limit) {
    const front = pool[0];
    const other = streak >= 2 && front.inferred
      ? pool.findIndex(p => p.group === front.group && p.before < front.before && p.delta === 0)
      : -1;
    const [{row, before, delta, reasons, inferred}] = pool.splice(other < 0 ? 0 : other, 1);
    streak = inferred ? streak + 1 : 0;
    result.push({row, before, after: result.length + 1, delta, reasons});
  }
  return result;
}
