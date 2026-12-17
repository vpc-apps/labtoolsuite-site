/* Lab QC – test page (status, chart, lot & targets, history) and the target / lot dialogs:
   Edit targets (reason required, history kept), Lock in own targets, New control lot assistant (free on every plan). */
import { R } from '../repo.js';
import * as D from '../domain.js';
import { esc, fmtDate, fmtDateShort, fmtNum, parseNum, parseDate, localDate, plural, uid, dayOf } from '../util.js';
import { I, chip, ring, openModal, askReason, toast, whyLink, emptyState, learnChip } from '../ui.js';
import { chartCard, mountCards, srcText, eventsList } from './charts.js';
import { openEditCheck } from './entry.js';

let mounted = [];
export function leave() { mounted.forEach(m => m.destroy()); mounted = []; }

export function render(main, params, ctx) {
  const test = R.test(params.id);
  if (!test) { main.innerHTML = `<div class="pg">${emptyState('flask', 'Test not found', 'This test does not exist (any more).', '<a class="btn pri" href="#/today">Back to Today</a>')}</div>`; return; }
  const db = R.db, fmt = R.fmt(), today = R.today();
  const mach = R.machine(test.machineId) || {};
  const lot = D.currentLot(db, test.id);
  const ev = R.ev(test.id);
  const card = D.testCard(db, test, today, ev, D.openStops(db, R.evs()));
  const li = card.learning;
  const showDel = params.q && params.q.deleted === '1';
  const all = db.checks.filter(c => c.testId === test.id && (showDel || !c.deleted)).sort(D.cmpChecks).reverse();
  const nLv = lot ? lot.levels.length : 0;
  const exp = D.lotExpiry(lot, today);
  const statusChip = card.status === 'learning' ? chip('learning') : chip(card.status);

  const tgRows = lot ? lot.levels.map((lv, i) => {
    const t = D.targetAt(db, test.id, lot.id, lv.id, '9999');
    const ok = t && D.validTarget(t);
    return `<tr><td>${esc(D.levelLabel(lv, i))}<br><span class="srcchip ${ok && t.temporary ? 'temp' : ''}">${ok ? esc(srcText(t)) : 'no target – learning'}</span></td>${ok ? `<td class="n nowrap">${fmtNum(t.mean, t.mean)} ± ${fmtNum(t.sd, t.mean)}</td><td class="n">${(t.sd / Math.abs(t.mean) * 100).toFixed(1)}%</td>` : '<td class="n">–</td><td class="n">–</td>'}</tr>`;
  }).join('') : '';
  const hist = lot ? db.targets.filter(t => t.testId === test.id).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)) : [];
  const prevLots = D.lotsForTest(db, test.id).filter(l => !lot || l.id !== lot.id).reverse();

  main.innerHTML = `<div class="pg"><div class="crumb"><a href="#/today">Today</a>${I('chev-r', 'xs')}<a href="#/charts?test=${esc(test.id)}">Charts</a>${I('chev-r', 'xs')}${esc(test.name)}</div>
    <div class="pg-head"><div><h1 class="pg-t">${esc(test.name)}</h1><div class="pg-sub">${I('cpu', 'sm')}${esc(mach.name || '')}${test.unit ? ' · ' + esc(test.unit) : ''} · ${esc(D.scheduleText(test, R.lab))} · ${statusChip}</div></div>
      <div class="row"><button class="btn pri" data-enter="${esc(test.id)}">${I('plus')}Enter QC</button>${R.canManage() ? `<button class="btn sec" id="newLot">${I('vial', 'sm')}New control lot</button><button class="btn sec" id="editTg">${I('pen', 'sm')}Edit targets</button>` : `<span class="help ro-note">${I('lock', 'xs')} Only an admin or supervisor changes lots and targets.</span>`}</div></div>
    ${card.status === 'stop' ? `<div class="stopban"><div class="si">${I('octagon', 'lg')}</div><div><b>QC rejected</b> <span class="muted">— ${esc(fmtDate(card.stopCheck.runDate, fmt))} ${esc(card.stopCheck.runTime || '')}</span><p>Per your SOP, hold ${esc(test.name)} patient results until QC is resolved.</p></div><a class="btn danger" href="#/fix/${esc(card.stopCheck.id)}">${card.stopFix ? 'Continue fix' : 'Start fix'} ${I('chev-r', 'sm')}</a></div>` : ''}
    <div class="tp-grid"><div>
      ${li.state === 'learning' ? `<div class="note grey" style="margin-bottom:14px">${I('trend')}<span><b>Learning ${li.n}/${li.need} – not checked yet.</b> Results are recorded but not checked until there are limits. ${li.ready ? '<b>Your own targets are ready.</b> <button class="linkbtn" id="lockTg">Review and lock in</button> or ' : 'Add the bottle insert range to start checking now. '}<button class="linkbtn" id="addInsert">Add insert range</button></span></div>` : ''}
      ${li.state === 'temporary' && li.ready && !li.partial ? `<div class="note info" style="margin-bottom:14px">${I('target')}<span><b>Your own targets are ready.</b> ${li.n} accepted runs on this lot. <button class="linkbtn" id="lockTg">Review and lock in</button></span></div>` : ''}
      ${nLv ? [...Array(nLv).keys()].map(i => chartCard(test.id, i, { period: 'last30' })).join('') : ''}
      <div class="sect-h"><h2>History</h2><a class="linkbtn" href="#/test/${esc(test.id)}${showDel ? '' : '?deleted=1'}">${showDel ? 'Hide deleted' : 'Show deleted'}</a></div>
      ${all.length ? `<div class="card tw"><table class="t hist"><thead><tr><th>Run</th>${lot ? lot.levels.map((lv, i) => `<th class="n">${esc(D.levelLabel(lv, i))}</th>`).join('') : ''}<th>Result</th><th class="by">By</th><th><span class="sr">Correct</span></th></tr></thead><tbody>
        ${all.slice(0, 60).map(c => historyRow(c, test, lot, ev, fmt)).join('')}</tbody></table></div>${all.length > 60 ? `<p class="help" style="margin-top:6px">Showing the latest 60 of ${all.length}. Export everything as CSV in Settings → Backup.</p>` : ''}` : emptyState('history', 'No results yet', 'Results appear here after the first QC check.', `<button class="btn pri" data-enter="${esc(test.id)}">${I('plus')}Enter QC</button>`)}
      ${eventsList(test, {})}
    </div>
    <aside class="rail">
      <div class="card lotbox"><h3>${I('vial', 'sm')}Control lot ${whyLink('lots', '')}</h3>
        ${lot ? `<p style="margin-top:4px"><b>Lot ${esc(lot.lotNo || '–')}</b>${lot.brand || lot.product ? ' · ' + esc([lot.brand, lot.product].filter(Boolean).join(' ')) : ''}</p>
        <p class="help">${lot.expiry ? (exp.expired ? `<span style="color:var(--stop);font-weight:700">Expired ${esc(fmtDate(lot.expiry, fmt))}</span>` : `Expires ${esc(fmtDate(lot.expiry, fmt))} (${plural(exp.daysLeft, 'day')})`) : 'Expiry not recorded'}${lot.note ? ' · ' + esc(lot.note) : ''}</p>
        <table class="tgtab"><tr><th>Level</th><th style="text-align:right">Target ± SD</th><th style="text-align:right">CV</th></tr>${tgRows}</table>
        ${li.state === 'temporary' ? `<div style="margin-top:12px"><div class="help">Own targets: ${Math.min(li.n, li.need)} of ${li.need} accepted runs</div><div class="pbar" style="background:var(--teal-t)"><i style="width:${Math.min(100, li.n / li.need * 100)}%;background:var(--teal)"></i></div></div>` : ''}` : '<p class="help">No control lot yet.</p>'}
      </div>
      <div class="card rcard"><h3>${I('sliders', 'sm')}Rules & schedule</h3><p>${esc(D.rulesetFor(test, nLv) === 'three' ? '3-level rules' : D.rulesetFor(test, nLv) === 'custom' ? 'Custom rules' : '2-level rules')}: ${esc(D.rulesFor(test, nLv).map(D.ruleLabel).join(', '))}</p><p style="margin-top:4px">${esc(D.scheduleText(test, R.lab))}</p><a class="linkbtn" href="#/settings/tests?test=${esc(test.id)}" style="margin-top:6px">Change ${I('arrow-r', 'sm')}</a></div>
      ${hist.length ? `<div class="card rcard"><h3>${I('history', 'sm')}Target history</h3><ul class="ckl">${hist.slice(0, 8).map(t => { const l = R.lot(t.lotId); const i = l ? l.levels.findIndex(x => x.id === t.levelId) : -1; return `<li style="align-items:flex-start;min-height:0;padding:5px 0;font-size:13px"><span>${esc(fmtDateShort(dayOf(t.createdAt), fmt))} · lot ${esc(l ? l.lotNo : '')} · L${i + 1}: <b>${fmtNum(t.mean, t.mean)} ± ${fmtNum(t.sd, t.mean)}</b> <span class="muted">(${esc(srcText(t))}${t.reason ? ' – ' + esc(t.reason) : ''})</span></span></li>`; }).join('')}</ul></div>` : ''}
      ${prevLots.length ? `<div class="card rcard"><h3>${I('vial', 'sm')}Earlier lots</h3><ul class="ckl">${prevLots.map(l => `<li style="min-height:32px;font-size:13.5px">Lot ${esc(l.lotNo || '–')}${l.expiry ? ' · exp ' + esc(fmtDate(l.expiry, fmt)) : ''}</li>`).join('')}</ul></div>` : ''}
    </aside></div></div>`;
  if (R.canManage()) {
    main.querySelector('#newLot').onclick = () => openNewLot(test.id, ctx);
    main.querySelector('#editTg').onclick = () => openEditTargets(test.id, ctx);
  } else main.querySelectorAll('#lockTg,#addInsert').forEach(b => { b.disabled = true; b.title = 'Only an admin or supervisor changes targets'; });
  const ai = main.querySelector('#addInsert'); if (ai && R.canManage()) ai.onclick = () => openEditTargets(test.id, ctx, { insert: true });
  const lt = main.querySelector('#lockTg'); if (lt && R.canManage()) lt.onclick = () => openLockTargets(test.id, ctx);
  main.querySelectorAll('[data-editc]').forEach(b => b.onclick = () => openEditCheck(ctx, b.dataset.editc));
  leave(); mounted = mountCards(main);
  if (params.q && params.q.edit === 'targets' && R.canManage()) setTimeout(() => openEditTargets(test.id, ctx, { insert: true }), 50);
}

