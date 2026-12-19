/* Lab QC – Enter QC (Stage 2 #3): the fast-entry grid, the default way to enter QC.
   One analyser at a time (tabs), the run context once at the top (date/time, shift, control lot, Entered by),
   one row per test with target ± SD and the live SD under every value, a live verdict per row, a sticky save bar
   (Enter = next value, Ctrl+S = save, paste a block from Excel). On a phone every test is a card with big inputs.
   Every Stage 1 check stays: "Entered by" required, decimal-slip "Check value" (fix or "Value is correct", audited),
   expired lot reason, run date before the lot start, locked months (amendment reason), read-only logins. */
import { R } from '../repo.js';
import * as D from '../domain.js';
import { esc, $, $$, fmtDate, fmtDateShort, fmtNum, fmtSD, localDate, localTime, parseNum, plural } from '../util.js';
import { I, chip, toast, announce, emptyState, ST, friendlyError, fieldError } from '../ui.js';
import { ensureOperator, pickOperator } from './operator.js';
import { amendReasonFor, lockNote } from '../lock.js';
import { openEditCheck } from './entry.js';

/* the grid's state survives re-renders (sync from another device, operator change); it is per analyser */
const S = { mid: null, date: null, time: null, back: false, values: {}, confirmed: {}, expReason: '', beforeOk: false, showAll: false, saved: null };
function reset(mid) { Object.assign(S, { mid, date: localDate(), time: localTime(), back: false, values: {}, confirmed: {}, expReason: '', beforeOk: false, showAll: false, saved: null, dateErr: '' }); }

/* Stage A #2: a test with a new lot in crossover gets a second row for the new lot (recorded, not judged) */
const key = t => t._key || t.id;
const machinesWithTests = db => db.machines.slice().sort((a, b) => (a.order || 0) - (b.order || 0)).filter(m => D.testsOfMachine(db, m.id).some(t => D.currentLot(db, t.id)));
function dueCount(db, mid, date) {
  return D.testsOfMachine(db, mid).filter(t => D.currentLot(db, t.id)).filter(t => { const ds = D.dayState(db, t, date); return ds.scheduled && !ds.done && !ds.closed; }).length;
}

