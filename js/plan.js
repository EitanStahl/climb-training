// Loads plan.json and answers questions about it (week, phase, sessions, resolved exercises).
let plan = null;

export async function loadPlan() {
  const res = await fetch('./plan.json', { cache: 'no-cache' }).catch(() => null)
    || await caches.match('./plan.json');
  if (!res || !res.ok) throw new Error('Could not load plan.json');
  plan = await res.json();
  return plan;
}

export const getPlan = () => plan;

const DAY = 86400000;

/** Parse 'YYYY-MM-DD' as a local date (midnight). */
export function parseDate(s) {
  if (!s) return null;
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function toISODate(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Week number for a given date. 0 = before start, weeks+1 = after the block. */
export function weekForDate(startDate, date = new Date()) {
  const start = parseDate(startDate);
  if (!start) return null;
  const d = new Date(date); d.setHours(0, 0, 0, 0);
  const diff = Math.floor((d - start) / DAY);
  if (diff < 0) return 0;
  return Math.min(Math.floor(diff / 7) + 1, plan.meta.weeks + 1);
}

export function weekStartDate(startDate, week) {
  const start = parseDate(startDate);
  return start ? new Date(start.getTime() + (week - 1) * 7 * DAY) : null;
}

export function phaseForWeek(week) {
  return plan.phases.find(p => week >= p.weeks[0] && week <= p.weeks[1]) || null;
}

export function scheduleForWeek(week) {
  return plan.schedule.byWeek?.[String(week)] || plan.schedule.default;
}

export const getSession = key => plan.sessions[key];

/** Sessions that can stand in for a scheduled slot (e.g. CO for C). */
export function variantsFor(key) {
  const s = plan.sessions[key];
  if (!s?.variantGroup) return [key];
  return Object.keys(plan.sessions).filter(k => plan.sessions[k].variantGroup === s.variantGroup);
}

export function slotOf(key) {
  return plan.sessions[key]?.variantGroup || key;
}

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);

/** Exercise with the matching byWeek overrides merged in (one level deep for objects). */
export function resolveExercise(ex, week) {
  const out = { ...ex };
  for (const o of ex.byWeek || []) {
    if (week >= o.weeks[0] && week <= o.weeks[1]) {
      for (const [k, v] of Object.entries(o)) {
        if (k === 'weeks') continue;
        out[k] = isObj(v) && isObj(out[k]) ? { ...out[k], ...v } : v;
      }
    }
  }
  delete out.byWeek;
  return out;
}

export function resolveSession(key, week) {
  const s = plan.sessions[key];
  if (!s) return null;
  return { key, ...s, exercises: s.exercises.map(e => resolveExercise(e, week)) };
}

export const testDefs = () => plan.tests;
export const testDef = id => plan.tests.find(t => t.id === id);

/** 'V7' -> 7, '7b+' stays NaN (only V-grades are charted). */
export function gradeNum(g) {
  const m = /^\s*v\s*(\d+)/i.exec(String(g ?? ''));
  return m ? Number(m[1]) : NaN;
}