function historyRow(c, test, lot, ev, fmt) {
  const b = ev.byCheck[c.id] || { status: 'deleted', rules: [] };
  const clot = R.lot(c.lotId) || lot;
  const st = c.deleted ? '<span class="chip neutral">Deleted</span>' : (() => { const fix = R.fixForStop(c.id); return b.status === 'stop' && fix && fix.status === 'resolved' ? chip('res', 'Resolved') : chip(b.status === 'learning' ? 'learning' : b.status); })();
  const dup = !c.deleted && D.duplicateInfo(R.db, c).exact ? ' <span class="duptag">possible duplicate</span>' : '';
  const rechk = !c.deleted && c.verdictAtSave && c.verdictAtSave !== b.status && b.status !== 'empty' ? ` <span class="histtag" title="The verdict changed after a back-dated entry or an edit">re-checked: was ${esc(c.verdictAtSave)}</span>` : '';
  return `<tr class="${c.deleted ? 'del' : ''}"><td class="keep nowrap">${esc(fmtDate(c.runDate, fmt))} <span class="small">${esc(c.runTime || '–')}${c.shift ? ' · ' + esc(c.shift) : ''}<span class="ph"> · ${esc(c.operator || '–')}</span></span>${c.runDate !== dayOf(c.enteredAt) && !c.migrated ? '<br><span class="small">typed ' + esc(fmtDateShort(dayOf(c.enteredAt), fmt)) + '</span>' : ''}</td>
    ${clot ? (lot || clot).levels.map((lv, i) => { const l2 = clot.levels[i]; const v = l2 ? c.values[l2.id] : undefined; const z = l2 ? b.z && b.z[l2.id] : undefined; return `<td class="n">${v != null ? esc(String(v)) : '–'}${isFinite(z) ? `<br><span class="small">${(z >= 0 ? '+' : '−') + Math.abs(z).toFixed(1)} SD</span>` : ''}</td>`; }).join('') : ''}
    <td class="keep">${st}${b.rules && b.rules.length && !c.deleted ? ' <span class="small">' + esc(b.rules.map(D.ruleLabel).join(', ')) + '</span>' : ''}${dup}${rechk}${c.expiredReason ? ' <span class="flagtag">expired lot</span>' : ''}${(c.history || []).length ? ` <span class="histtag">${I('history', 'xs')}edited</span>` : ''}${c.deleted ? '<br><span class="small">' + esc(c.deleted.reason) + '</span>' : ''}${c.tags && c.tags.length ? '<br><span class="small">' + esc(c.tags.join(', ')) + '</span>' : ''}</td>
    <td class="by">${esc(c.operator || '–')}</td><td>${c.deleted ? '' : `<button class="btn ghost xs" data-editc="${esc(c.id)}" aria-label="Correct this result">${I('pen', 'sm')}</button>`}</td></tr>`;
}