export function render(main, params, ctx) {
  const db = R.db, fmt = R.fmt();
  const machines = machinesWithTests(db);
  if (!machines.length) {
    main.innerHTML = `<div class="pg"><div class="pg-head"><div><div class="pg-meta"><a href="#/today">Today</a><span class="sep">/</span>Enter QC</div><h1 class="pg-t">Enter QC</h1></div></div>${R.canManage() ? emptyState('flask', 'No tests yet', 'Set up a machine, its tests and the control lot first.', `<a class="btn pri" href="#/wizard">${I('plus')}Set up your first test</a>`) : emptyState('flask', 'No tests yet', 'Your lab admin or supervisor sets up the machines, tests and control lots first.', '')}</div>`;
    return;
  }
  const want = params.id && machines.find(m => m.id === params.id);
  const today = R.today();
  let mach = want || machines.find(m => m.id === S.mid) || machines.find(m => dueCount(db, m.id, today)) || machines[0];
  if (S.mid !== mach.id) reset(mach.id);
  if (!S.back) { S.date = localDate(); S.time = localTime(); }
  const tests = D.testsOfMachine(db, mach.id).filter(t => D.currentLot(db, t.id));
  const lotFor = t => t._x || D.lotOnDate(db, t.id, S.date);   // back-dated rows use the lot that was in use on that date
  const enteredOn = t => D.liveChecks(db, t.id).filter(c => c.runDate === S.date && D.hasValues(c));
  let rows = tests.filter(t => S.showAll || !enteredOn(t).length || (S.values[t.id] && Object.values(S.values[t.id]).some(v => String(v).trim())));
  const allDone = !rows.length;
  if (allDone) rows = tests;
  rows = rows.flatMap(t => { const x = D.crossoverLot(db, t.id); return x && S.date >= String(x.openedAt || '').slice(0, 10) ? [t, Object.assign({}, t, { _x: x, _key: t.id + '~x' })] : [t]; });
  const maxLv = Math.max(1, ...tests.map(t => lotFor(t).levels.length));
  const firstLot = lotFor(tests[0]);
  const colName = i => { const lv = firstLot && firstLot.levels[i]; if (!lv) return 'Level ' + (i + 1); const n = (lv.name || '').trim(); return 'Level ' + (i + 1) + (n && !/^(level|lvl|l)\s*\d+$/i.test(n) ? ' · ' + n : ''); };
  const lots = [...new Set(rows.filter(t => !t._x).map(lotFor))];
  const expiredLots = lots.filter(l => D.lotExpiry(l, S.date).expired);
  const earlyLots = lots.filter(l => D.beforeLotStart(l, S.date));
  const shift = D.shiftFor(db.lab, S.time) || '–';
  const op = R.operator(), opSt = op ? db.staff.find(x => x.initials === op) : null;
  const ln = lockNote([S.date]);
  const lotTxt = lots.length === 1 ? `${esc(lots[0].lotNo || '–')} ${lots[0].expiry ? `<span class="${D.lotExpiry(lots[0], S.date).expired ? 'v-s' : 'ok-lot'}">${D.lotExpiry(lots[0], S.date).expired ? 'expired ' : 'valid to '}${esc(fmtDate(lots[0].expiry, fmt))}</span>` : ''}` : plural(lots.length, 'lot');

  main.innerHTML = `<div class="pg pg-entry"><div class="pg-head"><div><div class="pg-meta"><a href="#/today">Today</a><span class="sep">/</span>Enter QC</div><h1 class="pg-t">Enter QC</h1></div>
      ${machines.length > 1 ? `<div class="seg mseg" role="tablist" aria-label="Analyser">${machines.map(m => { const n = dueCount(db, m.id, today); return `<button type="button" role="tab" aria-selected="${m.id === mach.id}" class="${m.id === mach.id ? 'on' : ''}" data-mach="${esc(m.id)}" title="${esc(m.name)}${n ? ` – ${n} due` : ''}"><span class="mn">${esc(m.name)}</span>${n ? `<span class="cnt">${n}<span class="cnt-w"> due</span></span>` : ''}</button>`; }).join('')}</div>` : ''}</div>
    <div class="ctx" role="group" aria-label="Run details">
      <div class="f"><span class="lbl2">Run date &amp; time</span><div class="fv">${I('calendar', 'sm')}<span id="gWhen">${esc(fmtDate(S.date, fmt))} ${esc(S.time)}</span><button type="button" class="linkbtn" id="gBack" aria-expanded="${S.back}">${S.back ? 'Use now' : 'Change'}</button></div></div>
      <div class="f"><span class="lbl2">Shift</span><div class="fv"><span id="gShift">${esc(shift)}</span></div></div>
      <div class="f"><span class="lbl2">Control lot</span><div class="fv">${lotTxt}</div></div>
      <div class="f"><span class="lbl2">Entered by</span><div class="fv"><span class="op-av sm" aria-hidden="true">${esc(op || '?')}</span><span>${esc(op ? (opSt && opSt.name) || op : 'Not picked')}</span><button type="button" class="linkbtn" id="opBtn">Change</button></div></div>
    </div>
    ${S.back ? `<div class="backdate gback"><div class="field"><label for="gDate">Run date</label><input type="date" class="inp${S.dateErr ? ' bad' : ''}" id="gDate" max="${localDate()}" value="${S.date}" ${S.dateErr ? 'aria-invalid="true" aria-describedby="gDateErr"' : ''}>${S.dateErr ? `<span class="help fx-err" id="gDateErr" role="alert" style="color:var(--stop);display:block;margin-top:4px">${esc(S.dateErr)}</span>` : ''}</div><div class="field"><label for="gTime">Run time</label><input type="time" class="inp" id="gTime" value="${S.time}"></div><span class="help" style="grid-column:1/-1">Rules are checked in run-time order. The time you typed it is kept separately.</span></div>` : ''}
    ${ln ? `<div class="note vio" style="margin-bottom:12px" data-locknote>${I('lock')}<span>${esc(ln)}</span></div>` : ''}
    ${expiredLots.length ? `<div class="note stop" style="margin-bottom:12px">${I('triangle')}<span>Lot ${esc(expiredLots.map(l => l.lotNo).join(', '))} has expired. You can still save – results are flagged. Why was an expired lot used?<span class="tags" style="margin-top:8px;display:flex" id="gExpR">${D.EXPIRED_REASONS.map(r => `<button type="button" class="tag ${S.expReason === r ? 'on' : ''}" aria-pressed="${S.expReason === r}" data-ger="${esc(r)}">${esc(r)}</button>`).join('')}</span></span></div>` : ''}
    ${earlyLots.length ? `<div class="note warn" style="margin-bottom:12px" data-lotstart>${I('calendar')}<div><b>Lot ${esc(earlyLots.map(l => l.lotNo || '–').join(', '))} was started on ${esc(fmtDate(D.beforeLotStart(earlyLots[0], S.date), fmt))}</b>, after this run date. Check the date, or confirm that the lot was already in use then.<div class="tags" style="margin-top:8px"><button type="button" class="tag ${S.beforeOk ? 'on' : ''}" aria-pressed="${S.beforeOk}" data-beforeok>The lot was in use on this date</button></div></div></div>` : ''}
    ${savedNote(fmt)}
    ${allDone ? `<div class="note grey" style="margin-bottom:12px">${I('check-circle')}<span>Every test on ${esc(mach.name)} already has a result on ${S.date === localDate() ? 'today' : esc(fmtDate(S.date, fmt))}. Values you type here are saved as another run (for example a second shift).</span></div>` : ''}
    <div class="eg" id="gtab" role="table" aria-label="${esc(mach.name)}: QC values" style="--lv:${maxLv}">
      <div class="eg-row eg-head" role="row"><div role="columnheader">Test</div>${[...Array(maxLv).keys()].map(i => `<div role="columnheader">${esc(colName(i))}<small>target ± SD</small></div>`).join('')}<div role="columnheader">Result <small>updates as you type</small></div></div>
      ${rows.map((t, ti) => rowHtml(t, ti, lotFor(t), maxLv)).join('')}
    </div>
    ${!allDone && rows.length < tests.length && !S.showAll ? `<div class="row" style="margin-top:8px"><button type="button" class="linkbtn" id="gShowAll">${I('plus', 'sm')}Add another run for a test already entered ${S.date === localDate() ? 'today' : 'on this date'}</button></div>` : ''}
    <div class="savebar" id="gBar"><div class="sum" id="gSum" aria-live="off"></div><div class="keys" aria-hidden="true">${I('keyboard', 'sm')}<kbd>Enter</kbd> next value · <kbd>Ctrl</kbd> <kbd>S</kbd> save · paste from Excel</div><button type="button" class="btn pri lg" id="gSave" disabled>Save</button></div>
    ${doneList(tests, maxLv, fmt)}
  </div>`;
  bind(main, ctx, mach, tests, rows, lotFor);
  refreshAll(main, rows, lotFor);
}

