import { createHash } from 'node:crypto';
import { closeSync, lstatSync, mkdirSync, openSync } from 'node:fs';
import { dirname } from 'node:path';
import { createRequire } from 'node:module';
import { validSignals } from './social-learning-rank.mjs';

const requireValue = (ok, reason = 'invalid_feedback') => { if (!ok) throw Error(reason); };
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const validId = id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id);
const labels = ['save', 'approve', 'skip'];
const modes = ['balanced', 'recent'];
const empty = () => ({ revision: 0, enabled: true, freshness: 'balanced', entries: [] });

// Receives a verified run. Ignore search order and batch-specific details,
// never collapse a source restriction or a changed applicant profile.
export function topicId(run) {
  if (run?.version === 3 && Array.isArray(run.args) && run.args.length === 6) {
    const [stage, fields, regions, year, path, flags] = run.args;
    requireValue(run.args.every(v => typeof v === 'string') &&
      ['bachelor', 'master', 'other'].includes(stage) && ['ra', 'phd'].includes(path) &&
      /^(?:20[2-9]\d|unknown)$/.test(year) && /^[a-z]+(?:,[a-z]+)*$/.test(fields) &&
      /^[A-Z]{2}(?:,[A-Z]{2})*$/.test(regions) && /^v3(?::[a-z]+(?:,[a-z]+)*)?$/.test(flags),
      'invalid_topic');
    const sorted = value => value.split(',').sort();
    return digest(['personal:3', stage, sorted(fields), sorted(regions), year, path, sorted(flags.slice(3))]);
  }
  requireValue(run?.session?.mode === 'quick_browser' && Array.isArray(run.plan) &&
    run.plan.length > 0 && run.plan.length <= 8, 'invalid_topic');
  const routes = run.plan.map(route => {
    requireValue(['zhihu', 'xiaohongshu'].includes(route?.platform) &&
      typeof route.keyword === 'string' && route.keyword.trim().length > 0, 'invalid_topic');
    return JSON.stringify([route.platform, route.keyword.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu, ' ')]);
  });
  return digest(['quick:1', routes.sort()]);
}

function validate(command) {
  requireValue(command && Number.isSafeInteger(command.revision) && command.revision >= 0 &&
    Object.hasOwn(command, 'revision'));
  if (Object.hasOwn(command, 'control')) {
    requireValue(Object.keys(command).length === 2 &&
      ['pause', 'resume', 'reset', ...modes].includes(command.control));
    return;
  }
  const { changes } = command;
  requireValue(Object.keys(command).every(k => ['changes','revision','freshness'].includes(k)) &&
    (!Object.hasOwn(command,'freshness') || modes.includes(command.freshness)) &&
    Object.hasOwn(command, 'changes') && Array.isArray(changes) &&
    changes.length > 0 && changes.length <= 10);
  const ids = new Set();
  for (const item of changes) {
    requireValue(validId(item?.id) && !ids.has(item.id) && Object.hasOwn(item, 'action') &&
      Object.keys(item).every(key => ['id', 'action', 'signals'].includes(key)) &&
      (labels.includes(item.action) || item.action === 'clear') &&
      (item.action === 'clear' && !Object.hasOwn(item, 'signals') ||
        Array.isArray(item.signals) && validSignals([...item.signals])));
    ids.add(item.id);
  }
}