/* ---------- Edit targets ---------- */
export async function openEditTargets(testId, ctx, o) {
  if (!R.canManage()) { toast('Only an admin or supervisor can change lots and targets.', 'err', 5000); return; }
  o = o || {};
  const db = R.db, test = R.test(testId), lot = D.currentLot(db, testId);
  if (!lot) { toast('No control lot yet', 'err'); return; }
  const nOn = D.liveChecks(db, testId).filter(c => c.lotId === lot.id).length;
  let mode = o.insert ? 'insert' : 'sd', k = 2;
  const cur = lot.levels.map(lv => D.targetAt(db, testId, lot.id, lv.id, '9999'));
  const rowsHtml = () => lot.levels.map((lv, i) => {
    const t = cur[i];
    return `<div class="trow" data-lv="${esc(lv.id)}" style="grid-template-columns:1fr"><div><h4>${esc(D.levelLabel(lv, i))}<span class="help">${esc(test.unit || '')}${t ? ' · now ' + fmtNum(t.mean, t.mean) + ' ± ' + fmtNum(t.sd, t.mean) : ' · no target yet'}</span></h4>
      ${mode === 'sd' ? `<div class="ins" style="grid-template-columns:1fr 1fr"><div class="field"><label>Target (mean)</label><input class="inp" data-f="m" inputmode="decimal" value="${t ? t.mean : ''}"></div><div class="field"><label>SD</label><input class="inp" data-f="sd" inputmode="decimal" value="${t ? t.sd : ''}"></div></div>`
        : `<div class="ins"><div class="field"><label>Mean <span style="font-weight:500">(optional)</span></label><input class="inp" data-f="m" inputmode="decimal"></div><div class="field"><label>Range low</label><input class="inp" data-f="lo" inputmode="decimal"></div><div class="field"><label>Range high</label><input class="inp" data-f="hi" inputmode="decimal"></div></div>`}
      <div class="maths" data-out hidden></div></div></div>`;
  }).join('');
  const body = () => `<div class="row" style="justify-content:space-between;margin-bottom:12px"><div class="seg" id="tmode"><button data-m="sd" class="${mode === 'sd' ? 'on' : ''}">Mean and SD</button><button data-m="insert" class="${mode === 'insert' ? 'on' : ''}">From bottle insert</button></div>
      ${mode === 'insert' ? `<div class="row"><span class="help">Insert range is</span><div class="seg" id="kseg"><button data-k="2" class="${k === 2 ? 'on' : ''}">± 2 SD</button><button data-k="3" class="${k === 3 ? 'on' : ''}">± 3 SD</button></div></div>` : `<button class="cb ${o.temp ? 'on' : ''}" id="tempCb" type="button"><span class="tick">${I('check')}</span>Temporary targets</button>`}</div>
    <div id="trows">${rowsHtml()}</div>
    ${nOn ? `<button class="cb" id="applyCb" type="button" style="margin-top:6px"><span class="tick">${I('check')}</span>Also re-check the ${plural(nOn, 'result')} already entered on this lot (use when the old target was a typo)</button>` : ''}
    <p class="help" style="margin:8px 0">Without that, the new targets apply from now on; past results keep the target that applied when they were run.</p>`;
  let temp = !!o.temp, apply = false;
  const v = await askReason({
    title: 'Edit targets: ' + test.name, wide: true, label: 'Reason', reasons: ['Typo in the target', 'New insert values', 'Own targets from my runs', 'Supervisor decision'], okLabel: 'Save targets',
    extra: `<div id="tgBody">${body()}</div>`,
    onOpen: el => {
      const wire = () => {
        el.querySelectorAll('#tmode [data-m]').forEach(b => b.onclick = () => { mode = b.dataset.m; el.querySelector('#tgBody').innerHTML = body(); wire(); });
        el.querySelectorAll('#kseg [data-k]').forEach(b => b.onclick = () => { k = +b.dataset.k; el.querySelectorAll('#kseg [data-k]').forEach(x => x.classList.toggle('on', x === b)); calc(); });
        const tc = el.querySelector('#tempCb'); if (tc) tc.onclick = () => { temp = !temp; tc.classList.toggle('on', temp); };
        const ac = el.querySelector('#applyCb'); if (ac) { ac.classList.toggle('on', apply); ac.onclick = () => { apply = !apply; ac.classList.toggle('on', apply); }; }
        el.querySelectorAll('#trows input').forEach(i => i.oninput = calc);
      };
      const calc = () => {
        if (mode !== 'insert') return;
        el.querySelectorAll('#trows .trow').forEach(row => {
          const g = f => row.querySelector(`[data-f="${f}"]`).value; const out = row.querySelector('[data-out]');
          if (!g('lo') && !g('hi')) { out.hidden = true; return; }
          const r = D.insertToTarget(g('m'), g('lo'), g('hi'), k); out.hidden = false;
          out.innerHTML = r.ok ? `<div class="eq">SD = (${fmtNum(r.hi, r.mean)} − ${fmtNum(r.lo, r.mean)}) ÷ ${2 * k} = <b>${fmtNum(r.sd, r.mean, true)}</b></div><div class="tt">${I('clock', 'xs')}Temporary target from insert – switch to your own targets after 20 runs</div>${r.notes.map(n => `<div class="wn-note">${I('info', 'sm')}<span>${esc(n)}</span></div>`).join('')}` : `<div class="wn-note err-note" style="margin:0">${I('triangle', 'sm')}<span>${esc(r.err)}</span></div>`;
        });
      };
      wire();
    },
    collect: el => {
      const levels = {}; let bad = false;
      el.querySelectorAll('#trows .trow').forEach(row => {
        const g = f => { const x = row.querySelector(`[data-f="${f}"]`); return x ? x.value : ''; };
        if (mode === 'insert') {
          if (!g('lo') && !g('hi')) return;
          const r = D.insertToTarget(g('m'), g('lo'), g('hi'), k);
          if (!r.ok) { bad = true; return; }
          levels[row.dataset.lv] = { mean: r.mean, sd: +r.sd.toPrecision(6), source: 'insert', temporary: true, insert: { lo: r.lo, hi: r.hi, k } };
        } else {
          const m = parseNum(g('m')), s = parseNum(g('sd'));
          if (!g('m') && !g('sd')) return;
          if (!isFinite(m) || !(s > 0)) { bad = true; return; }
          levels[row.dataset.lv] = { mean: m, sd: s, source: 'manual', temporary: temp };
        }
      });
      return { reason: el.querySelector('#reasonTxt').value.trim(), levels, bad };
    },
  });
  if (!v) return;
  if (v.bad) { toast('Some targets were not valid (SD must be more than 0, high more than low). Nothing was saved.', 'err', 6000); return; }
  if (!Object.keys(v.levels).length) { toast('No target values entered – nothing changed.'); return; }
  await R.editTargets(testId, lot.id, v.levels, v.reason, apply);
  toast('Targets saved. The previous values are kept in the history.');
  ctx.render();
}

