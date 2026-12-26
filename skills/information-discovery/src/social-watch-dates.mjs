// Site labels are Chinese civil dates. Shift once and use UTC for calendar
// arithmetic so replay is independent of the machine's timezone and DST.
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const localDay = instant => Math.floor((instant + 8 * HOUR) / DAY);
const label = day => new Date(day * DAY).toISOString().slice(0, 10);
const unknown = () => ({day:null, kind:'unknown', window:'uncertain', after:null});

function calendar(text) {
  const time = Date.parse(text + 'T00:00:00Z');
  // Date.parse silently carries an invalid February date into March.
  return Number.isFinite(time) && label(time / DAY) === text ? time / DAY : null;
}

function instant(text) {
  if (typeof text !== 'string' || text.length > 40 ||
      !/^[1-9]\d{3}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.test(text) ||
      calendar(text.slice(0, 10)) === null) return null;
  const time = Date.parse(text);
  return Number.isFinite(time) && localDay(time) <= calendar('9999-12-31') ? time : null;
}

function parseLabel(text, now, today) {
  const fixed = /^(?:(\d{4})-)?(\d\d-\d\d)(?: +([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?)?$/.exec(text);
  if (fixed) {
    const [,year,md,h='00',m='00',s='00'] = fixed;
    const offset = Number(h)*HOUR + Number(m)*MINUTE + Number(s)*1000;
    if (year) {
      const day = calendar(year + '-' + md);
      if (day === null || year === '0000' || day*DAY + offset > now + 8*HOUR) return null;
      return {day, kind:'published'};
    }
    // A missing year is only an estimate. February 29 may need a longer
    // lookback when a century year is not a leap year.
    const yearNow = Number(label(today).slice(0, 4));
    for (let y = yearNow; y >= yearNow - 8; y--) {
      const day = calendar(String(y).padStart(4, '0') + '-' + md);
      if (day !== null && day <= today) {
        if (day*DAY + offset > now + 8*HOUR) return null;
        return {day, kind:'inferred'};
      }
    }
    return null;
  }
  const civil = /^(今天|昨天|前天)(?: *([01]\d|2[0-3]):([0-5]\d))?$/.exec(text);
  if (civil) {
    const [,word,h='00',m='00'] = civil;
    const day = today - ({今天:0, 昨天:1, 前天:2})[word];
    if (day*DAY + Number(h)*HOUR + Number(m)*MINUTE > now + 8*HOUR) return null;
    return {day, kind:'relative'};
  }
  // For a floored "N units ago", the actual time is in (now-(N+1)u,now-Nu].
  // Display the latter's local date. Use BOTH bounds when checking a cutoff.
  const ago = /^(\d{1,4}) *(天|小时|分钟)前$/.exec(text);
  if (!ago && text !== '刚刚') return null;
  const unit = ago ? ({天:DAY, 小时:HOUR, 分钟:MINUTE})[ago[2]] : MINUTE;
  const last = now - (ago ? Number(ago[1]) : 0) * unit;
  return {day:localDay(last), first:localDay(last - unit + 1), kind:'relative'};
}

// The window includes the observation day. Day-only evidence cannot order
// events on the same civil day. Edits can rule out recency but never prove it.
// The caller should retain the raw label alongside this derived assessment.
export function classifyDate(raw, observedAt, baselineAt, days=90) {
  const now = instant(observedAt);
  if (now === null || !Number.isSafeInteger(days) || days < 1 ||
      typeof raw !== 'string' || raw.length > 48 || /[\u0000-\u001f\u007f]/.test(raw)) return unknown();
  const text = raw.trim();
  const edited = text.startsWith('编辑于');
  const today = localDay(now);
  const parsed = parseLabel(text.replace(/^(?:发布于|编辑于) */, ''), now, today);
  if (!parsed) return unknown();

  const {day, first=day} = parsed;
  const kind = edited ? 'edited' : parsed.kind;
  const start = today - (days - 1);
  const window = day < start ? 'old' : edited || first < start ? 'uncertain' : 'recent';
  const baseline = instant(baselineAt);
  let after = null;
  if (!edited && kind !== 'inferred' && baseline !== null && baseline <= now) {
    const previousDay = localDay(baseline);
    if (first > previousDay) after = true;
    else if (day < previousDay) after = false;
  }
  return {day:label(day), kind, window, after};
}
