/* Lab QC – Fixes: open Stops, resolved fixes, and the 5-step fix flow
   (what happened → cause and action → repeat QC → patients (look-back window) → close: testing authorised to resume).
   Stage A #5: cause, action, patient impact and the authorising person are required to close; #8: one ongoing problem =
   one Stop (later Stops join the first one's fix). */
import { R } from '../repo.js';
import * as D from '../domain.js';
import { esc, $, $$, fmtDate, fmtDateShort, localDate, localTime, parseNum, plural, debounce, dayOf } from '../util.js';
import { I, chip, emptyState, whyLink, levelBlock, setGauge, askReason, toast, announce, ST, openModal, friendlyError } from '../ui.js';
import { ensureOperator } from './operator.js';
import { ljSvg, mountChart } from '../chart.js';
import { series } from './charts.js';
import { amendReasonFor } from '../lock.js';

const STEPS = ['What happened', 'Cause and action', 'Repeat QC', 'Patients', 'Close'];
const stepMem = {};
let mounted = [];
export function leave() { mounted.forEach(m => m.destroy()); mounted = []; }

export function render(main, params, ctx) {
  if (params.name === 'fix' && params.id) return renderFix(main, params.id, ctx);
  const db = R.db, fmt = R.fmt();
  const stops = D.openStops(db, R.evs());
  const resolved = db.fixes.filter(f => f.status === 'resolved').sort((a, b) => ((a.closedAt || '') < (b.closedAt || '') ? 1 : -1));
  const lvName = c => { const l = R.lot(c.lotId); return id => { const i = l.levels.findIndex(x => x.id === id); return D.levelLabel(l.levels[i], i); }; };
  const row = s => {
    const m = R.machine(s.test.machineId) || {}, lot = R.lot(s.check.lotId);
    const vt = D.verdictText('stop', { testName: s.test.name, machineName: m.name, flags: s.ev.flags, levelNameOf: lvName(s.check), nLevels: lot.levels.length });
    return `<div class="fxrow stop"><div class="tc-ic">${I('octagon')}</div><div style="min-width:0"><div class="tc-t">${esc(s.test.name)} <span class="muted" style="font-weight:500;font-size:14px">· ${esc(m.name || '')}</span></div><div class="tc-m">${esc(fmtDate(s.check.runDate, fmt))} ${esc(s.check.runTime || '')} · ${esc(D.ruleLabel(vt.primaryRule))} – ${esc(D.describeRule(s.ev.flags.find(f => f.kind === 'reject'), lvName(s.check), lot.levels.length))}</div></div>
      ${s.also && s.also.length ? `<div class="tc-m">+ ${plural(s.also.length, 'later Stop')} of the same problem (${esc(s.also.slice(0, 3).map(c => fmtDateShort(c.runDate, fmt)).join(', '))}${s.also.length > 3 ? '…' : ''}) – one fix covers them</div>` : ''}
      <div>${s.fix ? chip('stop', 'Fix in progress') : chip('stop')}</div><a class="btn danger sm" href="#/fix/${esc(s.check.id)}">${s.fix ? 'Continue' : 'Start fix'}${I('chev-r', 'sm')}</a></div>`;
  };
  const rrow = f => {
    const t = R.test(f.testId) || { name: '?' }, c = f.stopCheckId ? R.check(f.stopCheckId) : null;
    return `<div class="fxrow res"><div class="tc-ic">${I('wrench')}</div><div style="min-width:0"><div class="tc-t">${esc(t.name)}</div><div class="tc-m">Stop ${c ? esc(fmtDate(c.runDate, fmt)) : ''} · resolved ${esc(fmtDate(dayOf(f.closedAt), fmt))}${f.closedBy ? ' by ' + esc(f.closedBy) : ''}${f.resume && f.resume.by ? ' · testing resumed – authorised by ' + esc(f.resume.by) : ''}${f.reviewedBy ? ' · reviewed by ' + esc(f.reviewedBy) : ''}${(f.episodeCheckIds || []).length ? ' · covers ' + plural(f.episodeCheckIds.length + 1, 'Stop') : ''}${f.migrated ? ' · from beta data' : ''}</div>${f.note ? `<div class="tc-m">${esc(f.note)}</div>` : ''}</div>
      <div>${chip('res')}</div>${c ? `<a class="btn sec sm" href="#/fix/${esc(c.id)}">Open</a>` : '<span></span>'}</div>`;
  };
  main.innerHTML = `<div class="pg narrow"><div class="pg-head"><div><div class="hello">Fixes</div><h1 class="pg-t">Stops and fixes</h1><div class="pg-sub">Corrective actions after a rejected QC run ${whyLink('fixes', '')}</div></div></div>
    <div class="sect-h" style="margin-top:0"><h2>Open (${stops.length})</h2></div>
    ${stops.length ? stops.map(row).join('') : emptyState('happy', 'No open Stops', 'No stops waiting – nice work.', '')}
    <div class="sect-h"><h2>Resolved (${resolved.length})</h2></div>
    ${resolved.length ? resolved.slice(0, 50).map(rrow).join('') : `<p class="muted">Resolved fixes appear here with who closed them and the repeat that was accepted.</p>`}</div>`;
}

