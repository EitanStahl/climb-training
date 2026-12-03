// Interval timers (hang / repeater / rest) with beeps, vibration and Wake Lock.
// Timing is based on timestamps, not tick counting, so it stays correct if the
// phone throttles the page.
import { get as getState } from './store.js';

// ---------- sound ----------
let audioCtx = null;
export function unlockAudio() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch { /* no audio */ }
}

function beep(freq = 880, ms = 120, vol = 0.35) {
  if (!getState().settings.sound || !audioCtx) return;
  try {
    const t = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'square';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + ms / 1000 + 0.02);
  } catch { /* ignore */ }
}

function vibrate(pattern) {
  if (getState().settings.vibrate && navigator.vibrate) navigator.vibrate(pattern);
}

// ---------- wake lock ----------
let wakeLock = null;
let wantWake = false;
async function acquireWake() {
  wantWake = true;
  try {
    if ('wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch { wakeLock = null; }
}
function releaseWake() {
  wantWake = false;
  wakeLock?.release().catch(() => {});
  wakeLock = null;
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && wantWake) acquireWake();
});
export const wakeLockSupported = () => 'wakeLock' in navigator;

// ---------- phase builders ----------
const READY = 5;

export function buildPhases(cfg) {
  const p = [];
  if (cfg.type === 'hang') {
    p.push({ kind: 'ready', dur: READY, label: 'GET READY', set: 1 });
    for (let s = 1; s <= cfg.sets; s++) {
      p.push({ kind: 'work', dur: cfg.work, label: cfg.label || 'HANG', set: s, endsSet: true });
      if (s < cfg.sets) p.push({ kind: 'rest', dur: cfg.rest, label: 'REST', set: s + 1 });
    }
  } else if (cfg.type === 'repeater') {
    p.push({ kind: 'ready', dur: READY, label: 'GET READY', set: 1, rep: 1 });
    for (let s = 1; s <= cfg.sets; s++) {
      for (let r = 1; r <= cfg.reps; r++) {
        p.push({ kind: 'work', dur: cfg.on, label: 'HANG', set: s, rep: r, endsSet: r === cfg.reps });
        if (r < cfg.reps) p.push({ kind: 'off', dur: cfg.off, label: 'OFF', set: s, rep: r + 1 });
      }
      if (s < cfg.sets && cfg.setRest > 0) p.push({ kind: 'rest', dur: cfg.setRest, label: 'SET REST', set: s + 1, rep: 1 });
    }
  } else {
    p.push({ kind: 'rest', dur: cfg.seconds || 180, label: 'REST' });
  }
  return p;
}

// ---------- engine ----------
export class IntervalTimer {
  constructor(cfg, { onUpdate, onDone } = {}) {
    this.cfg = cfg;
    this.phases = buildPhases(cfg);
    this.i = 0;
    this.setsDone = 0;
    this.repsDone = 0;
    this.running = false;
    this.paused = false;
    this.onUpdate = onUpdate || (() => {});
    this.onDone = onDone || (() => {});
    this.lastWhole = null;
  }
  get phase() { return this.phases[this.i]; }
  get totalSets() { return this.cfg.sets || 1; }

  start() {
    unlockAudio();
    this.running = true;
    this.paused = false;
    this.phaseEnd = Date.now() + this.phase.dur * 1000;
    this.enterPhase(true);
    this.iv = setInterval(() => this.tick(), 100);
    acquireWake();
    this.tick();
  }

  enterPhase(audible) {
    const ph = this.phase;
    this.lastWhole = null;
    if (!audible) return;
    if (ph.kind === 'work') { beep(1320, 350, 0.4); vibrate(250); }
    else if (ph.kind === 'rest' || ph.kind === 'off') { beep(520, 300, 0.35); vibrate([100, 80, 100]); }
  }

  remainingMs() {
    return this.paused ? this.pausedRemaining : Math.max(0, this.phaseEnd - Date.now());
  }

