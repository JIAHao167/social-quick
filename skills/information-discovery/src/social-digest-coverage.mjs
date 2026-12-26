// Projection of a verified quick_browser run. Never persist titles, URLs,
// free-form searches, excerpts, author information, or individual comments.
const platforms = ['xiaohongshu', 'zhihu'];
const publicSearches = new Map([['美国博士申请经验', 'US'], ['德国博士申请经验', 'DE']]);
function check(ok) {
  if (!ok) throw new Error('invalid_browser_coverage');
}
function count(n) {
  check(Number.isSafeInteger(n) && n >= 0 && n <= 60000);
  return n;
}

// If the subscription further filters or reorders the browser shortlist,
// pass the actual report.picks to restrict recommendation counts to that set.
// Reading and search counts always cover the full batch.
export function browserCoverage(run, selected = run.recommendations) {
  const {plan, lists, session, recommendations} = run;
  check(session?.mode === 'quick_browser' && Array.isArray(plan) && plan.length > 0 &&
    plan.length <= 8 && lists?.length === plan.length && session.reads?.length <= 16 &&
    session.reads.length === session.picks?.length && Array.isArray(selected) && selected.length <= 10);
  const terms = new Set(plan.map(p => p.keyword));
  const routes = plan.map(({platform, keyword}, i) => {
    check(platforms.includes(platform) && typeof keyword === 'string' && keyword.trim() &&
      Array.isArray(lists[i]) && lists[i].length <= 30);
    const label = publicSearches.has(keyword) ? keyword : '主题 ' + ([...terms].indexOf(keyword) + 1);
    return {platform, keyword:label, candidates:lists[i].length, read:0, skipped:0,
      recommended:0, visibleTexts:0, knownGap:0, unknownTotals:0};
  });
  const uniqueCandidates = new Set(lists.flat()).size;
  check(uniqueCandidates === run.uniqueCandidates);
  const images = {detected:0, unknownTotals:0, citedPages:0};
  const comments = {nodes:0, visibleTexts:0, nonText:0, clipped:0, knownGap:0,
    unknownTotals:0, counterConflicts:0, completeVisibleThreads:0, cited:0};
  const byPlatform = {xiaohongshu:0, zhihu:0}, bySearchRegion = {US:0, DE:0, other:0};
  let read = 0, skipped = 0, bodyArticles = 0;
  for (const [i, row] of session.reads.entries()) {
    const pick = session.picks[i];
    check(Number.isInteger(pick.route) && routes[pick.route]);
    const route = routes[pick.route];
    if (row.skip) {
      skipped++;
      route.skipped++;
      continue;
    }
    check(pick.url === row.url && typeof row.url === 'string');
    read++;
    route.read++;
    if (count(row.bodyChars)) bodyArticles++;
    if (row.figures === null) images.unknownTotals++;
    else images.detected += count(row.figures);
    const evidence = session.decisions?.[i]?.[2];
    // An evidence page number identifies one cited page, not a count of
    // inspected images. Saved quick runs do not record every page viewed.
    if (evidence?.[3] > 0) images.citedPages++;
    if (evidence?.[5]) comments.cited++;
    const t = row.thread, nodes = count(t.pages.at(-1));
    check(nodes === count(t.texts) + count(t.empty));
    comments.nodes += nodes;
    route.visibleTexts += t.texts;
    comments.visibleTexts += t.texts;
    comments.nonText += t.empty;
    comments.clipped += count(t.clipped);
    if (row.status?.completeVisibleText === true) comments.completeVisibleThreads++;
    // Keep unknown totals and contradictory counters distinct. Never subtract
    // an over-count from another page's gap or add alternate sort samples.
    if (t.reported === null) {
      route.unknownTotals++;
      comments.unknownTotals++;
    } else {
      const gap = count(t.reported) - nodes;
      if (gap < 0) comments.counterConflicts++;
      else {
        comments.knownGap += gap;
        route.knownGap += gap;
      }
    }
  }
  const chosen = new Set();
  for (const {url} of selected) {
    const item = recommendations.find(r => r.url === url);
    check(typeof url === 'string' && !chosen.has(url) && item && Number.isInteger(item.index) &&
      session.reads[item.index]?.url === url && !session.reads[item.index].skip);
    chosen.add(url);
    const route = routes[session.picks[item.index].route];
    route.recommended++;
    byPlatform[route.platform]++;
    bySearchRegion[publicSearches.get(route.keyword) ?? 'other']++;
  }
  // Empty lists also occur for inaccessible pages. They cannot establish
  // that a search completed, nor that the platform returned zero results.
  const routesWithCandidates = routes.filter(row => row.candidates > 0).length;
  return {routes, routesWithCandidates, uniqueCandidates, read, skipped, bodyArticles, images,
    comments, recommended:chosen.size, byPlatform, bySearchRegion};
}

export function describeCoverage(summary) {
  const {routes, routesWithCandidates:n, uniqueCandidates, read, skipped, bodyArticles, images:i,
    comments:c, recommended, byPlatform:p, bySearchRegion:r} = summary;
  const note = n < routes.length ? '，其余检索未能核实' : '';
  const distribution = r.US || r.DE
    ? '，按检索词分组为美国 ' + r.US + ' 篇、德国 ' + r.DE + ' 篇' + (r.other ? '、其他 ' + r.other + ' 篇' : '')
    : '';
  return [
    n + '/' + routes.length + ' 组检索取得候选' + note + '，去重后 ' + uniqueCandidates + ' 条。',
    '成功打开 ' + read + ' 篇，跳过 ' + skipped + ' 篇。取得正文文字 ' + bodyArticles + ' 篇，引用图页 ' +
      i.citedPages + ' 张。',
    '可见评论文字 ' + c.visibleTexts + ' 条，已知评论节点缺口 ' + c.knownGap + ' 条，' + c.unknownTotals +
      ' 篇总数未知' + (c.counterConflicts ? '，' + c.counterConflicts + ' 篇计数冲突' : '') +
      '。可见文字通过完整性检查 ' + c.completeVisibleThreads + ' 篇。',
    '推荐 ' + recommended + ' 篇，其中小红书 ' + p.xiaohongshu + ' 篇、知乎 ' + p.zhihu + ' 篇' + distribution + '。'
  ].join('');
}
