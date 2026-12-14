/* Levey-Jennings chart as inline SVG. Depends on nothing. window.LJChart.render(points, opts) -> svg string.
   points: [{label, value, z, status ('ok'|'warning'|'reject'), rules:['1-3s',...]}] in plot order.
   opts: {mean, sd, unit, title, width, height} */
(function (root) {
  'use strict';
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function fmt(x) { if (!isFinite(x)) return ''; const a = Math.abs(x); return a >= 100 ? x.toFixed(1) : a >= 10 ? x.toFixed(2) : x.toFixed(3); }
  function render(points, opts) {
    const o = Object.assign({ width: 900, height: 320, unit: '', title: '' }, opts || {});
    const { mean, sd } = o;
    const L = 92, R = 18, T = (o.title ? 34 : 14) + (o.note ? 10 : 0), B = 54;
    const W = o.width, H = o.height, pw = W - L - R, ph = H - T - B;
    const zmax = Math.max(3.4, ...points.map(p => isFinite(p.z) ? Math.min(Math.abs(p.z) + 0.4, 8) : 0));
    const y = zz => T + ph / 2 - (zz / zmax) * (ph / 2);
    const n = points.length;
    const x = i => L + (n <= 1 ? pw / 2 : (i * pw) / (n - 1));
    let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(o.title || 'Levey-Jennings chart')}" class="ljsvg">`;
    s += `<rect x="0" y="0" width="${W}" height="${H}" fill="#fff"/>`;
    if (o.title) s += `<text x="${L}" y="20" font-size="14" font-weight="600" fill="#1b2430">${esc(o.title)}</text>`;
    if (o.note) s += `<text x="${L}" y="${o.title ? 32 : 12}" font-size="11" fill="#7a5b00">${esc(o.note)}</text>`;
    // bands
    s += `<rect x="${L}" y="${y(3)}" width="${pw}" height="${y(2) - y(3)}" fill="#fde8e8"/><rect x="${L}" y="${y(-2)}" width="${pw}" height="${y(-3) - y(-2)}" fill="#fde8e8"/>`;
    s += `<rect x="${L}" y="${y(2)}" width="${pw}" height="${y(1) - y(2)}" fill="#fff6dc"/><rect x="${L}" y="${y(-1)}" width="${pw}" height="${y(-2) - y(-1)}" fill="#fff6dc"/>`;
    const lines = [[3, '#c0392b', '+3SD'], [2, '#e08e0b', '+2SD'], [1, '#9aa4b2', '+1SD'], [0, '#1f6feb', 'Mean'], [-1, '#9aa4b2', '-1SD'], [-2, '#e08e0b', '-2SD'], [-3, '#c0392b', '-3SD']];
    for (const [zz, c, lab] of lines) {
      const yy = y(zz);
      s += `<line x1="${L}" x2="${L + pw}" y1="${yy}" y2="${yy}" stroke="${c}" stroke-width="${zz === 0 ? 1.6 : 1}" ${Math.abs(zz) === 1 ? 'stroke-dasharray="4 4"' : ''}/>`;
      s += `<text x="${L - 6}" y="${yy + 4}" font-size="10.5" text-anchor="end" fill="#445">${lab} ${isFinite(mean) ? fmt(mean + zz * sd) : ''}</text>`;
    }
    // path
    const valid = points.map((p, i) => [p, i]).filter(([p]) => isFinite(p.z));
    if (valid.length > 1) s += `<polyline fill="none" stroke="#5b6b7f" stroke-width="1.3" points="${valid.map(([p, i]) => `${x(i)},${y(Math.max(-zmax, Math.min(zmax, p.z)))}`).join(' ')}"/>`;
    let prevLab = '';
    for (const [p, i] of valid) {
      const col = p.status === 'reject' ? '#c0392b' : p.status === 'warning' ? '#e08e0b' : '#1f6feb';
      const r = p.status === 'ok' ? 4 : 5.5;
      const tip = `${p.label}: ${fmt(p.value)} ${o.unit} (z ${p.z.toFixed(2)})${p.rules && p.rules.length ? ' - ' + p.rules.join(', ') : ''}`;
      s += `<circle cx="${x(i)}" cy="${y(Math.max(-zmax, Math.min(zmax, p.z)))}" r="${r}" fill="${col}" stroke="#fff" stroke-width="1"><title>${esc(tip)}</title></circle>`;
      const lab = (p.rules || []).join(' ');
      if (p.status === 'reject' && lab !== prevLab) s += `<text x="${x(i)}" y="${y(Math.max(-zmax, Math.min(zmax, p.z))) - 9}" font-size="10" text-anchor="middle" fill="#c0392b" font-weight="700">${esc(lab)}</text>`;
      prevLab = p.status === 'reject' ? lab : '';
    }
    // x labels (thin out)
    const step = Math.max(1, Math.ceil(n / 12));
    points.forEach((p, i) => { if (i % step === 0 || i === n - 1) s += `<text x="${x(i)}" y="${H - B + 16}" font-size="10" text-anchor="middle" fill="#556">${esc(p.label)}</text>`; });
    s += `<text x="${L + pw / 2}" y="${H - 8}" font-size="11" text-anchor="middle" fill="#556">Run / date</text>`;
    s += `<text transform="translate(12 ${T + ph / 2}) rotate(-90)" font-size="11" text-anchor="middle" fill="#556">${esc(o.unit || 'value')}</text>`;
    return s + '</svg>';
  }
  const api = { render, fmt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LJChart = api;
})(typeof window !== 'undefined' ? window : this);
