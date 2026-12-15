/* "QC failed – what now?" step-by-step helper (labtoolsuite.com/qc-failed-what-now/).
   Nothing is uploaded: the record stays in this browser tab until it is printed. Pure data on window.QCFailTool. */
(function (root) {
  'use strict';

  // Rule -> kind of error. Same meaning as the Lab QC engine (js/qc.js RULES texts) and the Westgard multirule.
  const RULES = [
    { id: '1_2s', label: '1-2s', kind: 'warning', text: 'One result outside ±2 SD' },
    { id: '1_3s', label: '1-3s', kind: 'random', text: 'One result outside ±3 SD' },
    { id: 'R_4s', label: 'R-4s', kind: 'random', text: 'In one run, one level above +2 SD and another below −2 SD' },
    { id: '2_2s', label: '2-2s', kind: 'systematic', text: 'Two results in a row beyond the same ±2 SD limit' },
    { id: '4_1s', label: '4-1s', kind: 'systematic', text: 'Four results in a row beyond the same ±1 SD limit' },
    { id: '10x', label: '10x', kind: 'systematic', text: 'Ten results in a row on the same side of the mean' },
    { id: '2of3_2s', label: '2of3-2s', kind: 'systematic', text: '3-level QC: two of three beyond the same ±2 SD limit' },
    { id: '3_1s', label: '3-1s', kind: 'systematic', text: '3-level QC: three in a row beyond the same ±1 SD limit' },
    { id: '6x', label: '6x / 9x', kind: 'systematic', text: '3-level QC: six (or nine) in a row on the same side of the mean' },
  ];

  // What to check, in the order that usually finds the cause fastest for each kind of error.
  const CHECKS = {
    cup: ['Right control, right level, right cup or position', 'Mix-ups are the most common cause of a single wild result.'],
    vial: ['Control material: fresh vial, correctly reconstituted, within open-vial stability', 'An old or badly mixed vial gives wrong results on its own.'],
    sample: ['Sample problems: bubbles, clots, short sample, carry-over', 'Typical cause of one random outlier.'],
    events: ['Anything that changed recently: new reagent or calibrator lot, maintenance, software update, new staff', 'NABL 112A lists "search for recent events" as the first step.'],
    reagent: ['Reagent: lot, expiry, on-board stability, correct storage', 'A drifting or expired reagent shifts all results one way.'],
    calib: ['Calibration: when it was last done, calibrator lot and expiry; recalibrate if due or suspect', 'The usual cause of a shift (systematic error).'],
    env: ['Environment and instrument: temperature, lamp, probe, water quality, error flags', 'NABL 112A: examine environmental conditions.'],
    manual: ["Manufacturer's troubleshooting guide for the analyser and kit", "NABL 112A: refer to the manufacturer's instructions and troubleshooting guide."],
  };
  const ORDER = {
    random: ['cup', 'vial', 'sample', 'env', 'events', 'reagent', 'calib', 'manual'],
    systematic: ['events', 'calib', 'reagent', 'vial', 'env', 'cup', 'manual'],
    warning: ['cup', 'vial', 'sample'],
  };
  const KIND = {
    random: ['Random error', 'Results are scattered: a one-off mistake or an unstable measurement. Look at the sample, the control vial and the instrument first.'],
    systematic: ['Systematic error', 'Results have moved one way (a shift or trend). Look at what changed: calibration, reagent or control lot, maintenance.'],
    warning: ['Warning only', 'A 1-2s result on its own is a warning, not a rejection in the usual multirule. Check the other rules with the other levels and the previous results before you decide.'],
  };

  const api = { RULES, CHECKS, ORDER, KIND, kindOf: ids => (ids.some(id => (RULES.find(r => r.id === id) || {}).kind === 'systematic') ? 'systematic' : ids.some(id => (RULES.find(r => r.id === id) || {}).kind === 'random') ? 'random' : ids.length ? 'warning' : null) };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.QCFailTool = api;
  if (typeof document === 'undefined') return;

  /* ---------------- page wiring ---------------- */
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const S = { step: 0, rules: [], checked: {}, other: '', rerun: '', patients: '', f: {} };
  const STEPS = ['Which rule?', 'Patient results', 'Find the cause', 'Fix and re-run', 'Look back', 'Record'];

  function stepper() {
    return '<ol class="qf-steps" aria-label="Steps">' + STEPS.map((t, i) => `<li class="${i === S.step ? 'on' : i < S.step ? 'done' : ''}"${i === S.step ? ' aria-current="step"' : ''}><span>${i + 1}</span>${t}</li>`).join('') + '</ol>';
  }
  function nav(nextLabel, canNext) {
    return `<div class="acts">${S.step > 0 ? '<button class="btn sec" type="button" data-nav="-1">Back</button>' : ''}${S.step < STEPS.length - 1 ? `<button class="btn pri" type="button" data-nav="1"${canNext ? '' : ' disabled'}>${nextLabel || 'Next'}</button>` : ''}</div>`;
  }

  function body() {
    const kind = api.kindOf(S.rules);
    if (S.step === 0) {
      return `<h2>Which rule did the control break?</h2><p class="mut small">Tick every rule that fired. Not sure? Paste your results into the <a href="../levey-jennings-chart/">free chart maker</a> – it names the rule.</p>
        <div class="qf-opts">${RULES.map(r => `<label class="qf-opt"><input type="checkbox" value="${r.id}"${S.rules.includes(r.id) ? ' checked' : ''}><b>${r.label}</b><span>${esc(r.text)}</span></label>`).join('')}</div>
        ${kind ? `<div class="qf-kind ${kind}"><b>${KIND[kind][0]}</b><p>${KIND[kind][1]}</p></div>` : ''}${nav('Next', !!kind)}`;
    }
    if (S.step === 1) {
      return `<h2>Patient results from this run</h2>
        <div class="qf-kind stop"><b>Check your SOP before you report anything from this run.</b><p>A rejected run means the results may be wrong. Your lab's written procedure decides what happens to patient results until the controls are acceptable again.</p></div>
        <ul class="qf-list"><li>Note the time of the failed run and which patient samples were in it.</li><li>Keep those samples (and any since the last acceptable QC) so they can be re-tested.</li><li>Tell the person in charge (supervisor or the lab's quality contact).</li></ul>${nav('I have done this', true)}`;
    }
    if (S.step === 2) {
      const order = ORDER[kind] || ORDER.random;
      return `<h2>Find the cause first</h2>
        <p class="qf-tip"><b>Don't just run the control again and hope.</b> Repeating without changing anything often "passes" by chance and hides the problem. Work down the list; tick what you checked.</p>
        <div class="qf-opts">${order.map(k => `<label class="qf-opt"><input type="checkbox" data-chk="${k}"${S.checked[k] ? ' checked' : ''}><b>${esc(CHECKS[k][0])}</b><span>${esc(CHECKS[k][1])}</span></label>`).join('')}</div>
        <label for="qfOther" class="qf-lab">What did you find? (cause, or "not found yet")</label><textarea id="qfOther" rows="3">${esc(S.other)}</textarea>${nav('Next', true)}`;
    }
    if (S.step === 3) {
      return `<h2>Fix it, then re-run the controls</h2>
        <ul class="qf-list"><li>Correct what you found (new vial, recalibration, new reagent, maintenance…).</li><li>Re-run <b>all</b> control levels, not only the one that failed.</li><li>Check the new results against the same rules. Only continue when they pass.</li><li>Still failing? Go back one step, or call the analyser's service – write down that you did.</li></ul>
        <label for="qfRerun" class="qf-lab">Re-run results (each level) and verdict</label><textarea id="qfRerun" rows="3" placeholder="e.g. L1 101 (Pass), L2 250 (Pass)">${esc(S.rerun)}</textarea>${nav('Next', true)}`;
    }
    if (S.step === 4) {
      return `<h2>Look back at patient results</h2>
        <p>Were patient results for this test reported since the last acceptable QC?</p>
        <ul class="qf-list"><li>If <b>yes</b>: following your SOP, re-test the kept samples and compare. Where a result changed in a way that matters, issue a corrected report and record who was told.</li><li>If <b>no</b>: write that down – it is part of the record.</li></ul>
        <label for="qfPat" class="qf-lab">What you did about patient results</label><textarea id="qfPat" rows="3" placeholder="e.g. 12 samples re-tested, 0 corrected reports">${esc(S.patients)}</textarea>${nav('Make the record', true)}`;
    }
    const fld = (id, label, ph) => `<div><label class="qf-lab" for="${id}">${label}</label><input id="${id}" value="${esc(S.f[id] || '')}" placeholder="${ph || ''}"></div>`;
    return `<h2>Your corrective-action record</h2><p class="mut small noprint">Fill in what you know and print it or save it as PDF. Nothing leaves this page.</p>
      <div class="qf-form noprint">${fld('fDate', 'Date and time of the failed run', '15-12-2026 08:10')}${fld('fTest', 'Test and analyser', 'Glucose – Erba XL-200')}${fld('fLot', 'Control material and lot', 'Bio-Rad Lyphochek, lot 45210')}${fld('fBy', 'Done by', 'Initials')}${fld('fRev', 'Reviewed by', 'Supervisor')}</div>
      <div class="qf-rec" id="qfRec"></div>
      <div class="acts noprint"><button class="btn sec" type="button" data-nav="-1">Back</button><button class="btn pri" type="button" id="qfPrint">Print / save as PDF</button><button class="btn sec" type="button" id="qfNew">Start a new one</button></div>`;
  }

  function record() {
    const kind = api.kindOf(S.rules);
    const rules = S.rules.map(id => RULES.find(r => r.id === id).label).join(', ') || '–';
    const checked = Object.keys(S.checked).filter(k => S.checked[k]).map(k => CHECKS[k][0]);
    const row = (k, v) => `<tr><th>${k}</th><td>${v ? esc(v).replace(/\n/g, '<br>') : '<span class="mut">–</span>'}</td></tr>`;
    return `<table class="t qf-rt"><tbody>${row('Date / time of failed run', S.f.fDate)}${row('Test / analyser', S.f.fTest)}${row('Control material / lot', S.f.fLot)}
      ${row('Rule(s) broken', rules + (kind ? ' – ' + KIND[kind][0].toLowerCase() : ''))}${row('Checked', checked.join('\n'))}${row('Cause found', S.other)}
      ${row('Re-run results', S.rerun)}${row('Patient results', S.patients)}${row('Done by', S.f.fBy)}${row('Reviewed by', S.f.fRev)}</tbody></table>
      <p class="small mut">Made with the free "QC failed – what now?" helper at labtoolsuite.com. Your laboratory remains responsible for QC decisions.</p>`;
  }

  function draw() {
    const el = $('#qf');
    el.innerHTML = stepper() + `<div class="card qf-card">${body()}</div>`;
    el.querySelectorAll('[data-nav]').forEach(b => b.onclick = () => { save(); S.step = Math.max(0, Math.min(STEPS.length - 1, S.step + Number(b.dataset.nav))); draw(); el.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    el.querySelectorAll('.qf-opts input[value]').forEach(c => c.onchange = () => { S.rules = [...el.querySelectorAll('.qf-opts input[value]:checked')].map(x => x.value); draw(); });
    el.querySelectorAll('[data-chk]').forEach(c => c.onchange = () => { S.checked[c.dataset.chk] = c.checked; });
    if (S.step === STEPS.length - 1) {
      const upd = () => { save(); $('#qfRec').innerHTML = record(); };
      el.querySelectorAll('.qf-form input').forEach(i => i.oninput = upd); upd();
      $('#qfPrint').onclick = () => { upd(); window.print(); };
      $('#qfNew').onclick = () => { Object.assign(S, { step: 0, rules: [], checked: {}, other: '', rerun: '', patients: '', f: {} }); draw(); };
    }
  }
  function save() {
    const v = id => { const e = document.getElementById(id); return e ? e.value : null; };
    if (v('qfOther') != null) S.other = v('qfOther');
    if (v('qfRerun') != null) S.rerun = v('qfRerun');
    if (v('qfPat') != null) S.patients = v('qfPat');
    ['fDate', 'fTest', 'fLot', 'fBy', 'fRev'].forEach(k => { if (v(k) != null) S.f[k] = v(k); });
  }
  draw();
})(typeof window !== 'undefined' ? window : globalThis);