/* ---------- one test row (a card on a phone) ---------- */
function rowHtml(t, ti, lot, maxLv) {
  const tg = D.targetSnapshot(R.db, t.id, lot, S.date + 'T' + S.time);
  const li = D.learningInfo(R.db, t.id, R.ev(t.id));
  const vals = S.values[key(t)] || {};
  return `<div class="eg-row ${t._x ? 'xrow' : ''}" role="row" data-t="${esc(key(t))}"><div class="tn" role="rowheader"><b>${esc(t.name)}</b><small>${t._x ? 'new lot ' + esc(t._x.lotNo || '–') + ' · crossover, not judged' : esc(t.unit || '') + (li.state === 'learning' ? ' · no QC limits' : '')}</small></div>
    ${[...Array(maxLv).keys()].map(i => { const lv = lot.levels[i]; if (!lv) return '<div role="cell"></div>'; const x = tg[lv.id];
      const id = `g-${ti}-${i}`;
      return `<div class="cell" role="cell" data-cell="${esc(lv.id)}"><label class="lbl" for="${id}">${esc(D.levelLabel(lv, i))}</label><input class="val gcell" id="${id}" data-r="${ti}" data-c="${i}" data-lv="${esc(lv.id)}" inputmode="decimal" autocomplete="off" enterkeyhint="next" aria-label="${esc(t.name)} ${esc(D.levelLabel(lv, i))}" aria-describedby="${id}-h" value="${esc(vals[lv.id] || '')}"><span class="hint" id="${id}-h">${x ? `<b>${esc(fmtNum(x.mean, x.mean))}</b> ± ${esc(fmtNum(x.sd, x.mean))}` : 'no target yet'}<span class="z"></span></span></div>`; }).join('')}
    <div class="res-cell" role="cell" data-res="${esc(t.id)}"></div></div>`;
}

