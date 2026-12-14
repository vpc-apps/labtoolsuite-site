/* Lab QC – grid entry for machines with many parameters (rows = tests, columns = levels).
   Cells colour as you type, each row shows the live run verdict, Tab/Enter move along, paste from Excel fills the grid. */
import { R } from '../repo.js';
import * as D from '../domain.js';
import { esc, $, $$, fmtDate, fmtNum, localDate, localTime, parseNum, plural, debounce } from '../util.js';
import { I, chip, toast, announce, whyLink, emptyState, ST, openModal } from '../ui.js';
import { amendReasonFor } from '../lock.js';

export function render(main, params, ctx) {
  const db = R.db, fmt = R.fmt();
  const mach = R.machine(params.id) || db.machines.find(m => D.testsOfMachine(db, m.id).length);
  if (!mach) { main.innerHTML = `<div class="pg">${emptyState('flask', 'No machine yet', 'Set up a machine and its tests first.', '<a class="btn pri" href="#/wizard">Set up a test</a>')}</div>`; return; }
  const tests = D.testsOfMachine(db, mach.id).filter(t => D.currentLot(db, t.id));
  const maxLv = Math.max(1, ...tests.map(t => D.currentLot(db, t.id).levels.length));
  const firstLot = tests.length ? D.currentLot(db, tests[0].id) : null;
  const today = R.today();
  const st = { date: today, time: localTime(), back: false, values: {}, op: R.operator(), saved: null, expReason: '' };
  const lotFor = t => D.lotOnDate(db, t.id, st.date);   // back-dated rows use the lot that was in use on that date
  const colName = i => firstLot && firstLot.levels[i] ? D.levelLabel(firstLot.levels[i], i) : 'Level ' + (i + 1);

  const draw = () => {
    const expiredLots = [...new Set(tests.map(lotFor))].filter(l => D.lotExpiry(l, st.date).expired);
    main.innerHTML = `<div class="pg"><div class="crumb"><a href="#/today">Today</a>${I('chev-r', 'xs')}Grid entry</div>
      <div class="pg-head"><div><div class="hello">Enter QC · grid</div><h1 class="pg-t">${esc(mach.name)}</h1><div class="pg-sub">${plural(tests.length, 'parameter')} · ${plural(maxLv, 'level')} · Tab or Enter moves to the next cell · paste a block from Excel into any cell ${whyLink('entry')}</div></div>
        <div class="row"><button class="btn sec" id="opBtn">${I('user', 'sm')}Entered by ${esc(st.op || '–')}</button></div></div>
      <div class="card" style="padding:12px 16px;margin-bottom:14px"><div class="when" style="margin:0"><span>${I('clock', 'sm')}${esc(fmtDate(st.date, fmt))} · ${esc(st.time)} · ${esc(D.shiftFor(db.lab, st.time) || '–')} shift</span><button class="linkbtn" id="gBack">${st.back ? 'Use now' : 'Entering past results? Change date/time'}</button></div>
        ${st.back ? `<div class="backdate"><div class="field"><label for="gDate">Run date</label><input type="date" class="inp" id="gDate" max="${localDate()}" value="${st.date}"></div><div class="field"><label for="gTime">Run time</label><input type="time" class="inp" id="gTime" value="${st.time}"></div></div>` : ''}
        ${expiredLots.length ? `<div class="note stop" style="margin-top:10px">${I('triangle')}<span>Lot ${esc(expiredLots.map(l => l.lotNo).join(', '))} has expired. You can still save – results are flagged. Why was an expired lot used?<span class="tags" style="margin-top:8px;display:flex" id="gExpR">${D.EXPIRED_REASONS.map(r => `<button class="tag ${st.expReason === r ? 'on' : ''}" data-ger="${esc(r)}">${esc(r)}</button>`).join('')}</span></span></div>` : ''}</div>
      <div class="gridwrap"><table class="gtab" id="gtab"><thead><tr><th>Test</th>${[...Array(maxLv).keys()].map(i => `<th>${esc(colName(i))}</th>`).join('')}<th>Preview</th></tr></thead><tbody>
        ${tests.map((t, ti) => { const lot = lotFor(t); const tg = D.targetSnapshot(db, t.id, lot, st.date + 'T' + st.time); const li = D.learningInfo(db, t.id, R.ev(t.id));
          return `<tr data-t="${esc(t.id)}"><td class="tn">${esc(t.name)}<small>${esc(t.unit || '')}${li.state === 'learning' ? ' · learning ' + li.n + '/20' : ''}</small><span class="gpi" aria-hidden="true"></span></td>${[...Array(maxLv).keys()].map(i => { const lv = lot.levels[i]; if (!lv) return '<td></td>'; const x = tg[lv.id]; return `<td class="gv"><input class="gcell" data-r="${ti}" data-c="${i}" data-lv="${esc(lv.id)}" inputmode="decimal" autocomplete="off" aria-label="${esc(t.name)} ${esc(D.levelLabel(lv, i))}" value="${esc((st.values[t.id] || {})[lv.id] || '')}"><span class="lim">${x ? 'warn ' + fmtNum(x.mean - 2 * x.sd, x.mean) + '–' + fmtNum(x.mean + 2 * x.sd, x.mean) : 'no target'}</span></td>`; }).join('')}<td class="gprev" data-prev="${esc(t.id)}"><span class="muted">–</span></td></tr>`; }).join('')}
      </tbody></table></div>
      <div class="row" style="justify-content:space-between;margin-top:14px"><span class="help" id="gSum"></span><div class="row"><a class="btn sec" href="#/today">Cancel</a><button class="btn pri lg" id="gSave" disabled>Save all</button></div></div></div>`;
    bind();
    refreshAll();
  };

  function rowDraft(t) {
    const lot = lotFor(t);
    const vals = st.values[t.id] || {};
    if (!Object.values(vals).some(v => String(v).trim() !== '')) return null;
    return D.makeCheck(db, { id: '__g_' + t.id, testId: t.id, lotId: lot.id, runDate: st.date, runTime: st.time, values: vals, operator: st.op });
  }
  function refreshRow(t) {
    const tr = main.querySelector(`tr[data-t="${CSS.escape(t.id)}"]`); if (!tr) return;
    const d = rowDraft(t), cell = tr.querySelector('[data-prev]');
    tr.querySelectorAll('.gcell').forEach(inp => {
      const tg = d ? d.targets[inp.dataset.lv] : null, v = parseNum(inp.value);
      inp.classList.remove('z0', 'z1', 'z2');
      if (tg && isFinite(v)) inp.classList.add(D.zoneOf((v - tg.mean) / tg.sd).k);
    });
    const gpi = tr.querySelector('.gpi');
    if (!d || !D.hasValues(d)) { cell.innerHTML = '<span class="muted">–</span>'; gpi.innerHTML = ''; return null; }
    const b = D.evaluateTest(db, t.id, { draft: d }).byCheck[d.id];
    gpi.innerHTML = cell.innerHTML = chip(b.status === 'learning' ? 'learning' : b.status, b.status === 'stop' ? 'Stop · ' + b.rules.filter(r => r !== '1_2s').map(D.ruleLabel).join(', ') : b.status === 'warn' ? 'Warning · 1-2s' : null, 'sm');
    return b.status;
  }
  function refreshAll() {
    const counts = {};
    for (const t of tests) { const s = refreshRow(t); if (s) counts[s] = (counts[s] || 0) + 1; }
    const n = Object.values(counts).reduce((a, b) => a + b, 0);
    $('#gSave', main).disabled = !n;
    $('#gSum', main).innerHTML = n ? `${plural(n, 'test')} ready to save: ${Object.entries(counts).map(([k, v]) => v + ' ' + (ST[k] ? ST[k].w : k)).join(' · ')}` : 'Type values to see each row’s verdict.';
  }

  function bind() {
    const cells = $$('.gcell', main);
    const upd = debounce(t => { refreshRow(t); refreshAll(); }, 60);
    cells.forEach((inp, k) => {
      const t = tests[+inp.dataset.r];
      inp.oninput = () => { (st.values[t.id] = st.values[t.id] || {})[inp.dataset.lv] = inp.value; upd(t); };
      inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); const nx = cells[k + 1]; if (nx) nx.focus(); else $('#gSave', main).focus(); } };
      inp.onpaste = e => {
        const txt = (e.clipboardData || window.clipboardData).getData('text');
        if (!/[\t\n]/.test(txt.trim())) return;
        e.preventDefault();
        const rows = txt.replace(/\r/g, '').split('\n').filter(l => l.trim() !== '');
        const r0 = +inp.dataset.r, c0 = +inp.dataset.c;
        let filled = 0;
        rows.forEach((line, dr) => line.split('\t').forEach((v, dc) => {
          const cell = main.querySelector(`.gcell[data-r="${r0 + dr}"][data-c="${c0 + dc}"]`);
          if (!cell || !isFinite(parseNum(v))) return;
          cell.value = v.trim(); const tt = tests[r0 + dr]; (st.values[tt.id] = st.values[tt.id] || {})[cell.dataset.lv] = cell.value; filled++;
        }));
        refreshAll(); toast(plural(filled, 'value') + ' pasted');
      };
    });
    $('#gBack', main).onclick = () => { st.back = !st.back; if (!st.back) { st.date = localDate(); st.time = localTime(); } draw(); };
    const gd = $('#gDate', main); if (gd) { gd.onchange = () => { if (gd.value) { st.date = gd.value; draw(); } }; $('#gTime', main).onchange = e => { if (e.target.value) { st.time = e.target.value; refreshAll(); } }; }
    $('#gSave', main).onclick = save;
    $$('[data-ger]', main).forEach(b => b.onclick = () => { st.expReason = b.dataset.ger; $$('[data-ger]', main).forEach(x => x.classList.toggle('on', x === b)); });
    $('#opBtn', main).onclick = async () => {
      const staff = db.staff.filter(x => x.active !== false);
      if (!staff.length) { toast('Add staff initials in Settings → Staff first', 'err'); return; }
      let pick = st.op;
      const v = await openModal({ title: 'Entered by', body: `<div class="ops">${staff.map(x => `<button class="op ${x.initials === pick ? 'on' : ''}" data-i="${esc(x.initials)}">${esc(x.initials)}</button>`).join('')}</div>`, actions: [{ label: 'Cancel', cls: 'sec', value: 'cancel' }, { label: 'Use', cls: 'pri', value: 'ok' }], onOpen: el => el.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { pick = b.dataset.i; el.querySelectorAll('[data-i]').forEach(x => x.classList.toggle('on', x === b)); }) });
      if (v === 'ok' && pick) { st.op = pick; R.setOperator(pick); draw(); }
    };
    if (cells[0]) setTimeout(() => cells.find(c => !c.value) && cells.find(c => !c.value).focus(), 50);
  }

  async function save() {
    const bad = Object.values(st.values).flatMap(v => Object.values(v)).filter(v => String(v).trim() !== '' && !isFinite(parseNum(v)));
    if (bad.length) { toast('Some cells are not numbers – please check them.', 'err'); return; }
    const list = [];
    for (const t of tests) {
      const d = rowDraft(t); if (!d || !D.hasValues(d)) continue;
      const lot = lotFor(t);
      list.push(D.makeCheck(db, { testId: t.id, lotId: lot.id, runDate: st.date, runTime: st.time, values: st.values[t.id], operator: st.op || R.operator(), tags: ['Grid entry'], expiredReason: D.lotExpiry(lot, st.date).expired ? st.expReason : '' }));
    }
    if (list.some(c => { const l = R.lot(c.lotId); return D.lotExpiry(l, st.date).expired; }) && !st.expReason) { toast('Pick why an expired lot was used', 'err'); return; }
    const am = await amendReasonFor([st.date], 'These results');
    if (!am) return;
    $('#gSave', main).disabled = true;
    try { await R.saveChecks(list, { amendReason: am.reason }); } catch (e) { toast(e.message, 'err', 6000); $('#gSave', main).disabled = false; return; }
    const res = list.map(c => ({ c, t: R.test(c.testId), s: R.ev(c.testId).byCheck[c.id].status }));
    const stops = res.filter(x => x.s === 'stop');
    announce(`${list.length} saved. ${stops.length ? stops.length + ' Stop.' : 'No Stop.'}`);
    main.innerHTML = `<div class="pg narrow"><div class="crumb"><a href="#/today">Today</a>${I('chev-r', 'xs')}Grid entry</div><h1 class="pg-t">${plural(list.length, 'result')} saved</h1><p class="pg-sub">${esc(mach.name)} · ${esc(fmtDate(st.date, fmt))} ${esc(st.time)} · by ${esc(st.op || '–')}</p>
      ${stops.length ? `<div class="stopban" style="margin-top:16px" role="alert"><div class="si">${I('octagon', 'lg')}</div><div><b>${plural(stops.length, 'Stop')}</b><p>QC rejected for ${esc(stops.map(x => x.t.name).join(', '))}. Per your SOP, hold patient results until QC is resolved.</p></div></div>` : ''}
      <div class="card" style="margin-top:16px">${res.map(x => `<div class="li" style="padding:6px 16px">${chip(x.s === 'learning' ? 'learning' : x.s)}<b>${esc(x.t.name)}</b><span class="acts">${x.s === 'stop' ? `<a class="btn danger sm" href="#/fix/${esc(x.c.id)}">Start fix</a>` : `<a class="btn ghost sm" href="#/test/${esc(x.t.id)}">Open</a>`}</span></div>`).join('')}</div>
      <div class="row" style="margin-top:16px"><a class="btn pri" href="#/today">Back to Today</a></div></div>`;
  }
  if (!tests.length) { main.innerHTML = `<div class="pg">${emptyState('flask', 'No tests on this machine', 'Add tests to ' + esc(mach.name) + ' first.', '<a class="btn pri" href="#/wizard">Add a test</a>')}</div>`; return; }
  draw();
}
