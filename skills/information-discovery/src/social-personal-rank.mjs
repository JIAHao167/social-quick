import { similarTitles, titleKey } from './social-quality.mjs';

// The reviewer assigns field against this profile's fields and depth from
// actionable evidence. A change of research interests requires a fresh review.
function fit(profile, row) {
  const stage = row.stage === profile.stage ? 8 : row.stage === 'unknown' ? 1 : 0;
  const year =
    profile.year == null || row.year == null ? 0 : Math.max(0, 2 - Math.abs(row.year - profile.year));
  return 16 * row.field + stage + 6 * row.depth + year + (row.use === 'ra' ? 2 : 0);
}

// Recruitment status is a judgment about this particular lead. Its year may
// refer to doctoral intake, while a research internship is offered separately.
function eligible(profile, allowed, row) {
  if (profile.version !== 2) return allowed.has(row.region);
  if (![1, 2, 3].includes(row.action)) return false;
  if (!['recruiting', 'unknown', 'historical', 'na'].includes(row.availability)) return false;
  if (row.availability === 'historical' && (row.kind === 'lab' || row.use === 'ra')) return false;
  if (row.region === 'LOCAL')
    return profile.campus && profile.ra && ['research', 'ra'].includes(row.use);
  if (row.region === 'GENERAL')
    return (
      profile.goals?.includes('general') &&
      row.kind !== 'lab' &&
      row.use !== 'ra' &&
      row.availability !== 'recruiting'
    );
  return allowed.has(row.region);
}

// Prefer a specific next step and a comparable applicant over one extra
// subject-match level. Keep engagement and unverified publication promises out.
function fitV2(profile, row, revision) {
  const goals = profile.goals ?? [];
  const sameStage = row.stage === profile.stage && row.stage !== 'other';
  const study = sameStage ? 10 + (goals.includes('taught') ? 2 : 0) : 0;
  const research = row.use === 'ra' || row.use === 'research';
  const goal =
    (goals.includes('firstpaper') && research ? 4 : 0) +
    (row.use === 'ra' ? 4 : 0) +
    (row.region === 'LOCAL' ? 3 : row.region === 'GENERAL' ? -3 : 0);
  const lead = row.kind === 'lab' || row.use === 'ra';
  const status = lead ? (row.availability === 'recruiting' ? 3 : -4) : 0;
  const cohort =
    !lead && profile.year != null && row.year != null
      ? Math.max(0, 4 - Math.abs(row.year - profile.year))
      : 0;
  const evidence = 8 * row.depth + (row.kind === 'firsthand' ? 2 : 0);
  // A general anecdote about research is not a comparable admissions case.
  // Keep strong general methods eligible, but do not amplify an inferred next
  // step when the source lacks a worked example. Lab posts have no applicant
  // degree, so use an explicit, directly relevant RA opportunity as the match.
  const general = revision >= 2 && row.region === 'GENERAL';
  const requestedLead = revision >= 2 && profile.ra && row.kind === 'lab' &&
    row.use === 'ra' && row.availability === 'recruiting' && row.field === 3 && row.action >= 2;
  const path = general ? 0 : requestedLead ? 10 : study;
  const action = general && row.depth < 3 ? Math.min(2, row.action) : row.action;
  return 12 * action + 7 * row.field + path + goal + status + cohort + evidence;
}

/** Rank verified social reviews without changing the rows or the profile. */
export function rankPersonal(profile, rows, limit = 10, revision = 2) {
  if (!Number.isSafeInteger(limit) || limit <= 0) return [];
  const allowed = new Set(profile.regions);
  let options = rows
    .filter(
      (row) =>
        row?.url?.trim() &&
        row.title?.trim() &&
        row.quote?.trim() &&
        eligible(profile, allowed, row) &&
        row.field >= 1 &&
        row.depth >= 2 &&
        (profile.ra || row.use !== 'ra'),
    )
    .map((row) => ({
      row,
      base: profile.version === 2 ? fitV2(profile, row, revision) : fit(profile, row),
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
