import { similarTitles, titleKey } from './social-quality.mjs';

// The reviewer assigns field against this profile's fields and depth from
// actionable evidence. A change of research interests requires a fresh review.
function fit(profile, row) {
  const stage = row.stage === profile.stage ? 8 : row.stage === 'unknown' ? 1 : 0;
  const year =
    profile.year == null || row.year == null ? 0 : Math.max(0, 2 - Math.abs(row.year - profile.year));
  return 16 * row.field + stage + 6 * row.depth + year + (row.use === 'ra' ? 2 : 0);
}

/** Rank verified social reviews without changing the rows or the profile. */
export function rankPersonal(profile, rows, limit = 10) {
  if (!Number.isSafeInteger(limit) || limit <= 0) return [];
  const allowed = new Set(profile.regions);
  let options = rows
    .filter(
      (row) =>
        row?.url?.trim() &&
        row.title?.trim() &&
        row.quote?.trim() &&
        allowed.has(row.region) &&
        row.field >= 1 &&
        row.depth >= 2 &&
        (profile.ra || row.use !== 'ra'),
    )
    .map((row) => ({
      row,
      base: fit(profile, row),
      // The verified post URLs identify the work by path, independent of tracking.
      link: row.url.trim().split(/[?#]/, 1)[0].replace(/\/$/, ''),
      evidence: titleKey(row.quote),
    }));

  const results = [];
  const regions = new Set(),
    uses = new Set(),
    platforms = new Set();
  while (options.length && results.length < limit) {
    let best,
      highest = -Infinity;
    for (const option of options) {
      const { row, base } = option;
      // Coverage breaks close calls. Even all three bonuses together are
      // smaller than a single depth step. Input order breaks exact ties.
      const score =
        base +
        (regions.has(row.region) ? 0 : 2) +
        (uses.has(row.use) ? 0 : 2) +
        (platforms.has(row.platform) ? 0 : 1);
      if (score > highest) {
        best = option;
        highest = score;
      }
    }
    const { row } = best;
    results.push(row);
    regions.add(row.region);
    uses.add(row.use);
    platforms.add(row.platform);

    // Remove copies after choosing their strongest representative. A matching
    // headline alone must not suppress a different applicant's experience.
    options = options.filter(
      (next) =>
        next.link !== best.link &&
        !(next.evidence === best.evidence && similarTitles(next.row.title, row.title)),
    );
  }
  return results;
}
