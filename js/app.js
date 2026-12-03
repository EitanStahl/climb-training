import * as P from './plan.js';
import * as S from './store.js';
import { openTimer, closeTimer, unlockAudio, wakeLockSupported } from './timer.js';
import { lineChart, initCharts } from './charts.js';
import { esc, $, $$, fmtDate, fmtKg, stepper, scale, seg, initSteppers, initScales, toast, confirmDialog, download } from './ui.js';

const view = $('#view');
let plan, state;
let editing = null; // session being edited from the log (not the draft)

// ============================================================ boot
async function boot() {
  try {
    plan = await P.loadPlan();
  } catch (e) {
    view.innerHTML = `<div class="card"><h2>Could not load plan.json</h2><p>${esc(e.message)}</p><p class="muted">If you opened index.html directly from disk, run a local server instead (see README).</p></div>`;
    return;
  }
  state = S.load(plan);
  applyTheme();
  initSteppers(view);
  initScales(view);
  initCharts(view);
  window.addEventListener('hashchange', route);
  route();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

function applyTheme() {
  document.documentElement.dataset.theme = state.settings.theme;
  $('meta[name="theme-color"]')?.setAttribute('content', state.settings.theme === 'light' ? '#f4f6f8' : '#0f1216');
}

// ============================================================ router
const routes = [
  [/^#\/today$/, renderToday, 'today'],
  [/^#\/plan$/, renderPlan, 'plan'],
  [/^#\/plan\/s\/(\w+)\/(\d+)$/, renderPlanSession, 'plan'],
  [/^#\/session\/draft$/, () => renderSession(false), 'today'],
  [/^#\/session\/edit\/([\w-]+)$/, id => renderSession(true, id), 'log'],
  [/^#\/log$/, renderLog, 'log'],
  [/^#\/log\/([\w-]+)$/, renderLogDetail, 'log'],
  [/^#\/projects$/, renderProjects, 'projects'],
  [/^#\/projects\/([\w-]+)$/, renderProjectEdit, 'projects'],
  [/^#\/progress$/, renderProgress, 'progress'],
  [/^#\/tests\/([\w-]+)$/, renderTestEdit, 'progress'],
  [/^#\/goals$/, renderGoals, 'today'],
  [/^#\/settings$/, renderSettings, 'today'],
];

function route() {
  closeTimer();
  const h = location.hash || '#/today';
  for (const [re, fn, tab] of routes) {
    const m = h.match(re);
    if (m) {
      $$('.tabbar a').forEach(a => a.classList.toggle('active', a.dataset.tab === tab));
      view.onclick = view.oninput = view.onchange = null;
      fn(...m.slice(1));
      window.scrollTo(0, 0);
      return;
    }
  }
  location.replace('#/today');
}
const go = h => { location.hash = h; };

// ============================================================ helpers
const curWeek = () => P.weekForDate(state.settings.startDate);
const planWeeks = () => plan.meta.weeks;
const shortName = n => n.replace(/^[^:]+:\s+/, '').split(' – ')[0];
const sessionLabel = key => {
  const s = P.getSession(key);
  return s ? `${s.name}` : key;
};
const nextMonday = () => {
  const d = new Date(); d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
  return P.toISODate(d);
};

function weekStatus(week) {
  const sched = P.scheduleForWeek(week);
  const logged = state.sessions.filter(s => s.week === week);
  const slots = sched.map(key => ({ key, done: logged.filter(s => P.slotOf(s.sessionKey) === P.slotOf(key)) }));
  return { slots, next: slots.find(s => !s.done.length) };
}

function header(title, { back, right = '' } = {}) {
  return `<header class="topbar">
    ${back ? `<a class="icon-btn" href="${back}" aria-label="Back">‹</a>` : '<span class="icon-spacer"></span>'}
    <h1>${esc(title)}</h1>
    ${right || '<span class="icon-spacer"></span>'}
  </header>`;
}
const gear = '<a class="icon-btn" href="#/settings" aria-label="Settings">⚙︎</a>';

function phaseBadge(week) {
  const ph = P.phaseForWeek(week);
  return ph ? `<span class="phase-badge phase-${esc(ph.id)}">${esc(ph.name)}</span>` : '';
}

// ============================================================ TODAY
function renderToday() {
  const week = curWeek();
  const draft = state.draft;
  let body = '';

  if (draft) {
    body += `<a class="card resume" href="#/session/draft">
      <div><div class="eyebrow">In progress</div><b>${esc(sessionLabel(draft.sessionKey))} · Week ${draft.week}</b></div>
      <span class="btn primary">Resume ›</span></a>`;
  }

  if (!state.settings.startDate) {
    body += `<section class="card">
      <h2>Set your start date</h2>
      <p class="muted">The app works out your current week from it.</p>
      <input type="date" class="input" id="startDate" value="${nextMonday()}">
      <button class="btn primary block" data-act="setStart">Save start date</button>
    </section>`;
  }

  const w = week == null ? 1 : week;
  if (week === 0) {
    const days = Math.round((P.parseDate(state.settings.startDate) - new Date().setHours(0, 0, 0, 0)) / 86400000);
    body += `<section class="card hero">
      <div class="eyebrow">Week 0 · Baseline</div>
      <div class="hero-title">Starts in ${days} day${days === 1 ? '' : 's'}</div>
      <p class="muted">${esc(fmtDate(state.settings.startDate, { weekday: 'long', day: 'numeric', month: 'long' }))}. Check your baseline tests and choose your V8 projects.</p>
      <div class="row gap"><a class="btn" href="#/progress">Baseline tests</a><a class="btn" href="#/projects">Projects</a></div>
    </section>`;
  }

  if (week != null && week > planWeeks()) {
    body += `<section class="card hero">
      <div class="eyebrow">Block complete</div>
      <div class="hero-title">${planWeeks()} weeks done 🎉</div>
      <p class="muted">Compare week 0 with week 10 on the Progress tab.</p>
      <a class="btn primary block" href="#/progress">See progress</a>
    </section>`;
  } else {
    const ph = P.phaseForWeek(w);
    const { slots, next } = weekStatus(w);
    body += `<section class="card hero">
      <div class="row between"><div class="eyebrow">${week ? 'This week' : 'Preview'}</div>${phaseBadge(w)}</div>
      <div class="hero-title">Week ${w} <span class="muted">of ${planWeeks()}</span></div>
      <p class="muted">${esc(ph?.focus || '')}</p>
      <div class="slots">${slots.map(s => `<div class="slot ${s.done.length ? 'done' : ''} ${next && next.key === s.key ? 'next' : ''}"><span>${esc(s.key)}</span>${s.done.length ? '✓' : ''}</div>`).join('')}</div>
    </section>`;

    if (next) {
      const sess = P.getSession(next.key);
      const variants = P.variantsFor(next.key);
      body += `<section class="card next">
        <div class="eyebrow">Next session</div>
        <h2>${esc(sess.name)} — ${esc(sess.title)}</h2>
        <p class="muted">${esc(sess.summary || '')}</p>
        ${variants.map((k, i) => `<button class="btn ${i === 0 ? 'primary' : ''} block xl" data-start="${k}" data-week="${w}">${i === 0 ? '▶ Start session' : ''}${variants.length > 1 ? ` · ${esc(P.getSession(k).location)}` : ''}</button>`).join('')}
        <a class="link-sm" href="#/plan/s/${next.key}/${w}">Read the full session ›</a>
      </section>`;
    } else {
      body += `<section class="card"><h2>All sessions done this week ✓</h2><p class="muted">Rest, yoga with hip openers, or start an extra session below.</p></section>`;
    }

    body += `<section class="card">
      <div class="eyebrow">Start any session (week ${w})</div>
      <div class="chip-grid">${Object.keys(plan.sessions).filter(k => P.scheduleForWeek(w).some(sk => P.slotOf(sk) === P.slotOf(k))).map(k =>
        `<button class="chip" data-start="${k}" data-week="${w}">${esc(P.getSession(k).name)}<small>${esc(P.getSession(k).title)}</small></button>`).join('')}</div>
    </section>`;
  }

  const blockGoals = plan.goals[0];
  body += `<a class="card goals-card" href="#/goals">
    <div class="eyebrow">Goals · ${esc(blockGoals.horizon)}</div>
    <ul>${blockGoals.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>
    <span class="link-sm">All goals ›</span>
  </a>`;

  body += `<section class="card subtle"><div class="eyebrow">Extras</div>
    <ul class="plain">${plan.extras.map(x => `<li><b>${esc(x.name)}</b> — ${esc(x.detail)}</li>`).join('')}</ul></section>`;

  view.innerHTML = header('Climb Training', { right: gear }) + `<main class="content">${body}</main>`;

  view.onclick = async e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.act === 'setStart') {
      const v = $('#startDate').value;
      if (!v) return toast('Pick a date');
      S.update(s => { s.settings.startDate = v; });
      syncBaselineDate();
      toast('Start date saved');
      renderToday();
    }
    if (t.dataset.start) startSession(t.dataset.start, Number(t.dataset.week));
  };
}

function syncBaselineDate() {
  const base = state.tests.find(t => t.kind === 'baseline');
  if (base && !base.date && state.settings.startDate) {
    const d = P.parseDate(state.settings.startDate); d.setDate(d.getDate() - 1);
    base.date = P.toISODate(d); S.save();
  }
}

// ============================================================ SESSION (core screen)
async function startSession(key, week) {
  unlockAudio();
  if (state.draft) {
    if (state.draft.sessionKey === key && state.draft.week === week) return go('#/session/draft');
    const ok = await confirmDialog({ title: 'Discard the session in progress?', message: `${sessionLabel(state.draft.sessionKey)} (week ${state.draft.week}) has not been saved.`, okText: 'Discard & start', danger: true });
    if (!ok) return;
  }
  S.setDraft(newSessionRecord(key, week));
  go('#/session/draft');
}

function newSessionRecord(key, week) {
  const sess = P.resolveSession(key, week);
  const entries = {};
  for (const ex of sess.exercises) {
    if (ex.kind === 'sets') entries[ex.id] = { done: false, load: ex.load ? ex.load.kg : '', sets: typeof ex.sets === 'number' ? ex.sets : '', reps: ex.reps || '', note: '' };
    else if (ex.kind === 'boulder') {
      const active = ex.projectType ? state.projects.filter(p => p.type === ex.projectType && p.status !== 'sent') : [];
      entries[ex.id] = { done: false, note: '', problems: active.map(p => problemFromProject(p)) };
    } else if (ex.kind === 'test') entries[ex.id] = { done: false, value: '', note: '' };
    else entries[ex.id] = { done: false, note: '' };
  }
  return { id: S.uid(), date: P.toISODate(new Date()), week, sessionKey: key, entries, rpe: '', energy: '', pain: 'no', painNote: '', notes: '' };
}

const problemFromProject = p => ({ id: S.uid(), projectId: p.id, name: p.name, grade: p.grade, attempts: 0, sent: false, movesDone: p.movesDone ?? '', notes: '' });

function renderSession(isEdit, id) {
  let rec;
  if (isEdit) {
    if (!editing || editing.id !== id) {
      const s = state.sessions.find(x => x.id === id);
      if (!s) return go('#/log');
      editing = structuredClone(s);
    }
    rec = editing;
  } else {
    rec = state.draft;
    if (!rec) return go('#/today');
  }
  const sess = P.resolveSession(rec.sessionKey, rec.week);
  if (!sess) { view.innerHTML = header('Unknown session', { back: '#/today' }) + '<main class="content"><p class="card">This session type is no longer in plan.json.</p></main>'; return; }

  const persist = () => { collect(rec); if (!isEdit) S.setDraft(rec); };

  view.innerHTML = header(`${sess.name} · Wk ${rec.week}`, { back: isEdit ? `#/log/${rec.id}` : '#/today', right: '<button class="icon-btn" data-act="rest" aria-label="Rest timer">⏱</button>' }) + `
  <main class="content session">
    <section class="card session-head">
      <div class="row between"><h2>${esc(sess.title)}</h2>${phaseBadge(rec.week)}</div>
      <p class="muted">${esc(sess.summary || '')}</p>
      <label class="field-inline"><span>Date</span><input type="date" class="input" name="date" data-top value="${esc(rec.date)}"></label>
    </section>
    ${sess.exercises.map(ex => exerciseCard(ex, rec.entries[ex.id] || {})).join('')}
    <section class="card finish">
      <h2>Finish</h2>
      ${scale({ name: 'rpe', value: rec.rpe, label: 'RPE (effort) 1–10' })}
      ${scale({ name: 'energy', value: rec.energy, label: 'Energy 1–10' })}
      ${seg({ name: 'pain', value: rec.pain || 'no', label: 'Skin / finger pain?', options: [['no', 'No'], ['yes', 'Yes']] })}
      <input class="input pain-note ${rec.pain === 'yes' ? '' : 'hidden'}" name="painNote" data-top placeholder="Where / how bad?" value="${esc(rec.painNote)}">
      <label class="field-label" for="notes">Notes</label>
      <textarea class="input" id="notes" name="notes" data-top rows="3" placeholder="How did it go?">${esc(rec.notes)}</textarea>
      <button class="btn primary block xl" data-act="save">${isEdit ? 'Save changes' : 'Save session'}</button>
      ${isEdit ? '' : '<button class="btn ghost block" data-act="discard">Discard session</button>'}
    </section>
  </main>
  <button class="fab" data-act="rest" aria-label="Rest timer">⏱ Rest</button>`;

  view.oninput = view.onchange = e => {
    if (e.target.name === 'pain') $('.pain-note', view).classList.toggle('hidden', e.target.value !== 'yes');
    persist();
  };

  view.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    const card = b.closest('.ex');
    const act = b.dataset.act;
    if (act === 'rest') { unlockAudio(); return openTimer({ type: 'rest', presets: [180, 240, 300] }, { title: 'Rest' }); }
    if (act === 'timer' && card) {
      unlockAudio();
      const ex = sess.exercises.find(x => x.id === card.dataset.ex);
      return openTimer(ex.timer, { title: shortName(ex.name), onComplete: t => onTimerDone(card, ex, t, persist) });
    }
    if (act === 'addProblem' && card) {
      collect(rec);
      rec.entries[card.dataset.ex].problems.push({ id: S.uid(), projectId: '', name: '', grade: '', attempts: 1, sent: false, movesDone: '', notes: '' });
      rerenderCard(card, sess, rec); persist(); return;
    }
    if (act === 'addProject' && card) {
      collect(rec);
      const p = S.project(b.dataset.pid);
      if (p) rec.entries[card.dataset.ex].problems.push(problemFromProject(p));
      rerenderCard(card, sess, rec); persist(); return;
    }
    if (act === 'removeProblem' && card) {
      collect(rec);
      const list = rec.entries[card.dataset.ex].problems;
      list.splice(list.findIndex(p => p.id === b.dataset.pid), 1);
      rerenderCard(card, sess, rec); persist(); return;
    }
    if (act === 'sent') {
      b.classList.toggle('on'); b.setAttribute('aria-pressed', b.classList.contains('on'));
      b.textContent = b.classList.contains('on') ? 'Sent ✓' : 'Not sent';
      return persist();
    }
    if (act === 'save') {
      collect(rec);
      finalizeSession(rec);
      if (isEdit) { editing = null; toast('Changes saved'); go(`#/log/${rec.id}`); }
      else { S.clearDraft(); toast('Session saved 💪'); go('#/log'); }
    }
    if (act === 'discard') {
      if (await confirmDialog({ title: 'Discard this session?', message: 'Nothing will be saved.', okText: 'Discard', danger: true })) {
        S.clearDraft(); go('#/today');
      }
    }
  };
}

function rerenderCard(card, sess, rec) {
  const ex = sess.exercises.find(x => x.id === card.dataset.ex);
  card.outerHTML = exerciseCard(ex, rec.entries[ex.id]);
}

function onTimerDone(card, ex, t, persist) {
  if (!card.isConnected) return;
  if (ex.kind === 'test') {
    const v = card.querySelector('[name="value"]');
    if (v && t.repsDone) v.value = t.repsDone;
  } else {
    const setsInput = card.querySelector('[name="sets"]');
    if (setsInput && t.setsDone) setsInput.value = ex.timer.type === 'hang' && ex.timer.sets !== ex.sets ? Math.round(t.setsDone * ex.sets / ex.timer.sets) : t.setsDone;
    if (t.done) card.querySelector('[name="done"]').checked = true;
  }
  card.classList.toggle('is-done', card.querySelector('[name="done"]').checked);
  persist();
}

function exMeta(ex) {
  const parts = [];
  if (ex.sets && ex.reps) parts.push(`<b>${esc(ex.sets)}</b> × ${esc(ex.reps)}`);
  else if (ex.sets) parts.push(esc(ex.sets));
  else if (ex.reps) parts.push(esc(ex.reps));
  if (ex.rest) parts.push(`rest ${esc(ex.rest)}`);
  return parts.join(' · ');
}

function timerLabel(t) {
  if (!t) return '';
  if (t.type === 'hang') return `▶ ${t.label === 'HOLD' ? 'Hold' : 'Hang'} timer · ${t.work}s / ${t.rest >= 60 ? t.rest / 60 + ' min' : t.rest + 's'} × ${t.sets}`;
  if (t.type === 'repeater') return `▶ Repeater timer · ${t.on}:${t.off} × ${t.reps}${t.sets > 1 ? ` × ${t.sets} sets` : ''}`;
  return '⏱ Rest timer';
}

function exerciseCard(ex, en) {
  const done = !!en.done;
  let inputs = '';
  if (ex.kind === 'sets') {
    inputs = `<div class="inputs">
      ${ex.load ? stepper({ name: 'load', value: en.load ?? '', step: 1, min: -40, max: 200, label: 'Load', unit: 'kg' }) : ''}
      ${stepper({ name: 'sets', value: en.sets ?? '', step: 1, min: 0, max: 20, label: 'Sets done' })}
      <label class="field"><span class="field-label">Reps / time</span><input class="input" name="reps" value="${esc(en.reps ?? '')}"></label>
    </div>`;
  } else if (ex.kind === 'boulder') {
    const used = new Set((en.problems || []).map(p => p.projectId).filter(Boolean));
    const avail = ex.projectType ? state.projects.filter(p => p.type === ex.projectType && p.status !== 'sent' && !used.has(p.id)) : [];
    inputs = `<div class="problems">${(en.problems || []).map(p => problemRow(p)).join('') || '<p class="muted small">No problems logged yet.</p>'}</div>
      <div class="row wrap gap">
        ${avail.map(p => `<button class="chip sm" data-act="addProject" data-pid="${p.id}">＋ ${esc(p.name)} <small>${esc(p.grade)}</small></button>`).join('')}
        <button class="btn sm" data-act="addProblem">＋ Add problem</button>
        ${ex.projectType ? `<a class="link-sm" href="#/projects">Manage projects ›</a>` : ''}
      </div>`;
  } else if (ex.kind === 'test') {
    const def = P.testDef(ex.test);
    inputs = `<div class="inputs">${def?.type === 'number'
      ? stepper({ name: 'value', value: en.value ?? '', step: def.unit === 'kg added' ? 0.5 : 1, min: -50, max: 300, label: 'Result', unit: def.unit })
      : `<label class="field"><span class="field-label">Result ${def?.unit === 'grade' ? '(e.g. V8 in 4 tries)' : ''}</span><input class="input" name="value" value="${esc(en.value ?? '')}"></label>`}</div>`;
  }
  const load = ex.load ? `<div class="load-pill"><span>${fmtKg(ex.load.kg)}</span><small>${esc(ex.load.label)}</small></div>` : '';
  return `<section class="card ex ${done ? 'is-done' : ''} ${ex.optional ? 'optional' : ''}" data-ex="${esc(ex.id)}">
    <div class="ex-head">
      <label class="check" aria-label="Done"><input type="checkbox" name="done" ${done ? 'checked' : ''}><span></span></label>
      <div class="ex-title"><h3>${esc(ex.name)}</h3><div class="ex-meta">${exMeta(ex)}</div></div>
      ${load}
    </div>
    ${ex.optional ? '<span class="tag">Optional</span>' : ''}
    ${ex.timer ? `<button class="btn timer-btn block" data-act="timer">${timerLabel(ex.timer)}</button>` : ''}
    <details class="howwhy"><summary>How / why</summary>
      <p class="pre">${esc(ex.how || '')}</p>${ex.why ? `<p class="why"><b>Why:</b> ${esc(ex.why)}</p>` : ''}
    </details>
    ${inputs}
    <input class="input note" name="note" placeholder="Note (optional)" value="${esc(en.note ?? '')}">
  </section>`;
}

function problemRow(p) {
  const proj = p.projectId ? S.project(p.projectId) : null;
  return `<div class="prob" data-pid="${esc(p.id)}" data-project="${esc(p.projectId || '')}">
    <div class="row gap">
      <input class="input grow" name="p_name" placeholder="Problem / route" value="${esc(p.name)}">
      <input class="input grade" name="p_grade" placeholder="Grade" value="${esc(p.grade)}">
      <button class="icon-btn sm" data-act="removeProblem" data-pid="${esc(p.id)}" aria-label="Remove">✕</button>
    </div>
    <div class="row gap wrap">
      ${stepper({ name: 'p_attempts', value: p.attempts ?? 0, min: 0, max: 99, label: 'Attempts' })}
      <button type="button" class="toggle ${p.sent ? 'on' : ''}" data-act="sent" aria-pressed="${!!p.sent}">${p.sent ? 'Sent ✓' : 'Not sent'}</button>
    </div>
    ${proj ? stepper({ name: 'p_moves', value: p.movesDone ?? '', min: 0, max: 200, label: `Moves done${proj.movesTotal ? ` / ${proj.movesTotal}` : ''}` }) : ''}
    <input class="input" name="p_notes" placeholder="Beta / notes" value="${esc(p.notes)}">
  </div>`;
}

/** Read every input of the session screen back into the record. */
function collect(rec) {
  const top = n => $(`[name="${n}"][data-top], .scale [name="${n}"]`, view);
  rec.date = top('date')?.value || rec.date;
  rec.rpe = top('rpe')?.value ?? rec.rpe;
  rec.energy = top('energy')?.value ?? rec.energy;
  rec.pain = top('pain')?.value || 'no';
  rec.painNote = top('painNote')?.value ?? '';
  rec.notes = top('notes')?.value ?? '';
  for (const card of $$('.ex', view)) {
    const en = rec.entries[card.dataset.ex] ||= {};
    const f = n => card.querySelector(`:scope > .ex-head [name="${n}"], :scope > .inputs [name="${n}"], :scope > [name="${n}"]`);
    en.done = f('done').checked;
    card.classList.toggle('is-done', en.done);
    en.note = f('note')?.value ?? '';
    for (const n of ['load', 'sets', 'value']) {
      const i = f(n); if (!i) continue;
      en[n] = i.type === 'number' ? (i.value === '' ? '' : Number(i.value)) : i.value;
    }
    const r = f('reps'); if (r) en.reps = r.value;
    if (card.querySelector('.problems')) {
      en.problems = $$('.prob', card).map(row => ({
        id: row.dataset.pid,
        projectId: row.dataset.project,
        name: row.querySelector('[name="p_name"]').value.trim(),
        grade: row.querySelector('[name="p_grade"]').value.trim(),
        attempts: Number(row.querySelector('[name="p_attempts"]').value) || 0,
        sent: row.querySelector('[data-act="sent"]').classList.contains('on'),
        movesDone: row.querySelector('[name="p_moves"]') ? (row.querySelector('[name="p_moves"]').value === '' ? '' : Number(row.querySelector('[name="p_moves"]').value)) : '',
        notes: row.querySelector('[name="p_notes"]').value.trim(),
      }));
    }
  }
}

/** Clean up and save a session; propagate to projects and tests. */
function finalizeSession(rec) {
  for (const en of Object.values(rec.entries)) {
    if (en.problems) {
      en.problems = en.problems.filter(p => p.attempts > 0 || p.sent || p.notes || (p.name && !p.projectId));
      if (en.problems.length) en.done = true;
    }
  }
  rec.savedAt = rec.savedAt || new Date().toISOString();
  S.upsertSession(rec);

  // Projects: sent / moves progress
  for (const en of Object.values(rec.entries)) {
    for (const p of en.problems || []) {
      const proj = p.projectId && S.project(p.projectId);
      if (!proj) continue;
      if (p.movesDone !== '' && p.movesDone != null) proj.movesDone = Math.max(Number(proj.movesDone) || 0, Number(p.movesDone));
      if (p.sent) { proj.status = 'sent'; proj.sentDate = proj.sentDate || rec.date; }
      else if (proj.status === 'working' && proj.movesTotal && proj.movesDone >= proj.movesTotal) proj.status = 'moves';
      S.upsertProject(proj);
    }
  }

  // Tests: retest sessions feed one test record per week
  const sess = P.getSession(rec.sessionKey);
  const testEntries = sess.exercises.filter(e => e.kind === 'test' && rec.entries[e.id] && rec.entries[e.id].value !== '' && rec.entries[e.id].value != null);
  if (testEntries.length) {
    let t = state.tests.find(x => x.kind === 'retest' && x.week === rec.week);
    if (!t) t = { id: S.uid(), label: rec.week >= planWeeks() ? `Retest (week ${rec.week})` : `Test (week ${rec.week})`, kind: 'retest', week: rec.week, date: rec.date, values: {}, notes: '' };
    for (const e of testEntries) t.values[e.test] = rec.entries[e.id].value;
    if (rec.date > (t.date || '')) t.date = rec.date;
    S.upsertTest(t);
  }
}

// ============================================================ PLAN
function weekSummary(week) {
  return P.scheduleForWeek(week).map(key => {
    const s = P.resolveSession(key, week);
    const items = s.exercises
      .filter(ex => ex.kind === 'sets' && (ex.load || plan.sessions[key].exercises.find(r => r.id === ex.id).byWeek))
      .map(ex => `${esc(ex.load ? shortName(ex.name) : ex.name.replace(/^[^:]+:\s+/, ''))} ${typeof ex.sets === 'number' ? `${ex.sets}×` : ''}${ex.load ? ` <b>${esc(ex.load.label)}</b>` : ` ${esc(ex.reps)}`}`);
    return { key, s, items };
  });
}

function renderPlan() {
  const cw = curWeek();
  let html = '';
  for (const ph of plan.phases) {
    html += `<div class="phase-head phase-${esc(ph.id)}"><b>${esc(ph.name)}</b> <span>Weeks ${ph.weeks[0]}${ph.weeks[1] !== ph.weeks[0] ? '–' + ph.weeks[1] : ''}</span><p>${esc(ph.focus)}</p></div>`;
    for (let w = ph.weeks[0]; w <= ph.weeks[1]; w++) {
      const { slots } = weekStatus(w);
      const start = P.weekStartDate(state.settings.startDate, w);
      html += `<section class="card week ${w === cw ? 'current' : ''}" id="week-${w}">
        <div class="row between"><h3>Week ${w}${w === cw ? ' <span class="tag now">Now</span>' : ''}</h3><span class="muted small">${start ? esc(start.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })) : ''}</span></div>
        ${weekSummary(w).map(({ key, s, items }) => {
          const done = slots.find(x => x.key === key)?.done.length;
          return `<a class="plan-row" href="#/plan/s/${key}/${w}">
            <span class="slot-badge ${done ? 'done' : ''}">${done ? '✓' : esc(key)}</span>
            <span class="grow"><b>${esc(s.title)}</b>${items.length ? `<small>${items.join(' · ')}</small>` : ''}</span><span class="chev">›</span></a>`;
        }).join('')}
      </section>`;
    }
  }
  html += `<section class="card subtle"><h3>Extras</h3><ul class="plain">${plan.extras.map(x => `<li><b>${esc(x.name)}</b> — ${esc(x.detail)}</li>`).join('')}</ul>
    <p class="muted small">Outdoor variant of Session C: <a href="#/plan/s/CO/${cw && cw <= planWeeks() ? cw : 1}">read it</a>.</p></section>`;
  view.innerHTML = header(plan.meta.name) + `<main class="content">${html}</main>`;
  if (cw >= 1 && cw <= planWeeks()) setTimeout(() => $(`#week-${cw}`)?.scrollIntoView({ block: 'start' }), 0);
}

function renderPlanSession(key, weekStr) {
  const week = Number(weekStr);
  const s = P.resolveSession(key, week);
  if (!s) return go('#/plan');
  const variants = P.variantsFor(key).filter(k => k !== key);
  view.innerHTML = header(`${s.name} · Week ${week}`, { back: '#/plan' }) + `<main class="content">
    <section class="card">
      <div class="row between"><h2>${esc(s.title)}</h2>${phaseBadge(week)}</div>
      <p>${esc(s.summary || '')}</p>
      <p class="muted small">Location: ${esc(s.location || '')}</p>
      ${variants.map(v => `<a class="link-sm" href="#/plan/s/${v}/${week}">Alternative: ${esc(P.getSession(v).title)} ›</a>`).join('')}
    </section>
    ${s.exercises.map(ex => `<section class="card ${ex.optional ? 'optional' : ''}">
      <div class="ex-head"><div class="ex-title"><h3>${esc(ex.name)}</h3><div class="ex-meta">${exMeta(ex)}</div></div>
      ${ex.load ? `<div class="load-pill"><span>${fmtKg(ex.load.kg)}</span><small>${esc(ex.load.label)}</small></div>` : ''}</div>
      ${ex.optional ? '<span class="tag">Optional</span>' : ''}
      <p class="pre">${esc(ex.how || '')}</p>
      ${ex.why ? `<p class="why"><b>Why:</b> ${esc(ex.why)}</p>` : ''}
    </section>`).join('')}
    <button class="btn primary block xl" data-start="${key}">▶ Start this session (week ${week})</button>
  </main>`;
  view.onclick = e => { const b = e.target.closest('[data-start]'); if (b) startSession(key, week); };
}

// ============================================================ LOG
function highlights(rec) {
  const sess = P.resolveSession(rec.sessionKey, rec.week);
  const out = [];
  if (!sess) return '';
  for (const ex of sess.exercises) {
    const en = rec.entries[ex.id]; if (!en) continue;
    if (ex.kind === 'sets' && ex.load && en.load !== '' && en.load != null && (en.done || en.sets)) out.push(`${shortName(ex.name)} ${fmtKg(en.load)}`);
    if (ex.kind === 'boulder' && en.problems?.length) {
      const sent = en.problems.filter(p => p.sent).length;
      out.push(`${en.problems.length} problem${en.problems.length > 1 ? 's' : ''}${sent ? `, ${sent} sent` : ''}`);
    }
    if (ex.kind === 'test' && en.value !== '' && en.value != null) out.push(`${shortName(ex.name)}: ${en.value}`);
  }
  if (rec.rpe) out.push(`RPE ${rec.rpe}`);
  return out.join(' · ');
}

function renderLog() {
  const list = S.sessionsSorted();
  view.innerHTML = header('Log') + `<main class="content">
    ${state.draft ? `<a class="card resume" href="#/session/draft"><div><div class="eyebrow">In progress</div><b>${esc(sessionLabel(state.draft.sessionKey))}</b></div><span class="btn primary">Resume ›</span></a>` : ''}
    ${list.length ? list.map(r => {
      const s = P.getSession(r.sessionKey);
      return `<a class="card log-item" href="#/log/${r.id}">
        <div class="row between"><b>${esc(fmtDate(r.date))}</b><span class="muted small">Week ${r.week}</span></div>
        <div class="log-title"><span class="slot-badge">${esc(r.sessionKey)}</span> ${esc(s ? s.title : r.sessionKey)} ${r.pain === 'yes' ? '<span class="tag warn" title="Pain noted">⚠︎ pain</span>' : ''}</div>
        <div class="muted small">${esc(highlights(r))}</div>
      </a>`;
    }).join('') : '<section class="card"><p>No sessions yet. Start one from <a href="#/today">Today</a>.</p></section>'}
  </main>`;
}

function renderLogDetail(id) {
  const rec = state.sessions.find(s => s.id === id);
  if (!rec) return go('#/log');
  const sess = P.resolveSession(rec.sessionKey, rec.week);
  const rows = (sess?.exercises || []).map(ex => {
    const en = rec.entries[ex.id] || {};
    let detail = '';
    if (ex.kind === 'sets') detail = [ex.load ? fmtKg(en.load) : '', en.sets !== '' && en.sets != null ? `${en.sets} sets` : '', en.reps].filter(Boolean).map(esc).join(' · ');
    if (ex.kind === 'test') detail = esc(en.value ?? '');
    if (ex.kind === 'boulder') detail = (en.problems || []).map(p => `<div class="prob-view"><b>${esc(p.name || 'Unnamed')}</b> ${esc(p.grade)} · ${p.attempts} att. ${p.sent ? '· <span class="ok">sent ✓</span>' : ''}${p.movesDone !== '' && p.movesDone != null ? ` · moves ${esc(p.movesDone)}` : ''}${p.notes ? `<div class="muted small">${esc(p.notes)}</div>` : ''}</div>`).join('') || '<span class="muted">–</span>';
    return `<div class="detail-row ${en.done ? 'done' : ''}"><div class="row between"><b>${en.done ? '✓ ' : ''}${esc(ex.name)}</b></div><div>${detail}</div>${en.note ? `<div class="muted small">${esc(en.note)}</div>` : ''}</div>`;
  }).join('');
  view.innerHTML = header(fmtDate(rec.date), { back: '#/log' }) + `<main class="content">
    <section class="card">
      <div class="row between"><h2>${esc(sess ? `${sess.name} — ${sess.title}` : rec.sessionKey)}</h2>${phaseBadge(rec.week)}</div>
      <p class="muted">Week ${rec.week}</p>
      <div class="stats"><div><span>${esc(rec.rpe || '–')}</span><small>RPE</small></div><div><span>${esc(rec.energy || '–')}</span><small>Energy</small></div><div><span>${rec.pain === 'yes' ? '⚠︎' : '–'}</span><small>Pain</small></div></div>
      ${rec.pain === 'yes' && rec.painNote ? `<p class="warn-text">Pain: ${esc(rec.painNote)}</p>` : ''}
      ${rec.notes ? `<p class="pre">${esc(rec.notes)}</p>` : ''}
    </section>
    <section class="card">${rows}</section>
    <div class="row gap"><button class="btn block" data-act="edit">Edit</button><button class="btn danger block" data-act="delete">Delete</button></div>
  </main>`;
  view.onclick = async e => {
    const a = e.target.closest('button')?.dataset.act;
    if (a === 'edit') { editing = null; go(`#/session/edit/${id}`); }
    if (a === 'delete' && await confirmDialog({ title: 'Delete this session?', message: `${fmtDate(rec.date)} · ${sessionLabel(rec.sessionKey)}. This cannot be undone.`, okText: 'Delete', danger: true })) {
      S.deleteSession(id); toast('Session deleted'); go('#/log');
    }
  };
}

// ============================================================ PROJECTS
const STATUS = { working: 'Working', moves: 'Moves done', sent: 'Sent' };
let projFilter = 'all';

function projectHistory(pid) {
  const out = [];
  for (const s of state.sessions) for (const en of Object.values(s.entries)) for (const p of en.problems || []) {
    if (p.projectId === pid) out.push({ date: s.date, sessionKey: s.sessionKey, ...p });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

function renderProjects() {
  const list = state.projects.filter(p => projFilter === 'all' || p.type === projFilter)
    .sort((a, b) => (a.status === 'sent') - (b.status === 'sent') || a.name.localeCompare(b.name));
  view.innerHTML = header('Projects', { right: '<a class="icon-btn" href="#/projects/new" aria-label="New project">＋</a>' }) + `<main class="content">
    <div class="segmented" role="tablist">${[['all', 'All'], ['kilter', 'Kilter'], ['outdoor', 'Outdoor']].map(([v, l]) => `<button role="tab" class="${projFilter === v ? 'on' : ''}" data-filter="${v}">${l}</button>`).join('')}</div>
    ${list.map(p => {
      const hist = projectHistory(p.id);
      const att = hist.reduce((n, h) => n + (h.attempts || 0), 0);
      const pct = p.movesTotal ? Math.min(100, Math.round(100 * (p.movesDone || 0) / p.movesTotal)) : 0;
      return `<section class="card project" data-pid="${p.id}">
        <a class="row between" href="#/projects/${p.id}"><div><h3>${esc(p.name)} <span class="grade">${esc(p.grade)}</span></h3>
          <div class="muted small">${p.type === 'kilter' ? `Kilter ${esc(p.angle || '40')}°` : esc(p.crag || 'Outdoor')} · ${att} attempts · ${new Set(hist.map(h => h.date)).size} sessions</div></div>
          <span class="status st-${p.status}">${STATUS[p.status]}</span></a>
        <div class="moves">
          <button class="step-btn" data-act="mv" data-d="-1" aria-label="One move less">−</button>
          <div class="grow"><div class="progress"><div style="width:${pct}%"></div></div><div class="small center">Moves done <b>${p.movesDone || 0}</b> / ${p.movesTotal || '?'}</div></div>
          <button class="step-btn" data-act="mv" data-d="1" aria-label="One move more">+</button>
        </div>
      </section>`;
    }).join('') || `<section class="card"><p>No projects yet.</p><p class="muted">Add 2–3 Kilter V8s at 40° in your weak style, plus an outdoor 7b+/7c.</p><a class="btn primary block" href="#/projects/new">＋ Add project</a></section>`}
  </main>`;
  view.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.filter) { projFilter = b.dataset.filter; return renderProjects(); }
    if (b.dataset.act === 'mv') {
      const p = S.project(b.closest('.project').dataset.pid);
      p.movesDone = Math.max(0, Math.min(p.movesTotal || 999, (p.movesDone || 0) + Number(b.dataset.d)));
      if (p.status === 'working' && p.movesTotal && p.movesDone >= p.movesTotal) { p.status = 'moves'; toast('Every move done! 🎯'); }
      S.upsertProject(p); renderProjects();
    }
  };
}

function renderProjectEdit(id) {
  const isNew = id === 'new';
  const p = isNew ? { id: S.uid(), type: projFilter === 'outdoor' ? 'outdoor' : 'kilter', name: '', grade: projFilter === 'outdoor' ? '7c' : 'V8', angle: '40', crag: '', status: 'working', movesDone: 0, movesTotal: '', beta: '', created: P.toISODate(new Date()) } : S.project(id);
  if (!p) return go('#/projects');
  const hist = isNew ? [] : projectHistory(p.id);
  const draw = () => {
    view.innerHTML = header(isNew ? 'New project' : p.name, { back: '#/projects' }) + `<main class="content"><section class="card form">
      ${seg({ name: 'type', value: p.type, label: 'Type', options: [['kilter', 'Kilter'], ['outdoor', 'Outdoor']] })}
      <label class="field"><span class="field-label">Name</span><input class="input" name="name" value="${esc(p.name)}" placeholder="${p.type === 'kilter' ? 'Problem name' : 'Route name'}"></label>
      <div class="row gap">
        <label class="field grow"><span class="field-label">Grade</span><input class="input" name="grade" value="${esc(p.grade)}"></label>
        ${p.type === 'kilter'
          ? `<label class="field grow"><span class="field-label">Angle (°)</span><input class="input" name="angle" inputmode="numeric" value="${esc(p.angle)}"></label>`
          : `<label class="field grow"><span class="field-label">Crag</span><input class="input" name="crag" value="${esc(p.crag)}"></label>`}
      </div>
      ${seg({ name: 'status', value: p.status, label: 'Status', options: Object.entries(STATUS) })}
      <div class="row gap">
        ${stepper({ name: 'movesDone', value: p.movesDone ?? 0, min: 0, max: 200, label: 'Moves done' })}
        ${stepper({ name: 'movesTotal', value: p.movesTotal ?? '', min: 0, max: 200, label: 'Total moves' })}
      </div>
      <label class="field"><span class="field-label">Beta notes</span><textarea class="input" name="beta" rows="5" placeholder="Heel left on the volume, toe hook right...">${esc(p.beta)}</textarea></label>
      <button class="btn primary block xl" data-act="save">Save project</button>
      ${isNew ? '' : '<button class="btn danger block" data-act="delete">Delete project</button>'}
    </section>
    ${hist.length ? `<section class="card"><h3>Attempts by session</h3>${hist.map(h => `<div class="detail-row"><div class="row between"><b>${esc(fmtDate(h.date))}</b><span class="muted small">Session ${esc(h.sessionKey)}</span></div>
      <div>${h.attempts} attempts${h.sent ? ' · <span class="ok">sent ✓</span>' : ''}${h.movesDone !== '' && h.movesDone != null ? ` · moves ${esc(h.movesDone)}` : ''}</div>${h.notes ? `<div class="muted small">${esc(h.notes)}</div>` : ''}</div>`).join('')}</section>` : ''}
    </main>`;
  };
  const read = () => {
    const v = n => $(`[name="${n}"]`, view)?.value;
    p.type = v('type'); p.name = v('name').trim(); p.grade = v('grade').trim();
    if (p.type === 'kilter') p.angle = v('angle') ?? p.angle; else p.crag = v('crag') ?? p.crag;
    p.status = v('status'); p.movesDone = Number(v('movesDone')) || 0; p.movesTotal = v('movesTotal') === '' ? '' : Number(v('movesTotal'));
    p.beta = v('beta');
    if (p.status === 'sent' && !p.sentDate) p.sentDate = P.toISODate(new Date());
  };
  draw();
  view.oninput = e => { if (e.target.name === 'type') { read(); draw(); } };
  view.onclick = async e => {
    const a = e.target.closest('button')?.dataset.act;
    if (a === 'save') {
      read();
      if (!p.name) return toast('Give it a name');
      S.upsertProject(p); toast('Project saved'); go('#/projects');
    }
    if (a === 'delete' && await confirmDialog({ title: `Delete “${p.name}”?`, message: 'Logged attempts stay in your sessions.', okText: 'Delete', danger: true })) {
      S.deleteProject(p.id); go('#/projects');
    }
  };
}

// ============================================================ PROGRESS & TESTS
const bw = () => Number(state.settings.bodyweight) || 70;
const pctBW = added => `${Math.round(((bw() + Number(added)) / bw()) * 100)}% BW`;

function fmtTest(def, v) {
  if (v === '' || v == null) return '–';
  if (def.type === 'number' && def.unit === 'kg added') return fmtKg(v);
  return `${v}${def.type === 'number' && def.unit ? ' ' + def.unit : ''}`;
}

function renderProgress() {
  const tests = [...state.tests].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const base = state.tests.find(t => t.kind === 'baseline') || tests[0];
  const after = [...tests].reverse().find(t => t !== base && t.kind === 'retest') || [...tests].reverse().find(t => t !== base);

  const compare = base ? `<section class="card">
    <h2>Week 0 vs ${after ? esc(after.label) : 'retest'}</h2>
    <table class="table"><thead><tr><th>Test</th><th>Before</th><th>After</th></tr></thead><tbody>
    ${P.testDefs().map(def => {
      const b = base.values[def.id], a = after?.values[def.id];
      let delta = '';
      if (def.type === 'number' && b !== '' && b != null && a !== '' && a != null) { const d = Number(a) - Number(b); delta = `<span class="${d > 0 ? 'ok' : d < 0 ? 'warn-text' : 'muted'}">${d > 0 ? '+' : ''}${d}</span>`; }
      if (def.type === 'grade' && !isNaN(P.gradeNum(a)) && !isNaN(P.gradeNum(b))) { const d = P.gradeNum(a) - P.gradeNum(b); delta = `<span class="${d > 0 ? 'ok' : 'muted'}">${d > 0 ? '+' : ''}${d} grade${Math.abs(d) === 1 ? '' : 's'}</span>`; }
      const bwB = def.bw && b !== '' && b != null ? `<small>${pctBW(b)}</small>` : '';
      const bwA = def.bw && a !== '' && a != null ? `<small>${pctBW(a)}</small>` : '';
      return `<tr><td>${esc(def.name)}</td><td>${esc(fmtTest(def, b))}${bwB}</td><td>${esc(fmtTest(def, a))}${bwA} ${delta}</td></tr>`;
    }).join('')}</tbody></table>
    ${after ? '' : '<p class="muted small">The retest fills in automatically when you log Retest day 1 & 2 in week 10, or add a test result below.</p>'}
  </section>` : '';

  // Chart series
  const sessionLoads = exId => state.sessions.flatMap(s => {
    const en = s.entries[exId];
    return en && en.load !== '' && en.load != null && (en.done || en.sets) ? [{ date: s.date, y: Number(en.load), label: `Session ${s.sessionKey}` }] : [];
  });
  const testPts = id => tests.flatMap(t => {
    const v = t.values[id];
    return t.date && v !== '' && v != null && !isNaN(Number(v)) ? [{ date: t.date, y: Number(v), label: t.label, test: true }] : [];
  });
  const gradePts = [
    ...state.sessions.flatMap(s => {
      const g = Object.values(s.entries).flatMap(en => (en.problems || []).filter(p => p.sent).map(p => P.gradeNum(p.grade))).filter(n => !isNaN(n));
      return g.length ? [{ date: s.date, y: Math.max(...g), label: 'Highest sent' }] : [];
    }),
    ...tests.flatMap(t => {
      const g = [t.values.kilterStatic, t.values.kilterDynamic].map(P.gradeNum).filter(n => !isNaN(n));
      return t.date && g.length ? [{ date: t.date, y: Math.max(...g), label: t.label, test: true }] : [];
    }),
  ];
  const kgFmt = v => `+${v}`;
  const charts = [
    { title: 'Hang load (kg added, 20mm)', pts: [...sessionLoads('hang'), ...testPts('hang')], f: kgFmt, unit: 'kg' },
    { title: 'Pull-up load (kg added)', pts: [...sessionLoads('pullup'), ...testPts('pullup')], f: kgFmt, unit: 'kg' },
    { title: 'Repeater reps (7:3, BW)', pts: testPts('repeaters'), f: v => String(v), unit: 'reps' },
    { title: 'Highest Kilter grade sent', pts: gradePts, f: v => `V${v}`, unit: '' },
  ];

  view.innerHTML = header('Progress', { right: '<a class="icon-btn" href="#/goals" aria-label="Goals">🎯</a>' }) + `<main class="content">
    ${compare}
    <section class="card">
      <div class="row between"><h2>Test results</h2><a class="btn sm" href="#/tests/new">＋ Add</a></div>
      ${tests.map(t => `<a class="plan-row" href="#/tests/${t.id}"><span class="grow"><b>${esc(t.label)}</b><small>${t.date ? esc(fmtDate(t.date)) : 'no date'} · ${Object.values(t.values).filter(v => v !== '' && v != null).length} values</small></span><span class="chev">›</span></a>`).join('')}
    </section>
    ${charts.map(c => `<section class="card">
      <h3>${esc(c.title)}</h3>
      <p class="muted small">Line = training sessions, ringed dots = tests. Tap a dot for its value.</p>
      ${lineChart(c.pts, { yFormat: c.f })}
      ${c.pts.length ? `<details class="howwhy"><summary>Show data</summary><table class="table"><tbody>${[...c.pts].sort((a, b) => a.date.localeCompare(b.date)).map(p => `<tr><td>${esc(fmtDate(p.date))}</td><td>${esc(c.f(p.y))} ${esc(c.unit)}</td><td class="muted">${esc(p.label || '')}</td></tr>`).join('')}</tbody></table></details>` : ''}
    </section>`).join('')}
  </main>`;
}

function renderTestEdit(id) {
  const isNew = id === 'new';
  const t = isNew ? { id: S.uid(), label: 'Test', kind: 'other', date: P.toISODate(new Date()), week: curWeek() ?? 0, values: {}, notes: '' } : structuredClone(state.tests.find(x => x.id === id));
  if (!t) return go('#/progress');
  view.innerHTML = header(isNew ? 'Add test result' : t.label, { back: '#/progress' }) + `<main class="content"><section class="card form">
    <label class="field"><span class="field-label">Label</span><input class="input" name="label" value="${esc(t.label)}"></label>
    <label class="field"><span class="field-label">Date</span><input class="input" type="date" name="date" value="${esc(t.date)}"></label>
    ${P.testDefs().map(def => `<div class="test-field" data-test="${def.id}">
      ${def.type === 'number'
        ? stepper({ name: `t_${def.id}`, value: t.values[def.id] ?? '', step: def.unit === 'kg added' ? 0.5 : 1, min: -50, max: 300, label: def.name, unit: def.unit })
        : `<label class="field"><span class="field-label">${esc(def.name)}</span><input class="input" name="t_${def.id}" value="${esc(t.values[def.id] ?? '')}"></label>`}
      ${def.bw ? `<div class="muted small bw-out" data-for="${def.id}">${t.values[def.id] !== '' && t.values[def.id] != null ? pctBW(t.values[def.id]) : ''}</div>` : ''}
    </div>`).join('')}
    <label class="field"><span class="field-label">Notes</span><textarea class="input" name="notes" rows="3">${esc(t.notes)}</textarea></label>
    <p class="muted small">% bodyweight = (bodyweight + added) / bodyweight, with bodyweight ${bw()} kg (change it in Settings).</p>
    <button class="btn primary block xl" data-act="save">Save</button>
    ${isNew ? '' : '<button class="btn danger block" data-act="delete">Delete</button>'}
  </section></main>`;
  view.oninput = e => {
    const m = /^t_(\w+)$/.exec(e.target.name || '');
    const out = m && $(`.bw-out[data-for="${m[1]}"]`, view);
    if (out) out.textContent = e.target.value === '' ? '' : pctBW(e.target.value);
  };
  view.onclick = async e => {
    const a = e.target.closest('button')?.dataset.act;
    if (a === 'save') {
      t.label = $('[name="label"]', view).value.trim() || 'Test';
      t.date = $('[name="date"]', view).value;
      t.notes = $('[name="notes"]', view).value;
      for (const def of P.testDefs()) {
        const v = $(`[name="t_${def.id}"]`, view).value;
        t.values[def.id] = def.type === 'number' ? (v === '' ? '' : Number(v)) : v.trim();
      }
      S.upsertTest(t); toast('Saved'); go('#/progress');
    }
    if (a === 'delete' && await confirmDialog({ title: `Delete “${t.label}”?`, okText: 'Delete', danger: true })) { S.deleteTest(t.id); go('#/progress'); }
  };
}

// ============================================================ GOALS
function renderGoals() {
  const b = plan.athlete.baseline;
  view.innerHTML = header('Goals', { back: '#/today' }) + `<main class="content">
    ${plan.goals.map((g, i) => `<section class="card goal ${i === 0 ? 'primary-goal' : ''}"><div class="eyebrow">${esc(g.horizon)}</div><ul>${g.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul></section>`).join('')}
    <section class="card subtle"><h3>Where you're starting</h3>
      <ul class="plain">
        <li>Max hang 20mm: ${fmtKg(b.hang)} (${pctBW(b.hang)})</li>
        <li>Weighted pull-up: ${fmtKg(b.pullup)} (${pctBW(b.pullup)})</li>
        <li>Repeaters 7:3: ${esc(b.repeaters)} reps</li>
        <li>Kilter 40°: ${esc(b.kilterStatic)} static / ${esc(b.kilterDynamic)} dynamic</li>
        <li>Power: ${esc(b.powerDrill)} · Max reach ${esc(b.maxReach)} rows</li>
      </ul>
      <p><b>Main limiter:</b> ${esc(plan.athlete.limiter)}</p>
    </section>
  </main>`;
}

// ============================================================ SETTINGS
function renderSettings() {
  const st = state.settings;
  view.innerHTML = header('Settings', { back: '#/today' }) + `<main class="content">
    <section class="card form">
      <label class="field"><span class="field-label">Plan start date (week 1, day 1)</span><input class="input" type="date" name="startDate" value="${esc(st.startDate)}"></label>
      ${stepper({ name: 'bodyweight', value: st.bodyweight, step: 0.5, min: 30, max: 150, label: 'Bodyweight', unit: 'kg' })}
      <div class="field"><span class="field-label">Units</span><div class="input readonly">kg</div></div>
      ${seg({ name: 'sound', value: st.sound ? 'on' : 'off', label: 'Timer sounds', options: [['on', 'On'], ['off', 'Off']] })}
      ${seg({ name: 'vibrate', value: st.vibrate ? 'on' : 'off', label: 'Vibration (Android)', options: [['on', 'On'], ['off', 'Off']] })}
      ${seg({ name: 'theme', value: st.theme, label: 'Theme', options: [['dark', 'Dark'], ['light', 'Light']] })}
      <button class="btn block" data-act="testsound">🔊 Test beep</button>
      <p class="muted small">Keep-screen-awake during timers: ${wakeLockSupported() ? 'supported ✓' : 'not supported by this browser'}. On iPhone, the ring/silent switch can mute beeps.</p>
    </section>
    <section class="card form">
      <h3>Backup</h3>
      <button class="btn block" data-act="export">⬇ Export data (JSON)</button>
      <label class="btn block file-btn">⬆ Import data (JSON)<input type="file" accept="application/json,.json" name="importFile" hidden></label>
      <p class="muted small">Data lives only on this device. Export regularly, and before switching phones.</p>
    </section>
    <section class="card form">
      <h3>Danger zone</h3>
      <button class="btn danger block" data-act="reset">Reset all data</button>
    </section>
    <p class="muted small center">${esc(plan.meta.name)} · plan v${esc(plan.meta.version)} · ${state.sessions.length} sessions logged</p>
  </main>`;

  view.onchange = async e => {
    const n = e.target.name;
    if (n === 'importFile') {
      const file = e.target.files[0]; if (!file) return;
      const text = await file.text();
      e.target.value = '';
      if (!await confirmDialog({ title: 'Replace all data with this file?', message: `${file.name}. Your current data will be overwritten.`, okText: 'Import', danger: true })) return;
      try { S.importJSON(text); state = S.get(); applyTheme(); toast('Data imported'); renderSettings(); }
      catch (err) { toast(err.message || 'Import failed'); }
      return;
    }
    S.update(s => {
      if (n === 'startDate') s.settings.startDate = e.target.value;
      if (n === 'bodyweight') s.settings.bodyweight = Number(e.target.value) || 70;
      if (n === 'sound') s.settings.sound = e.target.value === 'on';
      if (n === 'vibrate') s.settings.vibrate = e.target.value === 'on';
      if (n === 'theme') s.settings.theme = e.target.value;
    });
    if (n === 'startDate') syncBaselineDate();
    if (n === 'theme') applyTheme();
  };
  view.oninput = e => { if (e.target.type === 'hidden') view.onchange(e); };
  view.onclick = async e => {
    const a = e.target.closest('button')?.dataset.act;
    if (a === 'testsound') {
      unlockAudio();
      openTimer({ type: 'rest', seconds: 4 }, { title: 'Sound test' });
    }
    if (a === 'export') {
      download(`climb-training-${P.toISODate(new Date())}.json`, S.exportJSON());
      toast('Export downloaded');
    }
    if (a === 'reset' && await confirmDialog({ title: 'Reset ALL data?', message: 'Deletes every session, project, test and setting on this device. Export first if unsure.', okText: 'Reset everything', danger: true, requireText: 'RESET' })) {
      state = S.reset(plan); applyTheme(); toast('All data reset'); go('#/today');
    }
  };
}

boot();
