/* Lab QC – quick entry (side panel on desktop, bottom sheet on phone) with the live run verdict,
   the test picker, and "edit a saved result" (reason required, history kept). */
import { R } from '../repo.js';
import * as D from '../domain.js';
import { esc, $, $$, fmtDate, fmtDateShort, localDate, localTime, parseNum, fmtNum, plural, debounce, dayOf } from '../util.js';
import { I, chip, ring, openSheet, openModal, askReason, toast, announce, levelBlock, setGauge, ST, limitsLine, whyLink, learnChip, friendlyError } from '../ui.js';
import { ensureOperator } from './operator.js';
import { amendReasonFor, lockNote } from '../lock.js';

const levelNamer = lot => id => { const i = lot.levels.findIndex(l => l.id === id); return i >= 0 ? D.levelLabel(lot.levels[i], i) : 'One level'; };

/* ---------- picker (Enter QC from the nav) ---------- */
export function openEntry(ctx, testId, opts) {
  opts = opts || {};
  if (testId) return openTestEntry(ctx, testId, opts);
  const db = R.db, today = R.today();
  const tests = D.activeTests(db).filter(t => D.currentLot(db, t.id));
  if (!tests.length) {
    const sh = openSheet({ kicker: 'Enter QC', title: 'No tests yet', onClose: () => backFromEnter(ctx) });
    sh.body.innerHTML = `<div class="empty">${''}<p>Set up a test first: the machine, the control lot and the target values.</p><a class="btn pri lg" href="#/wizard">${I('plus')}Set up your first test</a></div>`;
    sh.body.querySelector('a').addEventListener('click', () => sh.close('nav'));
    return;
  }
  const m = D.todayModel(db, today, R.evs());
  const due = [], other = [];
  for (const g of m.groups) for (const c of g.cards) (c.status === 'due' ? due : other).push({ c, g });
  const panels = m.groups.filter(g => g.panel);
  const sh = openSheet({ kicker: 'Enter QC', title: 'Which test?', label: 'Choose a test to enter QC', onClose: why => { if (why !== 'next') backFromEnter(ctx); } });
  const row = ({ c, g }) => `<button class="pick" data-pick="${esc(c.test.id)}"><span class="tc-ic" style="background:#F1F5F9;color:var(--mut);width:40px;height:40px;border-radius:10px;display:flex;align-items:center;justify-content:center">${I(ST[c.status] ? ST[c.status].i : 'clock')}</span><span><b>${esc(c.test.name)}</b><small>${esc(g.machine.name)}${c.lot ? ' · lot ' + esc(c.lot.lotNo || '–') : ''}</small></span>${chip(c.status === 'learning' ? 'learning' : c.status)}</button>`;
  sh.body.innerHTML = `${panels.length ? `<div class="mh2">${I('grid', 'sm')}Many parameters</div><div class="picklist">${panels.map(g => `<a class="pick" href="#/grid/${esc(g.machine.id)}" data-grid><span class="tc-ic" style="background:var(--teal-t);color:var(--teal);width:40px;height:40px;border-radius:10px;display:flex;align-items:center;justify-content:center">${I('grid')}</span><span><b>Grid entry · ${esc(g.machine.name)}</b><small>${plural(g.cards.length, 'parameter')} in one table · paste from Excel</small></span></a>`).join('')}</div>` : ''}
    ${due.length ? `<div class="mh2">${I('clock', 'sm')}Due now</div><div class="picklist">${due.map(row).join('')}</div>` : `<div class="note grey" style="margin-bottom:8px">${I('check-circle')}<span>Nothing is due right now. You can still add a QC check for any test.</span></div>`}
    ${other.length ? `<div class="mh2">${I('flask', 'sm')}Other tests</div><div class="picklist" style="margin-bottom:20px">${other.map(row).join('')}</div>` : ''}`;
  sh.body.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => { sh.close('next'); openTestEntry(ctx, b.dataset.pick, opts); });
  sh.body.querySelectorAll('[data-grid]').forEach(a => a.addEventListener('click', () => sh.close('next')));
  const f = sh.body.querySelector('[data-pick]'); if (f) setTimeout(() => f.focus(), 40);
}
function backFromEnter(ctx) { if (/^#\/enter/.test(location.hash)) ctx.go('today'); else ctx.render(); }

/* ---------- entry for one test ---------- */
export function openTestEntry(ctx, testId, opts) {
  opts = opts || {};
  const db = R.db;
  const test = R.test(testId), mach = R.machine(test.machineId) || { name: '' };
  let lot = D.currentLot(db, testId);
  if (!lot) { toast('Set up a control lot for ' + test.name + ' first', 'err'); return; }
  const fmt = R.fmt();
  // Stage A #2: a new lot in crossover is entered next to the current lot (recorded, not judged)
  const xlot = opts.repeatOf ? null : D.crossoverLot(db, testId);
  const st = { xvalues: {}, values: {}, tags: new Set(opts.repeatOf ? ['Repeat'] : []), op: R.operator(), back: false, date: localDate(), time: localTime(), note: '', noteOpen: false, expired: '', saved: null, valuesOk: false, beforeOk: false };
  const subFor = () => `${I('cpu', 'sm')}${esc(mach.name)} · ${I('vial', 'sm')}lot ${esc(lot.lotNo || '–')}${lot.expiry ? ' (exp ' + esc(fmtDate(lot.expiry, fmt)) + ')' : ''}`;
  const sub = subFor();
  const sh = openSheet({ kicker: opts.repeatOf ? 'Repeat QC' : 'Enter QC', title: test.name, sub, label: 'Enter QC for ' + test.name, onClose: why => { if (opts.onClose) opts.onClose(st.saved); else if (why !== 'next') backFromEnter(ctx); } });
  const body = sh.body;
  const unit = test.unit || '';

  function targetsNow() { return D.targetSnapshot(db, testId, lot, st.date + 'T' + st.time); }
  function form() {
    const tg = targetsNow();
    const li = D.learningInfo(db, testId, R.ev(testId));
    const sameDay = D.liveChecks(db, testId).filter(c => c.runDate === st.date && D.hasValues(c));
    const ops = db.staff.filter(s => s.active !== false);
    const e2 = D.lotExpiry(lot, st.date);
    body.innerHTML = `
      ${li.state === 'learning' ? `<div class="note grey" style="margin-bottom:12px">${I('trend')}<span><b>${esc(test.name)} has no QC limits for this lot – results are not evaluated.</b> Lab QC cannot accept these runs. Use your SOP's interim limits before reporting patients. <button class="linkbtn" data-goto-test>Add the bottle insert range</button></span></div>` : ''}
      ${e2.expired ? `<div class="note stop" style="margin-bottom:12px">${I('triangle')}<div><b>This control lot expired on ${esc(fmtDate(lot.expiry, fmt))}.</b> You can still save – the result will be flagged. Why was an expired lot used?<div class="tags" style="margin-top:8px" id="expR">${D.EXPIRED_REASONS.map(r => `<button class="tag ${st.expired === r ? 'on' : ''}" data-er="${esc(r)}">${esc(r)}</button>`).join('')}</div></div></div>` : e2.soon ? `<div class="note warn" style="margin-bottom:12px">${I('vial')}<span>Lot ${esc(lot.lotNo)} expires in ${plural(e2.daysLeft, 'day')}. Set up the new lot early so you can overlap.</span></div>` : ''}
      ${D.beforeLotStart(lot, st.date) ? `<div class="note warn" style="margin-bottom:12px" data-lotstart>${I('calendar')}<div><b>Lot ${esc(lot.lotNo || '–')} was started on ${esc(fmtDate(D.beforeLotStart(lot, st.date), fmt))}</b>, after this run date. Check the date, or confirm that this lot was already in use then.<div class="tags" style="margin-top:8px"><button type="button" class="tag ${st.beforeOk ? 'on' : ''}" aria-pressed="${st.beforeOk}" data-beforeok>The lot was in use on this date</button></div></div></div>` : ''}
      ${lockNote([st.date]) ? `<div class="note vio" style="margin-bottom:12px" data-locknote>${I('lock')}<span>${esc(lockNote([st.date]))}</span></div>` : ''}
      ${sameDay.length ? `<div class="note info" style="margin-bottom:12px">${I('info')}<span>${plural(sameDay.length, 'QC check')} already entered on ${st.date === localDate() ? 'today' : esc(fmtDate(st.date, fmt))} (${sameDay.map(c => esc(c.runTime || '–')).join(', ')}). Saving adds another check – for example for a second shift or after calibration.</span></div>` : ''}
      <div id="levels">${lot.levels.map((lv, i) => levelBlock(lv, i, tg[lv.id], unit, st.values[lv.id], 'ev-')).join('')}</div>
      ${xOn() ? `<div class="subh" data-xhead>${I('vial', 'sm')}New lot ${esc(xlot.lotNo || '–')} – crossover <span class="muted" style="font-weight:500">(optional · recorded, not judged: lot ${esc(lot.lotNo || '–')} decides)</span></div><div id="xlevels">${xlot.levels.map((lv, i) => levelBlock(lv, i, D.targetSnapshot(db, testId, xlot, st.date + 'T' + st.time)[lv.id], unit, st.xvalues[lv.id], 'xv-')).join('')}</div>` : ''}
      <div class="row" style="justify-content:space-between;margin:-2px 0 4px"><span class="help">${I('keyboard', 'xs')} Enter moves to the next level · decimal comma OK</span><button class="btn sec sm nextbtn" id="nextLv" type="button">Next ${I('chev-r', 'sm')}</button></div>
      <div class="subh">Tags <span class="muted" style="font-weight:500">(optional)</span></div><div class="tags" role="group" aria-label="Tags">${D.QUICK_TAGS.map(t => `<button type="button" class="tag ${st.tags.has(t) ? 'on' : ''}" aria-pressed="${st.tags.has(t)}" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div>
      <div class="subh">Entered by ${whyLink('operators', '')}</div>
      <div class="ops" id="ops" role="group" aria-label="Entered by">${ops.map(s => `<button type="button" class="op ${s.initials === st.op ? 'on' : ''}" aria-pressed="${s.initials === st.op}" data-op-i="${esc(s.initials)}" title="${esc(s.name || s.initials)}">${esc(s.initials)}</button>`).join('')}
        <button type="button" class="op add" id="opAdd">${I('plus', 'sm')} ${ops.length ? 'Add' : 'Add your initials'}</button></div>
      <div class="op-new" id="opNewRow" hidden style="margin-top:8px"><input class="inp" id="opNewIn" maxlength="4" placeholder="Initials" aria-label="New initials"><button type="button" class="btn sec sm" id="opNewOk">Add</button></div>
      <div class="when"><span>${I('clock', 'sm')}<span id="whenTxt"></span></span><button type="button" class="linkbtn" id="backBtn">${st.back ? 'Use now' : 'Entering a past result? Change date/time'}</button></div>
      <div class="backdate" id="backBox" ${st.back ? '' : 'hidden'}><div class="field"><label for="bdDate">Run date</label><input type="date" class="inp${st.dateErr ? ' bad' : ''}" id="bdDate" max="${localDate()}" value="${st.date}" ${st.dateErr ? 'aria-invalid="true" aria-describedby="bdDateErr"' : ''}>${st.dateErr ? `<span class="help" id="bdDateErr" role="alert" style="color:var(--stop);display:block;margin-top:4px">${esc(st.dateErr)}</span>` : ''}</div><div class="field"><label for="bdTime">Run time</label><input type="time" class="inp" id="bdTime" value="${st.time}"></div><span class="help" style="grid-column:1/-1">Rules are checked in run-time order. The time you typed it is kept separately.</span></div>
      <div style="margin-top:10px">${st.noteOpen ? `<div class="field"><label for="noteIn">Note</label><textarea class="inp" id="noteIn" rows="2" placeholder="e.g. new vial opened at 08:00">${esc(st.note)}</textarea></div>` : `<button type="button" class="linkbtn" id="noteBtn">${I('note', 'sm')}Add a note</button>`}</div>
      <div class="sh-foot"><div class="runprev none" id="runprev" aria-live="off"></div><div id="typoBox" class="typo" hidden></div><div class="entry-actions"><button class="btn pri lg block" id="saveBtn" type="button">Save</button></div><div class="help" id="saveErr" style="color:var(--stop);margin-top:6px" hidden></div></div>`;
    bindForm(tg);
  }

  const levelName = id => levelNamer(lot)(id);
  function xOn() { return !!xlot && st.date >= String(xlot.openedAt || '').slice(0, 10); }
  const setVal = (inp, v) => { if (inp.id.startsWith('xv-')) st.xvalues[inp.id.slice(3)] = v; else st.values[inp.id.slice(3)] = v; };
  function draft() {
    return D.makeCheck(db, { id: '__draft__', testId, lotId: lot.id, runDate: st.date, runTime: st.time, values: st.values, operator: st.op, tags: [...st.tags], note: st.note, repeatOf: opts.repeatOf || null, expiredReason: st.expired, enteredAt: new Date().toISOString() });
  }
  function update() {
    const tg = targetsNow();
    const d = draft();
    $$('.lv', body).forEach(b => { const id = b.dataset.lv, t = tg[id], v = d.values[id]; setGauge(b, (t && typeof v === 'number') ? QCz(v, t) : NaN); });
    const rp = $('#runprev', body), sv = $('#saveBtn', body), n = Object.keys(d.values).length;
    $('#whenTxt', body).textContent = `${fmtDate(st.date, fmt)} · ${st.time} · ${D.shiftFor(db.lab, st.time) || '–'} shift · by ${st.op || '–'}`;
    if (!n) { rp.className = 'runprev none'; rp.innerHTML = `${I('info', 'sm')}<span>Type the result for ${lot.levels.length > 1 ? 'each level' : 'the level'} to see the verdict.</span>`; sv.disabled = true; return; }
    const ev = D.evaluateTest(db, testId, { draft: d });
    const b = ev.byCheck[d.id];
    const li = D.learningInfo(db, testId, R.ev(testId));
    const txt = D.previewText(b.status, b.flags, levelName, lot.levels.length, li);
    const icon = b.status === 'pass' ? 'check-circle' : ST[b.status] ? ST[b.status].i : 'info';
    const partial = n < lot.levels.length ? ` <span style="opacity:.85">(${lot.levels.length - n} level${lot.levels.length - n > 1 ? 's' : ''} empty)</span>` : '';
    const unc = b.status === 'learning' ? [] : D.uncheckedLevels(d, lot);
    rp.className = 'runprev ' + b.status; rp.innerHTML = `${I(icon, 'sm')}<span><b>Preview:</b> ${esc(txt)}${unc.length ? ` <span style="opacity:.85">(${esc(unc.join(', '))} not checked – no target)</span>` : ''}${partial}</span>`;
    const e2 = D.lotExpiry(lot, st.date);
    sv.disabled = (e2.expired && !st.expired) || (!!D.beforeLotStart(lot, st.date) && !st.beforeOk);
  }
  const QCz = (v, t) => (v - t.mean) / t.sd;

  function bindForm() {
    const inputs = $$('.lvinp', body);
    const upd = debounce(update, 60);
    inputs.forEach((inp, i) => {
      inp.addEventListener('input', () => { const v = inp.value; setVal(inp, v); if (st.valuesOk) { st.valuesOk = false; } const tb = $('#typoBox', body); if (tb) tb.hidden = true; upd(); });
      inp.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); if (i < inputs.length - 1) inputs[i + 1].focus(); else { const sv = $('#saveBtn', body); if (!sv.disabled) save(); } }
      });
      inp.addEventListener('blur', () => { const n = parseNum(inp.value); inp.classList.toggle('bad', inp.value.trim() !== '' && !isFinite(n)); });
    });
    $('#nextLv', body).onclick = () => { const cur = inputs.indexOf(document.activeElement); const nx = inputs.find((x, k) => k > cur && !x.value) || inputs[(cur + 1) % inputs.length]; nx.focus(); };
    $$('[data-tag]', body).forEach(b => b.onclick = () => { const t = b.dataset.tag; st.tags.has(t) ? st.tags.delete(t) : st.tags.add(t); b.classList.toggle('on'); b.setAttribute('aria-pressed', st.tags.has(t)); });
    $$('[data-op-i]', body).forEach(b => b.onclick = () => { st.op = b.dataset.opI; R.setOperator(st.op); const og = $('#ops', body); og.classList.remove('need'); const se = $('#saveErr', body); if (se && /Entered by/.test(se.textContent)) se.hidden = true; $$('[data-op-i]', body).forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); update(); });
    $('#opAdd', body).onclick = () => { $('#opNewRow', body).hidden = false; $('#opNewIn', body).focus(); };
    const addOp = async () => { const v = $('#opNewIn', body).value.trim(); if (!v) return; const s = await R.addStaff(v); st.op = s.initials; R.setOperator(st.op); keepValues(); form(); update(); };
    $('#opNewOk', body).onclick = addOp;
    $('#opNewIn', body).addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addOp(); } });
    $('#backBtn', body).onclick = () => { st.back = !st.back; if (!st.back) { st.date = localDate(); st.time = localTime(); } keepValues(); form(); update(); if (st.back) $('#bdDate', body).focus(); };
    if (st.back) {
      $('#bdDate', body).onchange = e => {
        if (!e.target.value) return;
        // Stage A #17: a typed future run date is refused at the field
        if (e.target.value > localDate()) { st.dateErr = 'Run date cannot be in the future (' + fmtDate(e.target.value, R.fmt()) + ').'; keepValues(); form(); update(); $('#bdDate', body).focus(); return; }
        st.dateErr = '';
        st.date = e.target.value; keepValues();
        const nl = D.lotOnDate(db, testId, st.date);
        if (nl && nl.id !== lot.id) { st.values = Object.fromEntries(lot.levels.map((lv, i) => [nl.levels[i] ? nl.levels[i].id : lv.id, st.values[lv.id] || ''])); lot = nl; st.expired = ''; sh.setHead({ kicker: opts.repeatOf ? 'Repeat QC' : 'Enter QC', title: test.name, sub: subFor() }); toast('Lot ' + (lot.lotNo || '–') + ' was in use on that date'); }
        form(); update(); $('#bdDate', body).focus();
      };
      $('#bdTime', body).onchange = e => { if (e.target.value) { st.time = e.target.value; update(); } };
    }
    const nb = $('#noteBtn', body); if (nb) nb.onclick = () => { st.noteOpen = true; keepValues(); form(); update(); $('#noteIn', body).focus(); };
    const ni = $('#noteIn', body); if (ni) ni.oninput = () => { st.note = ni.value; };
    const bo = $('[data-beforeok]', body); if (bo) bo.onclick = () => { st.beforeOk = !st.beforeOk; bo.classList.toggle('on', st.beforeOk); bo.setAttribute('aria-pressed', String(st.beforeOk)); update(); };
    $$('[data-er]', body).forEach(b => b.onclick = () => { st.expired = b.dataset.er; $$('[data-er]', body).forEach(x => x.classList.toggle('on', x === b)); update(); });
    const gt = $('[data-goto-test]', body); if (gt) gt.onclick = () => { sh.close('next'); ctx.go('test/' + testId + '?edit=targets'); };
    $('#saveBtn', body).onclick = save;
    setTimeout(() => { if (body.contains(document.activeElement)) return; const f = inputs.find(x => !x.value) || inputs[0]; if (f) f.focus(); }, 60);
  }
  function keepValues() { $$('.lvinp', body).forEach(inp => setVal(inp, inp.value)); }

  async function save() {
    keepValues();
    const err = $('#saveErr', body);
    const nowD = localDate(), nowT = localTime();
    if (st.date > nowD || (st.date === nowD && st.time > nowT && minutesBetween(nowT, st.time) > 5)) { err.hidden = false; err.textContent = 'The run date/time is in the future. Please check it.'; return; }
    const bad = Object.entries(st.values).filter(([, v]) => String(v).trim() !== '' && !isFinite(parseNum(v)));
    if (bad.length) { err.hidden = false; err.textContent = 'Some values are not numbers. Please check them.'; return; }
    err.hidden = true;
    // every result names the person who entered it (FIX_BATCH #9)
    if (!st.op) {
      err.hidden = false; err.textContent = 'Pick who is entering ("Entered by") before saving.';
      const og = $('#ops', body); og.classList.add('need'); const f = og.querySelector('button'); if (f) f.focus();
      return;
    }
    const c = D.makeCheck(db, { testId, lotId: lot.id, runDate: st.date, runTime: st.time, values: st.values, operator: st.op, tags: [...st.tags], note: st.note.trim(), repeatOf: opts.repeatOf || null, expiredReason: st.expired });
    if (!D.hasValues(c)) return;
    if (D.beforeLotStart(lot, c.runDate)) { if (!st.beforeOk) return; c.beforeLotStart = D.beforeLotStart(lot, c.runDate); }
    try { R._guard(); } catch (e) { toast(e.message, 'err', 6000); return; }   // a read-only login is told first
    // "Check value – decimal slip?" (FIX_BATCH #6): fix it, or say it is correct (recorded in the audit log)
    // crossover values for the new lot (optional): a separate record linked to this run, never judged
    const xc = xOn() && Object.values(st.xvalues).some(v => String(v).trim() !== '') ? D.makeCheck(db, { testId, lotId: xlot.id, runDate: st.date, runTime: st.time, values: st.xvalues, operator: st.op, tags: ['Crossover'], crossoverOf: c.id, expiredReason: D.lotExpiry(xlot, st.date).expired ? st.expired : '' }) : null;
    if (xc && Object.entries(st.xvalues).some(([, v]) => String(v).trim() !== '' && !isFinite(parseNum(v)))) { err.hidden = false; err.textContent = 'Some new-lot values are not numbers. Please check them.'; return; }
    const odd = D.implausibleValues(c, lot, test).concat(xc ? D.implausibleValues(xc, xlot, test).map(o => Object.assign({ x: true }, o)) : []);
    if (odd.length && !st.valuesOk) { showTypo(odd); return; }
    const am = await amendReasonFor([c.runDate], 'This result');
    if (!am) return;
    $('#saveBtn', body).disabled = true;
    try { await R.saveCheck(c, !!xc, { amendReason: am.reason, valuesConfirmed: odd.some(o => !o.x) && st.valuesOk }); if (xc) await R.saveCheck(xc, false, { amendReason: am.reason, valuesConfirmed: odd.some(o => o.x) && st.valuesOk }); } catch (e) { if (e.code === 'check-value') { $('#saveBtn', body).disabled = false; showTypo(e.odd || odd); return; } toast(friendlyError(e), 'err', 6000); $('#saveBtn', body).disabled = false; return; }
    st.saved = c;
    if (opts.onSaved) { opts.onSaved(c); sh.close('next'); return; }
    ctx.render();            // refresh the page behind the sheet (Today, test page…)
    showVerdict(c);
  }

  function showTypo(odd) {
    const tb = $('#typoBox', body);
    tb.innerHTML = `<div class="note stop" role="alert">${I('triangle')}<div><b>Check value – decimal slip?</b><ul>${odd.map(o => `<li>${o.x ? 'New lot – ' : ''}${esc(D.levelLabel((o.x ? xlot : lot).levels[o.idx], o.idx))}: <b>${esc(String(o.value))}</b> ${esc(unit)} is ${esc(o.why)}</li>`).join('')}</ul>
      <div class="row"><button type="button" class="btn pri sm" data-typofix>Fix the value</button><button type="button" class="btn sec sm" data-typook>Value is correct – save</button></div></div></div>`;
    tb.hidden = false;
    tb.querySelector('[data-typofix]').onclick = () => { tb.hidden = true; const inp = $((odd[0].x ? '#xv-' : '#ev-') + CSS.escape(odd[0].levelId), body); if (inp) { inp.focus(); inp.select(); } };
    tb.querySelector('[data-typook]').onclick = () => { st.valuesOk = true; tb.hidden = true; save(); };
    setTimeout(() => { const f = tb.querySelector('[data-typofix]'); if (f) f.focus(); }, 30);
  }

  function showVerdict(c) {
    const ev = R.ev(testId), b = ev.byCheck[c.id];
    const status = b.status;
    const li = D.learningInfo(db, testId, ev);
    const vt = D.verdictText(status, { testName: test.name, machineName: mach.name, flags: b.flags, levelNameOf: levelName, nLevels: lot.levels.length, learning: li });
    const next = D.nextDue(db, R.today(), testId, R.evs());
    const m = D.todayModel(db, R.today(), R.evs());
    const tg = c.targets;
    const lvChips = lot.levels.map((lv, i) => {
      const v = c.values[lv.id]; if (typeof v !== 'number') return '';
      const t = tg[lv.id]; const z = t ? (v - t.mean) / t.sd : NaN; const zn = D.zoneOf(z);
      const col = !t ? '#CBD5E1' : zn.k === 'z2' ? '#B91C1C' : zn.k === 'z1' ? '#F59E0B' : '#15803D';
      return `<span><i style="background:${col}"></i>${esc(D.levelLabel(lv, i))} ${esc(String(v))} · ${t ? zn.text : 'not checked'}</span>`;
    }).join('');
    const icon = status === 'pass' ? `<svg class="i draw" aria-hidden="true" viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg>` : I(ST[status] ? ST[status].i : 'info');
    let acts = '';
    const nextBtn = next ? `<button class="btn pri lg block" data-next="${esc(next.id)}">Next: ${esc(next.name)} ${I('chev-r')}</button>` : `<button class="btn pri lg block" data-done>Back to Today</button>`;
    if (status === 'stop') acts = `<button class="btn danger lg block" data-fix>${I('wrench')}Start fix steps</button><button class="btn sec block" data-chart>${I('chart', 'sm')}See chart</button>`;
    else if (status === 'warn') acts = nextBtn + `<button class="btn sec block" data-chart>${I('chart', 'sm')}See chart</button>`;
    else acts = nextBtn;
    const dup = D.duplicateInfo(db, c);
    body.innerHTML = `<div class="verdict ${status} ${status === 'stop' ? 'shake' : ''}" role="status"><div class="vd-ic pop">${icon}</div><div class="vd-w">${esc(vt.word.toUpperCase())}</div>
      <p class="vd-say">${esc(vt.say)}</p>${vt.why ? `<p class="vd-why">${esc(vt.why)}</p>` : ''}${status !== 'learning' && D.uncheckedLevels(c, lot).length ? `<p class="vd-why"><b>${esc(D.uncheckedLevels(c, lot).join(', '))}: not evaluated</b> – no target yet.</p>` : ''}<div class="vd-lv">${lvChips}</div>
      ${status !== 'stop' && m.progress.total ? `<div class="vd-prog">${ring(m.progress.done, m.progress.total, 28, 3.5, ' ')}${m.progress.done} of ${m.progress.total} done today</div>` : ''}
      <div class="vd-act">${acts}<button class="btn ghost block" data-edit>${I('pen', 'sm')}Correct this result</button></div></div>
      <p class="help" style="margin:14px 0 18px;text-align:center">Saved ${esc(fmtDate(c.runDate, fmt))} ${esc(c.runTime)} by ${esc(c.operator || '–')} · lot ${esc(lot.lotNo || '–')}${c.runDate !== localDate() ? ' · entered today' : ''}${dup.exact ? ' · <span class="duptag">possible duplicate</span>' : ''}${c.expiredReason ? ' · <span class="flagtag">expired lot</span>' : ''}</p>`;
    announce(vt.word + '. ' + vt.say);
    const q = s => body.querySelector(s);
    if (q('[data-next]')) q('[data-next]').onclick = () => { const id = q('[data-next]').dataset.next; sh.close('next'); ctx.render(); openTestEntry(ctx, id, {}); };
    if (q('[data-done]')) q('[data-done]').onclick = () => { sh.close('next'); ctx.go('today'); };
    if (q('[data-fix]')) q('[data-fix]').onclick = async () => { await R.startFix(c.id); sh.close('next'); ctx.go('fix/' + c.id); };
    if (q('[data-chart]')) q('[data-chart]').onclick = () => { sh.close('next'); ctx.go('test/' + testId); };
    q('[data-edit]').onclick = async () => { const n = await openEditCheck(ctx, c.id, { quickReason: 'Typo right after saving' }); if (n) { st.saved = n; showVerdict(n); } };
    const f = q('.vd-act .btn'); if (f) setTimeout(() => f.focus(), 50);
  }
  form(); update();
  return sh;
}
function minutesBetween(a, b) { const [h1, m1] = a.split(':').map(Number), [h2, m2] = b.split(':').map(Number); return (h2 * 60 + m2) - (h1 * 60 + m1); }

