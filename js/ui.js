// Small UI helpers.
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function fmtDate(iso, opts = { weekday: 'short', day: 'numeric', month: 'short' }) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, opts);
}

export const fmtKg = kg => (kg === '' || kg == null || isNaN(kg) ? '–' : `${kg > 0 ? '+' : ''}${Number(kg)} kg`);

/** Number input with big − / + buttons. */
export function stepper({ name, value, step = 1, min = -999, max = 999, label = '', unit = '' }) {
  return `
    <div class="stepper" data-step="${step}" data-min="${min}" data-max="${max}">
      ${label ? `<span class="stepper-label">${esc(label)}${unit ? ` <span class="stepper-unit">(${esc(unit)})</span>` : ''}</span>` : ''}
      <div class="stepper-row">
        <button type="button" class="step-btn" data-dir="-1" aria-label="Decrease ${esc(label)}">−</button>
        <input type="number" inputmode="decimal" step="any" name="${esc(name)}" value="${esc(value)}" aria-label="${esc(label)}">

        <button type="button" class="step-btn" data-dir="1" aria-label="Increase ${esc(label)}">+</button>
      </div>
    </div>`;
}

/** Global delegate for steppers: call once. */
export function initSteppers(root = document) {
  root.addEventListener('click', e => {
    const b = e.target.closest('.step-btn'); if (!b) return;
    const box = b.closest('.stepper');
    if (!box) return;
    const input = box.querySelector('input');
    const step = Number(box.dataset.step), min = Number(box.dataset.min), max = Number(box.dataset.max);
    const v = (Number(input.value) || 0) + step * Number(b.dataset.dir);
    input.value = String(Math.min(max, Math.max(min, Math.round(v * 100) / 100)));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

/** Row of big buttons 1..10 (RPE / energy). */
export function scale({ name, value, from = 1, to = 10, label }) {
  let btns = '';
  for (let i = from; i <= to; i++) btns += `<button type="button" class="scale-btn${Number(value) === i ? ' on' : ''}" data-val="${i}">${i}</button>`;
  return `<div class="scale" data-name="${esc(name)}"><span class="field-label">${esc(label)}</span><div class="scale-row">${btns}</div><input type="hidden" name="${esc(name)}" value="${esc(value ?? '')}"></div>`;
}

/** Segmented control (same mechanics as scale). options: [[value, label], ...] */
export function seg({ name, value, label, options }) {
  const btns = options.map(([v, l]) => `<button type="button" class="scale-btn${String(value) === String(v) ? ' on' : ''}" data-val="${esc(v)}">${esc(l)}</button>`).join('');
  return `<div class="scale seg" data-name="${esc(name)}"><span class="field-label">${esc(label)}</span><div class="scale-row">${btns}</div><input type="hidden" name="${esc(name)}" value="${esc(value ?? '')}"></div>`;
}

export function initScales(root = document) {
  root.addEventListener('click', e => {
    const b = e.target.closest('.scale-btn'); if (!b) return;
    const box = b.closest('.scale');
    box.querySelectorAll('.scale-btn').forEach(x => x.classList.toggle('on', x === b));
    const input = box.querySelector('input');
    input.value = b.dataset.val;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

let toastTimer;
export function toast(msg) {
  let el = $('#toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

/** Promise-based confirm dialog. If requireText is set, the user must type it. */
export function confirmDialog({ title, message = '', okText = 'OK', danger = false, requireText = '' }) {
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-wrap';
    wrap.innerHTML = `
      <div class="modal" role="alertdialog" aria-modal="true" aria-label="${esc(title)}">
        <h2>${esc(title)}</h2>
        ${message ? `<p>${esc(message)}</p>` : ''}
        ${requireText ? `<p class="muted">Type <b>${esc(requireText)}</b> to confirm.</p><input class="input" data-ref="confirm" autocomplete="off" autocapitalize="characters">` : ''}
        <div class="modal-actions">
          <button class="btn ghost" data-act="cancel">Cancel</button>
          <button class="btn ${danger ? 'danger' : 'primary'}" data-act="ok" ${requireText ? 'disabled' : ''}>${esc(okText)}</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    const ok = wrap.querySelector('[data-act="ok"]');
    const input = wrap.querySelector('[data-ref="confirm"]');
    input?.addEventListener('input', () => { ok.disabled = input.value.trim() !== requireText; });
    const done = v => { wrap.remove(); resolve(v); };
    wrap.addEventListener('click', e => {
      if (e.target === wrap) return done(false);
      const act = e.target.closest('button')?.dataset.act;
      if (act === 'cancel') done(false);
      if (act === 'ok') done(true);
    });
    (input || ok).focus();
  });
}

export function download(filename, text, type = 'application/json') {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
