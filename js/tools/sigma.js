/* Free sigma metric calculator (labtoolsuite.com/sigma-metric-calculator/).
   sigma = (TEa% - |bias%|) / CV%, a plain-language band, the published Westgard Sigma Rules suggestion for that band
   and a normalized method decision chart.
   Pure functions on window.SigmaTool (also module.exports for tests); the page wiring runs only in a browser. */
(function (root) {
  'use strict';

  const clean = x => Math.round(x * 1e9) / 1e9;       // floating-point noise must not move a value across a band edge

  /** One typed number. Returns {blank}, {value} or {error}. Accepts 3.5, 3,5, 3.5 %, 1,234.5; refuses the unclear 1,200. */
  function parseNumber(text) {
    const s = String(text == null ? '' : text).trim().replace(/%$/, '').replace(/−/g, '-').trim();
    if (!s) return { blank: true };
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(s)) return { value: Number(s) };
    if (/^[+-]?[1-9]\d{0,2}(,\d{3})+\.\d+$/.test(s)) return { value: Number(s.replace(/,/g, '')) };
    if (/^[+-]?[1-9]\d{0,2}(,\d{3})+$/.test(s)) {
      const whole = s.replace(/,/g, ''), dec = s.replace(',', '.');
      return { error: `"${s}" is unclear. Type ${whole}${dec.includes(',') ? ' without commas' : ` or ${dec}`}.` };
    }
    if (/^[+-]?\d*,\d+$/.test(s)) return { value: Number(s.replace(',', '.')) };
    return { error: `"${s}" is not a number. Use digits and a dot for decimals, e.g. 3.5.` };
  }

  const biasPct = (labMean, target) => (labMean - target) / target * 100;
  const cvPct = (sd, mean) => sd / mean * 100;
  const sigma = (tea, bias, cv) => clean((tea - Math.abs(bias)) / cv);

  /** Bands as named for the zones of the method decision chart in Westgard, Bayat, Westgard, Biochem Med 2018 (PMC6039161). */
  const BANDS = [
    { min: 6, id: 'b6', name: 'World class', range: '6 or more', tone: 'ok', text: 'The method leaves a lot of room inside the allowable error. One simple rule is usually enough.' },
    { min: 5, id: 'b5', name: 'Excellent', range: '5 to below 6', tone: 'ok', text: 'Plenty of room inside the allowable error. A short set of rules is usually enough.' },
    { min: 4, id: 'b4', name: 'Good', range: '4 to below 5', tone: 'ok', text: 'The method fits the allowable error, but it needs more rules to catch problems in time.' },
    { min: 3, id: 'b3', name: 'Marginal', range: '3 to below 4', tone: 'warning', text: 'Little room for error. It needs a full set of rules and more control measurements, and is worth improving.' },
    { min: 2, id: 'b2', name: 'Poor', range: '2 to below 3', tone: 'reject', text: 'QC alone may not catch every error that matters. Look for ways to lower the CV or the bias.' },
    { min: -Infinity, id: 'b1', name: 'Unacceptable', range: 'below 2', tone: 'reject', text: 'The method does not fit this allowable error. More QC will not solve that. Improve or replace the method, and check that the TEa is the right one.' }
  ];
  const band = s => BANDS.find(b => s >= b.min);

  /** Westgard Sigma Rules, as published on westgard.com, for labs that run 2 or 3 control levels. */
  const RULES = {
    2: [
      { min: 6, rules: ['1-3s'], n: 'One measurement on each of the 2 levels, in 1 run (N=2, R=1)' },
      { min: 5, rules: ['1-3s', '2-2s', 'R-4s'], n: 'One measurement on each of the 2 levels, in 1 run (N=2, R=1)' },
      { min: 4, rules: ['1-3s', '2-2s', 'R-4s', '4-1s'], n: 'Preferably 4 in 1 run (N=4, R=1), or 2 in each of 2 runs (N=2, R=2)' },
      { min: -Infinity, rules: ['1-3s', '2-2s', 'R-4s', '4-1s', '8x'], n: '4 in each of 2 runs (N=4, R=2), or 2 in each of 4 runs (N=2, R=4)' }
    ],
    3: [
      { min: 6, rules: ['1-3s'], n: 'One measurement on each of the 3 levels, in 1 run (N=3, R=1)' },
      { min: 5, rules: ['1-3s', '2of3-2s', 'R-4s'], n: 'One measurement on each of the 3 levels, in 1 run (N=3, R=1)' },
      { min: 4, rules: ['1-3s', '2of3-2s', 'R-4s', '3-1s'], n: 'One measurement on each of the 3 levels, in 1 run (N=3, R=1)' },
      { min: -Infinity, rules: ['1-3s', '2of3-2s', 'R-4s', '3-1s', '6x'], n: 'Each level twice in 1 run (N=6, R=1), or once in each of 2 runs (N=3, R=2). With 9x instead of 6x: once in each of 3 runs (N=3, R=3)' }
    ]
  };
  const suggest = (s, levels) => RULES[levels].find(r => s >= r.min);

  /** 2 decimals, or more when rounding would show a value that belongs to another band (5.996 is not shown as 6.00). */
  function fmtSigma(s) {
    for (let d = 2; d < 9; d++) {
      const t = s.toFixed(d);
      if (band(Number(t)) === band(s) && (Number(t) < 0) === (s < 0)) return t;
    }
    return String(s);
  }

  /**
   * One control level from typed text. f = {bias, target, mean, cv, sd, tea}; mode = {bias:'pct'|'means', cv:'pct'|'sd'}.
   * teaDefault = Level 1's TEa text, used when this level's own TEa is blank.
   * Returns {blank:true}, {errors:[{field,msg}]} or {tea,bias,cv,sigma,band,overTea}.
   */
  const ASK = {
    bias: 'Enter the bias %. Type 0 only if you have checked that there is no bias.', cv: 'Enter the CV %.', mean: 'Enter your lab mean.',
    target: 'Enter the target mean.', sd: 'Enter your SD.', tea: 'Enter the total allowable error (TEa %).'
  };
  function level(f, mode, teaDefault) {
    const need = mode.bias === 'means' ? ['target', 'mean'] : ['bias'];
    if (mode.cv === 'sd') { if (!need.includes('mean')) need.push('mean'); need.push('sd'); } else need.push('cv');
    const p = {}, errors = [];
    const err = (field, msg) => errors.push({ field, msg });
    need.concat('tea').forEach(k => { p[k] = parseNumber(f[k]); });
    if (need.every(k => p[k].blank) && p.tea.blank) return { blank: true };
    if (p.tea.blank) { const d = parseNumber(teaDefault); if (d.value > 0) p.tea = d; }
    need.concat('tea').forEach(k => { if (p[k].blank) err(k, ASK[k]); else if (p[k].error) err(k, p[k].error); });
    const v = {};
    Object.keys(p).forEach(k => { v[k] = p[k].value; });        // undefined when blank or wrong: every comparison below is then false
    if (v.tea <= 0) err('tea', 'TEa must be more than 0.');
    if (v.cv === 0) err('cv', 'CV cannot be 0: sigma divides by it. Real control results always vary, so check the number.');
    if (v.cv < 0) err('cv', 'CV cannot be negative.');
    if (v.sd === 0) err('sd', 'SD cannot be 0: sigma divides by it. Real control results always vary, so check the number.');
    if (v.sd < 0) err('sd', 'SD cannot be negative.');
    if (v.mean <= 0) err('mean', 'The lab mean must be more than 0 to work in percent.');
    if (v.target <= 0) err('target', 'The target mean must be more than 0 to work in percent.');
    if (errors.length) return { errors };
    const bias = mode.bias === 'means' ? biasPct(v.mean, v.target) : v.bias;
    const cv = mode.cv === 'sd' ? cvPct(v.sd, v.mean) : v.cv;
    const s = sigma(v.tea, bias, cv);
    return { tea: v.tea, bias, cv, sigma: s, band: band(s), overTea: Math.abs(bias) >= v.tea };
  }

  /** Normalized method decision chart: x = CV as % of TEa (0-50), y = |bias| as % of TEa (0-100). */
  const point = r => ({ x: r.cv / r.tea * 100, y: Math.abs(r.bias) / r.tea * 100 });
  const offChart = r => { const p = point(r); return p.x > 50 || p.y > 100; };

  const ZONES = ['#FDECEC', '#FBDCD4', '#FFF0CC', '#EAF2FB', '#D3E4F6', '#B4D1EE'];   // below 2, 2, 3, 4, 5, 6 sigma (same as .sg-z in site.css)
  const LINES = [2, 3, 4, 5, 6];
  function chart(results, width) {
    const W = Math.max(260, Math.min(680, Math.round(width))), H = Math.round(Math.min(420, W * 0.85));
    const L = 48, R = 16, T = 14, B = 66, pw = W - L - R, ph = H - T - B;
    const X = v => +(L + v / 50 * pw).toFixed(1), Y = v => +(T + ph - v / 100 * ph).toFixed(1);
    const INK = '#1B2430', MUT = '#4B5A6B', PT = '#0B3B66';
    let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Method decision chart. ${results.map(r => `Level ${r.level}: sigma ${fmtSigma(r.sigma)}, ${r.band.name}`).join('. ')}." font-family="Inter,system-ui,sans-serif">`
      + `<rect x="${L}" y="${T}" width="${pw}" height="${ph}" fill="${ZONES[0]}"/>`
      + LINES.map((k, i) => `<path d="M${X(0)} ${Y(0)}V${Y(100)}L${X(100 / k)} ${Y(0)}Z" fill="${ZONES[i + 1]}"/>`).join('')
      + LINES.map(k => `<line x1="${X(0)}" y1="${Y(100)}" x2="${X(100 / k)}" y2="${Y(0)}" stroke="#7A8899"/>`).join('');
    for (let v = 0; v <= 100; v += 20) s += `<text x="${L - 7}" y="${Y(v) + 4}" text-anchor="end" font-size="11.5" fill="${MUT}">${v}</text>`;
    for (let v = 0; v <= 50; v += 10) s += `<text x="${X(v)}" y="${H - B + 37}" text-anchor="middle" font-size="11.5" fill="${MUT}">${v}</text>`;
    s += `<text x="${L + pw / 2}" y="${H - 8}" text-anchor="middle" font-size="12.5" font-weight="600" fill="${INK}">CV as % of TEa</text>`
      + `<text transform="translate(13 ${T + ph / 2}) rotate(-90)" text-anchor="middle" font-size="12.5" font-weight="600" fill="${INK}">Bias as % of TEa</text>`;
    LINES.forEach(k => {                                         // line labels sit under the plot, where no mark can cover them
      const x = X(100 / k);
      s += `<line x1="${x}" x2="${x}" y1="${Y(0)}" y2="${Y(0) + 6}" stroke="#7A8899"/><text x="${x}" y="${Y(0) + 19}" text-anchor="middle" font-size="12" font-weight="700" fill="${INK}">${k}σ</text>`;
    });
    s += `<rect x="${L}" y="${T}" width="${pw}" height="${ph}" fill="none" stroke="#8795A8"/>`;
    const placed = [];
    results.forEach(r => {
      const p = point(r), off = offChart(r), x = X(Math.min(50, p.x)), y = Y(Math.min(100, p.y));
      const a = `fill="${off ? '#fff' : PT}" stroke="${off ? PT : '#fff'}" stroke-width="2"`;
      s += r.level === 1 ? `<circle cx="${x}" cy="${y}" r="7.5" ${a}/>` : r.level === 2 ? `<rect x="${x - 7}" y="${y - 7}" width="14" height="14" ${a}/>` : `<path d="M${x} ${y - 9}l9 16h-18z" ${a}/>`;
      const left = x > L + pw - 40, tx = left ? x - 13 : x + 13;
      let ty = Math.max(T + 14, Math.min(T + ph - 6, y + 4));
      while (placed.some(q => Math.abs(q[0] - tx) < 26 && Math.abs(q[1] - ty) < 15)) ty += ty < T + 50 ? 60 : -15;
      placed.push([tx, ty]);
      s += `<text x="${tx}" y="${ty}" text-anchor="${left ? 'end' : 'start'}" font-size="13" font-weight="800" fill="${PT}" stroke="#fff" stroke-width="3.5" paint-order="stroke">L${r.level}</text>`;
    });
    return s + '</svg>';
  }

  /** Practice numbers; the TEa is the CLIA glucose limit (42 CFR 493.931: 8% or 6 mg/dL, whichever is greater). */
  const EXAMPLE = { name: 'Glucose (practice numbers)', levels: '2', mode: { bias: 'pct', cv: 'pct' }, data: [{ bias: '2.0', cv: '1.6', tea: '8' }, { bias: '-1.0', cv: '1.25', tea: '8' }] };

  const api = { parseNumber, biasPct, cvPct, sigma, BANDS, band, RULES, suggest, fmtSigma, level, point, offChart, chart, EXAMPLE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SigmaTool = api;
  if (typeof document === 'undefined') return;

  /* ---------------- page wiring ---------------- */
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const FIELDS = ['target', 'mean', 'bias', 'sd', 'cv', 'tea'];
  const input = (k, n) => $(`#${k}${n}`);
  const minus = t => t.replace('-', '−');
  const pct = x => minus(x.toFixed(2).replace(/^-0\.00$/, '0.00')) + '%';
  const sig = r => minus(fmtSigma(r.sigma));
  const mode = () => ({ bias: $('#biasFrom').value, cv: $('#cvFrom').value });
  let last = [];

  function layout() {
    const m = mode(), n = Number($('#levels').value);
    const show = { target: m.bias === 'means', mean: m.bias === 'means' || m.cv === 'sd', bias: m.bias === 'pct', sd: m.cv === 'sd', cv: m.cv === 'pct', tea: true };
    for (let i = 1; i <= 3; i++) {
      $(`#lv${i}`).hidden = i > n;
      FIELDS.forEach(k => { input(k, i).closest('.sg-f').hidden = !show[k]; });
    }
  }
  function reset() {
    last = [];
    $('#out').innerHTML = '';
    document.querySelectorAll('.sg-err').forEach(e => { e.textContent = ''; });
    document.querySelectorAll('.sg-lv input').forEach(e => e.removeAttribute('aria-invalid'));
  }
  const drawChart = () => { const b = $('#sgChart'); if (b && last.length) b.innerHTML = chart(last, b.clientWidth || 640); };

  function results(good, blank, n) {
    const name = $('#test').value.trim(), d = new Date();
    const date = `${d.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]} ${d.getFullYear()}`;
    let h = `<div class="card"><h2 class="sg-h">${name ? esc(name) + ': ' : 'Your '}sigma by control level</h2><p class="small mut">Calculated ${date}. Sigma = (TEa − size of the bias) ÷ CV.</p><div class="sg-res">`
      + good.map(r => `<div class="sg-r"><div class="sg-rt"><b>Level ${r.level}</b><span class="badge b-${r.band.tone}">${r.band.name}</span></div>`
        + `<div class="sg-v">${sig(r)}<small> sigma</small></div><p class="sg-calc">(${pct(r.tea)} − ${pct(Math.abs(r.bias))}) ÷ ${pct(r.cv)}</p>`
        + `<p class="small">${r.overTea ? `The bias (${pct(r.bias)}) already uses up the whole allowable error (${pct(r.tea)}). Deal with the bias first, or check the numbers you typed.` : r.band.text}</p></div>`).join('')
      + '</div>' + (blank.length ? `<p class="small mut sg-note">Level ${blank.join(' and Level ')}: left blank, so not calculated.</p>` : '') + '</div>';

    h += `<div class="card"><h2 class="sg-h">Suggested QC rules</h2><p class="small mut">From the published Westgard Sigma Rules for ${n} control levels. A starting point only. Your SOP decides.</p>`
      + '<div class="tscroll"><table class="t sg-t"><thead><tr><th>Level</th><th class="num">Bias</th><th class="num">CV</th><th class="num">TEa</th><th class="num">Sigma</th><th>Rules</th><th>Control measurements</th></tr></thead><tbody>'
      + good.map(r => {
        const g = suggest(r.sigma, n);
        return `<tr><td data-l="Level"><b>Level ${r.level}</b></td><td class="num" data-l="Bias">${pct(r.bias)}</td><td class="num" data-l="CV">${pct(r.cv)}</td><td class="num" data-l="TEa">${pct(r.tea)}</td><td class="num" data-l="Sigma"><b>${sig(r)}</b></td>`
          + `<td data-l="Rules"><div>${g.rules.map(x => `<span class="sg-rule">${x}</span>`).join(' ')}</div></td><td data-l="Controls"><div>${g.n}</div></td></tr>`;
      }).join('') + '</tbody></table></div>';
    if (good.length > 1) {
      const low = good.reduce((a, b) => (b.sigma < a.sigma ? b : a)), g = suggest(low.sigma, n);
      h += good.every(r => suggest(r.sigma, n) === g) ? '<p class="small sg-note">All levels here point to the same set of rules.</p>'
        : `<p class="small sg-note"><b>The levels differ.</b> If you want one set of rules for the whole test, the cautious choice is the one for the lowest sigma, Level ${low.level}: <span class="sg-nb">${g.rules.join('</span>, <span class="sg-nb">')}</span>.</p>`;
    }
    if (good.some(r => r.sigma < 3)) h += '<p class="warnbox">Below 3 sigma, even a full set of rules may not be enough to watch the method well. Work on the CV and the bias first.</p>';
    h += '<p class="small mut sg-note">N = control measurements in a run. R = number of runs the rules look across.</p></div>';

    const off = good.filter(offChart).map(r => r.level);
    return h + '<div class="card sg-chartcard"><h2 class="sg-h">Method decision chart</h2><p class="small mut">Each mark is one control level. Closer to the bottom left corner is better. The lines show 2 to 6 sigma.</p><div id="sgChart" class="sg-chart"></div>'
      + `<ul class="sg-leg">${BANDS.map(b => `<li><i class="sg-z ${b.id}"></i>${b.name} <span>${b.range}</span></li>`).join('')}</ul>`
      + (off.length ? `<p class="small sg-note">Outside the chart: Level ${off.join(' and Level ')}. The hollow mark sits at the nearest edge.</p>` : '') + '</div>';
  }

  function run() {
    reset();
    const m = mode(), n = Number($('#levels').value), out = $('#out'), good = [], blank = [];
    let firstBad = null;
    for (let i = 1; i <= n; i++) {
      const f = {};
      FIELDS.forEach(k => { f[k] = input(k, i).value; });
      const r = level(f, m, i > 1 ? input('tea', 1).value : '');
      if (r.blank) blank.push(i);
      else if (r.errors) r.errors.forEach(e => {
        const el = input(e.field, i);
        el.setAttribute('aria-invalid', 'true');
        $(`#${e.field}${i}e`).textContent = e.msg;
        firstBad = firstBad || el;
      });
      else good.push(Object.assign({ level: i }, r));
    }
    const say = t => { out.innerHTML = `<div class="card"><p class="warnbox sg-top">${t}</p></div>`; };
    if (firstBad) { say('Please correct the marked boxes. Nothing has been calculated yet.'); firstBad.focus(); return; }
    if (!good.length) { say('Enter bias, CV and TEa for at least one control level, or load the worked example.'); return; }
    last = good;
    out.innerHTML = results(good, blank, n);
    drawChart();
  }

  const showResults = () => { if (last.length) $('#out').scrollIntoView({ block: 'start' }); };
  function example() {
    $('#test').value = EXAMPLE.name; $('#levels').value = EXAMPLE.levels; $('#biasFrom').value = EXAMPLE.mode.bias; $('#cvFrom').value = EXAMPLE.mode.cv;
    for (let i = 1; i <= 3; i++) FIELDS.forEach(k => { input(k, i).value = (EXAMPLE.data[i - 1] || {})[k] || ''; });
    layout(); run(); showResults();
  }
  ['#levels', '#biasFrom', '#cvFrom'].forEach(s => { $(s).onchange = () => { layout(); reset(); }; });
  document.querySelectorAll('#sgForm input').forEach(e => { e.oninput = () => { if (last.length) reset(); }; });   // never leave results on screen that do not match the boxes
  $('#sgForm').onsubmit = e => { e.preventDefault(); run(); showResults(); };
  $('#example').onclick = example;
  $('#clear').onclick = () => { document.querySelectorAll('#sgForm input').forEach(e => { e.value = ''; }); reset(); $('#test').focus(); };
  $('#printBtn').onclick = () => { if (!last.length) run(); if (last.length) window.print(); };
  let timer;
  window.addEventListener('resize', () => { clearTimeout(timer); timer = setTimeout(drawChart, 120); });
  layout();
})(typeof window !== 'undefined' ? window : globalThis);
