/* Free QC statistics calculator (labtoolsuite.com/qc-statistics-calculator/).
   Mean, SD (n-1), CV%, control limits, and cumulative statistics that combine earlier months with new values.
   Pure functions on window.QCStatsTool (also module.exports for tests); the page wiring runs only in a browser. */
(function (root) {
  'use strict';

  /** Numbers from pasted text: one per line or separated by spaces, commas or semicolons (decimal point = "."). */
  function parseValues(text) {
    const out = [], bad = [];
    String(text || '').split(/[\s,;]+/).forEach(tok => {
      if (!tok) return;
      const v = Number(tok);
      if (isFinite(v)) out.push(v); else bad.push(tok);
    });
    return { values: out, bad };
  }

  /** n, mean, sample SD (n-1), CV%, min, max. */
  function describe(values) {
    const v = values.filter(x => typeof x === 'number' && isFinite(x));
    const n = v.length;
    if (!n) return { n: 0, mean: NaN, sd: NaN, cv: NaN, min: NaN, max: NaN };
    const mean = v.reduce((a, b) => a + b, 0) / n;
    const sd = n > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (n - 1)) : NaN;
    return { n, mean, sd, cv: mean !== 0 ? sd / Math.abs(mean) * 100 : NaN, min: Math.min(...v), max: Math.max(...v) };
  }

  /** Combine two groups given as {n, mean, sd} (sample SDs) into cumulative {n, mean, sd, cv}. Exact, not an average of SDs. */
  function combine(a, b) {
    const N = a.n + b.n;
    if (!(N > 0)) return { n: 0, mean: NaN, sd: NaN, cv: NaN };
    const ss = g => (g.n > 1 ? (g.n - 1) * g.sd * g.sd : 0) + g.n * g.mean * g.mean;   // sum of squares of the raw values
    const mean = (a.n * a.mean + b.n * b.mean) / N;
    const variance = N > 1 ? Math.max(0, (ss(a) + ss(b) - N * mean * mean) / (N - 1)) : NaN;
    const sd = Math.sqrt(variance);
    return { n: N, mean, sd, cv: mean !== 0 ? sd / Math.abs(mean) * 100 : NaN };
  }

  function limits(mean, sd) {
    return [3, 2, 1].map(k => ({ k, low: mean - k * sd, high: mean + k * sd }));
  }

  /** Display precision: one more decimal than the most precise value entered (at least 1, at most 4). */
  function decimals(values) {
    let d = 0;
    values.forEach(v => { const s = String(v); const i = s.indexOf('.'); if (i >= 0) d = Math.max(d, s.length - i - 1); });
    return Math.min(4, Math.max(1, d + 1));
  }

  const api = { parseValues, describe, combine, limits, decimals };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.QCStatsTool = api;
  if (typeof document === 'undefined') return;

  /* ---------------- page wiring ---------------- */
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => (String(v).trim() === '' ? NaN : Number(String(v).trim()));

  function run() {
    const p = parseValues($('#vals').value);
    const unit = $('#unit').value.trim();
    const out = $('#out');
    if (p.values.length < 2) {
      out.innerHTML = '<div class="card"><p class="warnbox" style="margin-top:0">Enter at least 2 numbers (one per line, or separated by spaces or commas). Use a dot for decimals.</p></div>';
      return;
    }
    const dp = decimals(p.values);
    const f = x => (isFinite(x) ? x.toFixed(dp) : '–');
    const u = unit ? ' ' + esc(unit) : '';
    const cur = describe(p.values);
    const prev = { n: num($('#pn').value), mean: num($('#pmean').value), sd: num($('#psd').value) };
    const hasPrev = prev.n >= 1 && isFinite(prev.mean) && (prev.n === 1 || prev.sd >= 0);
    const cum = hasPrev ? combine(prev, cur) : null;
    const use = cum || cur;
    const lim = limits(use.mean, use.sd);

    let h = `<div class="card"><h2 style="font-size:20px;margin-bottom:12px">${cum ? 'This month' : 'Your results'}</h2><div class="grid g4">`
      + `<div class="kpi"><b>${cur.n}</b><span>values</span></div>`
      + `<div class="kpi"><b>${f(cur.mean)}</b><span>mean${u}</span></div>`
      + `<div class="kpi"><b>${f(cur.sd)}</b><span>SD${u}</span></div>`
      + `<div class="kpi"><b>${isFinite(cur.cv) ? cur.cv.toFixed(2) + '%' : '–'}</b><span>CV%</span></div></div>`
      + `<p class="small mut" style="margin-top:10px">Lowest ${f(cur.min)}, highest ${f(cur.max)}. SD uses n − 1 (sample SD), the usual choice for QC targets.</p>`;
    if (p.bad.length) h += `<p class="warnbox">Skipped ${p.bad.length} entr${p.bad.length === 1 ? 'y' : 'ies'} that ${p.bad.length === 1 ? 'is' : 'are'} not a number: ${esc(p.bad.slice(0, 5).join(', '))}${p.bad.length > 5 ? '…' : ''}. Use a dot for decimals.</p>`;
    h += '</div>';
    if (cum) {
      h += `<div class="card"><h2 style="font-size:20px;margin-bottom:12px">Cumulative (earlier + this month)</h2><div class="grid g4">`
        + `<div class="kpi"><b>${cum.n}</b><span>values in total</span></div>`
        + `<div class="kpi"><b>${f(cum.mean)}</b><span>cumulative mean${u}</span></div>`
        + `<div class="kpi"><b>${f(cum.sd)}</b><span>cumulative SD${u}</span></div>`
        + `<div class="kpi"><b>${isFinite(cum.cv) ? cum.cv.toFixed(2) + '%' : '–'}</b><span>cumulative CV%</span></div></div>`
        + `<p class="small mut" style="margin-top:10px">Combined exactly from the earlier n, mean and SD plus this month's values (not an average of the two SDs).</p></div>`;
    }
    h += `<div class="card"><h2 style="font-size:20px;margin-bottom:6px">Control limits ${cum ? '(from the cumulative figures)' : ''}</h2>`
      + `<p class="small mut" style="margin-bottom:12px">Mean ${f(use.mean)}${u}, SD ${f(use.sd)}${u}.</p>`
      + '<div class="tscroll"><table class="t"><thead><tr><th>Limit</th><th class="num">Low</th><th class="num">High</th><th>Usual meaning</th></tr></thead><tbody>'
      + lim.map(l => `<tr><td><b>±${l.k} SD</b></td><td class="num">${f(l.low)}</td><td class="num">${f(l.high)}</td><td>${l.k === 3 ? 'Outside = Stop (1-3s)' : l.k === 2 ? 'Outside = Warning (1-2s); two in a row = Stop (2-2s)' : 'Four in a row beyond the same ±1 SD = Stop (4-1s)'}</td></tr>`).join('')
      + '</tbody></table></div>';
    if (use.n < 20) h += `<p class="warnbox">Only ${use.n} value${use.n === 1 ? '' : 's'}. Labs usually set their own mean and SD from at least 20 results (NABL 112A asks for a minimum of 20 data points). Until then, use these figures with care.</p>`;
    h += `<div class="acts noprint"><button class="btn sec" type="button" id="copyRes">Copy results</button><a class="btn sec" href="../levey-jennings-chart/">Draw a Levey-Jennings chart</a></div></div>`;
    out.innerHTML = h;
    const text = [`n ${cur.n}, mean ${f(cur.mean)}, SD ${f(cur.sd)}, CV ${isFinite(cur.cv) ? cur.cv.toFixed(2) : '–'}%${unit ? ' (' + unit + ')' : ''}`]
      .concat(cum ? [`Cumulative: n ${cum.n}, mean ${f(cum.mean)}, SD ${f(cum.sd)}, CV ${cum.cv.toFixed(2)}%`] : [])
      .concat(lim.map(l => `±${l.k} SD: ${f(l.low)} – ${f(l.high)}`)).join('\n');
    $('#copyRes').onclick = () => {
      const done = () => { $('#copyRes').textContent = 'Copied'; };
      if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, () => {}); else done();
    };
  }
  $('#go').onclick = run;
  $('#printBtn').onclick = () => window.print();
  // the example is a placeholder; it fills the box only when asked, so it never mixes with your numbers (FIX_BATCH #12)
  const EXAMPLE = '101.2, 99.8, 100.4, 98.7, 102.1, 100.9, 99.2, 101.6, 100.1, 98.9, 99.5, 101.0, 100.6, 99.9, 102.4, 100.2, 98.4, 101.3, 99.7, 100.8';
  const ex = $('#exBtn');
  if (ex) ex.onclick = () => { $('#vals').value = EXAMPLE; if (!$('#unit').value) $('#unit').value = 'mg/dL'; run(); };
  if ($('#vals').value.trim()) run();
})(typeof window !== 'undefined' ? window : globalThis);
