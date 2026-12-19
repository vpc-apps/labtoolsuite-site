/* Lab QC – UI building blocks: SVG icons (Lucide-style, MIT), status chips, rings, sparklines, gauge,
   sheets, modals, drawers, toasts, reason dialogs, empty-state line art. */
import { esc, $, $$, fmtNum } from './util.js';
import { zoneOf, levelLabel } from './domain.js';

const SYMBOLS = {
  'check': '<path d="M20 6 9 17l-5-5"/>',
  'check-circle': '<circle cx="12" cy="12" r="10"/><path d="m8.5 12.2 2.4 2.4 4.6-5"/>',
  'triangle': '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  'octagon': '<path d="M7.9 2h8.2L22 7.9v8.2L16.1 22H7.9L2 16.1V7.9z"/><path d="M12 8v4M12 16h.01"/>',
  'wrench': '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z"/>',
  'clock': '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  'flask': '<path d="M9 3h6M10 3v6.5L4.6 18.4A1.8 1.8 0 0 0 6.2 21h11.6a1.8 1.8 0 0 0 1.6-2.6L14 9.5V3"/><path d="M7.2 15h9.6"/>',
  'cpu': '<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3"/>',
  'vial': '<path d="M14.5 2v17.5a2.5 2.5 0 0 1-5 0V2"/><path d="M8 2h8M9.5 14h5"/>',
  'home': '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  'plus': '<path d="M12 5v14M5 12h14"/>',
  'chart': '<path d="M3 3v18h18"/><path d="m7 15 4-5 3 3 5-6"/>',
  'more': '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  'chev-r': '<path d="m9 18 6-6-6-6"/>', 'chev-l': '<path d="m15 18-6-6 6-6"/>', 'chev-d': '<path d="m6 9 6 6 6-6"/>',
  'arrow-r': '<path d="M5 12h14M13 6l6 6-6 6"/>',
  'arrow-up': '<path d="M12 19V5M6 11l6-6 6 6"/>',
  'arrow-dn': '<path d="M12 5v14M6 13l6 6 6-6"/>',
  'unlock': '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.8-1.2"/>',
  'file': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
  'trend': '<path d="m22 7-8.5 8.5-5-5L2 17"/><path d="M16 7h6v6"/>',
  'copy': '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  'eye': '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  'shield': '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  'lock': '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  'spark': '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/>',
  'users': '<circle cx="9" cy="8" r="4"/><path d="M2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1"/><path d="M16 3.5a4 4 0 0 1 0 7.5M22 21v-1a6 6 0 0 0-4-5.6"/>',
  'sliders': '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  'download': '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/>',
  'upload': '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5M12 3v12"/>',
  'x': '<path d="M18 6 6 18M6 6l12 12"/>',
  'calendar': '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  'calendar-x': '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M10 14l4 4M14 14l-4 4"/>',
  'pen': '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  'note': '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  'help': '<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/>',
  'info': '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  'clip': '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>',
  'repeat': '<path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/>',
  'user': '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  'grid': '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/>',
  'ban': '<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>',
  'building': '<path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-4h6v4M9 10h.01M15 10h.01M9 14h.01M15 14h.01"/>',
  'heart': '<path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z"/>',
  'factory': '<path d="M2 20V9l6 4V9l6 4V4h6v20z"/><path d="M2 20h20"/>',
  'trash': '<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
  'undo': '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-1"/>',
  'clipboard-paste': '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M12 11v6M9 14l3 3 3-3"/>',
  'keyboard': '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M18 13h.01M8 16h8M10 13h4"/>',
  'logout': '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  'history': '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l4 2"/>',
  'target': '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
  'database': '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5M3 12c0 1.7 4 3 9 3s9-1.3 9-3"/>',
  'search': '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  'mail': '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
  'play': '<circle cx="12" cy="12" r="10"/><path d="m10 8 6 4-6 4z"/>',
  'printer': '<path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
};
export function iconSprite() {
  return '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>' + Object.entries(SYMBOLS).map(([k, v]) => `<symbol id="i-${k}" viewBox="0 0 24 24">${v}</symbol>`).join('') + '</defs></svg>';
}
export const I = (n, c = '') => `<svg class="i ${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;

export function logoMark(s = 34) {
  return `<svg width="${s}" height="${s}" viewBox="0 0 34 34" aria-hidden="true"><rect width="34" height="34" rx="9" fill="#0F766E"/><path d="M7 18h4l3-8 4.5 13 3.2-8.5H27" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