function savedNote(fmt) {
  if (!S.saved) return '';
  const s = S.saved, stops = s.res.filter(x => x.s === 'stop');
  return `<div class="gsaved ${stops.length ? 'has-stop' : ''}" role="status">${I(stops.length ? 'octagon' : 'check-circle')}<div><b>Saved ${plural(s.res.length, 'test')} at ${esc(s.time)} · ${esc(s.by)}</b>${stops.length ? `<p>${stops.map(x => `<span class="gs-stop">${esc(x.name)}: Stop${x.rule ? ' (' + esc(x.rule) + ')' : ''} – hold patient results as your SOP says. <a class="btn danger sm" href="#/fix/${esc(x.id)}">Start fix</a></span>`).join('')}</p>` : ''}</div></div>`;
}

function doneList(tests, maxLv, fmt) {
  const list = [];
  for (const t of tests) for (const c of D.liveChecks(R.db, t.id).filter(c => c.runDate === S.date && D.hasValues(c))) list.push({ t, c });
  if (!list.length) return '';
  list.sort((a, b) => (a.c.runTime || '') < (b.c.runTime || '') ? -1 : 1);
  return `<section class="card done-list" aria-label="Already entered"><div class="card-h"><h2>Already entered ${S.date === localDate() ? 'today' : 'on ' + esc(fmtDate(S.date, fmt))}</h2><span class="sub">${plural(new Set(list.map(x => x.t.id)).size, 'test')}</span></div>
    <div class="tscroll"><table class="t"><thead><tr><th>Test</th>${[...Array(maxLv).keys()].map(i => `<th class="n c-l${i + 1}">Level ${i + 1}</th>`).join('')}<th>Result</th><th>Run</th><th class="act"><span class="sr">Action</span></th></tr></thead><tbody>
    ${list.map(({ t, c }) => { const lot = R.lot(c.lotId); const b = R.ev(t.id).byCheck[c.id] || { status: 'learning', rules: [] }; const rule = b.status === 'stop' ? (b.rules || []).filter(r => r !== '1_2s').map(D.ruleLabel).join(', ') : b.status === 'warn' ? '1-2s' : '';
      const fx = b.status === 'stop' ? R.fixForStop(c.id) : null, shownSt = fx && fx.status === 'resolved' ? 'res' : b.status;
      return `<tr class="is-${shownSt}"><td class="tname"><b>${esc(t.name)}</b></td>${[...Array(maxLv).keys()].map(i => { const lv = lot && lot.levels[i]; const v = lv ? c.values[lv.id] : undefined; return `<td class="n c-l${i + 1}">${typeof v === 'number' ? esc(fmtNum(v, v)) : ''}</td>`; }).join('')}
        <td>${chip(shownSt === 'learning' ? 'learning' : shownSt)}${rule ? `<span class="rule-tag">${esc(rule)}</span>` : ''}</td><td class="runc">${esc(c.runTime || '–')} · ${esc(c.operator || '–')}</td>
        <td class="act">${shownSt === 'stop' ? `<a class="btn danger sm" href="#/fix/${esc(c.id)}">${fx ? 'Continue fix' : 'Start fix'}</a> ` : ''}<button type="button" class="btn ghost sm" data-correct="${esc(c.id)}" aria-label="Correct ${esc(t.name)} ${esc(c.runTime || '')}">${I('pen', 'sm')}Correct</button></td></tr>`; }).join('')}
    </tbody></table></div></section>`;
}

