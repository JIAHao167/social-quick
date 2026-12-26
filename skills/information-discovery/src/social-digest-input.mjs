import { closeSync, constants, fstatSync, lstatSync, opendirSync, openSync, readSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { validateReview } from './social-quality.mjs';
import { validateVisit } from './social-watch.mjs';
import { classifyDate } from './social-watch-dates.mjs';
import { hash, rankOpportunities } from './social-opportunities.mjs';

const dirs = {
  articles: /^(?:social-session|search)-[\w-]{6}$/,
  authors: /^social-watch-[\da-f]{16}$/,
  opportunities: /^opportunities-[\w-]{6}$/
};
const check = ok => { if (!ok) throw Error('invalid_snapshot'); };
const socialURL = /^https:\/\/(?:www\.xiaohongshu\.com\/explore\/[a-f0-9]{24}|zhuanlan\.zhihu\.com\/p\/\d{1,24}|www\.zhihu\.com\/question\/\d{1,24}\/answer\/\d{1,24})$/;
const sourceOf = url => url.includes('xiaohongshu.com') ? '小红书' : '知乎';
const coverage = page => page ? '历史图文摘录 · 第 ' + page + ' 张' : '历史正文摘录';
const safe = s => typeof s === 'string' && s.trim() && s.length <= 600 &&
  !/[\x00-\x1f<>\\]|https?:|xsec_token|access[_ -]?secret|(?:cookie|secret|password|token|api[_ -]?key)\s*[:=]|bearer\s|[\w.+-]+@[\w.-]+|\b1[3-9]\d{9}\b/i.test(s);
const instant = s => typeof s === 'string' && Number.isFinite(Date.parse(s)) && new Date(s).toISOString() === s;
const top = r => { check(Array.isArray(r.recommendations) && r.recommendations.length <= 10); return r.recommendations; };

// Only projected public fields leave these adapters. Never include search queries,
// commenter identities, profile input or raw browser observations in the digest.
function articles(dir, read, _list, fresh) {
  const run = read(dir, 'run.json', true);
  const s = run?.session;
  if (!run || ['interactive_browser_host', 'checkpoint_recovery'].includes(s?.mode)) return [];
  check(s.mode === 'quick_browser' && instant(s.began) && instant(s.finished) &&
    Array.isArray(s.reads) && s.reads.length <= 100 && s.reads.length === s.picks.length);
  if (fresh) {
    check(Array.isArray(fresh.plan) && fresh.plan.length > 0 && isDeepStrictEqual(run.plan, fresh.plan) &&
      instant(fresh.started) && instant(fresh.finished) && fresh.started <= s.began &&
      s.began <= s.finished && s.finished <= fresh.finished && Array.isArray(s.picks) &&
      s.reads.length <= 16 && s.reads.some(row => !row.skip) && Array.isArray(s.decisions));
  }
  const reviews = s.decisions == null ? null : validateReview(s.decisions, s.reads);
  return top(run).flatMap(({index, title, url}) => {
    const row = s.reads[index], pick = s.picks[index];
    check(Number.isInteger(index) && !row.skip && typeof url === 'string' && row.url === url && pick.url === url &&
      pick.title === title && instant(row.observedAt) && row.observedAt >= s.began && row.observedAt <= s.finished);
    const base = {kind:'articles', title, url, capturedAt:row.observedAt, source:sourceOf(url)};
    if (!reviews) {
      if (!Number.isSafeInteger(row.bodyChars) || row.bodyChars < 180 || row.tags?.includes(11)) return [];
      return [{...base, body:'网页文字初筛，记录正文 ' + row.bodyChars + ' 字，未保留逐字引文。', quality:0.4, coverage:'历史文字初筛'}];
    }
    const [kind, depth, reason, page, quote] = reviews[index][2];
    check(['firsthand','guide'].includes(kind) && depth > 0);
    if (fresh) check(Number.isSafeInteger(row.bodyChars) && row.bodyChars >= 0 &&
      (row.bodyChars > 0 || (page > 0 && Number.isSafeInteger(row.figures) && page <= row.figures)));
    return [{...base, body:reason, quote, quality:depth / 3, coverage:coverage(page)}];
  });
}

function authors(dir, read, list) {
  return list(dir, name => /^visit-[\w-]{6}$/.test(name)).flatMap(visit => {
    const path = join(dir, visit);
    const r = read(path, 'report.json', true);
    if (!r) return [];
    const plan = read(path, 'plan.json'), data = read(path, 'visit.json'), review = read(path, 'reviews.json');
    check(r.version === 'social-watch-v1' && r.mode === 'host_judgment' && typeof plan.baseline === 'string' && /^[a-f0-9]{64}$/.test(plan.baseline) &&
      r.observedAt === data.observedAt && plan.authors.length <= 10);
    const stamp = read(dir, 'next-' + plan.baseline + '.json');
    check(stamp.parent === plan.baseline && stamp.visit === visit && stamp.input === hash({plan,data,review}) &&
      stamp.digest === hash(stamp.state) && /^[a-f0-9]{64}$/.test(stamp.state.source) &&
      dir.endsWith(stamp.state.source.slice(0,16)) && stamp.state.observedAt === data.observedAt);
    validateVisit(plan, data);
    return top(r).map(({author, url}) => {
      const person = stamp.state.authors.find(a => a.url === author);
      const work = data.profiles.find(p => p.url === author).works.find(w => w.url === url);
      const rating = review.authors.find(a => a.url === author).reviews.find(w => w.url === url);
      const time = classifyDate(work.date, work.at, plan.baselineAt, plan.days);
      const scores = [rating.quality, rating.relevance, rating.practical];
      check(person.delivered.includes(url) && time.window === 'recent' && work.quote && (work.page || work.chars >= 180) &&
        ['firsthand','guide','opportunity'].includes(rating.kind) && scores.every(n => [2,3].includes(n)) &&
        scores.reduce((a,b) => a+b) >= 7);
      return {kind:'authors', title:work.title, url, body:rating.reason, quote:work.quote,
        author:person.name, publishedAt:time.kind === 'published' ? time.day : null,
        capturedAt:work.at, quality:rating.quality / 3, coverage:coverage(work.page), source:sourceOf(url)};
    });
  });
}

// Only the newest committed scan may nominate opportunities. A later closure
// or withdrawal must invalidate an earlier call, even if it has a future date.
function opportunities(dir, read) {
  let report, parent = null;
  for (;;) {
    const pointer = read(dir, 'next-' + (parent || 'first') + '.json', true);
    if (!pointer) break;
    check(typeof pointer.name === 'string' && /^scan-[\w-]{6}$/.test(pointer.name));
    report = read(join(dir, pointer.name), 'report.json');
    check(report.version === 'social-opportunities-v1' && report.verification === 'official_page_review' &&
      report.previous === parent && hash(report) === pointer.digest);
    parent = pointer.digest;
  }
  if (!report) return [];
  const {topic, asOf, records:items} = report;
  const ranked = rankOpportunities({topic, asOf, items});
  check(hash(top(ranked)) === hash(top(report)));
  return ranked.recommendations.map(r => {
    const s = r.sources[0];
    const excerpt = s.fragments.find(([k]) => k === 'deadline') ?? s.fragments[0];
    check(excerpt && /^\/[\w.~/-]*$/.test(new URL(s.url).pathname) && !/token|secret|password|bearer|cookie/i.test(s.url) &&
      [...new URL(s.url).searchParams.values()].every(v => /^[\w.-]{1,64}$/.test(v)));
    return {kind:'opportunities', title:r.institution + ' · ' + r.title, url:s.url,
      body:[r.reason, r.funding, r.requirements].join(' '), quote:excerpt[1], deadline:r.deadline,
      capturedAt:s.at, quality:r.priority / 100, coverage:'历史官网核读', source:'官方网站'};
  });
}

// Fixed directory depth. Only generator-owned basenames and checked hashes
// are used as path components. Never descend into fit-* or follow links.
export function importDigestItems(root, kinds = Object.keys(dirs), fresh) {
  const items = [], issues = new Set();
  const adapters = {articles, authors, opportunities};
  const selected = [...new Set(kinds)];
  const live = fresh !== undefined;
  const invalid = () => ({items:[], issues:['invalid_articles']});
  if (live && (!selected.includes('articles') || typeof fresh?.sessionName !== 'string' ||
    !dirs.articles.test(fresh.sessionName))) return invalid();
  check(selected.every(k => typeof k === 'string' && Object.hasOwn(dirs, k)));
  if (!selected.length) return {items, issues:[]};
  let files = 256, entries = 4096, bytes = 24 * 1024 * 1024;
  const limited = () => { issues.add('input_limit'); throw Error('limit'); };
  function list(dir, accepts) {
    check(lstatSync(dir).isDirectory());
    const result = [], handle = opendirSync(dir);
    try {
      for (let d; (d = handle.readSync());) {
        if (--entries < 0) { issues.add('input_limit'); break; }
        if (accepts(d.name)) {
          if (d.isDirectory()) result.push(d.name);
          else issues.add('unsafe_input');
        }
      }
    } finally { handle.closeSync(); }
    return result.sort();
  }
  function read(dir, name, optional = false) {
    if (--files < 0) limited();
    check(lstatSync(dir).isDirectory());
    const file = join(dir, name);
    const stat = lstatSync(file, {throwIfNoEntry:false});
    if (!stat && optional) return null;
    check(stat?.isFile());
    if (stat.size > 2 * 1024 * 1024 || (bytes -= stat.size) < 0) limited();
    const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try {
      const opened = fstatSync(fd);
      check(opened.isFile() && opened.ino === stat.ino && opened.size === stat.size);
      const buffer = Buffer.alloc(stat.size);
      check(readSync(fd, buffer, 0, buffer.length, 0) === buffer.length);
      const value = JSON.parse(buffer.toString('utf8'));
      check(value && typeof value === 'object' && !Array.isArray(value));
      return value;
    } finally { closeSync(fd); }
  }
  try {
    const base = resolve(root);
    if (live) check(lstatSync(base).isDirectory());
    else if (!lstatSync(base, {throwIfNoEntry:false})) return {items, issues:[]};
    const names = live ? [fresh.sessionName] : list(base, n => selected.some(k => dirs[k].test(n)));
    for (const name of names) {
      const kind = selected.find(k => dirs[k].test(name));
      if (files <= 0 || bytes <= 0) { issues.add('input_limit'); break; }
      try {
        for (const row of adapters[kind](join(base,name),read,list,fresh)) {
          if (!safe(row.title) || !safe(row.body) || (row.quote != null && !safe(row.quote)) ||
            (row.author != null && !safe(row.author)) || (kind !== 'opportunities' && !socialURL.test(row.url))) {
            issues.add('unsafe_input');
            continue;
          }
          if (live) {
            row.freshBrowser = true;
            row.coverage = row.coverage.replace(/^历史/, '本轮');
          }
          items.push({quote:null, author:null, deadline:null, publishedAt:null, ...row});
        }
      } catch { issues.add('invalid_' + kind); }
    }
  } catch { issues.add('input_unavailable'); }
  if (live && (!items.length || issues.size)) return invalid();
  return {items, issues:[...issues]};
}