export const logo = sub => `<span class="logo">${logoMark()}<span>Lab Tool Suite${sub ? `<small>${esc(sub)}</small>` : ''}</span></span>`;

/* ---------- statuses ---------- */
export const ST = {
  pass: { w: 'Pass', i: 'check-circle', c: '#15803D' },
  warn: { w: 'Warning', i: 'triangle', c: '#F59E0B' },
  stop: { w: 'Stop', i: 'octagon', c: '#B91C1C' },
  res: { w: 'Resolved', i: 'wrench', c: '#475569' },
  due: { w: 'Due', i: 'clock', c: '#7B8AA0' },
  learning: { w: 'Not evaluated', i: 'trend', c: '#64748B' },
  crossover: { w: 'Crossover', i: 'vial', c: '#64748B' },
  notrun: { w: 'Not run', i: 'ban', c: '#7B8AA0' },
  notdue: { w: 'Not due today', i: 'calendar', c: '#7B8AA0' },
};
export const chip = (s, txt, cls = '') => `<span class="chip ${s} ${cls}">${I(ST[s] ? ST[s].i : 'info')}${esc(txt || (ST[s] ? ST[s].w : s))}</span>`;

export function ring(d, t, size = 48, sw = 5, label, color = '#0F766E', track = '#E2E8F0') {
  const r = (size - sw) / 2, c = 2 * Math.PI * r, f = t > 0 ? c * Math.min(1, d / t) : 0;
  return `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${d} of ${t}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${track}" stroke-width="${sw}"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-dasharray="${f} ${c}" transform="rotate(-90 ${size / 2} ${size / 2})"/>${label === ' ' ? '' : `<text x="50%" y="50%" dominant-baseline="central" text-anchor="middle" font-size="${size * .27}" font-weight="700" fill="#0F172A">${esc(label || d + '/' + t)}</text>`}</svg>`;
}
export const learnChip = (n, need) => `<span class="chip learn">${ring(n, need, 18, 3, ' ', '#64748B', '#E2E8F0')}No QC limits yet – not evaluated (${n} run${n === 1 ? '' : 's'})</span>`;