/* ---------- edit / delete a saved result ---------- */
export async function openEditCheck(ctx, checkId, o) {
  o = o || {};
  const c = R.check(checkId);
  if (!c) return null;
  const test = R.test(c.testId), lot = R.lot(c.lotId), fmt = R.fmt();
  const hist = (c.history || []).slice().reverse();
  const reasons = [o.quickReason].filter(Boolean).concat(D.EDIT_REASONS);
  const ln = lockNote([c.runDate]);
  const body = `<p class="muted" style="margin-bottom:12px">${esc(test.name)} · ${esc(fmtDate(c.runDate, fmt))} ${esc(c.runTime || '')} · by ${esc(c.operator || '–')}. The old values stay in this result's history.</p>${ln ? `<div class="note vio" style="margin-bottom:12px">${I('lock')}<span>${esc(ln)} Your reason below is kept as the amendment reason.</span></div>` : ''}
    <div class="grid2">${lot.levels.map((lv, i) => `<div class="field"><label for="ed-${esc(lv.id)}">${esc(D.levelLabel(lv, i))}</label><input class="inp" id="ed-${esc(lv.id)}" data-lv="${esc(lv.id)}" inputmode="decimal" value="${c.values[lv.id] != null ? esc(String(c.values[lv.id])) : ''}"></div>`).join('')}
    <div class="field"><label for="ed-date">Run date</label><input class="inp" type="date" id="ed-date" max="${localDate()}" value="${esc(c.runDate)}"></div><div class="field"><label for="ed-time">Run time</label><input class="inp" type="time" id="ed-time" value="${esc(c.runTime || '')}"></div></div>
    <div class="field" style="margin-top:14px"><span class="lbl">Reason for the change <span class="muted" style="font-weight:500">(required)</span></span><div class="tags" style="margin:2px 0 8px">${reasons.map(r => `<button type="button" class="tag" data-r="${esc(r)}">${esc(r)}</button>`).join('')}</div>
    <textarea class="inp" id="reasonTxt" rows="2" placeholder="Why is this result being changed?" aria-label="Reason"></textarea><span class="help" id="reasonErr" hidden style="color:var(--stop)">Please give a reason.</span></div>
    ${hist.length ? `<div class="subh" style="margin-top:18px">${I('history', 'sm')}History</div><ul class="ckl">${hist.map(h => `<li style="align-items:flex-start;min-height:0;padding:4px 0"><span class="histtag">${esc(fmtDateShort(dayOf(h.at), fmt))}</span><span>${esc(h.reason)}${h.before && h.before.values ? ' – was ' + esc(Object.entries(h.before.values).map(([k, v]) => { const i = lot.levels.findIndex(l => l.id === k); return (i >= 0 ? 'L' + (i + 1) : '') + ' ' + v; }).join(', ')) : ''}${h.by ? ' · ' + esc(h.by) : ''}</span></li>`).join('')}</ul>` : ''}`;
  const v = await openModal({
    title: 'Correct a saved result', body, wide: true,
    actions: [{ label: `${I('trash', 'sm')}Delete result`, cls: 'dangerl', value: 'delete' }, { label: 'Cancel', cls: 'sec', value: 'cancel' }, { label: 'Save change', cls: 'pri', value: 'ok' }],
    onOpen: el => { const t = el.querySelector('#reasonTxt'); const clear = () => { t.classList.remove('bad'); el.querySelector('#reasonErr').hidden = true; }; t.addEventListener('input', clear); el.querySelectorAll('[data-r]').forEach(b => b.onclick = () => { el.querySelectorAll('[data-r]').forEach(x => x.classList.toggle('on', x === b)); t.value = b.dataset.r; clear(); }); },
    validate: (el, val) => { if (val !== 'ok') return true; const dd = el.querySelector('#ed-date'); if (dd.value > localDate()) { dd.classList.add('bad'); toast('The run date is in the future', 'err'); return false; } const ok = !!el.querySelector('#reasonTxt').value.trim(); el.querySelector('#reasonErr').hidden = ok; if (!ok) el.querySelector('#reasonTxt').classList.add('bad'); return ok; },
    collect: (el, val) => val === 'ok' ? { values: Object.fromEntries([...el.querySelectorAll('[data-lv]')].map(i => [i.dataset.lv, i.value])), runDate: el.querySelector('#ed-date').value, runTime: el.querySelector('#ed-time').value, reason: el.querySelector('#reasonTxt').value.trim() } : val,
  });
  if (!v || v === 'cancel') return null;
  if (!(await ensureOperator(v === 'delete' ? 'Deleting a result' : 'A correction'))) return null;
  if (v === 'delete') {
    const reason = await askReason({ title: 'Delete this result?', text: 'The result is kept on record as deleted, with your reason, and no longer counts in charts or rules.', reasons: ['Entered twice', 'Wrong test', 'Control run in error'], okLabel: 'Delete result', danger: true });
    if (!reason) return null;
    await R.deleteCheck(checkId, reason);
    toast('Result deleted (kept in the history)');
    if (ctx) ctx.render();
    return null;
  }
  const changes = { values: v.values, reason: v.reason };
  if (v.runDate && v.runDate !== c.runDate) changes.runDate = v.runDate;
  if (v.runTime !== (c.runTime || '')) changes.runTime = v.runTime;
  let n;
  try { n = await R.editCheck(checkId, changes, v.reason); }
  catch (e) {
    if (e.code !== 'check-value') { toast(friendlyError(e), 'err', 6000); return null; }
    const ok = await openModal({ title: 'Check value – decimal slip?', alert: true, body: `<p class="muted">${esc(e.message)}</p>`, actions: [{ label: 'Fix the value', cls: 'sec', value: 'cancel' }, { label: 'Value is correct', cls: 'pri', value: 'ok' }] });
    if (ok !== 'ok') return null;
    n = await R.editCheck(checkId, Object.assign({}, changes, { valuesConfirmed: true }), v.reason);
  }
  toast('Result corrected. The old value is kept in the history.');
  if (ctx && !o.noRender) ctx.render();
  return n;
}
