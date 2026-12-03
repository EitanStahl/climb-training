// All user data lives in ONE localStorage key. Small, synchronous, easy to export.
const KEY = 'climb-training:v1';
const SCHEMA = 1;

const defaults = () => ({
  schema: SCHEMA,
  settings: { startDate: '', bodyweight: 70, units: 'kg', sound: true, vibrate: true, theme: 'dark' },
  sessions: [],
  projects: [],
  tests: [],
  draft: null,
});

let state = null;

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export function load(plan) {
  try {
    const raw = localStorage.getItem(KEY);
    state = raw ? normalize(JSON.parse(raw)) : null;
  } catch { state = null; }
  if (!state) {
    state = defaults();
    if (plan) {
      state.settings.bodyweight = plan.athlete.bodyweight;
      seedBaseline(plan);
    }
    save();
  }
  // Ask the browser not to evict our data (best effort).
  navigator.storage?.persist?.().catch(() => {});
  return state;
}

function seedBaseline(plan) {
  const b = plan.athlete.baseline;
  const values = {};
  for (const t of plan.tests) if (b[t.id] !== undefined) values[t.id] = b[t.id];
  state.tests.push({ id: uid(), label: 'Baseline (week 0)', kind: 'baseline', date: '', week: 0, values, notes: b.notes || '' });
}

function normalize(s) {
  const d = defaults();
  return {
    ...d, ...s,
    settings: { ...d.settings, ...(s.settings || {}) },
    sessions: Array.isArray(s.sessions) ? s.sessions : [],
    projects: Array.isArray(s.projects) ? s.projects : [],
    tests: Array.isArray(s.tests) ? s.tests : [],
  };
}

export const get = () => state;

export function save() {
  localStorage.setItem(KEY, JSON.stringify(state));
}

export function update(fn) {
  fn(state);
  save();
}

// ---- sessions ----
export function upsertSession(s) {
  const i = state.sessions.findIndex(x => x.id === s.id);
  if (i >= 0) state.sessions[i] = s; else state.sessions.push(s);
  save();
}
export function deleteSession(id) {
  state.sessions = state.sessions.filter(s => s.id !== id);
  save();
}
export const sessionsSorted = () =>
  [...state.sessions].sort((a, b) => (b.date + (b.savedAt || '')).localeCompare(a.date + (a.savedAt || '')));

// ---- projects ----
export function upsertProject(p) {
  const i = state.projects.findIndex(x => x.id === p.id);
  if (i >= 0) state.projects[i] = p; else state.projects.push(p);
  save();
}
export function deleteProject(id) {
  state.projects = state.projects.filter(p => p.id !== id);
  save();
}
export const project = id => state.projects.find(p => p.id === id);

// ---- tests ----
export function upsertTest(t) {
  const i = state.tests.findIndex(x => x.id === t.id);
  if (i >= 0) state.tests[i] = t; else state.tests.push(t);
  save();
}
export function deleteTest(id) {
  state.tests = state.tests.filter(t => t.id !== id);
  save();
}

// ---- draft (in-progress session, survives the app being closed) ----
export function setDraft(d) { state.draft = d; save(); }
export function clearDraft() { state.draft = null; save(); }

// ---- export / import / reset ----
export function exportJSON() {
  return JSON.stringify({ app: 'climb-training', exportedAt: new Date().toISOString(), ...state }, null, 2);
}

export function importJSON(text) {
  const data = JSON.parse(text);
  if (!data || typeof data !== 'object' || !data.settings || !Array.isArray(data.sessions)) {
    throw new Error('This file does not look like a Climbing Training export.');
  }
  delete data.app; delete data.exportedAt;
  state = normalize(data);
  save();
}

export function reset(plan) {
  localStorage.removeItem(KEY);
  state = null;
  return load(plan);
}
