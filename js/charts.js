// Minimal single-series SVG line chart. Colors come from CSS variables so it
// follows the light/dark theme. Points marked {test:true} get a larger ringed marker.
import { esc, fmtDate } from './ui.js';

/**
 * points: [{date:'YYYY-MM-DD', y:number, label?:string, test?:boolean}]
 * opts: {yFormat(v), height}
 */
export function lineChart(points, { yFormat = v => String(v), height = 170, empty = 'No data yet' } = {}) {
  const pts = points.filter(p => p.date && Number.isFinite(p.y)).sort((a, b) => a.date.localeCompare(b.date));
  if (!pts.length) return `<div class="chart-empty">${esc(empty)}</div>`;

  const W = 340, H = height, L = 40, R = 14, T = 14, B = 26;
  const t = pts.map(p => new Date(p.date).getTime());
  let tMin = Math.min(...t), tMax = Math.max(...t);
  if (tMin === tMax) { tMin -= 86400000 * 3; tMax += 86400000 * 3; }
  let yMin = Math.min(...pts.map(p => p.y)), yMax = Math.max(...pts.map(p => p.y));
  const pad = Math.max(1, (yMax - yMin) * 0.15);
  yMin = Math.floor(yMin - pad); yMax = Math.ceil(yMax + pad);

  const x = v => L + 12 + ((v - tMin) / (tMax - tMin)) * (W - L - R - 12);
  const y = v => T + (1 - (v - yMin) / (yMax - yMin)) * (H - T - B);

  // 3–4 recessive gridlines with integer ticks
  const step = Math.max(1, Math.ceil((yMax - yMin) / 4));
  let grid = '';
  for (let v = Math.ceil(yMin / step) * step; v <= yMax; v += step) {
    grid += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="tick" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${esc(yFormat(v))}</text>`;
  }
  const xl = `<text class="tick" x="${L}" y="${H - 6}">${esc(fmtDate(pts[0].date, { day: 'numeric', month: 'short' }))}</text>` +
    (pts.length > 1 ? `<text class="tick" x="${W - R}" y="${H - 6}" text-anchor="end">${esc(fmtDate(pts[pts.length - 1].date, { day: 'numeric', month: 'short' }))}</text>` : '');

  // Training logs and max tests are different measures: connect only one kind
  // (training if present, otherwise tests); the other stays as standalone markers.
  const hasTraining = pts.some(p => !p.test);
  const linePts = pts.map((p, i) => ({ p, i })).filter(({ p }) => !!p.test !== hasTraining);
  const path = linePts.map(({ p, i }, k) => `${k ? 'L' : 'M'}${x(t[i]).toFixed(1)},${y(p.y).toFixed(1)}`).join('');
  const marks = pts.map((p, i) => {
    const cx = x(t[i]).toFixed(1), cy = y(p.y).toFixed(1);
    const tip = `${fmtDate(p.date)} · ${yFormat(p.y)}${p.label ? ' · ' + p.label : ''}`;
    return `<g class="pt" tabindex="0" data-tip="${esc(tip)}">
      <circle class="hit" cx="${cx}" cy="${cy}" r="16"/>
      <circle class="${p.test ? 'mark test' : 'mark'}" cx="${cx}" cy="${cy}" r="${p.test ? 6 : 4}"/>
    </g>`;
  }).join('');

  return `<div class="chart">
    <svg viewBox="0 0 ${W} ${H}" role="img" preserveAspectRatio="xMidYMid meet">
      ${grid}${xl}
      ${linePts.length > 1 ? `<path class="line" d="${path}"/>` : ''}
      ${marks}
    </svg>
    <div class="chart-tip" aria-live="polite"></div>
  </div>`;
}

/** Tap / hover a point → show its value in the tip line. Call once. */
export function initCharts(root = document) {
  const show = e => {
    const g = e.target.closest?.('.pt'); if (!g) return;
    const chart = g.closest('.chart');
    chart.querySelectorAll('.pt.on').forEach(n => n.classList.remove('on'));
    g.classList.add('on');
    chart.querySelector('.chart-tip').textContent = g.dataset.tip;
  };
  root.addEventListener('click', show);
  root.addEventListener('pointerover', show);
  root.addEventListener('focusin', show);
}