/* ---------- live verdicts ---------- */
function rowDraft(t, lotFor) {
  const vals = S.values[key(t)] || {};
  if (!Object.values(vals).some(v => String(v).trim() !== '')) return null;
  const lot = lotFor(t);
  const clean = {};
  for (const [k, v] of Object.entries(vals)) if (String(v).trim() !== '') clean[k] = v;
  return D.makeCheck(R.db, { id: '__g_' + t.id, testId: t.id, lotId: lot.id, runDate: S.date, runTime: S.time, values: clean, operator: R.operator() });
}
/** The row's state: empty | bad (not a number) | check (decimal slip, not confirmed) | ready (+ status). */
function rowState(t, lotFor) {
  const vals = S.values[key(t)] || {};
  const bad = Object.entries(vals).filter(([, v]) => String(v).trim() !== '' && !isFinite(parseNum(v))).map(([k]) => k);
  if (bad.length) return { kind: 'bad', bad };
  const d = rowDraft(t, lotFor);
  if (!d || !D.hasValues(d)) return { kind: 'empty' };
  const lot = lotFor(t);
  const odd = D.implausibleValues(d, lot, t);
  const b = D.evaluateTest(R.db, t.id, { draft: d }).byCheck[d.id];
  const early = !!D.beforeLotStart(lot, S.date) && !S.beforeOk;
  if (odd.length && !S.confirmed[key(t)]) return { kind: 'check', odd, d, b, lot };
  return { kind: early ? 'early' : 'ready', d, b, odd, lot };
}
const plain = (b) => b.status === 'stop' ? 'Hold patient results as your SOP says' : b.status === 'warn' ? 'Check the chart before reporting' : b.status === 'learning' ? 'Not evaluated – no QC limits for this lot' : b.status === 'crossover' ? 'Recorded for the new lot – the current lot decides' : 'Within 2 SD';
function refreshRow(main, t, lotFor) {
  const row = main.querySelector(`.eg-row[data-t="${CSS.escape(key(t))}"]`); if (!row) return null;
  const st = rowState(t, lotFor);
  const cell = row.querySelector('[data-res]');
  const zs = st.b ? st.b.z : {};
  row.querySelectorAll('.cell[data-cell]').forEach(c => {
    const lv = c.dataset.cell, inp = c.querySelector('input'), z = zs[lv], zEl = c.querySelector('.z');
    c.classList.remove('pass', 'warn', 'stop', 'check', 'bad');
    inp.removeAttribute('aria-invalid');
    if (st.kind === 'bad' && st.bad.includes(lv)) { c.classList.add('bad'); inp.setAttribute('aria-invalid', 'true'); zEl.textContent = ' not a number'; zEl.className = 'z s'; return; }
    if (st.odd && st.odd.some(o => o.levelId === lv) && st.kind === 'check') { c.classList.add('check'); inp.setAttribute('aria-invalid', 'true'); }
    else if (inp.value.trim() && isFinite(z)) { const a = Math.abs(z); c.classList.add(a > 3 ? 'stop' : a > 2 ? 'warn' : 'pass'); }
    zEl.textContent = inp.value.trim() && isFinite(z) ? ' ' + fmtSD(z) : '';
    zEl.className = 'z ' + (!isFinite(z) ? '' : Math.abs(z) > 3 ? 's' : Math.abs(z) > 2 ? 'w' : 'p');
  });
  row.classList.remove('is-stop', 'is-warn', 'is-check');
  if (st.kind === 'empty') { cell.innerHTML = '<span class="muted">Not entered</span>'; cell.classList.remove('has'); return st; }
  cell.classList.add('has');
  if (st.kind === 'bad') { row.classList.add('is-check'); cell.innerHTML = `${chip('check', 'Not a number')}<span class="why">Type a number (decimal comma is OK).</span>`; return st; }
  if (st.kind === 'check') {
    row.classList.add('is-check');
    const o = st.odd[0], lvIdx = o.idx;
    const ratio = o.target && o.target.mean > 0 && o.value > 0 ? (o.value > o.target.mean ? Math.round(o.value / o.target.mean) + '× higher' : Math.round(o.target.mean / o.value) + '× lower') + ' than the target' : o.why;
    cell.innerHTML = `${chip('check', 'Check value')}<span class="why">Level ${lvIdx + 1} is ${esc(ratio)} – decimal slip?${st.odd.length > 1 ? ` (+${st.odd.length - 1} more)` : ''}</span><button type="button" class="btn sec sm confirm" data-vok="${esc(key(t))}">Value is correct</button>`;
    return st;
  }
  const b = st.b, s = b.status;
  if (s === 'stop') row.classList.add('is-stop'); else if (s === 'warn') row.classList.add('is-warn');
  const rule = s === 'stop' ? (b.rules || []).filter(r => r !== '1_2s').map(D.ruleLabel).join(', ') : s === 'warn' ? '1-2s' : '';
  cell.innerHTML = `${chip(s === 'learning' ? 'learning' : s)}${rule ? `<span class="rule-tag">${esc(rule)}</span>` : ''}<span class="why">${esc(plain(b))}${st.odd.length ? ' · value confirmed' : ''}${st.kind === 'early' ? ' · confirm the lot date above' : ''}</span>`;
  return st;
}
function refreshAll(main, rows, lotFor) {
  let values = 0, cells = 0;
  const counts = { ready: 0, warn: 0, stop: 0, check: 0 };
  for (const t of rows) {
    const st = refreshRow(main, t, lotFor);
    const lot = lotFor(t); cells += lot.levels.length;
    values += Object.values(S.values[key(t)] || {}).filter(v => String(v).trim() !== '').length;
    if (!st) continue;
    if (st.kind === 'ready') { counts.ready++; if (st.b.status === 'warn') counts.warn++; if (st.b.status === 'stop') counts.stop++; }
    if (st.kind === 'check' || st.kind === 'bad') counts.check++;
  }
  const save = $('#gSave', main), sum = $('#gSum', main);
  save.disabled = !counts.ready;
  save.textContent = counts.ready ? 'Save ' + plural(counts.ready, 'test') : 'Save';
  sum.innerHTML = `<span><b>${values}</b> of ${cells} values</span>${counts.warn ? `<span class="chip warn">${I('triangle')}${counts.warn} Warning</span>` : ''}${counts.stop ? `<span class="chip stop">${I('octagon')}${counts.stop} Stop</span>` : ''}${counts.check ? `<span class="chip check">${I('triangle')}${counts.check} to check</span>` : ''}`;
  return counts;
}