/* ---------- Lock in own targets ---------- */
export async function openLockTargets(testId, ctx) {
  if (!R.canManage()) { toast('Only an admin or supervisor can change lots and targets.', 'err', 5000); return; }
  const p = D.proposeOwnTargets(R.db, testId, R.ev(testId));
  if (!p) return;
  const test = R.test(testId);
  const rows = p.lot.levels.map((lv, i) => {
    const q = p.levels[lv.id], t = D.targetAt(R.db, testId, p.lot.id, lv.id, '9999');
    return `<tr><td>${esc(D.levelLabel(lv, i))}</td><td class="n">${t ? fmtNum(t.mean, t.mean) + ' ± ' + fmtNum(t.sd, t.mean) : '–'}</td><td class="n"><b>${q.ready ? fmtNum(q.mean, q.mean) + ' ± ' + fmtNum(q.sd, q.mean, true) : '–'}</b></td><td class="n">${q.ready ? q.cv.toFixed(1) + '%' : '–'}</td><td class="n">${q.n}</td></tr>`;
  }).join('');
  const v = await openModal({
    title: 'Lock in your own targets: ' + test.name, wide: true,
    body: `<p class="muted" style="margin-bottom:12px">Calculated from the accepted runs on lot ${esc(p.lot.lotNo || '–')} (rejected runs left out). They replace the temporary targets from now on; past results keep theirs.</p>
      <div class="tw"><table class="t"><thead><tr><th>Level</th><th class="n">Now</th><th class="n">Your own</th><th class="n">CV</th><th class="n">Runs</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="help" style="margin-top:10px">Mean = average of the runs; SD = sample standard deviation (n−1); CV = SD ÷ mean × 100.</p>`,
    actions: [{ label: 'Not now', cls: 'sec', value: 'cancel' }, { label: `${I('lock', 'sm')}Lock in own targets`, cls: 'pri', value: 'ok' }],
  });
  if (v !== 'ok') return;
  await R.lockOwnTargets(testId, p);
  toast('Own targets locked in for ' + test.name);
  ctx.render();
}

