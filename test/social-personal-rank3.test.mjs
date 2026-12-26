import test from 'node:test';
import assert from 'node:assert/strict';
import { rankPersonal } from '../skills/information-discovery/src/social-personal-rank.mjs';

const profile = Object.freeze({
  version: 3,
  fields: ['transport'],
  stage: 'bachelor',
  regions: ['AU', 'CA'],
  year: 2032,
  goals: ['firstpaper', 'general'],
  campus: 'ubc',
  ra: true,
});
const entry = (id, change = {}) => Object.freeze({
  url: 'https://example.org/answer/' + id,
  title: '研究申请经历 ' + id,
  quote: '申请时提交了第 ' + id + ' 份研究计划。',
  platform: 'zhihu',
  region: 'AU',
  kind: 'firsthand',
  use: 'application',
  availability: 'na',
  stage: 'bachelor',
  year: null,
  field: 3,
  depth: 3,
  action: 3,
  fit: 'direct',
  outcome: 'process',
  ...change,
});
const opening = { kind: 'lab', use: 'ra', stage: 'unknown', availability: 'recruiting' };

test('v3 excludes hard conflicts, expired leads and incomplete reviews, keeping historical cases', () => {
  const older = entry(1, { availability: 'historical', year: 2018, fit: 'transfer' });
  const rejected = [
    entry(2, { ...opening, fit: 'conflict' }),
    entry(3, { ...opening, availability: 'historical' }),
    entry(4, { ...opening, availability: 'closed' }),
    entry(5, { use: 'ra', availability: 'historical' }),
    entry(6, { fit: undefined }),
    entry(7, { outcome: 'promised' }),
    entry(8, { depth: 1 }),
    entry(9, { action: 4 }),
    entry(10, { quote: ' ' }),
    entry(11, { region: 'UK' }),
    entry(12, { ...opening, region: 'GENERAL' }),
    entry(13, { region: 'LOCAL' }),
  ];
  assert.deepEqual(rankPersonal(profile, [...rejected, older]), [older]);
});

test('v3 keeps local research and transferable methods within the requested scope', () => {
  const local = entry(1, { region: 'LOCAL', use: 'research', outcome: 'experiment' });
  const general = entry(2, { region: 'GENERAL', kind: 'guide', fit: 'transfer', outcome: 'paper' });
  const lead = entry(3, opening);
  const rows = [general, local, lead];
  assert.deepEqual(rankPersonal({ ...profile, ra: false, campus: null }, rows), [general]);
  assert.deepEqual(rankPersonal({ ...profile, goals: [], campus: null }, rows), [lead]);
  assert.deepEqual(rankPersonal(profile, rows), [local, lead, general]);
});

test('v3 favors actionable evidence over an unresolved lead, a pending condition or a vague promise', () => {
  const method = entry(1, { region: 'GENERAL', use: 'research', field: 2, fit: 'transfer', outcome: 'paper' });
  const vague = entry(2, { ...opening, outcome: 'none' });
  const pending = entry(3, { ...opening, availability: 'unknown' });
  const conditional = entry(4, { fit: 'uncertain' });
  const current = entry(5, { ...opening, year: 2019 });
  const shorter = entry(6, { ...opening, action: 2, depth: 2 });
  const anecdote = entry(7, { region: 'GENERAL', use: 'research', depth: 2 });
  const rows = [vague, pending, conditional, anecdote, shorter, method, current];
  assert.deepEqual(rankPersonal(profile, rows), [current, method, shorter, anecdote, pending, conditional, vague]);
});

test('v3 uses the reviewed outcome and the user’s goals independently of topic or engagement', () => {
  const process = entry(1, { likes: 900000, read: { nodes: 4000, texts: 4000 } });
  const paper = entry(2, { outcome: 'paper' });
  const experiment = entry(3, { use: 'research', outcome: 'experiment' });
  const letter = entry(4, { use: 'research', outcome: 'letter' });
  const rows = Object.freeze([process, paper, experiment, letter]);
  const other = { ...profile, fields: ['math'], campus: null, ra: false, goals: [] };
  assert.equal(rankPersonal(other, rows, 1)[0], process);
  assert.equal(rankPersonal({ ...other, ra: true }, rows, 1)[0], letter);
  assert.deepEqual(rankPersonal({ ...other, goals: ['firstpaper'] }, rows, 2), [paper, experiment]);
  assert.equal(rankPersonal(other, [paper, process], 1)[0], paper);
});

test('v3 matches applicant stage only for comparable cases and respects individual applicability', () => {
  const bachelor = entry(1);
  const master = entry(2, { stage: 'master' });
  const transferable = entry(3, { fit: 'transfer' });
  assert.deepEqual(rankPersonal(profile, [transferable, bachelor], 1), [bachelor]);
  assert.equal(rankPersonal({ ...profile, stage: 'master' }, [bachelor, master])[0], master);
  const a = entry(4, { region: 'GENERAL', stage: 'master', fit: 'transfer' });
  const b = entry(5, { region: 'GENERAL', fit: 'transfer' });
  assert.deepEqual(rankPersonal(profile, [a, b]), [a, b]);
});

test('v3 diversifies only equally supported recommendations and retains independent answers', () => {
  const first = entry(1, { outcome: 'paper' });
  const copy = entry(2, { url: first.url + '/?from=feed', depth: 2 });
  const different = entry(3, { title: first.title, outcome: 'paper', region: 'CA' });
  const next = entry(4, { outcome: 'experiment' });
  const weaker = entry(5, { use: 'research', outcome: 'letter', platform: 'xiaohongshu', field: 2 });
  const rows = Object.freeze([copy, first, different, weaker, next]);
  assert.deepEqual(rankPersonal(profile, rows), [first, next, different, weaker]);
  assert.deepEqual(rankPersonal(profile, rows, 2), [first, next]);
  assert.deepEqual(rankPersonal(profile, rows, 0), []);
});

test('legacy rankings replay without v3 judgments, including both v2 revisions', () => {
  const old = { ...profile, version: 2, stage: 'master', goals: ['taught', 'firstpaper', 'general'] };
  const legacy = { fit: undefined, outcome: undefined, depth: 2 };
  const broad = entry(1, { ...legacy, stage: 'master', region: 'GENERAL', use: 'research', field: 2 });
  const lead = entry(2, { ...legacy, ...opening, action: 2 });
  const rows = [broad, lead];
  assert.deepEqual(rankPersonal({ ...old, version: 1 }, rows), [lead]);
  assert.deepEqual(rankPersonal(old, rows, 2, 1), [broad, lead]);
  assert.deepEqual(rankPersonal(old, rows, 2, 2), [lead, broad]);
  assert.deepEqual(rankPersonal(profile, rows), []);
});