/* ---------- events ---------- */
function bind(main, ctx, mach, tests, rows, lotFor) {
  const cells = $$('.gcell', main);
  const upd = () => refreshAll(main, rows, lotFor);
  cells.forEach((inp, k) => {
    const t = rows[+inp.dataset.r];
    inp.oninput = () => { (S.values[key(t)] = S.values[key(t)] || {})[inp.dataset.lv] = inp.value; delete S.confirmed[key(t)]; upd(); };
    inp.onkeydown = e => {
      if (e.key === 'Enter') { e.preventDefault(); const nx = cells[k + 1]; if (nx) nx.focus(); else $('#gSave', main).focus(); }
    };
    inp.onpaste = e => {
      const txt = (e.clipboardData || window.clipboardData).getData('text');
      if (!/[\t\n]/.test(txt.trim())) return;
      e.preventDefault();
      const lines = txt.replace(/\r/g, '').split('\n').filter(l => l.trim() !== '');
      const r0 = +inp.dataset.r, c0 = +inp.dataset.c;
      let filled = 0;
      lines.forEach((line, dr) => line.split('\t').forEach((v, dc) => {
        const cell = main.querySelector(`.gcell[data-r="${r0 + dr}"][data-c="${c0 + dc}"]`);
        if (!cell || !isFinite(parseNum(v))) return;
        cell.value = v.trim(); const tt = rows[r0 + dr]; (S.values[key(tt)] = S.values[key(tt)] || {})[cell.dataset.lv] = cell.value; delete S.confirmed[key(tt)]; filled++;
      }));
      upd(); toast(plural(filled, 'value') + ' pasted');
    };
  });
  main.addEventListener('click', e => {
    const ok = e.target.closest('[data-vok]');
    if (ok) {
      // "Value is correct" – recorded in the audit log when saved (repo: valueConfirmed + audit entry)
      S.confirmed[ok.dataset.vok] = true; upd();
      const row = main.querySelector(`.eg-row[data-t="${CSS.escape(ok.dataset.vok)}"]`);
      const nx = row && row.nextElementSibling && row.nextElementSibling.querySelector('.gcell'); (nx || $('#gSave', main)).focus();
      return;
    }
    const cor = e.target.closest('[data-correct]');
    if (cor) { openEditCheck(ctx, cor.dataset.correct).then(() => ctx.render()); }
  });
  $$('[data-mach]', main).forEach(b => b.onclick = () => ctx.go('enter/' + b.dataset.mach));
  const back = $('#gBack', main); if (back) back.onclick = () => { S.back = !S.back; S.dateErr = ''; if (!S.back) { S.date = localDate(); S.time = localTime(); } ctx.render(); };
  const gd = $('#gDate', main);
  if (gd) {
    // Stage A #17: a typed future run date is refused at the field (the max attribute only greys out the picker)
    gd.onchange = () => {
      if (!gd.value) return;
      if (gd.value > localDate()) { S.dateErr = 'Run date cannot be in the future (' + fmtDate(gd.value, R.fmt()) + '). Today is ' + fmtDate(localDate(), R.fmt()) + '.'; ctx.render(); const g = $('#gDate', main); if (g) g.focus(); return; }
      S.dateErr = ''; S.date = gd.value; S.beforeOk = false; ctx.render();
    };
    $('#gTime', main).onchange = e => { if (e.target.value) { S.time = e.target.value; ctx.render(); } };
  }
  $$('[data-ger]', main).forEach(b => b.onclick = () => { S.expReason = b.dataset.ger; $$('[data-ger]', main).forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); }); });
  const bo = $('[data-beforeok]', main); if (bo) bo.onclick = () => { S.beforeOk = !S.beforeOk; bo.classList.toggle('on', S.beforeOk); bo.setAttribute('aria-pressed', String(S.beforeOk)); upd(); };
  const sa = $('#gShowAll', main); if (sa) sa.onclick = () => { S.showAll = true; ctx.render(); };
  $('#opBtn', main).onclick = async () => { await pickOperator(); ctx.render(); };
  $('#gSave', main).onclick = () => save(main, ctx, mach, rows, lotFor);
  main.onkeydown = e => { if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) { e.preventDefault(); if (!$('#gSave', main).disabled) save(main, ctx, mach, rows, lotFor); else save(main, ctx, mach, rows, lotFor); } };
  if (cells.length && !document.querySelector('.modal,.sheet')) { const f = cells.find(c => !c.value) || cells[0]; setTimeout(() => { if (document.contains(f) && !document.querySelector('.modal,.sheet')) f.focus({ preventScroll: true }); }, 50); }
}