/** Sparkline of the last runs (z-scores) with the latest point shaped by status. */
export function spark(pts, W = 100, H = 32) {
  const valid = pts.filter(p => p.z != null && isFinite(p.z));
  const p = 3, n = valid.length;
  const y = v => H / 2 - Math.max(-3.6, Math.min(3.6, v)) / 3.6 * (H / 2 - p), x = i => n < 2 ? W / 2 : p + i * (W - 2 * p) / (n - 1);
  let s = `<svg class="spark" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true"><rect x="0" y="${y(2)}" width="${W}" height="${y(-2) - y(2)}" fill="#F8FAFC" rx="2"/><line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="#E2E8F0"/>`;
  if (!n) return s + `<text x="${W / 2}" y="${H / 2 + 4}" font-size="10" text-anchor="middle" fill="#7B8AA0">no data yet</text></svg>`;
  if (n > 1) s += `<polyline points="${valid.map((q, i) => x(i) + ',' + y(q.z)).join(' ')}" fill="none" stroke="#94A3B8" stroke-width="1.4" stroke-linejoin="round"/>`;
  const last = valid[n - 1], lx = x(n - 1), ly = y(last.z);
  s += markShape(last.s, lx, ly, .8);
  return s + '</svg>';
}
/** Point shape by status: ● pass, ▲ warning, ✕ stop, ◆ learning/unchecked. */
export function markShape(st, px, py, sc = 1) {
  // Stage 2 #9: a rejected (Stop) point is HOLLOW – it is left out of the statistics
  if (st === 'stop') { const r = 5.2 * sc, d = 2.4 * sc; return `<circle cx="${px}" cy="${py}" r="${r}" fill="#fff" stroke="#DC2626" stroke-width="${1.8 * sc}"/><path d="M${px - d} ${py - d}L${px + d} ${py + d}M${px + d} ${py - d}L${px - d} ${py + d}" stroke="#DC2626" stroke-width="${1.6 * sc}" stroke-linecap="round"/>`; }
  if (st === 'warn') { const d = 5.8 * sc; return `<path d="M${px} ${py - d}L${px + d * .92} ${py + d * .62}L${px - d * .92} ${py + d * .62}Z" fill="#F59E0B" stroke="#B45309" stroke-width="${1.2 * sc}" stroke-linejoin="round"/>`; }
  if (st === 'learning') { const d = 4.2 * sc; return `<path d="M${px} ${py - d}L${px + d} ${py}L${px} ${py + d}L${px - d} ${py}Z" fill="#fff" stroke="#64748B" stroke-width="${1.6 * sc}"/>`; }
  return `<circle cx="${px}" cy="${py}" r="${3.8 * sc}" fill="${st === 'res' ? '#475569' : '#1E293B'}" stroke="#fff" stroke-width="${1.2 * sc}"/>`;
}

/* ---------- gauge (per level, live) ---------- */
const gPos = z => Math.max(0, Math.min(100, (z + 4) / 8 * 100));
export function gaugeHTML(t) {
  if (!t) return '';
  const lab = [[-3, t.mean - 3 * t.sd], [-2, t.mean - 2 * t.sd], [0, t.mean], [2, t.mean + 2 * t.sd], [3, t.mean + 3 * t.sd]];
  return `<div class="gauge" aria-hidden="true"><div class="g-track"><span></span><span></span><span></span><span></span><span></span></div>${[-3, -2, 2, 3].map(k => `<i class="g-tk" style="left:${gPos(k)}%"></i>`).join('')}<div class="g-mk zn" style="left:50%"></div></div><div class="g-lab" aria-hidden="true">${lab.map(([k, v]) => `<span class="${k ? '' : 'm'}" style="left:${gPos(k)}%">${fmtNum(v, t.mean)}</span>`).join('')}</div>`;
}
export function setGauge(block, z) {
  const mk = block.querySelector('.g-mk'), zl = block.querySelector('.zl');
  const zn = zoneOf(z);
  if (mk) { mk.className = 'g-mk ' + zn.k; if (isFinite(z)) mk.style.left = gPos(z) + '%'; }
  block.classList.remove('z0', 'z1', 'z2'); if (isFinite(z) && zn.k !== 'z0') block.classList.add(zn.k);
  if (zl) { zl.className = 'zl ' + zn.k; zl.querySelector('span').textContent = isFinite(z) ? zn.text : (block.dataset.hasTarget ? 'Type the value' : 'not checked'); }
}
export const limitsLine = t => t ? `Target <b>${fmtNum(t.mean, t.mean)}</b> · warning line <b>${fmtNum(t.mean - 2 * t.sd, t.mean)}–${fmtNum(t.mean + 2 * t.sd, t.mean)}</b> · stop line <b>${fmtNum(t.mean - 3 * t.sd, t.mean)}–${fmtNum(t.mean + 3 * t.sd, t.mean)}</b>` : '';

