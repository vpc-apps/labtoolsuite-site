/* Lab QC – setup wizard ("Add a test"): machine → tests → control → targets → rules & schedule.
   Saves the draft as you go (resume later), lets you finish with some targets missing (those tests stay in Learning). */
import { R } from '../repo.js';
import * as D from '../domain.js';
import { QC } from '../engine.js';
import { esc, $, $$, fmtDate, fmtNum, localDate, parseNum, uid, debounce, plural, WEEKDAYS } from '../util.js';
import { I, chip, ring, learnChip, toast, whyLink, confirmBox, fieldError } from '../ui.js';
import { ljSvg } from '../chart.js';
import { askSetupRating } from './cloud.js';
import { upgradeCard, showLimit } from './plan.js';

const STEPS = ['Machine', 'Tests', 'Control', 'Targets', 'Rules'];
const SAMPLE_Z = [0.3, -0.6, 0.9, -0.2, 1.3, 0.1, -1.1, 0.5];

function freshState() {
  const ms = R.db.machines;
  return {
    v: 1, step: 0,
    machine: ms.length ? { mode: 'existing', id: ms[ms.length - 1].id, maker: '', model: '', nickname: '' } : { mode: 'new', id: '', maker: '', model: '', nickname: '' },
    tests: [], search: '',
    control: { reuseLotId: '', brand: '', product: '', lotNo: '', expiry: '', preset: 'na', levels: ['Normal', 'Abnormal'] },
    targets: { src: 'insert', k: 2, rows: {} },
    rules: { mode: 'rec', custom: QC.DEFAULT_RULES.slice() },
    schedule: { type: 'daily', days: [1, 2, 3, 4, 5, 6] },
    tea: '',
  };
}