let saving = false;
async function save(main, ctx, mach, rows, lotFor) {
  if (saving) return;
  const states = rows.map(t => ({ t, st: rowState(t, lotFor) }));
  const ready = states.filter(x => x.st.kind === 'ready');
  const held = states.filter(x => ['check', 'bad', 'early'].includes(x.st.kind));
  if (!ready.length) {
    const f = held[0] && main.querySelector(`.eg-row[data-t="${CSS.escape(held[0].t.id)}"] .cell.check input, .eg-row[data-t="${CSS.escape(held[0].t.id)}"] .cell.bad input`);
    // Stage A #23: say it where the problem is – under the first value that needs a check, and next to Save
    const n = held.length;
    const msg = n ? `${n} ${n === 1 ? 'value needs' : 'values need'} a check before saving – see the marked ${n === 1 ? 'cell' : 'cells'}` : 'Type at least one value to save';
    const sum = $('#gSum', main);
    if (sum) { sum.innerHTML = `<span class="ferr" role="alert">${I('triangle', 'xs')}<span>${esc(msg)}</span></span>`; }
    if (f) fieldError(f, n === 1 ? 'Check this value first' : `Check this value first (${n} marked)`);
    else { const c0 = main.querySelector('.eg-row input.val, input.gcell'); if (c0) c0.focus(); }
    return;
  }
  if (S.date > localDate()) { const g = $('#gDate', main); if (g) fieldError(g, 'Run date cannot be in the future. Change the run date first.'); else toast('Run date cannot be in the future. Change the run date first.', 'err', 6000); return; }
  if (!(await ensureOperator('Saving QC results'))) return;
  const by = R.operator();
  const list = ready.map(({ t, st }) => ({ c: D.makeCheck(R.db, { testId: t.id, lotId: st.lot.id, runDate: S.date, runTime: S.time, values: st.d.values, operator: by, tags: t._x ? ['Grid entry', 'Crossover'] : ['Grid entry'], expiredReason: D.lotExpiry(st.lot, S.date).expired ? S.expReason : '' }), t, confirmed: st.odd.length > 0 }));
  for (const x of list) if (x.t._x) { const main0 = list.find(y => y.t.id === x.t.id && !y.t._x); if (main0) x.c.crossoverOf = main0.c.id; }
  for (const x of list) { const bl = D.beforeLotStart(R.lot(x.c.lotId), S.date); if (bl) x.c.beforeLotStart = bl; }
  if (list.some(x => D.lotExpiry(R.lot(x.c.lotId), S.date).expired) && !S.expReason) { const f = $('[data-ger]', main); if (f) fieldError(f, 'Pick why an expired lot was used', { after: f.parentElement }); else toast('Pick why an expired lot was used', 'err'); return; }
  const am = await amendReasonFor([S.date], 'These results');
  if (!am) return;
  saving = true; $('#gSave', main).disabled = true;
  try {
    const conf = list.filter(x => x.confirmed).map(x => x.c), plainList = list.filter(x => !x.confirmed).map(x => x.c);
    if (plainList.length) await R.saveChecks(plainList, { amendReason: am.reason });
    if (conf.length) await R.saveChecks(conf, { amendReason: am.reason, valuesConfirmed: true });
  } catch (e) { saving = false; toast(friendlyError(e), 'err', 6000); $('#gSave', main).disabled = false; return; }
  saving = false;
  const res = list.map(({ c, t }) => { const b = R.ev(t.id).byCheck[c.id] || { status: 'learning', rules: [] }; return { id: c.id, name: t.name + (t._x ? ' (new lot)' : ''), s: b.status, rule: (b.rules || []).filter(r => r !== '1_2s').map(D.ruleLabel).join(', ') }; });
  for (const { t } of list) { delete S.values[key(t)]; delete S.confirmed[key(t)]; }
  S.saved = { res, time: S.time, by };
  const stops = res.filter(x => x.s === 'stop');
  announce(`${plural(res.length, 'test')} saved. ${stops.length ? stops.length + ' Stop: ' + stops.map(x => x.name).join(', ') + '.' : 'No Stop.'}`);
  ctx.render();
  const first = $('.gsaved .btn', main) || $$('.gcell', main).find(c => !c.value);
  if (first) first.focus({ preventScroll: true });
}

/** Keep the grid's typed values when the screen re-renders; drop them on leaving Enter QC. */
export function leave() { if (!/^#\/(enter|grid)/.test(location.hash)) reset(null); }