/** One level input block for quick entry / repeat entry. */
export function levelBlock(lv, idx, target, unit, value, prefix) {
  const id = prefix + lv.id;
  return `<div class="lv" data-lv="${esc(lv.id)}" ${target ? 'data-has-target="1"' : ''}>
    <div class="lv-top"><label for="${id}">${esc(levelLabel(lv, idx))}</label><span class="lv-aim">${target ? limitsLine(target) : 'No target yet'}</span></div>
    <div class="lv-in"><input id="${id}" class="lvinp" inputmode="decimal" autocomplete="off" enterkeyhint="next" value="${esc(value == null ? '' : value)}" aria-describedby="${id}-z"><span class="unit">${esc(unit || '')}</span><span class="zl zn" id="${id}-z"><i></i><span>${target ? 'Type the value' : 'not checked'}</span></span></div>
    ${target ? gaugeHTML(target) : `<div class="nolim">${I('info', 'sm')}<span>No limits for this level yet, so this value is recorded but not checked.</span></div>`}
  </div>`;
}

/* ---------- overlays ---------- */
let overlayStack = [];
function trapKeys(root, onEsc) {
  const h = e => {
    if (e.key === 'Escape') { if (overlayStack[overlayStack.length - 1] === root) { e.stopPropagation(); onEsc(); } }
    if (e.key === 'Tab' && overlayStack[overlayStack.length - 1] === root) {
      const f = $$('button:not([disabled]),[href],input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])', root).filter(x => x.offsetParent !== null);
      if (!f.length) { e.preventDefault(); return; }   // e.g. a dialog busy with every control disabled
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  };
  document.addEventListener('keydown', h, true);
  return () => document.removeEventListener('keydown', h, true);
}

/** Side panel on desktop, bottom sheet on phone. Returns { el, body, close, setHead }. */
export function openSheet(o) {
  const prevFocus = document.activeElement;
  const scrim = document.createElement('div'); scrim.className = 'scrim';
  const el = document.createElement('div');
  el.className = 'sheet' + (o.wide ? ' wide' : '');
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', o.label || o.title || 'Panel');
  el.innerHTML = `<div class="sh-grab"></div><div class="sh-head"><div class="sh-h">${headHTML(o)}</div><button class="icon-btn" data-close aria-label="Close">${I('x')}</button></div><div class="sh-body"></div>`;
  document.body.append(scrim, el);
  document.body.style.overflow = 'hidden';
  overlayStack.push(el);
  let closed = false;
  const close = (why) => {
    if (closed) return; closed = true;
    untrap(); scrim.remove(); el.remove(); overlayStack = overlayStack.filter(x => x !== el);
    if (!overlayStack.length) document.body.style.overflow = '';
    if (prevFocus && prevFocus.focus && document.contains(prevFocus)) prevFocus.focus();
    if (o.onClose) o.onClose(why);
  };
  const untrap = trapKeys(el, () => close('esc'));
  scrim.onclick = () => close('scrim');
  el.querySelector('[data-close]').onclick = () => close('x');
  const body = el.querySelector('.sh-body');
  return { el, body, close, setHead: x => { el.querySelector('.sh-h').innerHTML = headHTML(x); } };
}
const headHTML = o => `${o.kicker ? `<div class="sh-k">${esc(o.kicker)}</div>` : ''}<h2>${esc(o.title || '')}</h2>${o.sub ? `<div class="sh-m">${o.sub}</div>` : ''}`;

/** Centered modal (bottom sheet on phone). actions: [{label, cls, value, id}] → resolves with value. */
export function openModal(o) {
  return new Promise(resolve => {
    const prevFocus = document.activeElement;
    const scrim = document.createElement('div'); scrim.className = 'scrim top';
    const el = document.createElement('div');
    el.className = 'modal' + (o.wide ? ' wide' : '');
    el.setAttribute('role', o.alert ? 'alertdialog' : 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'mdl-t');
    el.innerHTML = `<div class="modal-h"><h2 id="mdl-t">${esc(o.title || '')}</h2><button class="icon-btn" data-x aria-label="Close">${I('x')}</button></div><div class="modal-b">${o.body || ''}</div>
      <div class="modal-f">${(o.actions || [{ label: 'OK', cls: 'pri', value: true }]).map((a, i) => `<button class="btn ${a.cls || 'sec'}" data-a="${i}" ${a.id ? `id="${a.id}"` : ''}>${a.label}</button>`).join('')}</div>`;
    document.body.append(scrim, el);
    overlayStack.push(el);
    let done = false, busy = false;
    const close = () => { done = true; untrap(); scrim.remove(); el.remove(); overlayStack = overlayStack.filter(x => x !== el); if (prevFocus && prevFocus.focus && document.contains(prevFocus)) prevFocus.focus(); };
    const finish = v => {
      if (done || busy) return;   // a running action cannot be closed (Escape, scrim, X and Cancel do nothing)
      if (o.validate && v && v !== 'cancel') { const ok = o.validate(el, v); if (!ok) return; }
      if (o.run && v && v !== 'cancel') { runBusy(v); return; }
      close();
      resolve(o.collect && v && v !== 'cancel' ? o.collect(el, v) : v);
    };
    /* o.run(el, status, value): long action (delete, leave) done INSIDE the dialog. While it runs every button and
       field is disabled, the action button shows a spinner + o.busyLabel, and a live status line says o.busyText.
       On success the dialog closes (or stays, busy, with o.stayOpen, for a page that reloads next); on failure
       o.runError(e) is shown in the dialog (an empty string = no message) and everything is enabled again. */
    const runBusy = async v => {
      busy = true;
      const ctl = [...el.querySelectorAll('.modal-f .btn,[data-x],.modal-b input,.modal-b button,.modal-b select,.modal-b textarea')].filter(x => !x.disabled);
      ctl.forEach(x => { x.disabled = true; });
      const go = el.querySelector(`.modal-f [data-a="${(o.actions || []).findIndex(a => a.value === v)}"]`), goHTML = go ? go.innerHTML : '';
      if (go) go.innerHTML = `<span class="spin" aria-hidden="true"></span>${esc(o.busyLabel || 'Working…')}`;
      const old = el.querySelector('.mbusy,.merr'); if (old) old.remove();
      const st = document.createElement('div'); st.className = 'mbusy'; st.setAttribute('role', 'status'); st.setAttribute('aria-live', 'polite');
      st.innerHTML = `<span class="spin" aria-hidden="true"></span><span><b class="mb-t">${esc(o.busyText || 'Working… please keep this page open.')}</b><span class="mb-n"></span></span>`;
      el.querySelector('.modal-b').append(st); el.setAttribute('aria-busy', 'true'); el.setAttribute('tabindex', '-1'); el.focus();
      const status = {
        set(d, t) { st.querySelector('.mb-n').textContent = t ? ` ${d} of ${t} done.` : ''; },
        text(t) { st.querySelector('.mb-t').textContent = t; },
      };
      try {
        const r = await o.run(el, status, v);
        if (o.stayOpen) { done = true; resolve(r === undefined ? v : r); return; }
        busy = false; close(); resolve(r === undefined ? v : r);
      } catch (e) {
        busy = false; el.removeAttribute('aria-busy'); st.remove();
        ctl.forEach(x => { x.disabled = false; }); if (go) go.innerHTML = goHTML;
        const msg = o.runError ? o.runError(e) : String((e && e.message) || e);
        if (msg) {
          const er = document.createElement('div'); er.className = 'note stop merr'; er.setAttribute('role', 'alert');
          er.innerHTML = `${I('triangle')}<span>${esc(msg)}</span>`; el.querySelector('.modal-b').append(er);
        }
        if (go) go.focus();
      }
    };
    const untrap = trapKeys(el, () => finish(null));
    scrim.onclick = () => finish(null);
    el.querySelector('[data-x]').onclick = () => finish(null);
    el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => finish((o.actions || [{ value: true }])[+b.dataset.a].value));
    if (o.onOpen) o.onOpen(el, finish);
    const f = el.querySelector('[autofocus]') || el.querySelector('.modal-b input,.modal-b textarea,.modal-b select') || el.querySelector('.modal-f .btn:last-child');
    setTimeout(() => f && f.focus(), 30);
  });
}
export async function confirmBox(title, text, okLabel = 'OK', danger = false) {
  const v = await openModal({ title, body: `<p class="muted" style="font-size:15px">${text}</p>`, actions: [{ label: 'Cancel', cls: 'sec', value: 'cancel' }, { label: okLabel, cls: danger ? 'danger' : 'pri', value: 'ok' }] });
  return v === 'ok';
}
/** Ask for a reason (required). Quick-pick chips + free text. Resolves with the reason or null. */
export async function askReason(o) {
  const body = `${o.text ? `<p class="muted" style="margin-bottom:12px">${o.text}</p>` : ''}
    ${o.extra || ''}
    <div class="field"><span class="lbl">${esc(o.label || 'Reason')} <span class="muted" style="font-weight:500">(required)</span></span>
    ${o.reasons && o.reasons.length ? `<div class="tags" style="margin:2px 0 8px">${o.reasons.map(r => `<button type="button" class="tag" data-r="${esc(r)}">${esc(r)}</button>`).join('')}</div>` : ''}
    <textarea class="inp" id="reasonTxt" rows="2" placeholder="${esc(o.placeholder || 'Write the reason')}" aria-label="${esc(o.label || 'Reason')}"></textarea>
    <span class="help" id="reasonErr" hidden style="color:var(--stop)">Please give a reason.</span></div>`;
  return openModal({
    title: o.title, body, wide: o.wide,
    actions: [{ label: 'Cancel', cls: 'sec', value: 'cancel' }, { label: o.okLabel || 'Save', cls: o.danger ? 'danger' : 'pri', value: 'ok', id: 'reasonOk' }],
    onOpen: el => {
      const t = el.querySelector('#reasonTxt');
      const clear = () => { t.classList.remove('bad'); el.querySelector('#reasonErr').hidden = true; };
      t.addEventListener('input', clear);
      el.querySelectorAll('[data-r]').forEach(b => b.onclick = () => { el.querySelectorAll('[data-r]').forEach(x => x.classList.toggle('on', x === b)); t.value = b.dataset.r; clear(); t.focus(); });
      if (o.onOpen) o.onOpen(el);
    },
    validate: el => { const ok = !!el.querySelector('#reasonTxt').value.trim(); el.querySelector('#reasonErr').hidden = ok; if (!ok) el.querySelector('#reasonTxt').classList.add('bad'); return ok; },
    collect: (el) => (o.collect ? o.collect(el) : el.querySelector('#reasonTxt').value.trim()),
  }).then(v => (v === 'cancel' ? null : v));
}