const marker = 0x49444642; // IDFB. Never initialize an unrelated database.
function initialize(db) {
  db.exec(`PRAGMA application_id = ${marker};
    PRAGMA user_version = 1;
    CREATE TABLE topics(
      topic TEXT PRIMARY KEY, revision INTEGER NOT NULL, enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
      freshness TEXT NOT NULL DEFAULT 'balanced' CHECK(freshness IN ('balanced','recent'))
    ) STRICT;
    CREATE TABLE marks(
      topic TEXT NOT NULL REFERENCES topics(topic), id TEXT NOT NULL,
      action TEXT NOT NULL CHECK(action IN ('save','approve','skip')), signals TEXT NOT NULL,
      PRIMARY KEY(topic,id)
    ) STRICT;`);
}
function readState(db, topic) {
  const info = db.prepare('SELECT revision,enabled,freshness FROM topics WHERE topic=?').get(topic);
  if (!info) return empty();
  const entries = db.prepare('SELECT id,action,signals FROM marks WHERE topic=? ORDER BY id').all(topic)
    .map(({ id, action, signals }) => {
      const list = JSON.parse(signals);
      requireValue(validId(id) && labels.includes(action) && validSignals(list), 'invalid_store');
      return { id, action, signals: list };
    });
  requireValue(Number.isSafeInteger(info.revision) && info.revision >= 0 &&
    [0, 1].includes(info.enabled) && modes.includes(info.freshness), 'invalid_store');
  return { revision: info.revision, enabled: Boolean(info.enabled), freshness: info.freshness, entries };
}

function update(db, topic, state, command) {
  requireValue(command.revision === state.revision, 'stale_revision');
  const changes = Object.hasOwn(command, 'changes') ? command.changes : null;
  const control = changes ? null : command.control;
  const mode = modes.includes(control) ? control :
    (Object.hasOwn(command, 'freshness') ? command.freshness : null);
  if (!state.enabled && (mode || changes?.some(item => item.action !== 'clear'))) throw Error('learning_paused');
  const reset = control === 'reset';
  const freshness = reset ? 'balanced' : (mode ?? state.freshness);
  const enabled = reset || control === 'resume' || (control !== 'pause' && state.enabled);
  let changed = reset || enabled !== state.enabled || freshness !== state.freshness;
  db.prepare('INSERT OR IGNORE INTO topics(topic,revision,enabled) VALUES(?,0,1)').run(topic);
  if (reset) db.prepare('DELETE FROM marks WHERE topic=?').run(topic);
  if (changes) {
    const remove = db.prepare('DELETE FROM marks WHERE topic=? AND id=?');
    const put = db.prepare(`INSERT INTO marks VALUES(?,?,?,?) ON CONFLICT(topic,id)
       DO UPDATE SET action=excluded.action,signals=excluded.signals
       WHERE marks.action<>excluded.action OR marks.signals<>excluded.signals`);
    for (const { id, action, signals } of changes) {
      const result = action === 'clear' ? remove.run(topic, id)
        : put.run(topic, id, action, JSON.stringify([...signals]));
      if (result.changes) changed = true;
    }
  }
  if (changed) {
    requireValue(Number.isSafeInteger(state.revision + 1), 'invalid_store');
    db.prepare('UPDATE topics SET revision=revision+1,enabled=?,freshness=? WHERE topic=?')
      .run(Number(enabled), freshness, topic);
    return readState(db, topic);
  }
  return state;
}

// No files on a cold read. The write lock spans revision check, all changes
// and readback, including reset, so a stale reading list cannot restore marks.
export function feedbackState(file, topic, command = null) {
  requireValue(validId(topic), 'invalid_topic');
  requireValue(typeof file === 'string' && file.length && file !== ':memory:' && !/^file:/i.test(file),
    'invalid_store');
  const reading = command === null;
  if (!reading) validate(command);
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat) {
    if (reading) return empty();
    requireValue(command.revision === 0, 'stale_revision');
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    closeSync(openSync(file, 'wx', 0o600));
  } else requireValue(stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1, 'invalid_store');
  const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
  const db = new DatabaseSync(file, { readOnly: reading });
  try {
    db.exec('PRAGMA busy_timeout=3000; PRAGMA trusted_schema=OFF;');
    db.exec(reading ? 'BEGIN' : 'BEGIN IMMEDIATE');
    if (!stat) initialize(db);
    requireValue(db.prepare('PRAGMA application_id').get().application_id === marker &&
      db.prepare('PRAGMA user_version').get().user_version === 1, 'invalid_store');
    const state = readState(db, topic);
    const result = reading ? state : update(db, topic, state, command);
    db.exec('COMMIT');
    return result;
  } finally {
    db.close(); // Closing a failed transaction rolls it back.
  }
}