export function render(main, params, ctx) {
  if (!R.lab) { ctx.go('welcome'); return; }
  // only admins and supervisors add tests and machines; plan limits stop NEW tests (existing ones keep working)
  const gate = !R.canManage()
    ? `<div class="note grey">${I('lock')}<span>Only an admin or supervisor can add tests and machines. Your role: technician – you can enter QC, record fixes and mark “not run”.</span></div>`
    : !R.canAdd('tests').ok ? upgradeCard(R.canAdd('tests').title, esc(R.canAdd('tests').text), R.canAdd('tests').upgradeTo) : '';
  if (gate) {
    main.innerHTML = `<div class="pg narrow"><div class="pg-head"><div><div class="hello">Add a test</div><h1 class="pg-t">Add tests and machines</h1></div></div>${gate}<div class="row" style="margin-top:14px"><a class="btn sec" href="#/today">Back to Today</a></div></div>`;
    return;
  }
  const draft = R.db.meta.wizardDraft;
  const st = draft && draft.v === 1 ? JSON.parse(JSON.stringify(draft)) : freshState();
  const then = params.q && params.q.then;
  let finished = false;   // a draft save still waiting in the debounce must not bring the draft back after Finish
  const persist = debounce(() => { if (!finished) R.setMeta({ wizardDraft: st }); }, 250);
  const fmt = R.fmt(), units = R.lab.units;

  const machineName = () => {
    if (st.machine.mode === 'existing') { const m = R.machine(st.machine.id); return m ? m.name : ''; }
    return (st.machine.nickname || [st.machine.maker === 'Other' ? '' : st.machine.maker, st.machine.model].filter(Boolean).join(' ')).trim();
  };
  const levels = () => {
    if (st.control.reuseLotId) { const l = R.lot(st.control.reuseLotId); return l ? l.levels.map(x => x.name) : []; }
    return st.control.levels.map(s => s.trim()).filter(Boolean);
  };
  const rowKey = (ti, li) => ti + '|' + li;
  const rowCalc = (ti, li) => { const r = st.targets.rows[rowKey(ti, li)]; if (!r || (!r.lo && !r.hi)) return null; return D.insertToTarget(r.m, r.lo, r.hi, st.targets.k); };
  const testDone = ti => levels().every((_, li) => { const c = rowCalc(ti, li); return c && c.ok; });

  function draw() {
    persist();
    const s = st.step;
    main.innerHTML = `<div class="wz"><header class="wz-top"><div class="wtl"><button class="icon-btn" id="wzClose" aria-label="Close set-up">${I('x')}</button>Add a test</div>
      <div class="stepper" aria-label="Steps">${STEPS.map((t, i) => `${i ? `<span class="stp-l ${i <= s ? 'done' : ''}"></span>` : ''}<span class="stp ${i < s ? 'done' : i === s ? 'cur' : ''}" ${i === s ? 'aria-current="step"' : ''}><span class="n">${i < s ? I('check', 'xs') : i + 1}</span>${t}</span>`).join('')}</div>
      <div class="tr"><button class="btn ghost" id="wzLater">Save and finish later</button></div></header>
      <div class="wz-prog"><i style="width:${(s + 1) / 5 * 100}%"></i></div>
      <div class="wz-mstep"><span>Step <b>${s + 1} of 5</b> · ${STEPS[s]}</span><span>${s < 4 ? 'Next: ' + STEPS[s + 1] : 'Last step'}</span></div>
      <div class="wz-body"><div><span class="eyebrow">Step ${s + 1} of 5</span>${[stepMachine, stepTests, stepControl, stepTargets, stepRules][s]()}</div>
      <aside class="prev" aria-label="Live preview"><div class="cap">${I('eye', 'sm')}Live preview · on Today</div><div class="card ptc" id="ptc">${preview()}</div>
        ${s === 3 ? `<div class="card tipcard">${I('info')}<span>Insert ranges are wide (they cover many labs). Use them as temporary targets now and lock in your own after 20 runs on 10 or more days.</span></div>` : `<div class="card tipcard">${I('info')}<span>Tip: avoid changing the control lot on the same day as a reagent lot.</span></div>`}</aside></div>
      <footer class="wz-foot"><button class="btn sec" id="wzBack" ${s === 0 ? 'disabled' : ''}>${I('chev-l')}Back</button><span class="help" id="wzErr" style="color:var(--stop)"></span>
        <button class="btn pri" id="wzNext">${s < 4 ? 'Continue: ' + STEPS[s + 1] + ' ' + I('chev-r') : I('check') + 'Done – enter today\'s QC'}</button></footer></div>`;
    bind();
  }

  /* ----- step 1: machine ----- */
  function stepMachine() {
    const ms = R.db.machines;
    const m = st.machine;
    return `<h1 class="wz-q">Which machine runs this test?</h1><div class="wz-ctx">The analyser or instrument. ${whyLink('today', '')}</div>
      ${ms.length ? `<div class="mcards" role="radiogroup" aria-label="Machine">${ms.map(x => `<button class="choice ${m.mode === 'existing' && m.id === x.id ? 'on' : ''}" role="radio" aria-checked="${m.mode === 'existing' && m.id === x.id}" data-mid="${esc(x.id)}"><span class="ci">${I('cpu', 'lg')}</span><b>${esc(x.name)}</b><span class="d">${plural(D.testsOfMachine(R.db, x.id).length, 'test')}</span><span class="radio"></span></button>`).join('')}
        <button class="choice ${m.mode === 'new' ? 'on' : ''}" role="radio" aria-checked="${m.mode === 'new'}" data-mid="new"><span class="ci g">${I('plus', 'lg')}</span><b>Another machine</b><span class="d">Add a new analyser</span><span class="radio"></span></button></div>` : ''}
      ${m.mode === 'new' ? `<div class="card wzcard" style="margin-top:16px"><h3>${I('cpu', 'sm')}New machine</h3>
        <div class="field"><span class="lbl">Make</span><div class="tchips" role="radiogroup" aria-label="Make">${D.MACHINE_MAKERS.map(x => `<button class="tchip ${m.maker === x ? 'on' : ''}" role="radio" aria-checked="${m.maker === x}" data-maker="${esc(x)}">${esc(x)}</button>`).join('')}</div></div>
        <div class="grid2" style="margin-top:14px"><div class="field"><label for="mModel">Model</label><input class="inp" id="mModel" value="${esc(m.model)}" placeholder="e.g. XL-200, XN-350, BS-240" list="modelList"><datalist id="modelList">${['XL-200', 'XL-640', 'EM-360', 'BS-240', 'BS-480', 'cobas c 311', 'AU480', 'XN-350', 'XN-550', 'XP-100', 'Architect c4000', 'Catalyst One', 'ProCyte Dx'].map(x => `<option value="${x}">`).join('')}</datalist></div>
        <div class="field"><label for="mNick">Nickname <span class="muted" style="font-weight:500">(optional)</span></label><input class="inp" id="mNick" value="${esc(m.nickname)}" placeholder="e.g. Chem analyser 1"></div></div>
        <p class="help" style="margin-top:10px">Shown on Today as <b id="mPrev">${esc(machineName() || '…')}</b>.</p></div>` : ''}`;
  }

  /* ----- step 2: tests ----- */
  function stepTests() {
    const q = st.search.trim().toLowerCase();
    const chosen = new Set(st.tests.map(t => t.name.toLowerCase()));
    const lab = R.lab;
    const groups = {};
    for (const p of D.TEST_PRESETS) (groups[p[3]] = groups[p[3]] || []).push(p);
    const list = q ? D.TEST_PRESETS.filter(p => p[0].toLowerCase().includes(q)) : D.TOP_TESTS.map(n => D.TEST_PRESETS.find(p => p[0] === n));
    const existing = st.machine.mode === 'existing' ? D.testsOfMachine(R.db, st.machine.id).map(t => t.name.toLowerCase()) : [];
    return `<h1 class="wz-q">Which tests do you run QC for on this machine?</h1><div class="wz-ctx"><span class="chip neutral">${I('cpu')}${esc(machineName())}</span> Choose several at once. Units follow your country (${lab.units === 'SI' ? 'SI' : 'conventional'}) and can be edited.</div>
      <p class="help wz-quant" data-quant>${I('info', 'xs')} Lab QC is for quantitative tests (numeric results). Qualitative QC (positive/negative controls, dipsticks, titres, blood grouping) is not supported yet.</p>
      <div class="card wzcard"><div class="field"><label for="tSearch">Search tests</label><input class="inp" id="tSearch" value="${esc(st.search)}" placeholder="Type to search, e.g. ALT, TSH, WBC" autocomplete="off"></div>
        <div class="tchips" style="margin-top:12px" role="group" aria-label="Common tests">${list.map(p => `<button class="tchip ${chosen.has(p[0].toLowerCase()) ? 'on' : ''}" aria-pressed="${chosen.has(p[0].toLowerCase())}" data-tn="${esc(p[0])}" ${existing.includes(p[0].toLowerCase()) ? 'disabled title="Already on this machine"' : ''}>${chosen.has(p[0].toLowerCase()) ? I('check', 'sm') : I('plus', 'sm')}${esc(p[0])}</button>`).join('')}
          ${q && !list.some(p => p[0].toLowerCase() === q) ? `<button class="tchip" data-custom>${I('plus', 'sm')}Add “${esc(st.search.trim())}”</button>` : ''}</div>
        ${!q ? `<div class="row" style="margin-top:12px"><button class="btn sec sm" data-panel>${I('grid', 'sm')}Haematology panel (${D.HAEM_PANEL.length} parameters)</button><span class="help">or search for any other test</span></div>` : ''}</div>
      ${st.tests.length ? `<div class="card wzcard"><h3>${I('flask', 'sm')}${plural(st.tests.length, 'test')} selected</h3><div class="sel-tests">${st.tests.map((t, i) => `<div class="sel-test"><b>${esc(t.name)}</b><input class="inp" data-unit="${i}" value="${esc(t.unit)}" aria-label="Unit for ${esc(t.name)}" placeholder="unit"><button class="icon-btn" data-rm="${i}" aria-label="Remove ${esc(t.name)}">${I('x')}</button></div>`).join('')}</div>
        ${st.tests.length > 6 ? `<p class="help" style="margin-top:10px">${I('grid', 'xs')} More than 6 parameters: Today shows one panel card for this machine and entry opens as a grid.</p>` : ''}</div>` : ''}`;
  }

  /* ----- step 3: control ----- */
  function stepControl() {
    const c = st.control;
    const lotsOnMachine = st.machine.mode === 'existing' ? R.db.lots.filter(l => l.machineId === st.machine.id && l.status !== 'retired') : [];
    return `<h1 class="wz-q">Which control do you use?</h1><div class="wz-ctx"><span class="chip neutral">${I('cpu')}${esc(machineName())}</span><span class="chip neutral">${I('flask')}${esc(st.tests.map(t => t.name).slice(0, 3).join(', '))}${st.tests.length > 3 ? ' +' + (st.tests.length - 3) : ''}</span> ${whyLink('lots', '')}</div>
      ${lotsOnMachine.length ? `<div class="card wzcard"><h3>${I('vial', 'sm')}Use a control already on this machine?</h3><div class="mcards">${lotsOnMachine.map(l => `<button class="choice ${c.reuseLotId === l.id ? 'on' : ''}" data-reuse="${esc(l.id)}"><span class="ci">${I('vial', 'lg')}</span><b>Lot ${esc(l.lotNo || '–')}</b><span class="d">${esc([l.brand, l.product].filter(Boolean).join(' '))} · ${plural(l.levels.length, 'level')}${l.expiry ? ' · exp ' + esc(fmtDate(l.expiry, fmt)) : ''}</span><span class="radio"></span></button>`).join('')}
        <button class="choice ${!c.reuseLotId ? 'on' : ''}" data-reuse=""><span class="ci g">${I('plus', 'lg')}</span><b>A new control lot</b><span class="d">Enter brand, lot and expiry</span><span class="radio"></span></button></div></div>` : ''}
      ${!c.reuseLotId ? `<div class="card wzcard"><h3>${I('vial', 'sm')}Control material</h3>
        <div class="field"><span class="lbl">Brand</span><div class="tchips" role="radiogroup" aria-label="Brand">${D.CONTROL_BRANDS.map(b => `<button class="tchip ${c.brand === b ? 'on' : ''}" role="radio" aria-checked="${c.brand === b}" data-brand="${esc(b)}">${esc(b)}</button>`).join('')}</div></div>
        <div class="grid3" style="margin-top:14px"><div class="field"><label for="cProd">Product <span class="muted" style="font-weight:500">(optional)</span></label><input class="inp" id="cProd" value="${esc(c.product)}" placeholder="e.g. Lyphochek Assayed"></div>
          <div class="field"><label for="cLot">Lot number</label><input class="inp" id="cLot" value="${esc(c.lotNo)}" placeholder="e.g. 4521" autocomplete="off"></div>
          <div class="field"><label for="cExp">Expiry date</label><input class="inp" type="date" id="cExp" value="${esc(c.expiry)}"></div></div>
        ${D.lotExpiredOn(c.expiry, localDate()) ? `<div class="note stop" style="margin-top:12px" id="cExpNote" role="alert">${I('triangle')}<div><b>This lot expired on ${esc(fmtDate(c.expiry, fmt))}.</b> Check the date on the bottle. Results on an expired control are not reliable – use a lot that is in date. If you must set it up anyway, say why (kept in the audit log):<div class="tags" style="margin-top:8px" role="group" aria-label="Reason for an expired lot">${['Expiry date entered wrong – will correct', 'Entering past results only', 'Approved by supervisor'].map(r => `<button type="button" class="tag ${c.expiredReason === r ? 'on' : ''}" aria-pressed="${c.expiredReason === r}" data-expr="${esc(r)}">${esc(r)}</button>`).join('')}</div></div></div>` : ''}
        <div class="field" style="margin-top:16px"><span class="lbl">Levels</span><div class="tchips" role="radiogroup" aria-label="Levels">${D.LEVEL_PRESETS.map(p => `<button class="tchip ${c.preset === p.id ? 'on' : ''}" role="radio" aria-checked="${c.preset === p.id}" data-preset="${p.id}">${esc(p.label)}</button>`).join('')}</div>
          <div class="lvnames">${c.levels.map((n, i) => `<input class="inp" data-lvn="${i}" value="${esc(n)}" aria-label="Level ${i + 1} name">`).join('')}</div>
          ${c.levels.length >= 3 ? `<span class="help">${I('info', 'xs')} 3 levels: the 3-level rule set (1-3s, 2of3-2s, R-4s, 9x within each level) is chosen automatically.</span>` : ''}</div></div>` : ''}`;
  }

  /* ----- step 4: targets ----- */
  function stepTargets() {
    const t = st.targets, lv = levels();
    if (t.src === 'copy') t.src = 'insert';            // old drafts: "Copy from previous lot" was removed (Stage A #3)
    const card = (id, ic, cls, title, d, dis) => `<button class="choice ${t.src === id ? 'on' : ''}" role="radio" aria-checked="${t.src === id}" data-src="${id}" ${dis ? 'disabled style="opacity:.6"' : ''}><span class="ci ${cls}">${I(ic, 'lg')}</span><span><b>${title}</b><br><span class="d">${d}</span></span><span class="radio"></span></button>`;
    let body = '';
    if (t.src === 'insert') {
      const detailed = st.tests.length <= 2 && lv.length <= 3;
      body = `<div class="srchead"><b>From the bottle insert</b><div class="row"><span class="help">The insert range is</span><div class="seg" id="kseg" role="group" aria-label="Insert range width"><button data-k="2" class="${t.k === 2 ? 'on' : ''}">± 2 SD</button><button data-k="3" class="${t.k === 3 ? 'on' : ''}">± 3 SD</button></div></div></div>
        ${detailed ? st.tests.map((x, ti) => lv.map((n, li) => trowDetailed(x, ti, n, li)).join('')).join('') : trowsCompact(lv)}
        <details class="adv paste"><summary><span style="display:inline-flex;gap:8px;align-items:center">${I('clipboard-paste', 'sm')}Paste from the insert or Excel</span>${I('chev-d')}</summary><div><p class="help" style="margin-bottom:8px">One row per test and level, in the order shown above: <code>mean low high</code> (tabs, spaces or semicolons). The mean may be left out: <code>low high</code>.</p><textarea class="inp" id="pasteBox" rows="4" placeholder="100\t94\t106\n250\t238\t262"></textarea><button class="btn sec sm" id="pasteGo" style="margin-top:8px">Fill the rows</button></div></details>
        <p class="help" style="margin-top:12px">${I('check-circle', 'xs')} Each row is saved as you type. Rows left empty have no QC limits: their runs are recorded but not evaluated until you add the insert range.</p>
        ${haem() ? `<div class="note info" style="margin-top:10px" data-haemnote>${I('info')}<span>Blood-count (haematology) controls have a short shelf life (about 30 to 60 days), so most labs use the assayed bottle-insert values and watch their own CV. Type the insert values for every parameter.</span></div>` : ''}`;
    } else if (t.src === 'learn') {
      body = `<div class="learnbox"><div>${ring(0, 20, 64, 6, '0/20', '#64748B', '#E2E8F0')}</div><div><b style="font-size:16px">We learn your targets from your own runs</b><p class="muted" style="margin-top:4px">Enter QC as usual. After ${D.ownTargetNeed(R.db).runs} runs on at least ${D.ownTargetNeed(R.db).days} different days we show “Your own targets are ready – review and lock them in”.</p></div></div>
        <div class="bigwarn">${I('triangle', 'lg')}<span>Until then results are recorded but NOT evaluated: Lab QC cannot accept these runs, so use your SOP's interim limits before reporting patients. Add the insert range to check from day 1.${haem() ? ' Blood-count controls usually expire before 20 runs on 10 days – use the bottle insert.' : ''}</span></div>
        <div class="row" style="margin-top:14px"><button class="btn sec sm" data-sw="insert">${I('file', 'sm')}Add the insert range too</button></div>`;
    }
    return `<h1 class="wz-q">Where do your target values come from?</h1>
      <div class="wz-ctx"><span class="chip neutral">${I('cpu')}${esc(machineName())}</span><span class="chip neutral">${I('vial')}lot ${esc(lotNo())}</span>${whyLink('targets', '')}</div>
      <div class="src" role="radiogroup" aria-label="Target source">${card('insert', 'file', '', 'Bottle insert (recommended)', 'Type the mean and range printed on the insert. Checks start today.')}${card('learn', 'trend', 'v', 'Learn from my runs', 'Not evaluated until 20 runs on 10 days – use only with interim limits from your SOP.')}</div>
      <p class="help" style="margin-top:8px">${I('info', 'xs')} A new lot of a test you already have? Open the test and choose <b>New control lot</b>: it runs next to the old lot (crossover) – free on every plan.</p>
      <div class="card srcbody" id="srcBody">${body}</div>`;
  }
  const haem = () => st.tests.some(t => { const p = D.TEST_PRESETS.find(x => x[0].toLowerCase() === String(t.name || '').toLowerCase()); return p && p[3] === 'Haematology'; });
  const lotNo = () => { if (st.control.reuseLotId) { const l = R.lot(st.control.reuseLotId); return l ? l.lotNo : ''; } return st.control.lotNo || '–'; };
  function trowDetailed(x, ti, n, li) {
    const r = st.targets.rows[rowKey(ti, li)] || {};
    const c = rowCalc(ti, li);
    return `<div class="trow ${c && c.ok ? 'saved' : ''}" data-row="${rowKey(ti, li)}"><div><h4>${esc(x.name)} · ${esc(D.levelLabel({ name: n }, li))}<span class="help">${esc(x.unit)}${c && c.ok ? ' · ' + I('check', 'xs') + ' saved' : ''}</span></h4>
      <div class="ins"><div class="field"><label for="m-${ti}-${li}">Mean</label><input class="inp" id="m-${ti}-${li}" data-f="m" inputmode="decimal" value="${esc(r.m || '')}"></div><div class="field"><label for="lo-${ti}-${li}">Range low</label><input class="inp" id="lo-${ti}-${li}" data-f="lo" inputmode="decimal" value="${esc(r.lo || '')}"></div><div class="field"><label for="hi-${ti}-${li}">Range high</label><input class="inp" id="hi-${ti}-${li}" data-f="hi" inputmode="decimal" value="${esc(r.hi || '')}"></div></div>
      <div class="maths" data-out>${mathsHtml(c, x.unit)}</div></div><div class="minilj"><span class="cap">How your chart will look</span><div data-lj>${c && c.ok ? miniChart(c) : '<div class="nolim" style="margin:0">' + I('chart', 'sm') + '<span>Type the range to see the chart.</span></div>'}</div></div></div>`;
  }
  function trowsCompact(lv) {
    return `<div class="tw"><table class="t" id="compactT"><thead><tr><th>Test · level</th><th>Mean</th><th>Low</th><th>High</th><th>SD</th></tr></thead><tbody>${st.tests.map((x, ti) => lv.map((n, li) => {
      const r = st.targets.rows[rowKey(ti, li)] || {}, c = rowCalc(ti, li);
      return `<tr data-row="${rowKey(ti, li)}"><td class="nowrap"><b>${esc(x.name)}</b> · ${esc(n)}</td>${['m', 'lo', 'hi'].map(f => `<td><input class="inp" style="height:40px;width:96px;text-align:right" data-f="${f}" inputmode="decimal" value="${esc(r[f] || '')}" aria-label="${esc(x.name)} ${esc(n)} ${f === 'm' ? 'mean' : f === 'lo' ? 'low' : 'high'}"></td>`).join('')}<td class="nowrap" data-out>${c ? (c.ok ? `<b>${fmtNum(c.sd, c.mean, true)}</b> ${c.notes.length > (r.m ? 0 : 1) ? `<span class="duptag" title="${esc(c.notes.join(' '))}">uneven</span>` : ''}` : `<span class="flagtag" title="${esc(c.err)}">check</span>`) : '<span class="muted">–</span>'}</td></tr>`;
    }).join('')).join('')}</tbody></table></div>`;
  }
  function mathsHtml(c, unit) {
    if (!c) return `<span class="help">SD = (high − low) ÷ ${2 * st.targets.k} for a ±${st.targets.k} SD range.</span>`;
    if (!c.ok) return `<div class="wn-note err-note" style="margin:0">${I('triangle', 'sm')}<span>${esc(c.err)}</span></div>`;
    return `<div class="eq">SD = (${fmtNum(c.hi, c.mean)} − ${fmtNum(c.lo, c.mean)}) ÷ ${2 * c.k} = <b>${fmtNum(c.sd, c.mean, true)}</b> ${esc(unit || '')}</div><div class="help">CV = ${fmtNum(c.sd, c.mean, true)} ÷ ${fmtNum(c.mean, c.mean)} × 100 = ${c.cv.toFixed(1)}% · warning line ${fmtNum(c.mean - 2 * c.sd, c.mean)}–${fmtNum(c.mean + 2 * c.sd, c.mean)} · stop line ${fmtNum(c.mean - 3 * c.sd, c.mean)}–${fmtNum(c.mean + 3 * c.sd, c.mean)}</div>
      <div class="tt">${I('clock', 'xs')}Temporary target from insert – switch to your own targets after 20 runs on 10+ days</div>${c.notes.map(n => `<div class="wn-note">${I('info', 'sm')}<span>${esc(n)}</span></div>`).join('')}`;
  }
  const miniChart = c => ljSvg({ W: 300, H: 170, inset: 10, pad: { l: 42, r: 40, t: 10, b: 10 }, mean: c.mean, sd: c.sd, pts: SAMPLE_Z.map(z => ({ z, s: 'pass' })), aria: 'Example chart with these limits' });

  /* ----- step 5: rules & schedule ----- */
  function stepRules() {
    const nl = levels().length;
    const rec = nl >= 3 ? QC.THREE_LEVEL_RULES : QC.DEFAULT_RULES;
    const r = st.rules, sc = st.schedule;
    return `<h1 class="wz-q">How strict should the checks be?</h1><div class="wz-ctx">${plural(nl, 'level')} · ${esc(st.tests.map(t => t.name).slice(0, 4).join(', '))}${st.tests.length > 4 ? '…' : ''} ${whyLink('rules', '')}</div>
      <div class="card wzcard"><h3>${I('shield', 'sm')}Recommended for ${nl >= 3 ? '3 levels' : nl === 1 ? '1 level' : '2 levels'}</h3>
        <ul class="rules-list">${rec.map(x => `<li>${chip(QC.RULES[x].kind === 'warning' ? 'warn' : 'stop', QC.RULES[x].label, 'sm')}<span>${esc(D.RULE_SENTENCES[x])}</span></li>`).join('')}</ul>
        <details class="adv" ${r.mode === 'custom' ? 'open' : ''}><summary>Customise the rules ${I('chev-d')}</summary><div>
          <div class="seg" id="rmode" style="margin-bottom:10px"><button data-rm="rec" class="${r.mode === 'rec' ? 'on' : ''}">Use recommended</button><button data-rm="custom" class="${r.mode === 'custom' ? 'on' : ''}" ${R.can('perTestRules') ? '' : 'disabled'}>Choose my own</button></div>${R.can('perTestRules') ? '' : '<p class="help">Choosing your own rules per test is part of Lab and Lab Plus. The recommended rules (all rules, 2 and 3 levels) are free on every plan.</p>'}
          ${r.mode === 'custom' ? `<div class="cbgrid">${QC.ALL_RULES.map(x => `<button type="button" class="cb ${r.custom.includes(x) ? 'on' : ''}" data-rule="${x}" aria-pressed="${r.custom.includes(x)}"><span class="tick">${I('check')}</span><b>${QC.RULES[x].label}</b>&nbsp;<span class="muted" style="font-size:13px">${QC.RULES[x].kind === 'warning' ? 'warning' : 'stop'}</span></button>`).join('')}</div>` : ''}</div></details></div>
      <div class="card wzcard"><h3>${I('calendar', 'sm')}How often do you run QC? ${whyLink('schedule', '')}</h3>
        <div class="seg" id="sched" role="radiogroup" aria-label="Schedule">${[['daily', 'Daily'], ['shift', 'Every shift'], ['weekly', 'Weekly'], ['custom', 'Custom days']].map(([id, n]) => `<button data-sc="${id}" role="radio" aria-checked="${sc.type === id}" class="${sc.type === id ? 'on' : ''}">${n}</button>`).join('')}</div>
        <p class="help" style="margin-top:8px">${sc.type === 'daily' ? 'Due every lab day (closed days are skipped).' : sc.type === 'shift' ? 'Due once per shift (' + esc((R.lab.shifts || D.DEFAULT_SHIFTS).map(x => x.name).join(', ')) + '). Edit shifts in Settings.' : sc.type === 'weekly' ? 'Due once a week. Other days are never shown as missed.' : 'Due only on the days you pick.'}</p>
        ${sc.type === 'custom' ? `<div class="daysel" role="group" aria-label="Days">${[1, 2, 3, 4, 5, 6, 0].map(d => `<button data-day="${d}" class="${sc.days.includes(d) ? 'on' : ''}" aria-pressed="${sc.days.includes(d)}">${WEEKDAYS[d]}</button>`).join('')}</div>` : ''}</div>
      <details class="adv"><summary>Advanced (optional) ${I('chev-d')}</summary><div><div class="field" style="max-width:320px"><label for="tea">Allowable total error, TEa %</label><input class="inp" id="tea" inputmode="decimal" value="${esc(st.tea)}" placeholder="e.g. 10"><span class="help">Used later for sigma metrics. Leave empty if you do not use it.</span></div></div></details>`;
  }

  function preview() {
    const name = st.tests[0] ? st.tests[0].name + (st.tests.length > 1 ? ' +' + (st.tests.length - 1) : '') : 'Your test';
    const lv = levels();
    const ti = 0;
    const has = st.targets.src === 'insert' && st.tests.length && lv.some((_, li) => { const c = rowCalc(ti, li); return c && c.ok; });
    let rows = '';
    if (st.step >= 3 && st.tests.length) {
      rows = lv.map((n, li) => { const c = st.targets.src === 'insert' ? rowCalc(ti, li) : null; return c && c.ok ? `<dt>${esc(n)}</dt><dd>${fmtNum(c.mean, c.mean)} ± ${fmtNum(c.sd, c.mean)}</dd><dt style="padding-left:10px">warning line</dt><dd>${fmtNum(c.mean - 2 * c.sd, c.mean)}–${fmtNum(c.mean + 2 * c.sd, c.mean)}</dd>` : `<dt>${esc(n)}</dt><dd style="color:var(--mut)">no target – learning</dd>`; }).join('');
      rows += `<dt>Targets from</dt><dd>${st.targets.src === 'insert' ? 'Bottle insert (temporary)' : 'Your runs'}</dd>`;
    }
    const done = st.tests.filter((_, i) => testDone(i)).length;
    return `<div class="row"><b>${esc(name)}</b>${chip('due')}</div><div class="help">${esc(machineName() || 'Machine')} · lot ${esc(lotNo())} · ${st.step >= 4 ? esc(D.scheduleText({ schedule: st.schedule }, R.lab)) : 'Daily'}</div>
      ${st.step >= 3 && !has ? `<div style="margin-top:10px">${learnChip(0, 20)}</div>` : ''}
      ${rows ? `<dl>${rows}</dl>` : ''}
      ${st.step >= 3 && st.tests.length > 1 && st.targets.src === 'insert' ? `<p class="help" style="margin-top:10px">${done} of ${st.tests.length} tests have all targets.</p>` : ''}
      ${st.step < 3 ? `<p class="help" style="margin-top:10px">${plural(st.tests.length, 'test')} · ${plural(lv.length, 'level')}</p>` : ''}`;
  }

  /* ----- events ----- */
  function bind() {
    const err = $('#wzErr', main);
    $('#wzClose', main).onclick = async () => { persist(); await R.setMeta({ wizardDraft: st.tests.length || st.step ? st : null }); ctx.go('today'); };
    $('#wzLater', main).onclick = async () => { await R.setMeta({ wizardDraft: st }); toast('Saved. Resume from Today whenever you like.'); ctx.go('today'); };
    $('#wzBack', main).onclick = () => { if (st.step > 0) { st.step--; draw(); window.scrollTo(0, 0); } };
    $('#wzNext', main).onclick = () => {
      const lim = limitAt(st.step); if (lim) { err.textContent = lim.title + '.'; showLimit(lim); return; }
      badEl = null; const e = validate(); if (e) { err.textContent = e; if (badEl) fieldError(badEl, e); return; }   // #23: also at the field
      if (st.step < 4) { st.step++; draw(); window.scrollTo(0, 0); } else finish();
    };
    const s = st.step;
    if (s === 0) {
      $$('[data-mid]', main).forEach(b => b.onclick = () => { if (b.dataset.mid === 'new') st.machine.mode = 'new'; else { st.machine.mode = 'existing'; st.machine.id = b.dataset.mid; } draw(); });
      $$('[data-maker]', main).forEach(b => b.onclick = () => { st.machine.maker = b.dataset.maker; draw(); const mm = $('#mModel', main); if (mm) mm.focus(); });
      const mm = $('#mModel', main), mn = $('#mNick', main);
      const upd = () => { st.machine.model = mm.value; st.machine.nickname = mn.value; $('#mPrev', main).textContent = machineName() || '…'; $('#ptc', main).innerHTML = preview(); persist(); };
      if (mm) { mm.oninput = upd; mn.oninput = upd; }
    }
    if (s === 1) {
      const si = $('#tSearch', main);
      si.oninput = debounce(() => { st.search = si.value; const pos = si.selectionStart; draw(); const n = $('#tSearch', main); n.focus(); n.setSelectionRange(pos, pos); }, 150);
      si.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); const first = $('[data-tn]:not([disabled]),[data-custom]', main); if (first) first.click(); } };
      const add = name => { if (!st.tests.some(t => t.name.toLowerCase() === name.toLowerCase())) st.tests.push({ name, unit: D.presetUnit(name, units) }); };
      $$('[data-tn]', main).forEach(b => b.onclick = () => { const n = b.dataset.tn; const i = st.tests.findIndex(t => t.name.toLowerCase() === n.toLowerCase()); if (i >= 0) st.tests.splice(i, 1); else add(n); draw(); });
      const cu = $('[data-custom]', main); if (cu) cu.onclick = () => { add(st.search.trim()); st.search = ''; draw(); $('#tSearch', main).focus(); };
      const pn = $('[data-panel]', main); if (pn) pn.onclick = () => { D.HAEM_PANEL.forEach(add); if (st.control.preset === 'na') { st.control.preset = 'l3'; st.control.levels = ['Low', 'Normal', 'High']; } draw(); };
      $$('[data-unit]', main).forEach(i => i.oninput = () => { st.tests[+i.dataset.unit].unit = i.value; persist(); });
      $$('[data-rm]', main).forEach(b => b.onclick = () => { st.tests.splice(+b.dataset.rm, 1); draw(); });
    }
    if (s === 2) {
      $$('[data-reuse]', main).forEach(b => b.onclick = () => { st.control.reuseLotId = b.dataset.reuse; draw(); });
      $$('[data-brand]', main).forEach(b => b.onclick = () => { st.control.brand = b.dataset.brand; draw(); });
      $$('[data-preset]', main).forEach(b => b.onclick = () => { const p = D.LEVEL_PRESETS.find(x => x.id === b.dataset.preset); st.control.preset = p.id; st.control.levels = p.names.slice(); st.targets.rows = {}; draw(); });
      const bindI = (sel, k) => { const el = $(sel, main); if (el) el.oninput = el.onchange = () => { st.control[k] = el.value; $('#ptc', main).innerHTML = preview(); persist(); }; };
      bindI('#cProd', 'product'); bindI('#cLot', 'lotNo'); bindI('#cExp', 'expiry');
      const ce = $('#cExp', main); if (ce) ce.addEventListener('change', () => { if (!D.lotExpiredOn(st.control.expiry, localDate())) st.control.expiredReason = ''; draw(); const n = $('#cExp', main); if (n) n.focus(); });
      $$('[data-expr]', main).forEach(b => b.onclick = () => { st.control.expiredReason = st.control.expiredReason === b.dataset.expr ? '' : b.dataset.expr; draw(); });
      $$('[data-lvn]', main).forEach(i => i.oninput = () => { st.control.levels[+i.dataset.lvn] = i.value; persist(); });
    }
    if (s === 3) {
      $$('[data-src]', main).forEach(b => b.onclick = () => { st.targets.src = b.dataset.src; draw(); });
      $$('[data-sw]', main).forEach(b => b.onclick = () => { st.targets.src = b.dataset.sw; draw(); });
      $$('#kseg [data-k]', main).forEach(b => b.onclick = () => { st.targets.k = +b.dataset.k; draw(); });
      $$('[data-row]', main).forEach(row => {
        row.querySelectorAll('input[data-f]').forEach(inp => inp.oninput = () => {
          const k = row.dataset.row; const r = st.targets.rows[k] || (st.targets.rows[k] = {}); r[inp.dataset.f] = inp.value;
          const [ti, li] = k.split('|').map(Number); const c = rowCalc(ti, li);
          const out = row.querySelector('[data-out]');
          if (row.tagName === 'TR') out.innerHTML = c ? (c.ok ? `<b>${fmtNum(c.sd, c.mean, true)}</b>` : `<span class="flagtag" title="${esc(c.err)}">check</span>`) : '<span class="muted">–</span>';
          else { out.innerHTML = mathsHtml(c, st.tests[ti].unit); row.querySelector('[data-lj]').innerHTML = c && c.ok ? miniChart(c) : ''; row.classList.toggle('saved', !!(c && c.ok)); }
          $('#ptc', main).innerHTML = preview(); persist();
        });
      });
      const pg = $('#pasteGo', main);
      if (pg) pg.onclick = () => {
        const lines = $('#pasteBox', main).value.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        const keys = []; st.tests.forEach((_, ti) => levels().forEach((_, li) => keys.push(rowKey(ti, li))));
        let n = 0;
        lines.forEach((l, i) => { if (!keys[i]) return; const nums = l.split(/[\t;]+|\s{1,}/).map(x => x.trim()).filter(x => isFinite(parseNum(x))); if (nums.length >= 3) st.targets.rows[keys[i]] = { m: nums[nums.length - 3], lo: nums[nums.length - 2], hi: nums[nums.length - 1] }; else if (nums.length === 2) st.targets.rows[keys[i]] = { m: '', lo: nums[0], hi: nums[1] }; else return; n++; });
        draw(); toast(plural(n, 'row') + ' filled');
      };
    }
    if (s === 4) {
      $$('#rmode [data-rm]', main).forEach(b => b.onclick = () => { st.rules.mode = b.dataset.rm; if (st.rules.mode === 'custom' && levels().length >= 3 && st.rules.custom.join() === QC.DEFAULT_RULES.join()) st.rules.custom = QC.THREE_LEVEL_RULES.slice(); draw(); });
      $$('[data-rule]', main).forEach(b => b.onclick = () => { const r = b.dataset.rule; const i = st.rules.custom.indexOf(r); if (i >= 0) st.rules.custom.splice(i, 1); else st.rules.custom.push(r); draw(); });
      $$('#sched [data-sc]', main).forEach(b => b.onclick = () => { st.schedule.type = b.dataset.sc; draw(); });
      $$('[data-day]', main).forEach(b => b.onclick = () => { const d = +b.dataset.day; const i = st.schedule.days.indexOf(d); if (i >= 0) st.schedule.days.splice(i, 1); else st.schedule.days.push(d); draw(); });
      const tea = $('#tea', main); if (tea) tea.oninput = () => { st.tea = tea.value; persist(); };
    }
  }

  function validate() {
    const s = st.step;
    if (s === 0) { if (st.machine.mode === 'new' && !machineName()) return 'Pick the make or type the model.'; if (st.machine.mode === 'existing' && !R.machine(st.machine.id)) return 'Choose a machine.'; }
    if (s === 1) { if (!st.tests.length) return 'Choose at least one test.'; if (st.tests.some(t => !t.name.trim())) return 'Every test needs a name.'; }
    if (s === 2 && !st.control.reuseLotId) {
      if (!st.control.lotNo.trim()) { focusBad('#cLot'); return 'Enter the lot number (printed on the bottle).'; }
      if (!st.control.expiry) { focusBad('#cExp'); return 'Enter the expiry date.'; }
      // an expired control lot is refused unless the reason is given (FIX_BATCH #11)
      if (D.lotExpiredOn(st.control.expiry, localDate()) && !st.control.expiredReason) { focusBad('#cExp'); return 'This control lot has already expired. Check the expiry date, or pick why you set it up anyway.'; }
      if (st.control.levels.filter(x => x.trim()).length < 1) return 'Name at least one level.';
    }
    if (s === 3 && st.targets.src === 'insert') {
      for (const k of Object.keys(st.targets.rows)) { const [ti, li] = k.split('|').map(Number); if (ti >= st.tests.length || li >= levels().length) continue; const c = rowCalc(ti, li); if (c && !c.ok) return 'Check the highlighted row: ' + c.err; }
    }
    if (s === 4) { if (st.rules.mode === 'custom' && !st.rules.custom.length) return 'Choose at least one rule.'; if (st.schedule.type === 'custom' && !st.schedule.days.length) return 'Pick at least one day.'; }
    return '';
  }
  let badEl = null;
  const focusBad = sel => { badEl = $(sel, main); if (badEl) { badEl.classList.add('bad'); badEl.focus(); } };

  /** Plan limits: a NEW machine (step 0) or more tests (step 1) than the plan includes → upgrade card, nothing saved. */
  function limitAt(s) {
    if (s === 0 && st.machine.mode === 'new') { const c = R.canAdd('machines'); if (!c.ok) return c; }
    if (s >= 1 && st.tests.length) { const c = R.canAdd('tests', st.tests.length); if (!c.ok) return c; }
    return null;
  }
  async function finish() {
    const lim = limitAt(0) || limitAt(1); if (lim) { showLimit(lim); return; }
    if (!R.can('perTestRules')) st.rules.mode = 'rec';
    const btn = $('#wzNext', main); btn.disabled = true;
    finished = true;
    try {
      let machine;
      if (st.machine.mode === 'existing') machine = R.machine(st.machine.id);
      else machine = await R.saveMachine({ id: uid(), name: machineName(), maker: st.machine.maker, model: st.machine.model.trim(), nickname: st.machine.nickname.trim() });
      const order0 = D.testsOfMachine(R.db, machine.id).length;
      const tests = [];
      for (const [i, x] of st.tests.entries()) {
        const t = { id: uid(), machineId: machine.id, name: x.name.trim(), unit: x.unit.trim(), ruleset: st.rules.mode === 'custom' ? 'custom' : 'auto', rules: st.rules.mode === 'custom' ? st.rules.custom.slice() : undefined, schedule: JSON.parse(JSON.stringify(st.schedule.type === 'custom' ? st.schedule : { type: st.schedule.type })), tea: st.tea.trim(), order: order0 + i };
        await R.saveTest(t, true); tests.push(t);
      }
      let lot;
      if (st.control.reuseLotId) { const l0 = R.lot(st.control.reuseLotId); lot = Object.assign({}, l0, { testIds: [...new Set((l0.testIds || []).concat(tests.map(t => t.id)))] }); await R.saveLot(lot, true); }
      else lot = await R.saveLot({ id: uid(), machineId: machine.id, brand: st.control.brand === 'Other' ? '' : st.control.brand, product: st.control.product.trim(), lotNo: st.control.lotNo.trim(), expiry: st.control.expiry, levels: levels().map(n => ({ id: uid(), name: n })), testIds: tests.map(t => t.id), status: 'active', openedAt: localDate(), expiredOverride: D.lotExpiredOn(st.control.expiry, localDate()) ? { reason: st.control.expiredReason } : undefined }, true);
      let withTargets = 0;
      if (st.targets.src === 'insert') {
        for (const [ti, t] of tests.entries()) {
          let any = false;
          for (const [li, lv] of lot.levels.entries()) { const c = rowCalc(ti, li); if (c && c.ok) { await R.addTarget(D.makeTarget({ testId: t.id, lotId: lot.id, levelId: lv.id, mean: c.mean, sd: +c.sd.toPrecision(6), source: 'insert', temporary: true, insert: { lo: c.lo, hi: c.hi, k: c.k }, validFrom: '0000', by: R.by(), reason: 'Set up from the bottle insert' }), true); any = true; } }
          if (any) withTargets++;
        }
      }
      await R.setMeta({ wizardDraft: null });
      R.milestone('setup_done');
      R.emit();
      const learning = tests.length - withTargets;
      toast(`${plural(tests.length, 'test')} set up${learning ? ` · ${learning} learning (no targets yet)` : ''}`, '', 4500);
      if (then === 'import') { ctx.go('settings/import'); setTimeout(() => askSetupRating(), 400); }
      else { ctx.go('today'); setTimeout(async () => { await askSetupRating(); ctx.openEntry(tests[0].id); }, 120); }
    } catch (e) { finished = false; btn.disabled = false; toast(e.message, 'err', 6000); }
  }
  draw();
}