export function openDrawer(title, html) {
  const prevFocus = document.activeElement;
  const scrim = document.createElement('div'); scrim.className = 'scrim'; scrim.style.zIndex = 85;
  const el = document.createElement('aside');
  el.className = 'drawer'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', title);
  el.innerHTML = `<div class="sh-head"><div><div class="sh-k">${I('help', 'xs')} Help</div><h2>${esc(title)}</h2></div><button class="icon-btn" data-close aria-label="Close help">${I('x')}</button></div><div class="sh-body">${html}</div>`;
  document.body.append(scrim, el);
  overlayStack.push(el);
  const close = () => { untrap(); scrim.remove(); el.remove(); overlayStack = overlayStack.filter(x => x !== el); if (prevFocus && prevFocus.focus) prevFocus.focus(); };
  const untrap = trapKeys(el, close);
  scrim.onclick = close; el.querySelector('[data-close]').onclick = close;
  setTimeout(() => el.querySelector('[data-close]').focus(), 20);
  return { el, close };
}

let toastWrap = null, toastTimer = null;
/** ONE toast at a time (Stage 2 #7): a new message replaces the old one; repeated "updated from another device" messages merge. */
export function toast(msg, kind = '', ms = 4000, key = '') {
  if (!toastWrap) { toastWrap = document.createElement('div'); toastWrap.className = 'toastwrap'; toastWrap.setAttribute('role', 'status'); toastWrap.setAttribute('aria-live', 'polite'); document.body.append(toastWrap); }
  const old = toastWrap.querySelector('.toast');
  const merge = key && old && old.dataset.key === key;
  const t = merge ? old : document.createElement('div');
  t.className = 'toast ' + kind; t.dataset.key = key;
  t.innerHTML = (kind === 'err' ? I('triangle') : I('check-circle')) + '<span>' + esc(msg) + '</span>';
  if (!merge) { toastWrap.replaceChildren(t); }
  toastWrap.classList.toggle('has-err', kind === 'err');   // desktop: error messages at the top centre, away from Help / Feedback
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), Math.max(ms, kind === 'err' ? 5000 : 0));
}
/** Remove error toasts only (on every screen change: an error belongs to the screen it happened on, Stage A #23). */
export function clearErrorToasts() { if (toastWrap && toastWrap.querySelector('.toast.err')) { clearTimeout(toastTimer); toastWrap.replaceChildren(); } }