  tick() {
    if (!this.running || this.paused) return;
    const now = Date.now();
    // Catch up phase by phase (handles throttled/background tabs). Only the
    // phase we land in beeps, so a locked phone doesn't stack beeps.
    while (now >= this.phaseEnd) {
      this.completePhase();
      this.i++;
      if (this.i >= this.phases.length) { this.finish(); return; }
      this.phaseEnd += this.phase.dur * 1000;
      this.enterPhase(now < this.phaseEnd);
    }
    // Countdown beeps (3-2-1): end of ready/rest leading into work, end of long holds, end of a rest timer.
    const remaining = this.phaseEnd - now;
    const whole = Math.ceil(remaining / 1000);
    const next = this.phases[this.i + 1];
    const ph = this.phase;
    if (whole !== this.lastWhole) {
      const eligible = ph.kind === 'work' ? ph.dur >= 10 : ph.dur > 4 && (!next || next.kind === 'work');
      if (whole <= 3 && whole >= 1 && eligible) {
        beep(ph.kind === 'work' ? 660 : 880, 90, 0.3);
      }
      this.lastWhole = whole;
    }
    this.onUpdate(this);
  }

  completePhase() {
    const ph = this.phase;
    if (ph?.kind === 'work') {
      if (this.cfg.type === 'repeater') this.repsDone++;
      if (ph.endsSet) this.setsDone++;
    }
  }

  finish() {
    clearInterval(this.iv);
    this.running = false;
    this.done = true;
    this.i = this.phases.length - 1;
    beep(988, 200, 0.4); setTimeout(() => beep(1318, 400, 0.4), 230);
    vibrate([300, 100, 300]);
    releaseWake();
    this.onUpdate(this);
    this.onDone(this);
  }

  pause() {
    if (!this.running || this.paused) return;
    this.pausedRemaining = Math.max(0, this.phaseEnd - Date.now());
    this.paused = true;
    this.onUpdate(this);
  }
  resume() {
    if (!this.paused) return;
    unlockAudio();
    this.phaseEnd = Date.now() + this.pausedRemaining;
    this.paused = false;
    this.tick();
  }
  skip() {
    if (!this.running) return;
    if (this.paused) { this.paused = false; }
    this.completePhase();
    this.i++;
    if (this.i >= this.phases.length) { this.finish(); return; }
    this.phaseEnd = Date.now() + this.phase.dur * 1000;
    this.enterPhase(true);
    this.tick();
  }
  addSeconds(sec) {
    if (this.paused) this.pausedRemaining = Math.max(0, this.pausedRemaining + sec * 1000);
    else this.phaseEnd = Math.max(Date.now(), this.phaseEnd + sec * 1000);
    this.tick(); this.onUpdate(this);
  }
  stop() {
    clearInterval(this.iv);
    this.running = false;
    releaseWake();
  }
}

