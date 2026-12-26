import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { rankedPool } from './social-personal.mjs';
import { reviewedTop } from './social-quality.mjs';
import { signalsFor, storyId, learnRank } from './social-learning-rank.mjs';
import { feedbackState, topicId } from './social-learning-store.mjs';
import { feedbackHTML } from './social-learning-html.mjs';

export const feedbackFile = () => join(homedir(), '.cache', 'information-discovery', 'social-feedback-v1.sqlite');

// Only accept a completed host result or an independently replayed archive.
// Keep the canonical list and its original evidence immutable.
export function learningBatch(run) {
  const session = run.session;
  let rows;
  if (run.version === 3 && !session) rows = rankedPool(run);
  else if (session?.mode === 'quick_browser' && session.version === 5 && session.decisions) {
    rows = reviewedTop(run.plan, session.picks, session.reads, session.decisions, session.picks.length)
      .map(row => {
        const [, , , , quote, reply] = session.decisions[row.index][2];
        return { ...row, quote, comment: reply?.[2] ?? null };
      });
  } else throw Error('reviewed_batch_required');
  if (rows.length > 28 || new Set(rows.map(r => storyId(r.url))).size !== rows.length ||
      run.recommendations.length !== Math.min(10, rows.length) ||
      run.recommendations.some((r,i) => rows[i].url !== r.url)) throw Error('baseline_mismatch');
  const topic = topicId(run);
  // Bind even short replies to this exact, ordered pool and evidence.
  const ref = createHash('sha256').update(JSON.stringify([topic, run.started ?? session?.began, rows]))
    .digest('hex').slice(0,16);
  return {topic, ref, rows, includeLeads:run.version === 3 && run.args[4] === 'ra'};
}

export function feedbackView(batch, state, asOfYear = new Date().getUTCFullYear()) {
  const {revision, enabled, entries} = state;
  const counts = {save:0, approve:0, skip:0};
  const marks = new Map();
  for (const {id,action} of entries) {
    counts[action]++;
    marks.set(id,action);
  }
  const freshness = state.freshness ?? 'balanced';
  const ranked = learnRank(batch.rows, enabled ? entries : [], batch.rows.length,
    {freshness: enabled ? freshness : 'balanced', asOfYear});
  const byIndex = new Map(ranked.map(r => [r.before,r]));
  const items = batch.rows.map((row,i) => {
    const key = storyId(row.url), mark = marks.get(key) ?? null;
    const scored = byIndex.get(i+1);
    const {title,url,reason,caution,quote,page,comment} = row;
    return {key, title, url, reason, caution, quote, page, comment, mark, before:i+1,
      kind:row.kind, fit:row.fit, availability:row.availability,
      discussion:row.reply ? {kind:row.reply[1],note:row.reply[3]} : row.discussion ?? null,
      year:row.kind === 'lab' ? null : row.year ?? null,
      after:scored && scored.after <= 10 ? scored.after : null, delta:scored?.delta ?? 0,
      reasons:scored?.reasons ?? ['本主题已跳过，可撤销']};
  });
  const leadsToVerify = !batch.includeLeads ? [] : items.filter(item => {
    const r = batch.rows[item.before - 1];
    return !item.after && (!enabled || item.mark !== 'skip') &&
      r.kind === 'lab' && r.field >= 2 && r.action >= 2 &&
      (r.fit === 'uncertain' || r.availability === 'unknown');
  }).slice(0,3).map(item => item.before);
  return {ref:batch.ref, revision, enabled, counts, items, freshness, asOfYear, leadsToVerify};
}

export function updateFeedback(file, batch, ref, revision, input, freshness) {
  if (ref !== batch.ref) throw Error('wrong_batch');
  const command = Array.isArray(input) ? {revision,changes:input.map(({before,action}) => {
    if (!Number.isSafeInteger(before) || before < 1 || before > batch.rows.length) throw Error('unknown_row');
    const row = batch.rows[before-1], id = storyId(row.url);
    return action === 'clear' ? {id,action} : {id,action,signals:signalsFor(row)};
  })} : {revision,control:input};
  if (freshness !== undefined) command.freshness = freshness;
  const state = feedbackState(file,batch.topic,command);
  return feedbackView(batch,state);
}

// Called after saving the canonical result. Never include marks in run.json,
// the browser search protocol or any subscription payload.
export function autoReadingList(run, save, file = feedbackFile()) {
  if (run.version !== 3 && !(run.session?.mode === 'quick_browser' &&
      run.session.version === 5 && run.session.decisions)) return null;
  const batch = learningBatch(run);
  const state = feedbackState(file,batch.topic);
  if (!state.enabled || (!state.entries.length && state.freshness !== 'recent')) return null;
  const view = feedbackView(batch,state);
  save('for-you.html', feedbackHTML(view));
  return view;
}