/**
 * Show a problem AT the field (Stage A #23): red border, aria-invalid, a message right under the field (linked with
 * aria-describedby, announced), focus moved to the field. The message goes away as soon as the field is changed.
 * `el` is an input/select/textarea (or any focusable element); returns false so callers can `return fieldError(...)`.
 */
export function fieldError(el, msg, opts = {}) {
  if (!el) return false;
  const id = (el.id || ('f' + Math.random().toString(36).slice(2, 8))) + '-err';
  if (!el.id) el.id = id.slice(0, -4);
  let m = document.getElementById(id);
  if (!m) {
    m = document.createElement('span'); m.id = id; m.className = 'ferr'; m.setAttribute('role', 'alert');
    const anchor = opts.after || el.closest('.inpw, .selw') || el;
    anchor.insertAdjacentElement('afterend', m);
  }
  m.hidden = false;
  m.innerHTML = I('triangle', 'xs') + '<span>' + esc(msg) + '</span>';
  el.classList.add('bad'); el.setAttribute('aria-invalid', 'true');
  const ids = (el.getAttribute('aria-describedby') || '').split(' ').filter(Boolean);
  if (!ids.includes(id)) el.setAttribute('aria-describedby', [id].concat(ids).join(' '));
  if (opts.focus !== false) { try { el.focus({ preventScroll: false }); if (el.scrollIntoView) el.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ } }
  const clear = () => { clearFieldError(el); el.removeEventListener('input', clear); el.removeEventListener('change', clear); };
  el.addEventListener('input', clear); el.addEventListener('change', clear);
  return false;
}
export function clearFieldError(el) {
  if (!el) return;
  el.classList.remove('bad'); el.removeAttribute('aria-invalid');
  const id = el.id + '-err', m = document.getElementById(id);
  if (m) m.remove();
  const ids = (el.getAttribute('aria-describedby') || '').split(' ').filter(x => x && x !== id);
  if (ids.length) el.setAttribute('aria-describedby', ids.join(' ')); else el.removeAttribute('aria-describedby');
}
/** Remove any toast (on a lab switch, so a message never leaks into another lab). */
export function clearToasts() { clearTimeout(toastTimer); if (toastWrap) toastWrap.replaceChildren(); }
/** Screen-reader announcement (verdict announced once on save). */
export function announce(msg) {
  let r = document.getElementById('srLive');
  if (!r) { r = document.createElement('div'); r.id = 'srLive'; r.className = 'sr'; r.setAttribute('aria-live', 'assertive'); r.setAttribute('role', 'status'); document.body.append(r); }
  r.textContent = ''; setTimeout(() => { r.textContent = msg; }, 60);
}