// ---------- overlay UI ----------
const fmt = ms => {
  const s = Math.ceil(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : String(s);
};
const fmtPreset = s => (s % 60 === 0 ? `${s / 60} min` : s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s} s`);

let current = null;

/**
 * Open the full-screen timer.
 * cfg: {type:'hang'|'repeater'|'rest', ...}
 * opts: {title, onComplete(timer)} — onComplete also fires on early stop with partial progress.
 */
export function openTimer(cfg, { title = 'Timer', onComplete } = {}) {
  closeTimer();
  const el = document.createElement('div');
  el.className = 'timer-overlay';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', title);
  document.body.appendChild(el);
  document.body.classList.add('no-scroll');
  current = { el, timer: null, onComplete, reported: false };

  const close = () => {
    const t = current?.timer;
    if (t && !current.reported && (t.setsDone > 0 || t.repsDone > 0)) { current.reported = true; onComplete?.(t); }
    closeTimer();
  };

  if (cfg.type === 'rest' && !cfg.seconds) {
    const presets = cfg.presets?.length ? cfg.presets : [180, 240, 300];
    el.innerHTML = `
      <div class="timer-top"><span class="timer-title">${title}</span><button class="btn ghost timer-x" data-act="close" aria-label="Close timer">✕</button></div>
      <div class="timer-body">
        <div class="timer-label">REST TIMER</div>
        <div class="preset-grid">
          ${presets.map(s => `<button class="btn preset" data-sec="${s}">${fmtPreset(s)}</button>`).join('')}
        </div>
      </div>`;
    el.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.act === 'close') return close();
      if (b.dataset.sec) { el.replaceChildren(); runTimer({ type: 'rest', seconds: Number(b.dataset.sec) }, el, title, close); }
    });
    return;
  }
  runTimer(cfg, el, title, close);
}

function runTimer(cfg, el, title, close) {
  el.innerHTML = `
    <div class="timer-top"><span class="timer-title">${title}</span><button class="btn ghost timer-x" data-act="close" aria-label="Close timer">✕</button></div>
    <div class="timer-body">
      <div class="timer-label" data-ref="label"></div>
      <div class="timer-count" data-ref="count" aria-live="off"></div>
      <div class="timer-sub" data-ref="sub"></div>
      <div class="timer-bar"><div data-ref="bar"></div></div>
      <div class="timer-wake" data-ref="wake"></div>
    </div>
    <div class="timer-controls">
      <button class="btn big" data-act="pause">Pause</button>
      <button class="btn big ghost" data-act="skip">Skip ›</button>
      ${cfg.type === 'rest' ? '<button class="btn big ghost" data-act="plus">+30 s</button>' : ''}
    </div>`;
  const ref = n => el.querySelector(`[data-ref="${n}"]`);
  const timer = new IntervalTimer(cfg, {
    onUpdate: t => render(t),
    onDone: t => {
      current.reported = true;
      current.onComplete?.(t);
      el.querySelector('.timer-controls').innerHTML = '<button class="btn big primary" data-act="close">Done ✓</button>';
    },
  });
  current.timer = timer;

  function render(t) {
    const ph = t.phase;
    el.dataset.phase = t.done ? 'done' : ph.kind;
    ref('label').textContent = t.done ? 'DONE' : (t.paused ? 'PAUSED · ' : '') + ph.label;
    ref('count').textContent = t.done ? '✓' : fmt(t.remainingMs());
    let sub = '';
    if (cfg.type === 'hang') sub = `Set ${t.done ? t.totalSets : ph.set} / ${t.totalSets} · ${t.setsDone} done`;
    if (cfg.type === 'repeater') sub = t.done ? `${t.setsDone} sets · ${t.repsDone} reps` : `Set ${ph.set} / ${t.totalSets} · Rep ${Math.min(ph.rep, cfg.reps)} / ${cfg.reps}`;
    ref('sub').textContent = sub;
    const pct = t.done ? 100 : 100 - (t.remainingMs() / (ph.dur * 1000)) * 100;
    ref('bar').style.width = `${Math.max(0, Math.min(100, pct))}%`;
    ref('wake').textContent = wakeLockSupported() ? '' : 'Tip: screen may sleep on this browser – keep it awake in display settings.';
    const pb = el.querySelector('[data-act="pause"]');
    if (pb) pb.textContent = t.paused ? 'Resume' : 'Pause';
  }

  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const act = b.dataset.act;
    if (act === 'close') close();
    else if (act === 'pause') timer.paused ? timer.resume() : timer.pause();
    else if (act === 'skip') timer.skip();
    else if (act === 'plus') timer.addSeconds(30);
  });
  timer.start();
}

export function closeTimer() {
  if (!current) return;
  current.timer?.stop();
  current.el.remove();
  document.body.classList.remove('no-scroll');
  current = null;
}

export const timerOpen = () => !!current;
