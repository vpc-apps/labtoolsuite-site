/* Lab QC app (local-first). Data lives in localStorage on this device. */
(function () {
  'use strict';
  const KEY = 'labqc_v1';
  const $ = (s, el) => (el || document).querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Math.random().toString(36).slice(2, 10);
  const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const f = LJChart.fmt;
  const num = v => (v === '' || v == null ? NaN : Number(String(v).replace(',', '.')));

  let S = load();
  function blank() { return { version: 1, settings: { lab: '', rules: QC.DEFAULT_RULES.slice() }, tests: [], results: [], actions: [] }; }
  function load() { try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.tests) return Object.assign(blank(), s); } catch (e) { } return blank(); }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); }
    catch (e) { window.alert('Could not save: browser storage is full or blocked. Download a backup now (Backup page) and remove old data.'); }
  }
  window.addEventListener('storage', e => { if (e.key === KEY) { S = load(); const v = (location.hash || '#dash').slice(1); if (views[v]) views[v](); } });
  const testById = id => S.tests.find(t => t.id === id);
  const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const dmy = d => (d && /^\d{4}-\d{2}-\d{2}/.test(d)) ? d.slice(8, 10) + '-' + d.slice(5, 7) + '-' + d.slice(0, 4) : d;
  const runLabel = k => { const [d, r] = String(k).split('#'); return dmy(d) + (r ? ' · run ' + parseInt(r, 10) : ''); };
  const monthName = m => MONTHS[parseInt(m.slice(5, 7), 10) - 1] + ' ' + m.slice(0, 4);
  const parseDate = v => { v = String(v || '').trim(); let m;
    if ((m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
    if ((m = v.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})$/))) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
    return ''; };
  const runKey = r => r.date + '#' + String(r.run || 1).padStart(2, '0');

  /** Evaluate one test's full history; returns {points, runs} with point.result reference. */
  function evalTest(test) {
    const pts = S.results.filter(r => r.testId === test.id).map(r => {
      const lv = test.levels.find(l => l.id === r.levelId) || {};
      const mean = r.tMean != null ? num(r.tMean) : num(lv.mean), sd = r.tSd != null ? num(r.tSd) : num(lv.sd);
      return { run: runKey(r), level: lv.name || '?', levelKey: r.levelId, value: r.value, mean, sd, result: r, levelId: r.levelId };
    });
    const resetRuns = S.actions.filter(a => a.testId === test.id).map(a => normRun(a.run));
    return QC.evaluate(pts, { rules: rulesFor(test), resetRuns });
  }
  const statusBadge = s => `<span class="badge b-${s}">${s === 'reject' ? 'REJECT' : s === 'warning' ? 'WARNING' : s === 'invalid' ? 'NO TARGET' : 'OK'}</span>`;
  const normRun = s => { const m = String(s || '').trim().match(/^(\d{4}-\d{2}-\d{2})(?:\s*#\s*(\d+))?$/); return m ? m[1] + '#' + String(parseInt(m[2] || '1', 10)).padStart(2, '0') : String(s || '').trim(); };
  // Chart axis: when all points share one target, label limits with values; otherwise show SD lines only (points are placed by their own target).
  function chartOpts(pts, t, height) {
    const tg = new Set(pts.map(p => p.mean + '|' + p.sd));
    const o = { unit: t.unit, height: height || 320, mean: pts.length ? pts[pts.length - 1].mean : NaN, sd: pts.length ? pts[pts.length - 1].sd : NaN };
    if (tg.size > 1) { o.mean = NaN; o.note = 'Target changed during this period: each point is placed against the target that applied when it was entered.'; }
    return o;
  }
  const validLevel = l => isFinite(num(l.mean)) && num(l.sd) > 0;
  function rulesFor(t) {
    if (t.ruleset === 'three') return QC.THREE_LEVEL_RULES.slice();
    if (t.ruleset === 'two') return QC.DEFAULT_RULES.slice();
    if (t.ruleset === 'custom' && Array.isArray(t.rules)) return t.rules.slice();
    return t.levels.length >= 3 ? QC.THREE_LEVEL_RULES.slice() : S.settings.rules.slice();
  }
  const rulesetName = t => ({ two: '2-level standard', three: '3-level standard', custom: 'custom' }[t.ruleset] || (t.levels.length >= 3 ? 'auto: 3-level standard' : 'lab default'));
  // statistics leave out values from rejected runs (kept on record), as recommended for QC statistics
  const usable = pts => pts.filter(p => p.status !== 'reject' && p.status !== 'invalid');
  const monthOf = d => d.slice(0, 7);


  // Common analytes (name, usual unit). Targets are always lab-specific, so none are pre-filled.
  const PRESETS = {
    'Clinical chemistry': [['Glucose', 'mg/dL'], ['Urea', 'mg/dL'], ['BUN', 'mg/dL'], ['Creatinine', 'mg/dL'], ['Uric acid', 'mg/dL'], ['Total cholesterol', 'mg/dL'], ['HDL cholesterol', 'mg/dL'], ['LDL cholesterol', 'mg/dL'], ['Triglycerides', 'mg/dL'], ['Total bilirubin', 'mg/dL'], ['Direct bilirubin', 'mg/dL'], ['ALT (SGPT)', 'U/L'], ['AST (SGOT)', 'U/L'], ['Alkaline phosphatase', 'U/L'], ['GGT', 'U/L'], ['Total protein', 'g/dL'], ['Albumin', 'g/dL'], ['Calcium', 'mg/dL'], ['Phosphorus', 'mg/dL'], ['Sodium', 'mmol/L'], ['Potassium', 'mmol/L'], ['Chloride', 'mmol/L'], ['Amylase', 'U/L'], ['CRP', 'mg/L']],
    'Diabetes / immunoassay': [['HbA1c', '%'], ['TSH', 'µIU/mL'], ['Free T4', 'ng/dL'], ['Free T3', 'pg/mL'], ['Vitamin D (25-OH)', 'ng/mL'], ['Vitamin B12', 'pg/mL'], ['Ferritin', 'ng/mL']],
    'Haematology': [['Haemoglobin', 'g/dL'], ['WBC', '10³/µL'], ['RBC', '10⁶/µL'], ['Platelets', '10³/µL'], ['Haematocrit', '%'], ['MCV', 'fL']],
    'Coagulation': [['PT', 'seconds'], ['INR', ''], ['APTT', 'seconds']],
  };

  // ---------- views ----------
  const views = {
    dash() {
      const m = monthOf(today());
      let total = 0, rejects = 0, warns = 0, rows = '', needs = [];
      for (const t of S.tests) {
        const ev = evalTest(t);
        const pm = ev.points.filter(p => p.result.date.slice(0, 7) === m);
        total += pm.length; rejects += pm.filter(p => p.status === 'reject').length; warns += pm.filter(p => p.status === 'warning').length;
        const last = ev.runs[ev.runs.length - 1];
        rows += `<tr><td>${esc(t.name)}</td><td>${esc(t.instrument || '')}</td><td>${last ? esc(runLabel(last.run)) : '–'}</td><td>${last ? statusBadge(last.status) + ' ' + esc(last.rules.join(', ')) : '–'}</td></tr>`;
        for (const r of ev.runs.filter(r => r.status === 'reject')) {
          if (!S.actions.some(a => a.testId === t.id && normRun(a.run) === r.run)) needs.push({ t, r });
        }
      }
      $('#v-dash').innerHTML = `
        <h1>Dashboard</h1><p class="mut">${S.settings.lab ? esc(S.settings.lab) + ' · ' : ''}${S.tests.length} tests set up</p>
        ${S.tests.length ? '' : `<div class="warnbox">No tests yet. Start with <a href="#" data-go="setup">Tests &amp; targets</a>, or <a href="#" data-go="backup">load sample data</a> to try the app.</div>`}
        <div class="grid g4" style="margin:14px 0">
          <div class="kpi"><b>${total}</b><span>QC results this month</span></div>
          <div class="kpi"><b style="color:var(--bad)">${rejects}</b><span>Rejected results this month</span></div>
          <div class="kpi"><b style="color:var(--warn)">${warns}</b><span>Warnings (1-2s) this month</span></div>
          <div class="kpi"><b>${needs.length}</b><span>Rejected runs without a corrective action (all time)</span></div>
        </div>
        ${needs.length ? `<div class="card"><h2>Rejected runs that need a corrective action</h2><table class="t"><tr><th>Test</th><th>Run</th><th>Rules</th><th></th></tr>${needs.slice(-20).reverse().map(n => `<tr><td>${esc(n.t.name)}</td><td>${esc(runLabel(n.r.run))}</td><td>${esc(n.r.rules.join(', '))}</td><td><button class="btn sm" data-act="${n.t.id}|${n.r.run}">Log action</button></td></tr>`).join('')}</table></div>` : ''}
        <div class="card"><h2>Latest run per test</h2><table class="t"><tr><th>Test</th><th>Instrument</th><th>Last run</th><th>Status</th></tr>${rows || '<tr><td colspan="4" class="mut">No data yet</td></tr>'}</table></div>`;
    },

    entry() {
      const opts = S.tests.map(t => `<option value="${t.id}">${esc(t.name)}${t.instrument ? ' · ' + esc(t.instrument) : ''}</option>`).join('');
      $('#v-entry').innerHTML = `<h1>Enter QC results</h1>
        ${S.tests.length ? '' : '<div class="warnbox">Set up a test first (Tests &amp; targets).</div>'}
        <div class="card"><div class="row"><div><label>Test</label><select id="e-test">${opts}</select></div>
        <div><label>Date</label><input type="date" id="e-date" value="${today()}" max="${today()}"></div>
        <div><label>Run number</label><input type="number" id="e-run" value="1" min="1"></div></div>
        <div id="e-levels" style="margin-top:8px"></div>
        <label>Comment (optional)</label><input id="e-comment" placeholder="e.g. new reagent lot, recalibrated">
        <p><button class="btn" id="e-save">Save and check rules</button></p><div id="e-result"></div></div>`;
      const drawLevels = () => {
        const t = testById($('#e-test').value); if (!t) return;
        $('#e-levels').innerHTML = `<div class="row">${t.levels.map(l => `<div><label>${esc(l.name)} (target ${esc(l.mean)} ± ${esc(l.sd)} ${esc(t.unit || '')})</label><input inputmode="decimal" data-lv="${l.id}" placeholder="result" aria-label="${esc(l.name)} result"></div>`).join('')}</div>`;
      };
      const nextRun = () => { const t = testById($('#e-test').value), d = $('#e-date').value; if (!t) return; const runs = S.results.filter(r => r.testId === t.id && r.date === d).map(r => r.run); $('#e-run').value = runs.length ? Math.max(...runs) + 1 : 1; };
      $('#e-test') && ($('#e-test').onchange = () => { drawLevels(); nextRun(); }); $('#e-date') && ($('#e-date').onchange = nextRun); drawLevels(); nextRun();
      $('#e-save') && ($('#e-save').onclick = () => {
        const t = testById($('#e-test').value); if (!t) return;
        const date = $('#e-date').value, run = Math.max(1, parseInt($('#e-run').value || '1', 10)), comment = $('#e-comment').value.trim();
        if (!date) { $('#e-result').innerHTML = '<div class="warnbox">Choose a date.</div>'; return; }
        if (date > today()) { $('#e-result').innerHTML = '<div class="warnbox">The date is in the future. Please check it.</div>'; return; }
        const dup = S.results.some(r => r.testId === t.id && r.date === date && r.run === run);
        if (dup && !confirmDel(`Run ${run} on ${dmy(date)} already has results for ${t.name}. Add these results to the same run anyway?\n\nClick Cancel and change the run number if this is a new run.`)) return;
        let added = 0;
        document.querySelectorAll('#e-levels [data-lv]').forEach(inp => {
          const v = num(inp.value); if (!isFinite(v)) return;
          const lv = t.levels.find(l => l.id === inp.dataset.lv) || {};
          S.results.push({ id: uid(), testId: t.id, levelId: inp.dataset.lv, date, run, value: v, comment, tMean: lv.mean, tSd: lv.sd, lot: lv.lot || '' }); added++;
        });
        if (!added) { $('#e-result').innerHTML = '<div class="warnbox">Enter at least one result.</div>'; return; }
        save();
        const ev = evalTest(t), key = date + '#' + String(run).padStart(2, '0');
        const rp = ev.points.filter(p => p.run === key), rs = ev.runs.find(r => r.run === key);
        $('#e-result').innerHTML = `<h3>Run result (${esc(t.name)}, ${esc(runLabel(key))}): ${statusBadge(rs.status)}</h3><table class="t"><tr><th>Level</th><th class="num">Value</th><th class="num">z</th><th>Status</th><th>Rules</th></tr>
          ${rp.map(p => `<tr><td>${esc(p.level)}</td><td class="num">${f(p.value)}</td><td class="num">${p.z.toFixed(2)}</td><td>${statusBadge(p.status)}</td><td>${p.flags.map(x => '<b>' + QC.RULES[x.rule].label + '</b> ' + esc(x.text) + ' <span class="mut small">(' + esc(x.scope) + ')</span>').join('<br>') || '–'}</td></tr>`).join('')}</table>
          ${rs.status === 'invalid' ? '<p class="warnbox">A target mean/SD is missing or invalid for this level, so the result could not be checked. Set valid targets in Tests &amp; targets.</p>' : ''}${rs.status === 'reject' ? `<div class="rejectbox"><b>RUN REJECTED – do not report patient results from this run.</b><br>Find and fix the cause, repeat QC, then record what you did. <button class="btn sm" data-act="${t.id}|${key}">Log corrective action</button></div>` : rs.status === 'warning' ? '<p class="mut">1-2s is a warning: the other rules were checked and none failed.</p>' : '<p class="mut">All rules passed.</p>'}`;
        document.querySelectorAll('#e-levels [data-lv]').forEach(i => (i.value = ''));
        $('#e-run').value = run + 1; $('#e-comment').value = '';
        $('#e-result').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    },

    charts() {
      const opts = S.tests.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join('');
      $('#v-charts').innerHTML = `<h1>Levey-Jennings charts</h1><div class="card noprint"><div class="row">
        <div><label>Test</label><select id="c-test">${opts}</select></div>
        <div><label>Period</label><select id="c-per"><option value="m">This month</option><option value="30">Last 30 runs</option><option value="all">All</option></select></div></div></div><div id="c-out"></div>`;
      const draw = () => {
        const t = testById($('#c-test') && $('#c-test').value); if (!t) { $('#c-out').innerHTML = '<p class="mut">No tests yet.</p>'; return; }
        const ev = evalTest(t), per = $('#c-per').value, m = monthOf(today());
        let out = '';
        for (const l of t.levels) {
          let pts = ev.points.filter(p => p.levelId === l.id);
          if (per === 'm') pts = pts.filter(p => p.result.date.slice(0, 7) === m); else if (per === '30') pts = pts.slice(-30);
          const st = QC.stats(usable(pts).map(p => p.value)), excl = pts.length - usable(pts).length;
          out += `<div class="card"><h2>${esc(t.name)} – ${esc(l.name)}</h2>
            <p class="mut small">Target ${esc(l.mean)} ± ${esc(l.sd)} ${esc(t.unit || '')} · rules: ${esc(rulesetName(t))} · observed (rejected runs left out${excl ? ': ' + excl : ''}) n=${st.n}, mean ${f(st.mean)}, SD ${f(st.sd)}, CV ${isFinite(st.cv) ? st.cv.toFixed(2) + '%' : '–'}</p>
            <div class="chartbox">${LJChart.render(pts.map(p => ({ label: dmy(p.result.date).slice(0, 5) + (p.result.run > 1 ? '/' + p.result.run : ''), value: p.value, z: p.z, status: p.status, rules: p.flags.map(x => QC.RULES[x.rule].label) })), chartOpts(pts, t))}</div>
            <details class="noprint"><summary class="small">Show results (${pts.length}) – remove a result entered in error</summary><table class="t small"><tr><th>Date / run</th><th class="num">Value</th><th class="num">Target</th><th class="num">z</th><th>Status</th><th>Comment</th><th></th></tr>
            ${pts.slice().reverse().map(p => `<tr><td>${esc(runLabel(p.run))}</td><td class="num">${f(p.value)}</td><td class="num">${f(p.mean)} ± ${f(p.sd)}</td><td class="num">${isFinite(p.z) ? p.z.toFixed(2) : '–'}</td><td>${statusBadge(p.status)}</td><td>${esc(p.result.comment)}</td><td><button class="btn danger sm" data-delres="${esc(p.result.id)}">Remove</button></td></tr>`).join('')}</table></details></div>`;
        }
        $('#c-out').innerHTML = out || '<p class="mut">No levels.</p>';
      };
      if ($('#c-test')) { $('#c-test').onchange = draw; $('#c-per').onchange = draw; } draw();
      $('#c-out').onclick = e => { const b = e.target.closest('[data-delres]'); if (!b) return; const r = S.results.find(x => x.id === b.dataset.delres); if (!r) return;
        if (!confirmDel(`Remove this result (${r.date} run ${r.run}, value ${r.value})? A note is added to the corrective-action log.`)) return;
        const t = testById(r.testId), lv = t && t.levels.find(l => l.id === r.levelId);
        S.results = S.results.filter(x => x.id !== r.id);
        S.actions.push({ id: uid(), testId: r.testId, run: runKey(r), date: today(), by: '', problem: 'Result removed (entered in error)', action: `Removed ${lv ? lv.name : ''} value ${r.value} from ${r.date} run ${r.run}` });
        save(); draw(); };
    },

    setup() {
      $('#v-setup').innerHTML = `<h1>Tests &amp; targets</h1>
        <div class="card"><h2>Laboratory</h2><div class="row"><div><label>Lab name (shown on reports)</label><input id="s-lab" value="${esc(S.settings.lab)}"></div></div>
        <h3>QC rules applied</h3><div class="row">${QC.DEFAULT_RULES.map(r => `<label style="flex:0 0 auto;color:var(--ink)"><input type="checkbox" style="width:auto" data-rule="${r}" ${S.settings.rules.includes(r) ? 'checked' : ''}> ${QC.RULES[r].label} <span class="mut small">(${QC.RULES[r].kind})</span></label>`).join('')}</div>
        <p><button class="btn sec sm" id="s-savelab">Save lab settings</button></p></div>
        <div class="card"><h2>Tests</h2><table class="t"><tr><th>Test</th><th>Unit</th><th>Instrument</th><th>TEa %</th><th>Levels (target mean ± SD)</th><th></th></tr>
        ${S.tests.map(t => `<tr><td>${esc(t.name)}</td><td>${esc(t.unit)}</td><td>${esc(t.instrument)}</td><td>${esc(t.tea || '')}</td><td>${t.levels.map(l => esc(l.name) + ': ' + esc(l.mean) + ' ± ' + esc(l.sd) + (l.lot ? ' (lot ' + esc(l.lot) + ')' : '')).join('<br>')}<br><span class="small mut">Rules: ${esc(rulesetName(t))}</span></td>
          <td><button class="btn sec sm" data-edit="${t.id}">Edit</button> <button class="btn sec sm" data-calc="${t.id}">Set targets from data</button> <button class="btn danger sm" data-del="${t.id}">Delete</button></td></tr>`).join('') || '<tr><td colspan="6" class="mut">No tests yet</td></tr>'}</table></div>
        <div class="card" id="s-form"></div>`;
      const form = t => {
        t = t || { id: '', name: '', unit: '', instrument: '', tea: '', levels: [{ id: uid(), name: 'Level 1', mean: '', sd: '', lot: '' }, { id: uid(), name: 'Level 2', mean: '', sd: '', lot: '' }] };
        $('#s-form').innerHTML = `<h2>${t.id ? 'Edit test' : 'Add a test'}</h2>
          ${t.id ? '' : `<div class="row"><div><label>Quick pick: common test (optional)</label><select id="f-preset"><option value="">– choose to fill name and unit –</option>${Object.entries(PRESETS).map(([g, arr]) => `<optgroup label="${esc(g)}">${arr.map(([n, u]) => `<option value="${esc(n)}|${esc(u)}">${esc(n)}${u ? ' (' + esc(u) + ')' : ''}</option>`).join('')}</optgroup>`).join('')}</select></div></div>`}
          <div class="row">
          <div><label>Test name</label><input id="f-name" value="${esc(t.name)}" placeholder="e.g. Glucose"></div>
          <div><label>Unit</label><input id="f-unit" value="${esc(t.unit)}" placeholder="mg/dL"></div>
          <div><label>Instrument</label><input id="f-inst" value="${esc(t.instrument)}" placeholder="e.g. Analyzer 1"></div>
          <div><label>Allowable total error TEa % (optional, for sigma)</label><input id="f-tea" value="${esc(t.tea)}" placeholder="e.g. 10"></div></div>
          <p class="small mut">Changing a target affects only results entered after the change; past results keep the target that applied when they were entered.</p>
          <div class="row"><div><label>Rule set for this test</label><select id="f-ruleset">
            <option value="">Automatic (lab default for 2 levels, 3-level rules for 3+ levels)</option>
            <option value="two" ${t.ruleset === 'two' ? 'selected' : ''}>2-level standard: 1-2s warning, 1-3s, 2-2s, R-4s, 4-1s, 10x</option>
            <option value="three" ${t.ruleset === 'three' ? 'selected' : ''}>3-level standard: 1-2s warning, 1-3s, 2of3-2s, R-4s, 3-1s, 6x</option>
            <option value="custom" ${t.ruleset === 'custom' ? 'selected' : ''}>Custom (choose below)</option></select></div></div>
          <div id="f-custom" class="row ${t.ruleset === 'custom' ? '' : 'hide'}">${QC.ALL_RULES.map(r => `<label style="flex:0 0 auto;color:var(--ink)"><input type="checkbox" style="width:auto" data-crule="${r}" ${(t.rules || QC.DEFAULT_RULES).includes(r) ? 'checked' : ''}> ${QC.RULES[r].label}</label>`).join('')}</div>
          <h3>Control levels</h3><div id="f-levels">${t.levels.map(l => lvRow(l)).join('')}</div>
          <p><button class="btn sec sm" id="f-addlv">+ Add level</button></p>
          <p><button class="btn" id="f-save">Save test</button> ${t.id ? '<button class="btn sec" id="f-cancel">Cancel</button>' : ''}</p>`;
        $('#f-ruleset').onchange = () => $('#f-custom').classList.toggle('hide', $('#f-ruleset').value !== 'custom');
        $('#f-preset') && ($('#f-preset').onchange = e => { const [n, u] = e.target.value.split('|'); if (n) { $('#f-name').value = n; $('#f-unit').value = u || ''; } });
        $('#f-addlv').onclick = () => $('#f-levels').insertAdjacentHTML('beforeend', lvRow({ id: uid(), name: 'Level ' + (document.querySelectorAll('.lvrow').length + 1), mean: '', sd: '', lot: '' }));
        $('#f-cancel') && ($('#f-cancel').onclick = () => form());
        $('#f-save').onclick = () => {
          const name = $('#f-name').value.trim(); if (!name) { alertBox('Enter a test name'); return; }
          const levels = [...document.querySelectorAll('.lvrow')].map(r => ({ id: r.dataset.id, name: $('.lv-n', r).value.trim() || 'Level', mean: $('.lv-m', r).value.trim(), sd: $('.lv-s', r).value.trim(), lot: $('.lv-l', r).value.trim(), ref: $('.lv-r', r).value.trim() })).filter(l => l.name);
          const badLv = levels.filter(l => !validLevel(l));
          if (badLv.length) { alertBox('Each level needs a numeric target mean and an SD greater than 0: ' + badLv.map(l => l.name).join(', ')); return; }
          const ruleset = $('#f-ruleset').value, crules = [...document.querySelectorAll('[data-crule]')].filter(c => c.checked).map(c => c.dataset.crule);
          if (ruleset === 'custom' && !crules.length) { alertBox('Choose at least one rule for the custom rule set.'); return; }
          const obj = { id: t.id || uid(), name, unit: $('#f-unit').value.trim(), instrument: $('#f-inst').value.trim(), tea: $('#f-tea').value.trim(), levels, ruleset, rules: ruleset === 'custom' ? crules : undefined };
          const i = S.tests.findIndex(x => x.id === obj.id); if (i >= 0) S.tests[i] = obj; else S.tests.push(obj);
          save(); show('setup');
        };
      };
      const lvRow = l => `<div class="row lvrow" data-id="${l.id}"><div><label>Level name</label><input class="lv-n" value="${esc(l.name)}"></div><div><label>Target mean</label><input class="lv-m" inputmode="decimal" value="${esc(l.mean)}"></div><div><label>Target SD</label><input class="lv-s" inputmode="decimal" value="${esc(l.sd)}"></div><div><label>Control lot (optional)</label><input class="lv-l" value="${esc(l.lot || '')}"></div><div><label>Reference/peer mean (optional, for bias)</label><input class="lv-r" inputmode="decimal" value="${esc(l.ref || '')}"></div></div>`;
      form();
      $('#s-savelab').onclick = () => { S.settings.lab = $('#s-lab').value.trim(); S.settings.rules = [...document.querySelectorAll('[data-rule]')].filter(c => c.checked).map(c => c.dataset.rule); save(); show('setup'); };
      document.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => { form(JSON.parse(JSON.stringify(testById(b.dataset.edit)))); addHelp($('#s-form')); $('#s-form').scrollIntoView({ behavior: 'smooth' }); });
      document.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { if (confirmDel('Delete this test and all its results?')) { S.results = S.results.filter(r => r.testId !== b.dataset.del); S.tests = S.tests.filter(t => t.id !== b.dataset.del); save(); show('setup'); } });
      document.querySelectorAll('[data-calc]').forEach(b => b.onclick = () => {
        const t = testById(b.dataset.calc); let msg = [], plan = [];
        for (const l of t.levels) {
          const evp = usable(evalTest(t).points).filter(p => p.levelId === l.id && (!l.lot || !p.result.lot || p.result.lot === l.lot)).slice(-20);
          const days = new Set(evp.map(p => p.result.date)).size, vals = evp.map(p => p.value);
          if (vals.length >= 20 && days >= 20) { const st = QC.stats(vals); plan.push([l, Number(st.mean.toPrecision(5)), Number(st.sd.toPrecision(4))]); }
          else msg.push(`${l.name}: needs 20 accepted results on at least 20 different days (has ${vals.length} results on ${days} days)`);
        }
        if (plan.length && confirmDel('Replace targets with the mean/SD of the most recent 20 results?\n' + plan.map(([l, m, sd]) => `${l.name}: ${l.mean} ± ${l.sd}  ->  ${m} ± ${sd}`).join('\n') + '\n\nPast results keep their old targets.')) {
          for (const [l, m, sd] of plan) { l.mean = String(m); l.sd = String(sd); msg.push(`${l.name}: target set to ${m} ± ${sd}`); }
        }
        save(); alertBox(msg.join('\n')); show('setup');
      });
    },

    import() {
      $('#v-import').innerHTML = `<h1>Import QC results from CSV</h1><div class="card">
        <p class="mut">Columns (header row required): <code>date,test,level,value</code> and optionally <code>run,comment</code>. Dates as DD-MM-YYYY, DD/MM/YYYY or YYYY-MM-DD. Test and level names must match your set-up.</p>
        <input type="file" id="i-file" accept=".csv,text/csv"><label>…or paste CSV</label><textarea id="i-text" placeholder="date,test,level,value,run\n2026-12-01,Glucose,Level 1,96.2,1"></textarea>
        <p><button class="btn" id="i-go">Check and import</button></p><div id="i-out"></div></div>`;
      $('#i-file').onchange = e => { const fl = e.target.files[0]; if (fl) fl.text().then(t => ($('#i-text').value = t)); };
      $('#i-go').onclick = () => {
        const rows = QC.parseCSV($('#i-text').value); let ok = [], bad = [];
        rows.forEach((r, i) => {
          const t = S.tests.find(x => x.name.toLowerCase() === (r.test || r.analyte || '').toLowerCase());
          const l = t && t.levels.find(x => x.name.toLowerCase() === (r.level || '').toLowerCase());
          const v = num(r.value), d = parseDate(r.date);
          if (!t) bad.push(`Row ${i + 2}: unknown test "${r.test || r.analyte || ''}"`);
          else if (!l) bad.push(`Row ${i + 2}: unknown level "${r.level || ''}" for ${t.name}`);
          else if (!d) bad.push(`Row ${i + 2}: date not recognised (use DD-MM-YYYY, DD/MM/YYYY or YYYY-MM-DD)`);
          else if (d > today()) bad.push(`Row ${i + 2}: date is in the future`);
          else if (!isFinite(v)) bad.push(`Row ${i + 2}: value is not a number`);
          else {
            const run = Math.max(1, parseInt(r.run || '1', 10) || 1);
            if (S.results.concat(ok).some(x => x.testId === t.id && x.levelId === l.id && x.date === d && x.run === run && x.value === v)) bad.push(`Row ${i + 2}: duplicate of an existing result (skipped)`);
            else ok.push({ id: uid(), testId: t.id, levelId: l.id, date: d, run, value: v, comment: r.comment || '', tMean: l.mean, tSd: l.sd, lot: l.lot || '' });
          }
        });
        if (ok.length) { S.results.push(...ok); save(); }
        $('#i-out').innerHTML = `<p><b>${ok.length}</b> results imported.${bad.length ? ` <b>${bad.length}</b> rows skipped:` : ''}</p>${bad.length ? '<ul class="small">' + bad.slice(0, 50).map(b => '<li>' + esc(b) + '</li>').join('') + '</ul>' : ''}`;
      };
    },

    actions(pre) {
      const opts = S.tests.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join('');
      $('#v-actions').innerHTML = `<h1>Corrective actions</h1><div class="card"><h2>Log an action</h2><div class="row">
        <div><label>Test</label><select id="a-test">${opts}</select></div><div><label>Run</label><select id="a-run"></select></div>
        <div><label>Date of action</label><input type="date" id="a-date" value="${today()}"></div><div><label>By (initials)</label><input id="a-by"></div></div>
        <label>Problem found</label><input id="a-prob" placeholder="e.g. 2-2s on Level 1, reagent near expiry">
        <label>Action taken and outcome</label><textarea id="a-act" placeholder="e.g. replaced reagent lot, recalibrated, repeated QC: within limits; patient samples re-run"></textarea>
        <p><button class="btn" id="a-save">Save action</button></p></div>
        <div class="card"><h2>Action log</h2><div class="tw"><table class="t"><tr><th>Date</th><th>Test</th><th>Run</th><th>Problem</th><th>Action</th><th>By</th><th></th></tr>
        ${S.actions.slice().reverse().map(a => `<tr><td>${esc(dmy(a.date))}</td><td>${esc((testById(a.testId) || {}).name || '?')}</td><td>${esc(runLabel(a.run))}</td><td>${esc(a.problem)}</td><td>${esc(a.action)}</td><td>${esc(a.by)}</td><td><button class="btn danger sm" data-delact="${esc(a.id)}">Delete</button></td></tr>`).join('') || '<tr><td colspan="7" class="mut">No actions logged</td></tr>'}</table></div></div>`;
      $('#v-actions').querySelectorAll('[data-delact]').forEach(b => b.onclick = () => { if (confirmDel('Delete this action entry? (Use this only for entries made in error.)')) { S.actions = S.actions.filter(a => a.id !== b.dataset.delact); save(); show('actions'); } });
      const fillRuns = () => { const t = testById($('#a-test').value); if (!t) { $('#a-run').innerHTML = ''; return; } const ev = evalTest(t); const rs = ev.runs.slice().reverse(); $('#a-run').innerHTML = rs.map(r => `<option value="${esc(r.run)}">${esc(runLabel(r.run))}${r.status === 'reject' ? ' – REJECT (' + esc(r.rules.join(', ')) + ')' : ''}</option>`).join(''); };
      $('#a-test') && ($('#a-test').onchange = fillRuns); fillRuns();
      if (pre) { $('#a-test').value = pre.testId; fillRuns(); $('#a-run').value = pre.run; const ev = evalTest(testById(pre.testId)); const r = ev.runs.find(x => x.run === pre.run); if (r) $('#a-prob').value = r.rules.join(', ') + ' – run rejected'; }
      $('#a-save').onclick = () => {
        if (!$('#a-act').value.trim()) { alertBox('Describe the action taken.'); return; }
        S.actions.push({ id: uid(), testId: $('#a-test').value, run: normRun($('#a-run').value), date: $('#a-date').value, by: $('#a-by').value.trim(), problem: $('#a-prob').value.trim(), action: $('#a-act').value.trim() });
        save(); show('actions');
      };
    },

    report() {
      const months = [...new Set(S.results.map(r => monthOf(r.date)))].sort().reverse();
      if (!months.includes(monthOf(today()))) months.unshift(monthOf(today()));
      $('#v-report').innerHTML = `<div class="card noprint"><div class="row"><div><label>Month</label><select id="r-m">${months.map(m => `<option value="${m}">${monthName(m)}</option>`).join('')}</select></div>
        <div style="flex:0 0 auto"><button class="btn" id="r-print">Download PDF / Print</button></div></div><p class="small mut">In the print window choose "Save as PDF".</p></div><div id="r-out"></div>`;
      const draw = () => {
        const m = $('#r-m').value; let h = `<div class="card"><h1>Internal QC monthly report – ${esc(monthName(m))}</h1><p>${S.settings.lab ? esc(S.settings.lab) : '<span class="noprint" style="color:var(--bad)">Set your lab name in Tests &amp; targets</span>'} · generated ${dmy(today())} · rule sets per test are shown below</p>`;
        let sumRows = '', first = true;
        for (const t of S.tests) {
          const ev = evalTest(t), pm = ev.points.filter(p => p.result.date.slice(0, 7) === m);
          if (!pm.length) continue;
          let rows = '';
          for (const l of t.levels) {
            const lp = pm.filter(p => p.levelId === l.id); if (!lp.length) continue;
            const used = usable(lp), st = QC.stats(used.map(p => p.value)), ref = num(l.ref), bias = isFinite(ref) ? QC.biasPct(st.mean, ref) : NaN, sg = (t.tea && isFinite(bias) && st.n >= 20) ? QC.sigma(num(t.tea), bias, st.cv) : NaN;
            rows += `<tr><td>${esc(l.name)}</td><td class="num">${st.n}${lp.length - used.length ? ' <span class="small mut">(' + (lp.length - used.length) + ' left out)</span>' : ''}</td><td class="num">${[...new Set(lp.map(p => f(p.mean) + ' ± ' + f(p.sd)))].join('<br>')}</td><td class="num">${f(st.mean)}</td><td class="num">${f(st.sd)}</td><td class="num">${isFinite(st.cv) ? st.cv.toFixed(2) : '–'}</td><td class="num">${isFinite(bias) ? bias.toFixed(2) : '–'}</td><td class="num">${isFinite(sg) ? sg.toFixed(1) : '–'}</td><td class="num">${lp.filter(p => p.status === 'warning').length}</td><td class="num">${lp.filter(p => p.status === 'reject').length}</td></tr>`;
          }
          const rej = ev.runs.filter(r => r.run.slice(0, 7) === m && r.status === 'reject');
          h += `<div class="${first ? '' : 'pagebreak'}"><h2>${esc(t.name)} ${t.instrument ? '· ' + esc(t.instrument) : ''} ${t.unit ? '(' + esc(t.unit) + ')' : ''}</h2>
            <p class="small mut">Rules: ${esc(rulesFor(t).map(r => QC.RULES[r].label).join(', '))}. Statistics leave out values from rejected runs (they stay on the charts and in the records).</p><table class="t"><tr><th>Level</th><th class="num">n</th><th class="num">Target</th><th class="num">Mean</th><th class="num">SD</th><th class="num">CV %</th><th class="num">Bias % (vs reference)</th><th class="num">Sigma${t.tea ? ' (TEa ' + esc(t.tea) + '%)' : ''}</th><th class="num">Warnings</th><th class="num">Rejects</th></tr>${rows}</table>`;
          for (const l of t.levels) {
            const lp = pm.filter(p => p.levelId === l.id); if (!lp.length) continue;
            h += `<h3>${esc(l.name)}</h3><div class="chartbox">${LJChart.render(lp.map(p => ({ label: dmy(p.result.date).slice(0, 5), value: p.value, z: p.z, status: p.status, rules: p.flags.map(x => QC.RULES[x.rule].label) })), chartOpts(lp, t, 260))}</div>`;
          }
          h += `<h3>Rejected runs and corrective actions</h3>${rej.length ? '<table class="t"><tr><th>Run</th><th>Rules</th><th>Corrective action</th></tr>' + rej.map(r => { const a = S.actions.filter(x => x.testId === t.id && normRun(x.run) === r.run); return `<tr><td>${esc(runLabel(r.run))}</td><td>${esc(r.rules.join(', '))}</td><td>${a.length ? a.map(x => esc(x.date + ': ' + x.action + (x.by ? ' (' + x.by + ')' : ''))).join('<br>') : '<b style="color:var(--bad)">Not recorded</b>'}</td></tr>`; }).join('') + '</table>' : '<p>None.</p>'}</div>`;
          sumRows += `<tr><td>${esc(t.name)}</td><td class="num">${pm.length}</td><td class="num">${pm.filter(p => p.status === 'reject').length}</td><td class="num">${rej.length}</td></tr>`;
          first = false;
        }
        h += sumRows ? `<div class="pagebreak"><h2>Summary</h2><table class="t"><tr><th>Test</th><th class="num">Results</th><th class="num">Rejected results</th><th class="num">Rejected runs</th></tr>${sumRows}</table>
          <h3>Review and sign-off</h3><table class="t"><tr><th style="width:33%">Reviewed by (QC / quality manager)</th><th style="width:33%">Signature</th><th>Date</th></tr><tr><td style="height:46px"></td><td></td><td></td></tr>
          <tr><th>Approved by (laboratory head)</th><th>Signature</th><th>Date</th></tr><tr><td style="height:46px"></td><td></td><td></td></tr></table>
          <p class="small mut">Prepared with Lab QC. Calculations: sample SD (n-1); CV% = SD/mean×100; bias% = (observed mean − reference/peer mean)/reference×100 (shown only when a reference mean is set); sigma = (TEa% − |bias%|)/CV%, shown only with a reference mean, a TEa and at least 20 results.</p></div>` : '<p class="mut">No QC results in this month.</p>';
        $('#r-out').innerHTML = h + '</div>';
      };
      $('#r-m').onchange = draw; $('#r-print').onclick = () => window.print(); draw();
    },


    help() {
      $('#v-help').innerHTML = `<h1>How to use Lab QC</h1>
      <div class="card"><h2>1. Set up your tests (once)</h2><ol><li>Open <b>Tests &amp; targets</b>. Enter the lab name and choose the QC rules (all are on by default).</li>
      <li>Add a test: name, unit, instrument and, if you use sigma, the allowable total error (TEa %).</li>
      <li>For each control level enter the <b>target mean</b> and <b>target SD</b> (and the lot number). Use your own values from 20+ results when you have them.</li></ol></div>
      <div class="card"><h2>2. Enter QC every day</h2><ol><li>Open <b>Enter QC</b>, choose the test, date and run number, type the control results and click <b>Save and check rules</b>.</li>
      <li>You see at once: <span class="badge b-ok">OK</span>, <span class="badge b-warning">WARNING</span> (1-2s only) or <span class="badge b-reject">REJECT</span> with the rule and what it means.</li>
      <li>If a run is rejected, do not report patient results from that run. Find and fix the cause, then click <b>Log corrective action</b>.</li></ol>
      <p class="mut">Many results at once? Use <b>Import CSV</b> (columns date,test,level,value[,run,comment]).</p></div>
      <div class="card"><h2>3. Review charts</h2><p>Open <b>Charts</b> to see Levey-Jennings charts per level with ±1/2/3 SD lines. Red points broke a rule (the rule name is shown). Expand "Show results" to remove a result entered in error (a note is added to the action log).</p></div>
      <div class="card"><h2>4. Monthly review and PDF</h2><p>Open <b>Monthly report</b>, pick the month and click <b>Download PDF / Print</b> (choose "Save as PDF"). The report has statistics, charts, rejected runs with their actions and sign-off lines.</p></div>
      <div class="card"><h2>5. Keep a backup</h2><p>Your data is saved only in this browser on this computer. Use <b>Backup → Download backup</b> every week and keep the file safely. Use Chrome or Edge; avoid private/incognito windows.</p></div>
      <div class="card"><h2>The QC rules</h2><table class="t"><tr><th>Rule</th><th>Type</th><th>Meaning</th></tr>${QC.DEFAULT_RULES.map(r => `<tr><td><b>${QC.RULES[r].label}</b></td><td>${QC.RULES[r].kind}</td><td>${QC.RULES[r].text}</td></tr>`).join('')}</table>
      <p class="small mut">Rules are checked within each control level across runs, and across levels within a run (2-2s, R-4s) and in run order (4-1s, 10x).</p></div>
      <div class="card"><h2>Words used</h2><table class="t">
      <tr><td><b>SD</b></td><td>Standard deviation: how spread out results are.</td></tr><tr><td><b>z-score</b></td><td>How many SDs a result is from the target mean.</td></tr>
      <tr><td><b>CV %</b></td><td>SD ÷ mean × 100: imprecision.</td></tr><tr><td><b>Bias %</b></td><td>(your mean − reference mean) ÷ reference mean × 100.</td></tr>
      <tr><td><b>Sigma</b></td><td>(TEa % − |bias %|) ÷ CV %: higher is better (6 = world class, below 3 = poor).</td></tr></table></div>
      <p class="small mut">Questions or ideas: support@vpcapps.net</p>`;
    },

    backup() {
      $('#v-backup').innerHTML = `<h1>Backup &amp; data</h1><div class="card"><p>Your data is stored only in this browser. Download a backup regularly (for example weekly) and keep it with your QC records.</p>
        <p><button class="btn" id="b-exp">Download backup (.json)</button> <label class="btn sec" style="display:inline-block;width:auto">Restore from backup<input type="file" id="b-imp" accept=".json" class="hide"></label></p>
        <h3>Try it</h3><p><button class="btn sec" id="b-sample">Load sample data (2 tests, 2 levels, 45 days)</button></p>
        <h3>Danger zone</h3><p><button class="btn danger" id="b-clear">Delete all data on this device</button></p></div>`;
      $('#b-exp').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' })); a.download = 'labqc-backup-' + today() + '.json'; a.click(); };
      $('#b-imp').onchange = e => { const fl = e.target.files[0]; if (!fl) return; if (!confirmDel('Restoring replaces ALL data on this device with the backup file. Continue?')) { e.target.value = ''; return; } fl.text().then(t => { try { const d = sanitize(JSON.parse(t)); if (!d.tests) throw 0; S = Object.assign(blank(), d); save(); alertBox('Backup restored.'); show('dash'); } catch (x) { alertBox('This is not a LabQC backup file.'); } }); };
      $('#b-sample').onclick = () => { if (S.tests.length && !confirmDel('Sample data will be added next to your data. Continue?')) return; addSample(); save(); show('dash'); };
      $('#b-clear').onclick = () => { if (confirmDel('Delete ALL tests, results and actions on this device? Download a backup first.')) { S = blank(); save(); show('dash'); } };
    },
  };

  function sanitize(d) {
    const okId = x => typeof x === 'string' && /^[a-z0-9]{1,24}$/i.test(x);
    const okDate = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);
    if (!d || !Array.isArray(d.tests)) throw 0;
    d.tests = d.tests.filter(t => okId(t.id) && Array.isArray(t.levels)).map(t => Object.assign(t, { levels: t.levels.filter(l => okId(l.id)) }));
    d.results = (d.results || []).filter(r => okId(r.id) && okId(r.testId) && okId(r.levelId) && okDate(r.date) && isFinite(r.value)).map(r => Object.assign(r, { run: Math.max(1, parseInt(r.run, 10) || 1) }));
    d.actions = (d.actions || []).filter(a => okId(a.id) && okId(a.testId)).map(a => Object.assign(a, { run: normRun(a.run) }));
    d.settings = Object.assign({ lab: '', rules: QC.DEFAULT_RULES.slice() }, d.settings || {});
    d.settings.rules = (d.settings.rules || []).filter(r => QC.DEFAULT_RULES.includes(r));
    return d;
  }

  function addSample() {
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
    const mk = (name, unit, tea, levels) => ({ id: uid(), name, unit, instrument: 'Analyzer 1', tea, levels: levels.map(([n, m, s]) => ({ id: uid(), name: n, mean: String(m), sd: String(s), lot: 'L' + Math.floor(rnd() * 9000 + 1000) })) });
    const g = mk('Glucose', 'mg/dL', '10', [['Level 1', 95, 2.5], ['Level 2', 250, 6]]);
    const c = mk('Cholesterol', 'mg/dL', '9', [['Level 1', 160, 4], ['Level 2', 260, 7]]);
    S.tests.push(g, c);
    const start = new Date(); start.setDate(start.getDate() - 44);
    for (let d = 0; d < 45; d++) {
      const day = new Date(start); day.setDate(start.getDate() + d); const ds = day.toISOString().slice(0, 10);
      for (const t of [g, c]) t.levels.forEach((l, li) => {
        let zz = gauss() * 0.9;
        if (t === g && d >= 30 && d <= 33) zz = 1.4 + rnd() * 0.6;      // shift -> 4-1s
        if (t === c && d === 20 && li === 0) zz = 3.4;                     // 1-3s
        if (t === c && d === 38) zz = li === 0 ? 2.3 : -2.2;              // R-4s
        S.results.push({ id: uid(), testId: t.id, levelId: l.id, date: ds, run: 1, value: Number((num(l.mean) + zz * num(l.sd)).toFixed(2)), comment: '', tMean: l.mean, tSd: l.sd, lot: l.lot });
      });
    }
  }


  // ---------- help icons ----------
  const HELP = {
    'Test': 'The analyte you run QC for, e.g. Glucose. Set tests up under "Tests & targets".',
    'Test name': 'Name of the analyte as you call it in the lab, e.g. "Glucose" or "HbA1c".',
    'Unit': 'Reporting unit, e.g. mg/dL or mmol/L. Shown on charts and reports.',
    'Instrument': 'Analyser or bench the QC was run on, e.g. "Analyzer 1". Helps when one test runs on several machines.',
    'Allowable total error': 'TEa: the maximum total error you accept for this test, in %, from your quality goals (e.g. CLIA, RiliBÄK or your own). Used only for the sigma metric.',
    'Level name': 'Name of the control material level, e.g. "Level 1 (normal)" or "Level 2 (high)".',
    'Target mean': 'The expected value for this control level. Use the value your lab established from at least 20 results (or the manufacturer range midpoint until you have your own).',
    'Target SD': 'Expected standard deviation for this control level. Limits are mean ± 1, 2 and 3 SD. Must be greater than 0.',
    'Control lot': 'Lot number of the control material. When you start a new lot, set new targets for it.',
    'Reference/peer mean': 'Optional: a reference or peer-group mean (e.g. from your EQA/peer report). Used to calculate bias % and sigma. Leave empty if you do not have one.',
    'Date': 'The date the QC was run. Defaults to today.',
    'Run number': 'Use 1 for the first QC run of the day, 2 for the second (e.g. after recalibration), and so on.',
    'Comment': 'Optional note, e.g. "new reagent lot" or "after maintenance". Appears in the results list.',
    'Period': 'Which results to show on the chart: this month, the last 30 runs or everything.',
    'Month': 'Pick the month to report. Print or save the report as PDF for your review and sign-off.',
    'Run': 'The QC run this action belongs to. Rejected runs are marked REJECT in the list.',
    'Date of action': 'When the corrective action was taken.',
    'By (initials)': 'Initials of the person who took the action.',
    'Problem found': 'What went wrong, e.g. "2-2s on Level 1", "reagent expired".',
    'Action taken and outcome': 'What you did and the result, e.g. "replaced reagent, recalibrated, repeat QC within limits, patient samples from 10:00 re-run".',
    'Lab name': 'Shown at the top of the monthly report.',
    'Rule set for this test': 'Which QC rules check this test. Automatic uses your lab default for 2 control levels and the standard 3-level rules (1-3s, 2of3-2s, R-4s, 3-1s, 6x) when the test has 3 levels.',
    'Quick pick: common test': 'Pick a common test to fill in its name and usual unit. You can change both. Targets are never pre-filled: enter your own control values.',
    '…or paste CSV': 'Paste rows with a header line: date,test,level,value and optionally run,comment. Test and level names must match your set-up exactly.',
    'results this month': 'Number of QC results entered this calendar month.',
    'QC results this month': 'Number of QC results entered this calendar month.',
    'Rejected results this month': 'Results that broke a rejection rule (1-3s, 2-2s, R-4s, 4-1s or 10x).',
    'Warnings (1-2s) this month': 'Results outside ±2 SD that did not break any rejection rule. A warning means: look at the other rules, not reject by itself.',
    'Rejected runs without a corrective action': 'Rejected runs that still need a corrective action logged. Click "Log action" to record one.',
  };
  function addHelp(root) {
    root.querySelectorAll('label, .kpi span').forEach(el => {
      if (el.querySelector('.hi')) return;
      const txt = el.childNodes[0] && el.childNodes[0].textContent ? el.childNodes[0].textContent.trim() : el.textContent.trim();
      let key = Object.keys(HELP).sort((a, b) => b.length - a.length).find(k => txt === k || txt.startsWith(k + ' ') || txt.startsWith(k + '('));
      if (!key && /\(target .*\)$/.test(txt)) { key = txt; HELP[key] = 'Type today\'s control result for this level. The target mean ± SD is shown in brackets; leave empty if this level was not run.'; }
      const rk = !key && QC.ALL_RULES.find(r => txt === QC.RULES[r].label || txt.startsWith(QC.RULES[r].label + ' '));
      if (rk) { key = txt; HELP[key] = QC.RULES[rk].text + (QC.RULES[rk].kind === 'warning' ? ' Warning only: it never rejects a run on its own.' : ' Untick only if your lab policy does not use this rule.'); }
      if (!key) return;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'hi'; b.textContent = 'i'; b.title = HELP[key]; b.setAttribute('aria-label', 'Help: ' + HELP[key]);
      b.onclick = e => { e.preventDefault(); e.stopPropagation(); const open = b.nextElementSibling && b.nextElementSibling.classList.contains('tip'); document.querySelectorAll('.tip').forEach(t => t.remove()); if (!open) { const t = document.createElement('span'); t.className = 'tip'; t.textContent = HELP[key]; b.after(t); } };
      el.appendChild(b);
    });
  }
  document.addEventListener('click', e => { if (!e.target.closest('.hi')) document.querySelectorAll('.tip').forEach(t => t.remove()); });

  function confirmDel(msg) { return window.confirm(msg); }
  function alertBox(msg) { window.alert(msg); }

  function show(v, arg) {
    document.querySelectorAll('main > section').forEach(s => s.classList.toggle('hide', s.id !== 'v-' + v));
    document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
    views[v](arg); addHelp($('#v-' + v)); location.hash = v; window.scrollTo(0, 0);
  }
  document.querySelectorAll('#tabs button').forEach(b => (b.onclick = () => show(b.dataset.v)));
  document.addEventListener('click', e => {
    const go = e.target.closest('[data-go]'); if (go) { e.preventDefault(); show(go.dataset.go); }
    const act = e.target.closest('[data-act]'); if (act) { const [testId, run] = act.dataset.act.split('|'); show('actions', { testId, run }); }
  });
  const start = (location.hash || '#dash').slice(1);
  show(views[start] ? start : 'dash');
  window.LabQC = { state: () => S, show };
})();
