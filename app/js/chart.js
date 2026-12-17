/* Lab QC – responsive Levey-Jennings chart (inline SVG).
   Points are placed by their z-score against the target that applied when they were run, so target and lot
   changes are drawn correctly. Shapes: ● pass, ▲ warning, ✕ stop, ◆ not checked (learning). */
import { esc, fmtNum } from './util.js';
import { markShape } from './ui.js';

/**
 * o: { W, H, pts:[{z, s}], mean, sd (left value scale), mean2, sd2 (right value scale after a lot / target change), compact, pad, zr,
 *      circle: index, marks:[{at, label, kind:'lot'|'target'}], xl:[[index, text]], hit, latest, latestLabel, aria }
 */
export function ljSvg(o) {
  const W = Math.max(120, Math.round(o.W)), H = o.H, c = o.compact;
  const P = Object.assign(c ? { l: 4, r: 4, t: 6, b: 6 } : { l: 54, r: 46, t: 18, b: 30 }, o.pad || {});
  const zs = o.pts.map(p => p.z).filter(z => z != null && isFinite(z));
  const zr = o.zr || Math.min(7, Math.max(4, ...zs.map(z => Math.abs(z) + .6)));
  const pw = W - P.l - P.r, ph = H - P.t - P.b, n = o.pts.length, inset = o.inset != null ? o.inset : (c ? 4 : 12);
  const y = z => P.t + ph / 2 - (Math.max(-zr + .15, Math.min(zr - .15, z)) / zr) * (ph / 2);
  const x = i => n < 2 ? P.l + pw / 2 : P.l + inset + i * (pw - 2 * inset) / (n - 1);
  let s = `<svg class="lj" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(o.aria || 'Levey-Jennings chart')}">`;
  const band = (a, b, f) => `<rect x="${P.l}" y="${y(a)}" width="${pw}" height="${Math.max(0, y(b) - y(a))}" fill="${f}"/>`;
  // Stage 2 #9: pale fills only beyond ±2 SD (amber) and ±3 SD (red); the ±2 SD zone stays white
  s += band(zr, 3, '#FEF2F2') + band(3, 2, '#FFFBEB') + band(-2, -3, '#FFFBEB') + band(-3, -zr, '#FEF2F2');
  const hasVal = o.mean != null && isFinite(o.mean) && o.sd > 0;
  const hasVal2 = hasVal && o.mean2 != null && isFinite(o.mean2) && o.sd2 > 0;
  [3, 2, 1, 0, -1, -2, -3].forEach(k => {
    const a = Math.abs(k);
    const st = k === 0 ? 'stroke="#334155" stroke-width="1.4"' : a === 1 ? 'stroke="#CBD5E1" stroke-dasharray="2 3"' : a === 2 ? 'stroke="#F59E0B" stroke-dasharray="5 3"' : 'stroke="#DC2626" stroke-dasharray="5 3"';
    s += `<line x1="${P.l}" x2="${W - P.r}" y1="${y(k)}" y2="${y(k)}" ${st}/>`;
    if (!c) {
      const v = hasVal ? fmtNum(o.mean + k * o.sd, o.mean) : '';
      if (v) s += `<text x="${P.l - 8}" y="${y(k)}" text-anchor="end" dominant-baseline="central" font-size="11" fill="${k === 0 ? '#0F172A' : '#475569'}" font-weight="${k === 0 ? 600 : 500}">${v}</text>`;
      // after a lot or target change the right axis shows the later target's values (the scale is never lost)
      const v2 = hasVal2 ? fmtNum(o.mean2 + k * o.sd2, o.mean2) : '';
      s += `<text x="${W - P.r + 6}" y="${y(k)}" dominant-baseline="central" font-size="10.5" fill="${v2 ? (k === 0 ? '#0F172A' : '#475569') : '#475569'}" font-weight="${v2 && k === 0 ? 600 : 400}">${v2 || (k === 0 ? 'Target' : (k > 0 ? '+' : '−') + a + ' SD')}</text>`;
    }
  });
  if (!hasVal && !c) s += `<text x="${P.l - 8}" y="${P.t + 4}" text-anchor="end" font-size="10.5" fill="#475569">SD</text>`;
  for (const m of (o.marks || [])) {
    if (m.at <= 0 || m.at >= n) continue;
    const lx = (x(m.at - 1) + x(m.at)) / 2, col = '#475569';
    s += `<line x1="${lx}" x2="${lx}" y1="${P.t}" y2="${H - P.b}" stroke="${col}" stroke-width="1.5" stroke-dasharray="5 4"/>`;
    if (!c && m.label) { const tw = m.label.length * 6.1 + 12, tx = Math.min(lx + 4, W - P.r - tw); s += `<rect x="${tx}" y="${P.t + 2}" width="${tw}" height="18" rx="4" fill="#fff" stroke="#CBD5E1"/><text x="${tx + 6}" y="${P.t + 11}" dominant-baseline="central" font-size="11" font-weight="600" fill="#334155">${esc(m.label)}</text>`; }
  }
  const segs = [];
  let cur = [];
  o.pts.forEach((p, i) => { if (p.z != null && isFinite(p.z) && p.s !== 'stop') cur.push(x(i) + ',' + y(p.z)); else if (cur.length) { segs.push(cur); cur = []; } });   // a gap at rejected points
  if (cur.length) segs.push(cur);
  for (const sg of segs) if (sg.length > 1) s += `<polyline points="${sg.join(' ')}" fill="none" stroke="#94A3B8" stroke-width="${c ? 1.1 : 1.4}" stroke-linejoin="round"/>`;
  const sc = c ? .62 : 1;
  o.pts.forEach((p, i) => {
    if (p.z == null || !isFinite(p.z)) return;
    const px = x(i), py = y(p.z);
    if (o.latest && i === n - 1) s += `<circle cx="${px}" cy="${py}" r="${11 * sc}" fill="#0F766E" opacity=".14"/>`;
    s += markShape(p.s, px, py, sc);
    if (p.flag) s += `<circle cx="${px}" cy="${py}" r="${8 * sc}" fill="none" stroke="#B45309" stroke-width="1.2" stroke-dasharray="2 2"/>`;
    if (o.circle === i) s += `<circle cx="${px}" cy="${py}" r="14" fill="none" stroke="#B91C1C" stroke-width="2.2"/><circle cx="${px}" cy="${py}" r="19" fill="none" stroke="#B91C1C" stroke-width="1" opacity=".35"/>`;
    if (o.hit) s += `<circle class="hit" data-i="${i}" cx="${px}" cy="${py}" r="12" fill="transparent" tabindex="0" role="button" aria-label="${esc(p.aria || 'Point ' + (i + 1))}"/>`;
  });
  if (o.latest && !c && n) {
    const p = o.pts[n - 1];
    if (p.z != null && isFinite(p.z)) {
      const px = x(n - 1), py = y(p.z), t = o.latestLabel || '', w = t.length * 6.6 + 14, bx = Math.max(P.l, px - w + 12), by = py - 36 < P.t ? py + 14 : py - 36;
      if (t) s += `<rect x="${bx}" y="${by}" width="${w}" height="22" rx="6" fill="#0F766E"/><text x="${bx + w / 2}" y="${by + 11}" text-anchor="middle" dominant-baseline="central" font-size="11.5" font-weight="700" fill="#fff">${esc(t)}</text>`;
    }
  }
  if (o.xl && !c) for (const [i, t] of o.xl) s += `<text x="${x(i)}" y="${H - P.b + 18}" text-anchor="middle" font-size="11" fill="#475569">${esc(t)}</text>`;
  return s + '</svg>';
}