function renderFix(main, stopId, ctx) {
  const db = R.db, fmt = R.fmt();
  const stop = R.check(stopId);
  if (!stop) { main.innerHTML = `<div class="pg">${emptyState('history', 'Not found', 'This QC check does not exist.', '<a class="btn pri" href="#/fixes">Back to Fixes</a>')}</div>`; return; }
  const test = R.test(stop.testId), mach = R.machine(test.machineId) || {}, lot = R.lot(stop.lotId);
  let fix = R.fixForStop(stopId);
  if (!fix) {
    // a later Stop of an ongoing problem opens the episode's fix (Stage A #8)
    const cov = D.fixCovering(db, stopId);
    const head = cov ? cov.stopCheckId : D.episodeHead(db, stopId, R.evs());
    if (head && head !== stopId) { ctx.go('fix/' + head); return; }
  }
  const ev = R.ev(test.id), b = ev.byCheck[stopId] || { status: 'deleted', flags: [] };
  if (!fix && b.status !== 'stop') {
    main.innerHTML = `<div class="pg narrow"><div class="crumb"><a href="#/fixes">Fixes</a></div>${emptyState('happy', 'This run is not a Stop', 'After later changes (for example a corrected value) this QC check is no longer rejected, so no fix is needed.', `<a class="btn pri" href="#/test/${esc(test.id)}">Open ${esc(test.name)}</a>`)}</div>`;
    return;
  }
  if (!fix) {
    // the fix record names who started it (FIX_BATCH #9)
    main.innerHTML = '<div class="pg">Opening fix steps…</div>';
    ensureOperator('A fix record').then(ok => (ok ? R.startFix(stopId).then(() => renderFix(main, stopId, ctx)) : ctx.go('fixes'))).catch(e => toast(friendlyError(e), 'err', 6000));
    return;
  }
  fix = D.normFix(JSON.parse(JSON.stringify(fix)));
  const episode = (D.openStops(db, R.evs()).find(x => x.check.id === stopId) || { also: [] }).also.concat((fix.episodeCheckIds || []).map(id => R.check(id)).filter(Boolean));
  const lvName = id => { const i = lot.levels.findIndex(x => x.id === id); return D.levelLabel(lot.levels[i], i); };
  const rej = b.flags.filter(f => f.kind === 'reject');
  const etype = D.errorType(rej.map(f => f.rule)) || 'random';
  const vt = D.verdictText('stop', { testName: test.name, machineName: mach.name, flags: b.flags, levelNameOf: lvName, nLevels: lot.levels.length });
  const resolved = fix.status === 'resolved';
  let step = stepMem[fix.id] != null ? stepMem[fix.id] : resolved ? 4 : ((D.tickedCount(fix) || fix.action) ? (fix.repeatCheckIds.length ? (fix.patients.answer ? 4 : 3) : 2) : 0);

  // Stage A #13: the record this page started from – only what is changed here is saved on top of the current record;
  // when someone else changed the same field meanwhile, nothing is saved and the page shows their version
  let base = JSON.parse(JSON.stringify(fix));
  const save = async (summary) => {
    if (!(await ensureOperator('Every fix step'))) throw Object.assign(new Error('Pick who is entering first.'), { code: 'no-operator', quiet: true });
    try {
      const out = await R.saveFix(fix, summary, base);
      fix = D.normFix(JSON.parse(JSON.stringify(out))); base = JSON.parse(JSON.stringify(fix));
      return true;
    } catch (e) {
      if (e.code !== 'conflict') throw e;
      fix = D.normFix(JSON.parse(JSON.stringify(R.fix(fix.id)))); base = JSON.parse(JSON.stringify(fix));
      toast(e.message, 'err', 10000);
      return false;
    }
  };
  const draw = () => {
    stepMem[fix.id] = step;
    const rs = D.fixRepeatState(db, fix, R.ev(test.id));
    const ok = D.canCloseFix(db, fix, R.ev(test.id));
    main.innerHTML = `<div class="pg"><div class="crumb"><a href="#/today">Today</a>${I('chev-r', 'xs')}<a href="#/fixes">Fixes</a>${I('chev-r', 'xs')}${esc(test.name)} · ${esc(fmtDate(stop.runDate, fmt))}</div>
      <div class="pg-head" style="align-items:center"><div><h1 class="pg-t">Fix steps: ${esc(test.name)}</h1><div class="pg-sub">${I('cpu', 'sm')}${esc(mach.name || '')} · lot ${esc(lot.lotNo || '–')} · rejected ${esc(stop.runTime || '')} ${stop.runDate !== localDate() ? esc(fmtDate(stop.runDate, fmt)) : ''} by ${esc(stop.operator || '–')}</div></div>${resolved ? chip('res') : chip('stop')}</div>
      ${episode.length ? `<div class="note info" style="margin-bottom:12px" data-episode>${I('info')}<span>This fix also covers ${plural(episode.length, 'later Stop')} of the same problem (${esc(episode.map(c => fmtDateShort(c.runDate, fmt) + ' ' + (c.runTime || '')).join(', '))}): no accepted run came in between, so they are one ongoing problem, not new Stops.</span></div>` : ''}
      <div class="fx-grid"><div><nav class="hstep" aria-label="Fix steps">${STEPS.map((t, i) => `<button class="hs ${i < step ? 'done' : i === step ? 'cur' : ''}" data-st="${i}" ${i === step ? 'aria-current="step"' : ''}><span class="n">${i < step ? I('check', 'xs') : i + 1}</span>${t}</button>`).join('')}</nav>
        <div class="card fxc" id="fxc">${stepHtml(rs, ok)}</div></div>
      <aside class="rail"><div class="card rcard"><h3 style="margin-bottom:12px">${I('clip', 'sm')}Fix record</h3><div class="tl">${timeline(rs)}</div></div>
        <div class="card rcard"><h3>${I('help', 'sm')}Why?</h3><p>A Stop means QC was rejected under your lab's rules. Your SOP decides what happens to patient results; these steps record what you checked and did, for your assessor.</p>${whyLink('fixes', 'More about fix steps')}</div></aside></div></div>`;
    bindStep(rs, ok);
  };

  function stepHtml(rs, ok) {
    const nav = (next, prevOk = true) => `<div class="fx-nav">${step && prevOk ? `<button class="btn sec" data-fx="-1">${I('chev-l')}Back</button>` : '<span></span>'}${next ? `<button class="btn pri" data-fx="1">${next} ${I('chev-r')}</button>` : ''}</div>`;
    const kb = `<span class="kbd" style="font-weight:700;letter-spacing:.06em">STEP ${step + 1} OF 5</span>`;
    const dis = resolved ? 'disabled' : '';
    if (step === 0) {
      const vals = lot.levels.map((lv, i) => { const v = stop.values[lv.id]; const z = b.z[lv.id]; return v == null ? '' : `${esc(D.levelLabel(lv, i))} was <b>${esc(String(v))} ${esc(test.unit || '')}</b>${isFinite(z) ? ' (' + (z >= 0 ? '+' : '−') + Math.abs(z).toFixed(1) + ' SD)' : ''}`; }).filter(Boolean).join('; ');
      return `${kb}<h2>What happened</h2><p>${esc(vt.say)}</p><p class="help" style="margin:-8px 0 14px">${vals}.</p>
        <div class="etype">${I('octagon', 'sm')}${etype === 'random' ? 'One-off error likely' : 'Drift or shift likely'}</div>
        <div class="fxlj" id="fxChart" style="min-height:200px"></div>
        <p class="help" style="margin-top:10px">${etype === 'random' ? 'Usually a one-off error such as a bubble, a bad vial or pipetting. Drift or shift patterns (2-2s, 4-1s, 10x) point to calibration or reagent instead.' : 'A pattern across runs or levels usually means a drift or shift: calibration, a reagent lot or a control that is going off. One-off errors (1-3s, R-4s) are more often a bubble or a bad vial.'}</p>${nav('Next: Checklist')}`;
    }
    if (step === 1) {
      const order = D.checklistOrder(etype);
      return `${kb}<h2>Cause and action</h2><p>Ordered by the most likely cause of ${etype === 'random' ? 'a one-off error' : 'a drift or shift'}. Tick everything you checked, then write what you found and what you did.</p>
        <div class="chk" role="group" aria-label="Checklist">${order.map((k, i) => `<button class="${fix.checklist[k] ? 'on' : ''}" aria-pressed="${!!fix.checklist[k]}" data-ck="${k}" ${dis}><span class="tick">${I('check')}</span>${esc(D.FIX_ITEMS[k])}${i < 2 && k !== 'other' ? '<span class="lk">most likely</span>' : ''}</button>`).join('')}</div>
        ${fix.checklist.other ? `<input class="inp" id="ckOther" style="margin-top:8px" placeholder="What else did you do?" aria-label="What else did you do?" value="${esc(fix.other || '')}" ${dis}>` : ''}
        <div class="field" style="margin-top:14px"><label for="fxCause">Cause found <span class="muted" style="font-weight:500">(required)</span></label><textarea class="inp" id="fxCause" rows="2" maxlength="1000" placeholder="e.g. air bubble in the Level 1 cup" ${fix.causeNotFound || resolved ? 'disabled' : ''}>${esc(fix.cause || '')}</textarea></div>
        <button type="button" class="cb ${fix.causeNotFound ? 'on' : ''}" id="fxNotFound" aria-pressed="${!!fix.causeNotFound}" ${dis}><span class="tick">${I('check')}</span>Cause not found</button>
        ${fix.causeNotFound ? `<div class="field" style="margin-top:8px"><label for="fxRuledOut">What was ruled out <span class="muted" style="font-weight:500">(required)</span></label><textarea class="inp" id="fxRuledOut" rows="2" maxlength="1000" placeholder="e.g. vial, reagent lot, calibration checked – all fine" ${dis}>${esc(fix.ruledOut || '')}</textarea></div>` : ''}
        <div class="field" style="margin-top:12px"><label for="fxAction">Action taken <span class="muted" style="font-weight:500">(required)</span></label><textarea class="inp" id="fxAction" rows="2" maxlength="1000" placeholder="e.g. new vial reconstituted, control re-run" ${dis}>${esc(fix.action || '')}</textarea></div>
        <div class="field" style="margin-top:12px"><label for="fxPrev">Preventive action <span class="muted" style="font-weight:500">(optional)</span></label><input class="inp" id="fxPrev" maxlength="500" placeholder="e.g. check cups for bubbles before loading" value="${esc(fix.preventive || '')}" ${dis}></div>
        <button type="button" class="cb ${fix.followUp ? 'on' : ''}" id="fxFollow" aria-pressed="${!!fix.followUp}" style="margin-top:8px" ${dis}><span class="tick">${I('check')}</span>Needs follow-up</button>
        <span class="help fx-err" id="fxErr1" style="color:var(--stop);display:block;margin-top:6px" hidden></span>${nav('Next: Repeat QC')}`;
    }
    if (step === 2) {
      const blind = D.blindRepeatWarning(fix);
      const list = rs.repeats.map((c, i) => `<li><span class="cc" style="border:0">${I(rs.statuses[i] === 'stop' ? 'octagon' : 'check-circle', 'sm')}</span>${esc(fmtDate(c.runDate, fmt))} ${esc(c.runTime || '')} · ${chip(rs.statuses[i] === 'learning' ? 'learning' : rs.statuses[i])} <span class="muted">${esc(lot.levels.map(lv => c.values[lv.id] != null ? c.values[lv.id] : '–').join(' / '))}</span></li>`).join('');
      const canRepeat = !resolved && !rs.accepted;
      return `${kb}<h2>Repeat QC</h2><p>Run ${lot.levels.length > 1 ? 'all levels' : 'the control'} again and enter the results here. The repeat is linked to this Stop.</p>
        ${canRepeat && blind ? `<div class="bigwarn" style="margin:0 0 12px">${I('triangle')}<span>Repeating ${rs.repeats.length ? 'again ' : ''}without fixing anything rarely helps. Tick what you checked in step 2 first.</span></div>` : ''}
        ${list ? `<ul class="ckl" style="margin-bottom:12px">${list}</ul>` : ''}
        ${rs.accepted ? `<div class="runprev pass" style="margin:4px 0 0">${I('check-circle', 'sm')}<span><b>Repeat accepted</b> at ${esc(rs.accepted.runTime || '')}. You can close this fix.</span></div>` : rs.lastStatus === 'stop' ? `<div class="runprev stop" style="margin:4px 0 12px">${I('octagon', 'sm')}<span><b>Repeat still rejected.</b> Keep fixing before you repeat again.</span></div>` : ''}
        ${canRepeat ? `<div id="repForm">${lot.levels.map((lv, i) => levelBlock(lv, i, D.targetAt(db, test.id, lot.id, lv.id, '9999'), test.unit, '', 'rp-')).join('')}<div class="runprev none" id="repPrev"></div><button class="btn pri" id="repSave" disabled>${I('repeat', 'sm')}Save repeat</button> <span class="help">Saved now (${esc(localTime())}) by ${esc(R.operator() || '–')}</span></div>` : ''}
        ${nav('Next: Patients')}`;
    }
    if (step === 3) {
      const p = fix.patients;
      const w = D.lookBackWindow(db, fix, R.ev(test.id));
      const dt = x => x ? esc(String(x).slice(0, 16)) : '';
      return `${kb}<h2>Patients</h2><p>Were patient results for ${esc(test.name)} reported since the last accepted QC${w.lastOk ? ' (' + esc(fmtDate(w.lastOk.runDate, fmt)) + ' ' + esc(w.lastOk.runTime || '') + ')' : ''}? <b>An answer is required</b> before the fix can be closed.</p>
        <div class="yn" role="group" aria-label="Patient results reported?"><button class="${p.answer === 'yes' ? 'on' : ''}" data-p="yes" ${dis}>Yes</button><button class="${p.answer === 'no' ? 'on' : ''}" data-p="no" ${dis}>No</button></div>
        ${p.answer ? `<div class="grid2" style="margin-top:12px"><div class="field"><label for="lbFrom">Look back from</label><input class="inp" type="datetime-local" id="lbFrom" value="${dt(p.from || w.from)}" ${dis}><span class="help">Last accepted QC run${w.lastOk ? '' : ' (none found – enter the time from your records)'}</span></div><div class="field"><label for="lbTo">To</label><input class="inp" type="datetime-local" id="lbTo" value="${dt(p.to || w.to)}" ${dis}><span class="help">This Stop</span></div></div>` : ''}
        ${p.answer === 'yes' ? `<div class="grid2" style="margin-top:8px"><div class="field"><label for="pCount">Patient results re-tested <span class="muted" style="font-weight:500">(required)</span></label><input class="inp" id="pCount" inputmode="numeric" value="${esc(p.count || '')}" ${dis}></div><div class="field"><label for="pChanged">With a significant change</label><input class="inp" id="pChanged" inputmode="numeric" value="${esc(p.changed || '')}" ${dis}></div></div>
          <div class="chk"><button class="${p.retested ? 'on' : ''}" data-pt="retested" ${dis}><span class="tick">${I('check')}</span>Re-tested retained samples</button><button class="${p.corrected ? 'on' : ''}" data-pt="corrected" ${dis}><span class="tick">${I('check')}</span>Issued corrected reports</button></div>
          ${p.corrected ? `<div class="field" style="margin-top:8px;max-width:420px"><label for="pRef">Corrected report numbers or reference</label><input class="inp" id="pRef" maxlength="300" value="${esc(p.reportRef || '')}" ${dis}></div>` : ''}
          <div class="grid2" style="margin-top:8px"><div class="field"><label for="pWho">Who was told (doctor, ward or client) <span class="muted" style="font-weight:500">(required)</span></label><input class="inp" id="pWho" maxlength="300" value="${esc(p.notifiedWho || '')}" ${dis}></div><div class="field"><label for="pWhen">When</label><input class="inp" type="datetime-local" id="pWhen" value="${dt(p.notifiedAt)}" ${dis}></div></div>`
          : p.answer === 'no' ? `<p class="help" style="margin-top:8px">No patient results were reported in this window. This answer is saved with the fix record.</p>` : ''}
        ${nav('Next: Close')}`;
    }
    const checked = D.tickedCount(fix);
    const sum = `<dl class="sumlist"><dt>Rule</dt><dd>${esc(D.ruleLabel(vt.primaryRule))} – ${esc(D.describeRule(rej[0] || { rule: '', levelIds: [] }, lvName, lot.levels.length))}</dd><dt>Checked</dt><dd>${checked ? esc(Object.keys(fix.checklist).filter(k => fix.checklist[k]).map(k => k === 'other' ? (fix.other || 'Other') : D.FIX_ITEMS[k]).join(', ')) : 'Nothing ticked'}</dd>
      <dt>Repeat</dt><dd>${rs.accepted ? 'Accepted ' + esc(fmtDate(rs.accepted.runDate, fmt)) + ' ' + esc(rs.accepted.runTime || '') : fix.closedWithoutRepeat ? 'No repeat – ' + esc(fix.closedWithoutRepeat) : rs.repeats.length ? 'Still rejected' : 'Not done yet'}</dd>
      <dt>Cause</dt><dd>${fix.cause ? esc(fix.cause) : fix.causeNotFound ? 'Not found – ruled out: ' + esc(fix.ruledOut || '–') : 'Not written yet'}</dd><dt>Action</dt><dd>${fix.action ? esc(fix.action) : 'Not written yet'}${fix.preventive ? ' · preventive: ' + esc(fix.preventive) : ''}${fix.followUp ? ' · needs follow-up' : ''}</dd>
      <dt>Patients</dt><dd>${fix.patients.answer === 'yes' ? 'Reported' + (fix.patients.count ? ' – ' + esc(fix.patients.count) + ' re-tested' : '') + (fix.patients.changed ? ', ' + esc(fix.patients.changed) + ' changed' : '') + [fix.patients.retested ? ' · retained samples re-tested' : '', fix.patients.corrected ? ' · corrected reports' + (fix.patients.reportRef ? ' (' + esc(fix.patients.reportRef) + ')' : '') : ''].join('') + (fix.patients.notifiedWho ? ' · told ' + esc(fix.patients.notifiedWho) : '') : fix.patients.answer === 'no' ? 'None reported' : 'Not answered'}${fix.patients.to ? ' · look-back ' + esc(String(fix.patients.from || '…').replace('T', ' ')) + ' → ' + esc(String(fix.patients.to).replace('T', ' ')) : ''}</dd>
      ${fix.resume && fix.resume.by ? `<dt>Testing resumed</dt><dd>Authorised by ${esc(fix.resume.by)}${fix.resume.at ? ' · ' + esc(fmtDate(dayOf(fix.resume.at), fmt)) : ''}</dd>` : ''}</dl>`;
    if (resolved) return `${kb}<h2>Resolved</h2>${sum}<div class="closed"><div class="ic">${I('wrench', 'lg')}</div><div><b>Resolved</b><p class="muted" style="margin-top:4px">Closed ${esc(fmtDate(dayOf(fix.closedAt), fmt))} by ${esc(fix.closedBy || '–')}${fix.reviewedBy ? ' · reviewed by ' + esc(fix.reviewedBy) : ''}. ${esc(test.name)} shows as Resolved on Today.</p></div></div>
      <div class="fx-nav"><button class="btn sec" data-fx="-1">${I('chev-l')}Back</button><a class="btn pri" href="#/today">Back to Today ${I('chev-r')}</a></div>`;
    const miss = D.fixCloseProblems(db, fix, R.ev(test.id));
    const repeatOk = !!rs.accepted || !!String(fix.closedWithoutRepeat || '').trim();
    const cloudTeam = R.cloud && !R.sandbox;
    const staff = db.staff.filter(x => x.active !== false);
    const authBox = cloudTeam
      ? (R.canManage() ? `<button type="button" class="cb ${fix.resume && fix.resume.by ? 'on' : ''}" id="fxAuth" aria-pressed="${!!(fix.resume && fix.resume.by)}"><span class="tick">${I('check')}</span>I authorise testing of ${esc(test.name)} to resume (${esc(R.signerName() || '')})</button>`
        : `<div class="note grey" data-needsup>${I('lock')}<span>A supervisor or admin authorises testing to resume and closes this fix. Everything you entered is saved – tell your supervisor it is ready.</span></div>`)
      : `<div class="field" style="max-width:360px"><label for="fxAuthBy">Testing may resume – authorised by <span class="muted" style="font-weight:500">(required)</span></label><select class="inp" id="fxAuthBy"><option value="">Choose the person your SOP names</option>${staff.map(x => { const lbl = x.initials + (x.name ? ' – ' + x.name : ''); return `<option value="${esc(lbl)}" ${fix.resume && fix.resume.by === lbl ? 'selected' : ''}>${esc(lbl)}</option>`; }).join('')}</select></div>`;
    return `${kb}<h2>Close</h2>${sum}
      ${!repeatOk ? `<div class="bigwarn stop">${I('octagon')}<span>${rs.repeats.length ? 'The repeat is still rejected.' : 'No repeat yet.'} You can close after an accepted repeat.</span></div><button class="linkbtn" id="noRepeat" style="margin-top:10px">Close without a repeat (reason and authorisation required)</button>` : ''}
      <div class="subh" style="margin-top:14px">Testing may resume</div>${authBox}
      ${miss.length ? `<div class="note warn" style="margin-top:12px" data-missing>${I('triangle')}<span><b>Still needed before closing:</b> ${esc(miss.join('; '))}.</span></div>`
        : `<div class="closed"><div class="ic">${I('wrench', 'lg')}</div><div><b>Ready to close</b><p class="muted" style="margin-top:4px">${esc(test.name)} will show as <b>Resolved</b> on Today.</p></div></div>`}
      <div class="fx-nav"><button class="btn sec" data-fx="-1">${I('chev-l')}Back</button>${!miss.length && (!cloudTeam || R.canManage()) ? `<button class="btn indigo" id="closeFix">${I('check')}Close as Resolved</button>` : ''}</div>`;
  }

  function timeline(rs) {
    const t = D.tickedCount(fix);
    const it = (k, ic, bb, s) => `<div class="tli ${k}"><span class="d">${I(ic)}</span><div><b>${bb}</b><span>${s}</span></div></div>`;
    return it('bad', 'x', 'Stop · ' + esc(stop.runTime || fmtDateShort(stop.runDate, fmt)), esc(D.ruleLabel(vt.primaryRule)) + ' · ' + esc(stop.operator || '–'))
      + it(fix.action ? 'ok' : '', 'check', 'Cause and action', fix.action ? (fix.cause ? 'Cause found' : fix.causeNotFound ? 'Cause not found' : 'Cause not written') + ' · action recorded' : t ? plural(t, 'item') + ' ticked' : 'Not started')
      + it(rs.accepted ? 'ok' : rs.repeats.length ? 'bad' : '', 'repeat', 'Repeat QC', rs.accepted ? 'Accepted · ' + esc(rs.accepted.runTime || '') : rs.repeats.length ? 'Still rejected' : fix.closedWithoutRepeat ? 'Not repeated' : 'Waiting')
      + it(fix.patients.answer ? 'ok' : '', 'users', 'Patients', fix.patients.answer === 'yes' ? 'Reported – actions recorded' : fix.patients.answer === 'no' ? 'None reported' : 'Waiting')
      + it(resolved ? 'res' : '', 'wrench', 'Resolved', resolved ? 'Closed by ' + esc(fix.closedBy || '–') + (fix.resume && fix.resume.by ? ' · resume authorised by ' + esc(fix.resume.by) : '') + (fix.reviewedBy ? ' · reviewed by ' + esc(fix.reviewedBy) : '') : 'Not yet');
  }

  function keep1() { const c = $('#fxc', main); for (const [id, k] of [['#fxCause', 'cause'], ['#fxRuledOut', 'ruledOut'], ['#fxAction', 'action'], ['#fxPrev', 'preventive']]) { const el = c && $(id, c); if (el) fix[k] = el.value.trim(); } }
  function keep3() {
    const c = $('#fxc', main); if (!c) return;
    const v = id => { const el = $(id, c); return el ? el.value.trim() : null; };
    const map = { '#lbFrom': 'from', '#lbTo': 'to', '#pCount': 'count', '#pChanged': 'changed', '#pRef': 'reportRef', '#pWho': 'notifiedWho', '#pWhen': 'notifiedAt' };
    for (const [id, k] of Object.entries(map)) { const x = v(id); if (x != null) fix.patients[k] = x; }
  }
  function bindStep(rs, ok) {
    const c = $('#fxc', main);
    $$('.hs', main).forEach(h => h.onclick = () => { step = +h.dataset.st; draw(); });
    $$('[data-fx]', c).forEach(bt => bt.onclick = () => { step = Math.max(0, Math.min(4, step + +bt.dataset.fx)); draw(); window.scrollTo(0, 0); });
    if (step === 0) {
      const host = $('#fxChart', c);
      const li = lot.levels.findIndex(lv => (rej[0] || { levelIds: [] }).levelIds.includes(lv.id));
      const s = series(test.id, li < 0 ? 0 : li, { period: 'all' });
      const idx = s.pts.findIndex(p => p.check.id === stopId);
      const from = Math.max(0, idx - 11), to = Math.min(s.pts.length, idx + 1 + Math.max(0, rs.repeats.length));
      const pts = s.pts.slice(from, to);
      mounted.push(mountChart(host, W => ({ svg: ljSvg({ W, H: 240, pts: pts.map(p => ({ z: p.z, s: p.s })), mean: s.single ? s.single.mean : null, sd: s.single ? s.single.sd : null, circle: idx - from, xl: pts.length ? [[0, fmtDateShort(pts[0].check.runDate, fmt)], [idx - from, stop.runDate === localDate() ? 'Today' : fmtDateShort(stop.runDate, fmt)]] : [], aria: 'Chart with the rejected point circled' }), tip: null })));
    }
    if (step === 1) {
      $$('[data-ck]', c).forEach(bt => bt.onclick = async () => { const k = bt.dataset.ck; fix.checklist[k] = !fix.checklist[k]; await save('Checklist: ' + D.FIX_ITEMS[k] + (fix.checklist[k] ? ' ticked' : ' unticked')); draw(); });
      const o = $('#ckOther', c); if (o) o.onchange = async () => { fix.other = o.value.trim(); await save('Checklist note'); };
      const txt = (id, k, label) => { const el = $(id, c); if (el) el.onchange = async () => { fix[k] = el.value.trim(); await save(label); }; };
      txt('#fxCause', 'cause', 'Cause found'); txt('#fxRuledOut', 'ruledOut', 'Ruled out'); txt('#fxAction', 'action', 'Action taken'); txt('#fxPrev', 'preventive', 'Preventive action');
      const nf = $('#fxNotFound', c); if (nf) nf.onclick = async () => { keep1(); fix.causeNotFound = !fix.causeNotFound; await save(fix.causeNotFound ? 'Cause not found' : 'Cause found'); draw(); };
      const fu = $('#fxFollow', c); if (fu) fu.onclick = async () => { keep1(); fix.followUp = !fix.followUp; await save('Needs follow-up: ' + (fix.followUp ? 'yes' : 'no')); draw(); };
      const nx = $('[data-fx="1"]', c);
      if (nx && !resolved) nx.onclick = async () => {
        keep1();
        const need = [!(fix.cause || (fix.causeNotFound && fix.ruledOut)) ? (fix.causeNotFound ? 'what was ruled out' : 'the cause found (or tick "Cause not found")') : '', !fix.action ? 'the action taken' : ''].filter(Boolean);
        await save('Cause and action');
        step = 2; draw(); window.scrollTo(0, 0);
        if (need.length) toast('Still to write: ' + need.join(' and ') + ' – needed before the fix can be closed.', '', 5000);
      };
    }
    if (step === 2 && $('#repForm', c)) {
      const vals = {};
      const upd = debounce(() => {
        const d = D.makeCheck(db, { id: '__rep__', testId: test.id, lotId: lot.id, values: vals, repeatOf: stopId });
        const tg = d.targets;
        $$('#repForm .lv', c).forEach(bl => { const id = bl.dataset.lv, t = tg[id], v = d.values[id]; setGauge(bl, t && typeof v === 'number' ? (v - t.mean) / t.sd : NaN); });
        const rp = $('#repPrev', c), sv = $('#repSave', c);
        if (!D.hasValues(d)) { rp.className = 'runprev none'; rp.innerHTML = `${I('info', 'sm')}<span>Type the repeat values.</span>`; sv.disabled = true; return; }
        const evd = D.evaluateTest(db, test.id, { draft: d }).byCheck[d.id];
        rp.className = 'runprev ' + evd.status; rp.innerHTML = `${I(evd.status === 'pass' ? 'check-circle' : ST[evd.status] ? ST[evd.status].i : 'info', 'sm')}<span><b>Preview:</b> ${esc(D.previewText(evd.status, evd.flags, lvName, lot.levels.length))}</span>`;
        sv.disabled = false;
      }, 60);
      const inputs = $$('#repForm .lvinp', c);
      inputs.forEach((inp, i) => {
        inp.oninput = () => { vals[inp.id.slice(3)] = inp.value; upd(); };
        inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); if (i < inputs.length - 1) inputs[i + 1].focus(); else $('#repSave', c).click(); } };
      });
      upd();
      $('#repSave', c).onclick = async () => {
        if ($('#repSave', c).disabled) return;
        if (!(await ensureOperator('The repeat QC'))) return;
        const rc = D.makeCheck(db, { testId: test.id, lotId: lot.id, values: vals, repeatOf: stopId, tags: ['Repeat'], operator: R.operator() });
        const odd = D.implausibleValues(rc, lot, test);
        if (odd.length) {
          const v = await openModal({ title: 'Check value – decimal slip?', alert: true, body: `<ul style="margin-left:18px;list-style:disc">${odd.map(o => `<li>${esc(D.levelLabel(lot.levels[o.idx], o.idx))}: <b>${esc(String(o.value))}</b> is ${esc(o.why)}</li>`).join('')}</ul>`, actions: [{ label: 'Fix the value', cls: 'sec', value: 'cancel' }, { label: 'Value is correct – save', cls: 'pri', value: 'ok' }] });
          if (v !== 'ok') return;
        }
        const am = await amendReasonFor([rc.runDate], 'This repeat');
        if (!am) return;
        try { await R.saveCheck(rc, true, { amendReason: am.reason, valuesConfirmed: odd.length > 0 }); } catch (e) { toast(friendlyError(e), 'err', 6000); return; }
        fix.repeatCheckIds.push(rc.id);
        await save('Repeat QC entered');
        const st2 = R.ev(test.id).byCheck[rc.id].status;
        announce(st2 === 'stop' ? 'Repeat still rejected.' : 'Repeat accepted.');
        if (st2 !== 'stop') step = 3;
        draw();
      };
    }
    if (step === 3) {
      $$('[data-p]', c).forEach(bt => bt.onclick = async () => {
        keep3(); fix.patients.answer = bt.dataset.p;
        const w = D.lookBackWindow(db, fix, R.ev(test.id));
        if (!fix.patients.to) { fix.patients.from = fix.patients.from || w.from; fix.patients.to = w.to; }    // look-back window filled in for you
        await save('Patient impact: ' + bt.dataset.p); draw();
      });
      $$('[data-pt]', c).forEach(bt => bt.onclick = async () => { keep3(); const k = bt.dataset.pt; fix.patients[k] = !fix.patients[k]; await save('Patient action'); draw(); });
      $$('#lbFrom,#lbTo,#pCount,#pChanged,#pRef,#pWho,#pWhen', c).forEach(el => el.onchange = async () => { keep3(); await save('Patient impact details'); });
      const nx = $('[data-fx="1"]', c); if (nx && !resolved) nx.onclick = async () => { keep3(); await save('Patient impact details'); step = 4; draw(); window.scrollTo(0, 0); };
    }
    if (step === 4) {
      const nr = $('#noRepeat', c);
      if (nr) nr.onclick = async () => { const r = await askReason({ title: 'Close without a repeat?', text: 'For example when the test was stopped for the day. The reason is kept in the fix record, and the person your SOP names still authorises testing to resume.', reasons: D.closeWithoutRepeatReasons(stop), okLabel: 'Continue' }); if (!r) return; fix.closedWithoutRepeat = r; await save('Close without repeat: ' + r); draw(); };
      const au = $('#fxAuth', c);
      if (au) au.onclick = async () => { fix.resume = fix.resume && fix.resume.by ? null : { by: R.signerName() + (R.role() ? ' (' + ({ admin: 'Admin', supervisor: 'Supervisor' }[R.role()] || R.role()) + ')' : ''), uid: R.user ? R.user.uid : '', at: new Date().toISOString() }; await save(fix.resume ? 'Testing authorised to resume by ' + fix.resume.by : 'Authorisation removed'); draw(); };
      const ab = $('#fxAuthBy', c);
      if (ab) ab.onchange = async () => { fix.resume = ab.value ? { by: ab.value, at: new Date().toISOString(), enteredBy: R.operator() || '' } : null; await save(fix.resume ? 'Testing authorised to resume by ' + fix.resume.by : 'Authorisation removed'); draw(); };
      const cf = $('#closeFix', c);
      if (cf) cf.onclick = async () => {
        // the person closing the fix is always recorded (FIX_BATCH #9)
        if (!(await ensureOperator('Closing a fix'))) return;
        const keep = JSON.parse(JSON.stringify(fix));
        fix.status = 'resolved'; fix.closedAt = new Date().toISOString(); fix.closedBy = R.operator() || '';
        try { if (!(await save('Fix closed – Resolved'))) { draw(); return; } } catch (e) { fix = keep; toast(friendlyError(e), 'err', 7000); draw(); return; }
        announce('Resolved.'); toast(test.name + ' is Resolved');
        ctx.render();
      };
    }
  }
  draw();
}