/* ---------- New control lot assistant ---------- */
export async function openNewLot(testId, ctx) {
  if (!R.canManage()) { toast('Only an admin or supervisor can change lots and targets.', 'err', 5000); return; }
  const db = R.db, test = R.test(testId);
  if (!test) return;
  const old = D.currentLot(db, testId);
  const sharing = old ? (old.testIds || []).map(id => R.test(id)).filter(t => t && !t.archived) : [test];
  const sel = new Set(sharing.map(t => t.id));
  let src = 'insert', k = 2;
  const lvNames = old ? old.levels.map(l => l.name) : ['Normal', 'Abnormal'];
  const oldCv = t => { if (!old) return null; const o = {}; old.levels.forEach((lv, i) => { const tg = D.targetAt(db, t.id, old.id, lv.id, '9999'); if (tg && D.validTarget(tg)) o[i] = tg.sd / Math.abs(tg.mean) * 100; }); return Object.keys(o).length ? o : null; };
  const bodyTargets = () => {
    const tests = sharing.filter(t => sel.has(t.id));
    if (src === 'insert') return `<div class="row" style="margin:6px 0 10px"><span class="help">The insert range is</span><div class="seg" id="kseg"><button data-k="2" class="${k === 2 ? 'on' : ''}">± 2 SD</button><button data-k="3" class="${k === 3 ? 'on' : ''}">± 3 SD</button></div></div>
      <div class="tw"><table class="t"><thead><tr><th>Test · level</th><th>Mean (optional)</th><th>Low</th><th>High</th></tr></thead><tbody>${tests.map(t => lvNames.map((n, i) => `<tr data-t="${esc(t.id)}" data-i="${i}"><td class="nowrap"><b>${esc(t.name)}</b> · ${esc(n)}</td><td><input class="inp" style="height:40px;width:100px" data-f="m" inputmode="decimal" aria-label="${esc(t.name)} ${esc(n)} mean"></td><td><input class="inp" style="height:40px;width:100px" data-f="lo" inputmode="decimal" aria-label="${esc(t.name)} ${esc(n)} low"></td><td><input class="inp" style="height:40px;width:100px" data-f="hi" inputmode="decimal" aria-label="${esc(t.name)} ${esc(n)} high"></td></tr>`).join('')).join('')}</tbody></table></div>
      <p class="help" style="margin-top:6px">Leave a row empty to learn that level from your runs. Insert ranges are wide: these are temporary targets until you have 20 runs.</p>`;
    if (src === 'learn') return `<div class="bigwarn" style="margin-top:6px">${I('triangle', 'lg')}<span>Results are recorded but NOT checked until there are limits. With the old lot's CV, Lab QC sets a provisional target after 10 runs (mean of those runs, SD = old CV × mean).</span></div>
      <ul class="ckl" style="margin-top:10px">${tests.map(t => { const cv = oldCv(t); return `<li style="font-size:14px"><b>${esc(t.name)}</b>&nbsp;– ${cv ? 'old CV ' + Object.values(cv).map(x => x.toFixed(1) + '%').join(' / ') : 'no old CV (learning 20 runs)'}</li>`; }).join('')}</ul>`;
    return `<p class="help" style="margin:6px 0">Uses the targets of lot ${esc(old ? old.lotNo : '')} as temporary targets for the new lot. After 20 runs Lab QC suggests your own.</p>
      <ul class="ckl">${tests.map(t => `<li style="font-size:14px"><b>${esc(t.name)}</b>&nbsp;– ${old ? old.levels.map(lv => { const tg = D.targetAt(db, t.id, old.id, lv.id, '9999'); return tg ? fmtNum(tg.mean, tg.mean) + ' ± ' + fmtNum(tg.sd, tg.mean) : '–'; }).join(' / ') : '–'}</li>`).join('')}</ul>`;
  };
  const html = `<div class="grid2"><div class="field"><label for="nlNo">New lot number</label><input class="inp" id="nlNo" autocomplete="off"></div><div class="field"><label for="nlExp">Expiry date</label><input class="inp" type="date" id="nlExp" min="${localDate()}"></div>
      <div class="field"><label for="nlBrand">Brand</label><input class="inp" id="nlBrand" value="${esc(old ? old.brand || '' : '')}"></div><div class="field"><label for="nlProd">Product</label><input class="inp" id="nlProd" value="${esc(old ? old.product || '' : '')}"></div></div>
    <p class="help" style="margin-top:8px">Levels: ${esc(lvNames.join(', '))} (same as the current lot).</p>
    ${sharing.length > 1 ? `<div class="subh">Tests that use this control</div><div class="cbgrid" id="nlTests">${sharing.map(t => `<button type="button" class="cb on" data-t="${esc(t.id)}"><span class="tick">${I('check')}</span>${esc(t.name)}</button>`).join('')}</div>` : ''}
    <div class="subh">Where do the new targets come from?</div>
    <div class="seg" id="nlSrc"><button data-s="insert" class="on">Bottle insert</button><button data-s="learn">Learn (old CV)</button>${old ? '<button data-s="copy">Copy previous lot</button>' : ''}</div>
    <div id="nlT">${bodyTargets()}</div>
    <div class="note vio" style="margin-top:14px">${I('info')}<span>Tip: avoid changing the control lot on the same day as a reagent lot. A dashed “New lot” line will mark the change on the charts.</span></div>
    <span class="help" id="nlErr" style="color:var(--stop)" hidden></span>`;
  const v = await openModal({
    title: 'New control lot' + (sharing.length === 1 ? ': ' + test.name : ''), wide: true, body: html,
    actions: [{ label: 'Cancel', cls: 'sec', value: 'cancel' }, { label: 'Start new lot', cls: 'pri', value: 'ok' }],
    onOpen: el => {
      const wireT = () => { el.querySelectorAll('#kseg [data-k]').forEach(b => b.onclick = () => { k = +b.dataset.k; el.querySelector('#nlT').innerHTML = bodyTargets(); wireT(); }); };
      el.querySelectorAll('#nlSrc [data-s]').forEach(b => b.onclick = () => { src = b.dataset.s; el.querySelectorAll('#nlSrc [data-s]').forEach(x => x.classList.toggle('on', x === b)); el.querySelector('#nlT').innerHTML = bodyTargets(); wireT(); });
      el.querySelectorAll('#nlTests [data-t]').forEach(b => b.onclick = () => { sel.has(b.dataset.t) ? sel.delete(b.dataset.t) : sel.add(b.dataset.t); b.classList.toggle('on', sel.has(b.dataset.t)); el.querySelector('#nlT').innerHTML = bodyTargets(); wireT(); });
      wireT();
    },
    validate: (el, val) => {
      if (val !== 'ok') return true;
      const err = el.querySelector('#nlErr');
      const no = el.querySelector('#nlNo').value.trim(), ex = el.querySelector('#nlExp').value;
      let msg = !no ? 'Enter the new lot number.' : !ex ? 'Enter the expiry date.' : D.lotExpiredOn(ex, localDate()) ? 'This lot expired on ' + fmtDate(ex, R.fmt()) + '. Check the date on the bottle and use a lot that is in date.' : !sel.size ? 'Choose at least one test.' : '';
      if (!msg && src === 'insert') el.querySelectorAll('#nlT tr[data-t]').forEach(r => { const g = f => r.querySelector(`[data-f="${f}"]`).value; if ((g('lo') || g('hi')) && !D.insertToTarget(g('m'), g('lo'), g('hi'), k).ok) msg = 'Check the insert values for ' + r.querySelector('td').textContent + '.'; });
      err.hidden = !msg; err.textContent = msg; return !msg;
    },
    collect: (el, val) => {
      if (val !== 'ok') return val;
      const rows = [...el.querySelectorAll('#nlT tr[data-t]')].map(r => { const g = f => r.querySelector(`[data-f="${f}"]`).value; return { t: r.dataset.t, i: +r.dataset.i, m: g('m'), lo: g('lo'), hi: g('hi') }; });
      return { no: el.querySelector('#nlNo').value.trim(), exp: el.querySelector('#nlExp').value, brand: el.querySelector('#nlBrand').value.trim(), product: el.querySelector('#nlProd').value.trim(), rows };
    },
  });
  if (!v || v === 'cancel') return;
  const lot = { id: uid(), machineId: test.machineId, brand: v.brand, product: v.product, lotNo: v.no, expiry: v.exp, levels: lvNames.map(n => ({ id: uid(), name: n })), testIds: [...sel], status: 'active', openedAt: localDate(), learnCv: null };
  if (src === 'learn') { lot.learnCv = {}; for (const id of sel) { const cv = oldCv(R.test(id)); if (cv) lot.learnCv[id] = Object.fromEntries(Object.entries(cv).map(([i, c]) => [lot.levels[i].id, c])); } }
  await R.saveLot(lot, true);
  if (src === 'insert') for (const r of v.rows) { if (!r.lo && !r.hi) continue; const x = D.insertToTarget(r.m, r.lo, r.hi, k); if (x.ok) await R.addTarget(D.makeTarget({ testId: r.t, lotId: lot.id, levelId: lot.levels[r.i].id, mean: x.mean, sd: +x.sd.toPrecision(6), source: 'insert', temporary: true, insert: { lo: x.lo, hi: x.hi, k }, by: R.by(), reason: 'New lot from insert' }), true); }
  if (src === 'copy' && old) for (const id of sel) for (let i = 0; i < old.levels.length; i++) { const tg = D.targetAt(db, id, old.id, old.levels[i].id, '9999'); if (tg && D.validTarget(tg) && lot.levels[i]) await R.addTarget(D.makeTarget({ testId: id, lotId: lot.id, levelId: lot.levels[i].id, mean: tg.mean, sd: tg.sd, source: 'copied', temporary: true, by: R.by(), reason: 'Copied from lot ' + old.lotNo }), true); }
  if (old && (old.testIds || []).every(id => sel.has(id))) await R.saveLot(Object.assign({}, old, { status: 'retired', retiredAt: localDate() }), true);
  R.emit();
  toast('New lot ' + v.no + ' started' + (sel.size > 1 ? ' for ' + sel.size + ' tests' : ''));
  ctx.render();
}
