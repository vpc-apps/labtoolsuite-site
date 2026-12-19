/* LabQC engine: statistics, Levey-Jennings limits and multirule QC (Westgard-style rules).
   Pure functions, no DOM. Works in the browser (window.QC) and in Node (module.exports). */
(function (root) {
  'use strict';

  function round(x, d) { const f = Math.pow(10, d); return Math.round(x * f) / f; }

  /** Descriptive statistics with the sample SD (n-1), as used for QC target setting. */
  function stats(values) {
    const v = values.filter(x => typeof x === 'number' && isFinite(x));
    const n = v.length;
    if (n === 0) return { n: 0, mean: NaN, sd: NaN, cv: NaN };
    const mean = v.reduce((a, b) => a + b, 0) / n;
    const sd = n > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (n - 1)) : NaN;
    const cv = mean !== 0 ? (sd / Math.abs(mean)) * 100 : NaN;
    return { n, mean, sd, cv };
  }

  /** Levey-Jennings control limits for a target mean and SD. */
  function limits(mean, sd) {
    return {
      mean,
      p1: mean + sd, m1: mean - sd,
      p2: mean + 2 * sd, m2: mean - 2 * sd,
      p3: mean + 3 * sd, m3: mean - 3 * sd,
    };
  }

  // z-score rounded to 1e-9 so values exactly on a limit (e.g. mean+3SD) are not pushed over it by floating-point error
  function z(value, mean, sd) {
    if (!(sd > 0) || !isFinite(mean) || !isFinite(value)) return NaN;
    return Math.round(((value - mean) / sd) * 1e9) / 1e9;
  }

  /** Sigma metric: (TEa% - |bias%|) / CV%. */
  function sigma(teaPct, biasPct, cvPct) {
    if (!(cvPct > 0)) return NaN;
    return (teaPct - Math.abs(biasPct)) / cvPct;
  }

  /** Bias % of an observed mean against the target (or peer/reference) mean. */
  function biasPct(observedMean, targetMean) {
    return targetMean !== 0 ? ((observedMean - targetMean) / targetMean) * 100 : NaN;
  }

  const RULES = {
    '1_2s': { label: '1-2s', kind: 'warning', text: 'One control result outside ±2 SD (warning: check the other rules).' },
    '1_3s': { label: '1-3s', kind: 'reject', text: 'One control result outside ±3 SD (random error).' },
    '2_2s': { label: '2-2s', kind: 'reject', text: 'Two consecutive results beyond the same ±2 SD limit (systematic error).' },
    'R_4s': { label: 'R-4s', kind: 'reject', text: 'Within one run, one control above +2 SD and another below -2 SD (counting form of R-4s, random error).' },
    '4_1s': { label: '4-1s', kind: 'reject', text: 'Four consecutive results beyond the same ±1 SD limit (systematic error).' },
    '10x': { label: '10x', kind: 'reject', text: 'Ten consecutive results on the same side of the mean (systematic error).' },
    '2of3_2s': { label: '2of3-2s', kind: 'reject', text: 'Two of three control results beyond the same ±2 SD limit (3-level QC, systematic error).' },
    '3_1s': { label: '3-1s', kind: 'reject', text: 'Three consecutive results beyond the same ±1 SD limit (3-level QC, systematic error).' },
    '6x': { label: '6x', kind: 'reject', text: 'Six consecutive results on the same side of the mean (3-level QC, systematic error).' },
    '9x': { label: '9x', kind: 'reject', text: 'Nine consecutive results on the same side of the mean (3-level QC, systematic error).' },
    'no_target': { label: 'No target', kind: 'invalid', text: 'Target mean/SD missing or invalid (SD must be > 0): this result cannot be checked.' },
  };
  const DEFAULT_RULES = ['1_2s', '1_3s', '2_2s', 'R_4s', '4_1s', '10x'];
  /* 3-level default (Stage A #1, 2026-12-19): 1-3s / 2of3-2s / R-4s / 9x, with the n-in-a-row rules applied within each
     level only (THREE_LEVEL_OPTIONS). A Monte Carlo on in-control data gives about 2% false Stops, close to the 2-level
     default (tests/qc.test.js). The old set (3-1s and 6x within each level AND again on the combined sequence) rejected
     about 10% of good runs; it is kept as THREE_LEVEL_RULES_V1 so runs judged with it keep their verdict. */
  const THREE_LEVEL_RULES = ['1_2s', '1_3s', '2of3_2s', 'R_4s', '9x'];
  const THREE_LEVEL_OPTIONS = { acrossLevels: false, pair2: true };
  const THREE_LEVEL_RULES_V1 = ['1_2s', '1_3s', '2of3_2s', 'R_4s', '3_1s', '6x'];
  const ALL_RULES = ['1_2s', '1_3s', '2_2s', '2of3_2s', 'R_4s', '3_1s', '4_1s', '6x', '9x', '10x'];

  const NONE = new Set();
  function sameSideRun(zs, k, threshold) {
    // true if the last k z-values are all > threshold, or all < -threshold
    if (zs.length < k) return false;
    const last = zs.slice(-k);
    if (last.some(x => !isFinite(x))) return false;
    return last.every(x => x > threshold) || last.every(x => x < -threshold);
  }

  /**
   * Evaluate multirule QC.
   * points: [{ run: sortable key (e.g. '2026-12-01#1'), level: 'L1', value: number, mean, sd }]
   *   (mean/sd = the target for that level).
   * options.rules: array of rule ids to apply (default all).
   * options.acrossLevels: also apply 3_1s / 4_1s / 6x / 9x / 10x across levels in run order (default true).
   * options.pair2: when a run has exactly 2 levels and 2of3_2s is on, both beyond the same 2 SD limit = 2-2s (default false).
   * Per point (optional, Stage A #9): ruleSet (rule ids that may flag this point), across, pair2 – a run keeps the rules
   *   it was judged with while the sequences still run over the whole history.
   * Returns the same points (sorted by run, level) with z and flags: [{rule, kind, scope}] and a status:
   *   'reject' | 'warning' | 'ok'. Each run also gets a summary in result.runs.
   */
  function evaluate(points, options) {
    const opt = Object.assign({ rules: DEFAULT_RULES, acrossLevels: true, resetRuns: [] }, options || {});
    const reset = new Set(opt.resetRuns);  // runs after which rule sequences restart (e.g. a corrective action was logged)
    const all = new Set(opt.rules);
    const pts = points.map((p, i) => Object.assign({}, p, { _i: i, z: z(p.value, p.mean, p.sd), flags: [], _on: Array.isArray(p.ruleSet) ? new Set(p.ruleSet) : all }))
      .sort((a, b) => (a.run < b.run ? -1 : a.run > b.run ? 1 : (a.level < b.level ? -1 : a.level > b.level ? 1 : a._i - b._i)));

    const add = (p, rule, scope) => {
      if (!p.flags.some(f => f.rule === rule)) p.flags.push({ rule, kind: RULES[rule].kind, scope, text: RULES[rule].text });
    };

    // Single-point rules
    for (const p of pts) {
      if (!isFinite(p.z)) continue;
      const on = p._on;
      if (on.has('1_3s') && Math.abs(p.z) > 3) add(p, '1_3s', 'point');
      else if (on.has('1_2s') && Math.abs(p.z) > 2) add(p, '1_2s', 'point');
    }

    // Within-level (across runs) rules
    const byLevel = {};
    for (const p of pts) { const k = p.levelKey != null ? p.levelKey : p.level; (byLevel[k] = byLevel[k] || []).push(p); }
    for (const lvl of Object.keys(byLevel)) {
      const seq = byLevel[lvl], zs = [];
      for (const p of seq) {
        zs.push(p.z);
        const on = p._on;
        if (on.has('2_2s') && sameSideRun(zs, 2, 2)) add(p, '2_2s', 'within level ' + p.level);
        if (on.has('2of3_2s') && zs.length >= 3) { const l3 = zs.slice(-3); if (l3.filter(x => x > 2).length >= 2 || l3.filter(x => x < -2).length >= 2) if (Math.abs(p.z) > 2) add(p, '2of3_2s', 'within level ' + p.level); }
        if (on.has('3_1s') && sameSideRun(zs, 3, 1)) add(p, '3_1s', 'within level ' + p.level);
        if (on.has('6x') && sameSideRun(zs, 6, 0)) add(p, '6x', 'within level ' + p.level);
        if (on.has('9x') && sameSideRun(zs, 9, 0)) add(p, '9x', 'within level ' + p.level);
        if (on.has('4_1s') && sameSideRun(zs, 4, 1)) add(p, '4_1s', 'within level ' + p.level);
        if (on.has('10x') && sameSideRun(zs, 10, 0)) add(p, '10x', 'within level ' + p.level);
        if (reset.has(p.run)) zs.length = 0;
      }
    }

    // Within-run (across levels) rules
    const byRun = {};
    for (const p of pts) (byRun[p.run] = byRun[p.run] || []).push(p);
    for (const run of Object.keys(byRun)) {
      const rp = byRun[run].filter(p => isFinite(p.z));
      if (rp.length < 2) continue;
      const on = rp[0]._on;                                   // one run = one QC check = one rule set
      const pair2 = rp[0].pair2 != null ? !!rp[0].pair2 : !!opt.pair2;
      const hi = rp.filter(p => p.z > 2), lo = rp.filter(p => p.z < -2);
      if (on.has('R_4s') && hi.length && lo.length) for (const p of hi.concat(lo)) add(p, 'R_4s', 'within run');
      const up = rp.filter(p => p.z > 2), dn = rp.filter(p => p.z < -2);
      if (on.has('2_2s') || (pair2 && on.has('2of3_2s') && rp.length === 2)) {
        // Stage A #7: a 3-level test run with only 2 levels still catches 2-2s across the levels present
        if (up.length >= 2) for (const p of up) add(p, '2_2s', 'across levels in run');
        if (dn.length >= 2) for (const p of dn) add(p, '2_2s', 'across levels in run');
      }
      if (on.has('2of3_2s') && rp.length >= 3) {
        if (up.length >= 2) for (const p of up) add(p, '2of3_2s', 'across levels in run');
        if (dn.length >= 2) for (const p of dn) add(p, '2of3_2s', 'across levels in run');
      }
    }

    // Across levels in run order (combined sequence) for 4_1s and 10x
    if (Object.keys(byLevel).length > 1 && (opt.acrossLevels || pts.some(p => p.across === true))) {
      const zs = [];
      pts.forEach((p, i) => {
        zs.push(p.z);
        const on = (p.across != null ? p.across : opt.acrossLevels) ? p._on : NONE;
        if (on.has('3_1s') && sameSideRun(zs, 3, 1)) add(p, '3_1s', 'across levels');
        if (on.has('4_1s') && sameSideRun(zs, 4, 1)) add(p, '4_1s', 'across levels');
        if (on.has('6x') && sameSideRun(zs, 6, 0)) add(p, '6x', 'across levels');
        if (on.has('9x') && sameSideRun(zs, 9, 0)) add(p, '9x', 'across levels');
        if (on.has('10x') && sameSideRun(zs, 10, 0)) add(p, '10x', 'across levels');
        const next = pts[i + 1];
        if (reset.has(p.run) && (!next || next.run !== p.run)) zs.length = 0;
      });
    }

    for (const p of pts) {
      if (!isFinite(p.z)) add(p, 'no_target', 'point');
      delete p._on;
      p.status = p.flags.some(f => f.kind === 'reject') ? 'reject' : p.flags.some(f => f.kind === 'invalid') ? 'invalid' : p.flags.length ? 'warning' : 'ok';
      delete p._i;
    }
    const runs = Object.keys(byRun).sort().map(run => {
      const rp = byRun[run];
      const status = rp.some(p => p.status === 'reject') ? 'reject' : rp.some(p => p.status === 'invalid') ? 'invalid' : rp.some(p => p.status === 'warning') ? 'warning' : 'ok';
      const rules = [...new Set(rp.flatMap(p => p.flags.map(f => RULES[f.rule].label)))];
      return { run, status, rules };
    });
    return { points: pts, runs };
  }

  /** Parse CSV text into rows of objects (handles quotes, commas, CRLF). */
  function parseCSV(text) {
    const rows = []; let row = [], field = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (c === '"') q = false;
        else field += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field); field = '';
        if (row.some(x => x.trim() !== '')) rows.push(row);
        row = [];
      } else field += c;
    }
    row.push(field); if (row.some(x => x.trim() !== '')) rows.push(row);
    if (!rows.length) return [];
    const head = rows[0].map(h => h.trim().toLowerCase());
    return rows.slice(1).map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] || '').trim()])));
  }

  const api = { stats, limits, z, sigma, biasPct, evaluate, parseCSV, RULES, DEFAULT_RULES, THREE_LEVEL_RULES, THREE_LEVEL_OPTIONS, THREE_LEVEL_RULES_V1, ALL_RULES, round };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.QC = api;
})(typeof window !== 'undefined' ? window : this);