/* ---------- empty states: simple line art ---------- */
const ART = {
  flask: `<svg class="art" viewBox="0 0 150 110" fill="none" stroke="#0F766E" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="75" cy="58" r="48" fill="#F0FDFA" stroke="none"/><path d="M62 20h26M66 20v24L46 82a6 6 0 0 0 5 9h48a6 6 0 0 0 5-9L84 44V20"/><path d="M53 70h44" /><circle cx="70" cy="80" r="3" fill="#F59E0B" stroke="none"/><circle cx="82" cy="76" r="2" fill="#0F766E" stroke="none"/><path d="M112 28l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" stroke="#F59E0B"/></svg>`,
  chart: `<svg class="art" viewBox="0 0 150 110" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="22" y="16" width="106" height="78" rx="10" fill="#fff" stroke="#E2E8F0" stroke-width="2"/><rect x="30" y="40" width="90" height="30" fill="#F1F5F9"/><path d="M30 55h90" stroke="#0F766E" stroke-width="1.6" stroke-dasharray="4 4"/><path d="M36 58l14-8 12 6 14-10 12 8 14-4 12 6" stroke="#7B8AA0" stroke-width="2.4"/><circle cx="120" cy="56" r="4" fill="#15803D"/></svg>`,
  happy: `<svg class="art" viewBox="0 0 150 110" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="75" cy="56" r="44" fill="#F1F5F9"/><path d="M58 50l-6 6m0-6 6 6" stroke="#475569" stroke-width="0"/><circle cx="75" cy="56" r="26" fill="#fff" stroke="#475569" stroke-width="2.4"/><path d="m64 56 8 8 14-16" stroke="#475569" stroke-width="3"/><path d="M116 22l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" stroke="#F59E0B" stroke-width="2.2"/></svg>`,
  clip: `<svg class="art" viewBox="0 0 150 110" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="75" cy="56" r="46" fill="#F1F5F9"/><rect x="50" y="24" width="50" height="66" rx="8" fill="#fff" stroke="#0F766E" stroke-width="2.4"/><rect x="64" y="18" width="22" height="12" rx="4" fill="#fff" stroke="#0F766E" stroke-width="2.4"/><path d="M60 48h30M60 60h30M60 72h18" stroke="#7B8AA0" stroke-width="2.4"/></svg>`,
  history: `<svg class="art" viewBox="0 0 150 110" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="75" cy="56" r="46" fill="#F1F5F9"/><circle cx="75" cy="56" r="26" fill="#fff" stroke="#475569" stroke-width="2.4"/><path d="M75 42v14l9 6" stroke="#0F766E" stroke-width="2.6"/></svg>`,
};
export function emptyState(art, title, text, btnHtml) {
  return `<div class="card empty">${ART[art] || ART.flask}${title ? `<h3>${esc(title)}</h3>` : ''}<p>${text}</p>${btnHtml || ''}</div>`;
}
export const whyLink = (topic, label = '') => `<button type="button" class="why" data-why="${esc(topic)}" ${label ? '' : 'aria-label="Help"'}>${I('help', 'sm')}${esc(label)}</button>`;

/**
 * A plain sentence for an error (FIX_BATCH #1): rules denials from the server never show the raw
 * "PERMISSION_DENIED: evaluation error at L75…" text.
 */
export function friendlyError(e) {
  const code = (e && e.code) || '';
  const msg = String((e && e.message) || e || '');
  if (code === 'permission-denied' || /PERMISSION_DENIED|permission[- ]denied|insufficient permissions|evaluation error/i.test(msg))
    return 'The server did not accept this change (your role or the lab\'s plan may not allow it). Nothing was changed by it.';
  if (code === 'unavailable' || /offline|network/i.test(code)) return 'No connection to the server. Try again when you are online.';
  return msg || 'Something went wrong';
}