/** How many points fit without crowding (latest stays visible; no sideways scroll). */
export const fitCount = (W, minGap = 13) => Math.max(8, Math.floor((W - 110) / minGap));

/**
 * Mount a responsive chart. build(W) must return { svg, tip(i) -> html|null }.
 * Re-renders on resize; tap/hover/keyboard on points shows a tooltip.
 */
export function mountChart(host, build) {
  let lastW = 0, ro = null, model = null;
  const draw = () => {
    const W = host.clientWidth;
    if (!W || Math.abs(W - lastW) < 2) return;
    lastW = W;
    model = build(W);
    host.innerHTML = model.svg + '<div class="tip" hidden role="tooltip"></div>';
    bind();
  };
  const bind = () => {
    const tip = host.querySelector('.tip');
    const show = h => {
      const html = model.tip ? model.tip(+h.dataset.i) : null;
      if (!html) return;
      tip.hidden = false;
      tip.innerHTML = `<button class="x" aria-label="Close" data-tipx>×</button>${html}`;
      const W = host.clientWidth, cx = +h.getAttribute('cx'), cy = +h.getAttribute('cy');
      const tw = Math.min(260, tip.offsetWidth || 200);
      tip.style.left = Math.max(tw / 2 + 4, Math.min(W - tw / 2 - 4, cx)) + 'px';
      if (cy < 120) { tip.style.top = (cy + 16) + 'px'; tip.style.transform = 'translate(-50%,0)'; }
      else { tip.style.top = cy + 'px'; tip.style.transform = ''; }
      const x = tip.querySelector('[data-tipx]'); if (x) x.onclick = e => { e.stopPropagation(); tip.hidden = true; };
    };
    host.querySelectorAll('.hit').forEach(h => {
      h.addEventListener('mouseenter', () => show(h));
      h.addEventListener('click', e => { e.stopPropagation(); show(h); });
      h.addEventListener('focus', () => show(h));
      h.addEventListener('keydown', e => { if (e.key === 'Escape') tip.hidden = true; });
    });
    host.addEventListener('mouseleave', () => { tip.hidden = true; });
  };
  if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(() => draw()); ro.observe(host); }
  requestAnimationFrame(draw);
  draw();
  return { redraw: () => { lastW = 0; draw(); }, destroy: () => ro && ro.disconnect() };
}
