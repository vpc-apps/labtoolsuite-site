/* Lab QC – Charts: responsive Levey-Jennings chart per test and level, with filters, tooltip, legend and stats. */
import { R } from '../repo.js';
import * as D from '../domain.js';
import { esc, fmtDate, fmtDateShort, fmtNum, fmtSD, monthOf, monthShort, plural } from '../util.js';
import { I, chip, emptyState, whyLink } from '../ui.js';
import { ljSvg, mountChart, fitCount } from '../chart.js';

const SRC = { insert: 'bottle insert', learned: 'own runs', copied: 'copied from previous lot', manual: 'entered', migrated: 'beta data' };
export const srcText = t => (SRC[t.source] || t.source) + (t.temporary ? ', temporary' : '');

/** Points for one level of a test (index across lots), filtered by period and lot. */
export function series(testId, levelIdx, f) {
  f = f || {};
  const ev = R.ev(testId);
  let checks = ev.checks.filter(c => { const lot = R.lot(c.lotId); const lv = lot && lot.levels[levelIdx]; return lv && typeof c.values[lv.id] === 'number'; });
  if (f.lotId && f.lotId !== 'all') checks = checks.filter(c => c.lotId === f.lotId);
  if (f.period && /^\d{4}-\d{2}$/.test(f.period)) checks = checks.filter(c => monthOf(c.runDate) === f.period);
  else if (f.period === 'last30' || !f.period) checks = checks.slice(-30);
  const pts = [], marks = [];
  let prev = null;
  checks.forEach((c, i) => {
    const lot = R.lot(c.lotId), lv = lot.levels[levelIdx], b = ev.byCheck[c.id];
    const t = c.targets ? c.targets[lv.id] : null;
    const z = b.z[lv.id];
    const s = isFinite(z) ? b.status : 'learning';
    const ptStatus = !isFinite(z) ? 'learning' : (b.flags.some(fl => fl.kind === 'reject' && fl.levelIds.includes(lv.id)) ? 'stop' : b.flags.some(fl => fl.rule === '1_2s' && fl.levelIds.includes(lv.id)) ? 'warn' : (s === 'stop' ? 'pass' : 'pass'));
    if (prev) {
      if (prev.lotId !== c.lotId) marks.push({ at: i, label: 'New lot ' + (lot.lotNo || ''), kind: 'lot' });
      else if (prev.t && t && (prev.t.mean !== t.mean || prev.t.sd !== t.sd)) marks.push({ at: i, label: 'New target', kind: 'target' });
    }
    prev = { lotId: c.lotId, t };
    pts.push({ z: isFinite(z) ? z : null, s: ptStatus, runStatus: b.status, check: c, value: c.values[lv.id], target: t, lv, flags: b.flags.filter(fl => fl.levelIds.includes(lv.id)), flag: !!c.expiredReason });
  });
  const tg = new Set(pts.filter(p => p.target).map(p => p.target.mean + '|' + p.target.sd));
  const single = tg.size === 1 ? pts.find(p => p.target).target : null;
  const st = D.levelStats(R.db, testId, levelIdx, checks, ev);
  return { pts, marks, single, stats: st, checks, total: ev.checks.length };
}

/** A chart card (title + short stat line, chart). Returns html; call mountCards(root) afterwards. */
export function chartCard(testId, levelIdx, f, opts) {
  opts = opts || {};
  const test = R.test(testId), lot = D.currentLot(R.db, testId);
  const lv = lot ? lot.levels[levelIdx] : null;
  const key = 'ch-' + testId + '-' + levelIdx + '-' + Math.random().toString(36).slice(2, 7);
  const s = series(testId, levelIdx, f);
  const title = (opts.showTest ? esc(test.name) + ' · ' : '') + esc(lv ? D.levelLabel(lv, levelIdx) : 'Level ' + (levelIdx + 1));
  const cur = lot && lv ? D.targetAt(R.db, testId, lot.id, lv.id, '9999') : null;
  let body;
  if (!s.pts.length) body = `<div class="empty" style="padding:24px"><p>No results in this period yet.</p></div>`;
  else if (!s.pts.some(p => p.z != null)) body = `<div class="note grey" style="margin:8px 0">${I('trend')}<span><b>Not evaluated – no QC limits for this lot.</b> ${plural(s.pts.length, 'result')} recorded: ${esc(s.pts.slice(-8).map(p => fmtNum(p.value, p.value)).join(', '))}${s.pts.length > 8 ? '…' : ''}. The chart appears once targets exist.</span></div>`;
  else body = `<div class="chhost" id="${key}" data-test="${esc(testId)}" data-lv="${levelIdx}"></div><div class="chnote" id="${key}-note"></div>`;
  const st = s.stats;
  const statLine = s.pts.length ? `<div class="statline"><span>n <b>${st.n}</b></span><span>mean <b>${fmtNum(st.mean, st.mean)}</b></span><span>SD <b>${fmtNum(st.sd, st.mean)}</b></span><span>CV <b>${isFinite(st.cv) ? st.cv.toFixed(1) + '%' : '–'}</b></span>${cur ? `<span>target <b>${fmtNum(cur.mean, cur.mean)} ± ${fmtNum(cur.sd, cur.mean)}</b></span>` : ''}${st.excluded ? `<span class="muted">${st.excluded} rejected left out</span>` : ''}</div>` : '';
  CARDS.set(key, { testId, levelIdx, f, s, compactH: opts.height });
  return `<section class="chcard ${opts.flat ? 'flat' : 'card'}" aria-label="${title}"><div class="chhead"><h3>${title}</h3>${statLine}</div>${body}</section>`;
}
const CARDS = new Map();
export const legend = () => `<div class="legend" aria-label="Legend"><span><svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="4" fill="#1E293B"/></svg>Pass</span><span><svg width="14" height="12" aria-hidden="true"><path d="M7 1L13 11H1Z" fill="#F59E0B" stroke="#B45309"/></svg>Warning</span><span><svg width="14" height="14" aria-hidden="true"><circle cx="7" cy="7" r="5.2" fill="#fff" stroke="#DC2626" stroke-width="1.8"/><path d="M4.6 4.6L9.4 9.4M9.4 4.6L4.6 9.4" stroke="#DC2626" stroke-width="1.6" stroke-linecap="round"/></svg>Stop – rejected (not in stats)</span><span><svg width="14" height="12" aria-hidden="true"><line x1="7" x2="7" y1="0" y2="12" stroke="#475569" stroke-width="1.5" stroke-dasharray="3 2"/></svg>Lot / target change</span></div>`;

/** Statistics table under the charts (Stage 2 #9): one column per level. */
export function statsTable(testId, levels, f, title) {
  const test = R.test(testId), lot = D.currentLot(R.db, testId);
  if (!lot) return '';
  const cols = levels.map(i => { const lv = lot.levels[i]; const s = series(testId, i, f); const cur = lv ? D.targetAt(R.db, testId, lot.id, lv.id, '9999') : null; return { i, lv, st: s.stats, cur }; });
  if (!cols.some(c => c.st.n)) return '';
  const num = (v, ref, d) => isFinite(v) ? (d != null ? v.toFixed(d) : fmtNum(v, ref)) : '–';
  const row = (h, f2) => `<tr><th scope="row">${h}</th>${cols.map(c => `<td class="n">${f2(c)}</td>`).join('')}</tr>`;
  return `<section class="card stcard" aria-label="Statistics"><div class="card-h"><h2>${esc(title || 'Statistics')}</h2><span class="sub">${esc(test.unit || '')}</span></div><div class="tscroll"><table class="t stats"><thead><tr><th><span class="sr">Statistic</span></th>${cols.map(c => `<th class="n">${esc(c.lv ? D.levelLabel(c.lv, c.i) : 'Level ' + (c.i + 1))}</th>`).join('')}</tr></thead><tbody>
    ${row('Results used', c => c.st.n + (c.st.excluded ? ` <small class="muted">(${c.st.excluded} rejected left out)</small>` : ''))}
    ${row('Mean', c => num(c.st.mean, c.st.mean))}${row('SD', c => num(c.st.sd, c.st.mean))}${row('CV', c => isFinite(c.st.cv) ? c.st.cv.toFixed(1) + '%' : '–')}
    ${row('Bias vs target', c => c.cur && isFinite(c.st.mean) && c.cur.mean ? ((c.st.mean - c.cur.mean) / c.cur.mean * 100).toFixed(1) + '%' : '–')}
    ${row('Target (source)', c => c.cur ? `${fmtNum(c.cur.mean, c.cur.mean)} ± ${fmtNum(c.cur.sd, c.cur.mean)} <small class="muted">(${esc(srcText(c.cur))})</small>` : '–')}
  </tbody></table></div></section>`;
}

/** Mount every chart card placeholder inside root. */
export function mountCards(root) {
  const mounted = [];
  root.querySelectorAll('.chhost[id]').forEach(host => {
    const cfg = CARDS.get(host.id); if (!cfg) return;
    const test = R.test(cfg.testId), fmt = R.fmt();
    mounted.push(mountChart(host, W => {
      const phone = W < 600;
      let pts = cfg.s.pts, marks = cfg.s.marks, start = 0;
      const max = fitCount(W, phone ? 12 : 9);
      if (pts.length > max) { start = pts.length - max; pts = pts.slice(start); marks = marks.map(m => ({ ...m, at: m.at - start })).filter(m => m.at > 0); }
      const note = document.getElementById(host.id + '-note');
      if (note) note.textContent = start ? `Showing the latest ${pts.length} of ${cfg.s.pts.length} results so the newest point stays in view. Pick a month to see earlier runs.` : (cfg.s.single ? '' : 'Targets changed in this period: each point is placed against the target that applied when it was run. Left scale: the first target; right scale: the latest.');
      const n = pts.length, step = Math.max(1, Math.ceil(n / (phone ? 4 : 8)));
      const xl = []; for (let i = 0; i < n; i += step) { const t = fmtDateShort(pts[i].check.runDate, fmt); if (!xl.length || xl[xl.length - 1][1] !== t) xl.push([i, t]); }
      if (n > 1 && xl.length && xl[xl.length - 1][0] !== n - 1) { const lt = fmtDateShort(pts[n - 1].check.runDate, fmt); if (xl[xl.length - 1][1] === lt || n - 1 - xl[xl.length - 1][0] < step / 2) xl.pop(); if (!xl.length || xl[xl.length - 1][1] !== lt) xl.push([n - 1, lt]); }
      const last = pts[n - 1];
      const withT = pts.filter(p => p.target && p.target.sd > 0);
      const t1 = cfg.s.single || (withT[0] ? withT[0].target : null), t2 = withT.length ? withT[withT.length - 1].target : null;
      const two = !cfg.s.single && t1 && t2 && (t1.mean !== t2.mean || t1.sd !== t2.sd);
      const svg = ljSvg({
        W, H: phone ? 290 : 340, pts: pts.map(p => ({ z: p.z, s: p.s, flag: p.flag, aria: fmtDate(p.check.runDate, fmt) + ' ' + p.value + ' ' + (test.unit || '') + ' ' + (p.s === 'stop' ? 'Stop' : p.s === 'warn' ? 'Warning' : p.s === 'learning' ? 'not checked' : 'Pass') })),
        // one target: its values on the left; a lot / target change: first target left, latest target right (FIX_BATCH #4)
        mean: t1 ? t1.mean : null, sd: t1 ? t1.sd : null, mean2: two ? t2.mean : null, sd2: two ? t2.sd : null, marks, xl, hit: true, latest: true,
        latestLabel: last ? 'Latest ' + fmtNum(last.value, last.target ? last.target.mean : last.value) : '', pad: phone ? { l: t1 ? 44 : 30, r: two ? 44 : 40, t: 16, b: 30 } : undefined,
        aria: 'Levey-Jennings chart, ' + test.name,
      });
      return {
        svg, tip: i => {
          const p = pts[i]; if (!p) return null;
          const c = p.check;
          const ruleTxt = p.flags.filter(fl => fl.kind === 'reject').map(fl => D.ruleLabel(fl.rule)).join(', ');
          const fix = R.fixForStop(c.id) || (c.repeatOf ? R.fixForStop(c.repeatOf) : null);
          return `<b>${esc(fmtNum(p.value, p.target ? p.target.mean : p.value))} ${esc(test.unit || '')}</b> · ${esc(fmtDate(c.runDate, fmt))} ${esc(c.runTime || '')}<br>
            ${p.z != null ? esc(fmtSD(p.z)) + ' from the target' : 'Not evaluated (no target)'}<br>
            ${p.s === 'stop' ? `<span class="r">Stop · ${esc(ruleTxt)}</span>` : p.s === 'warn' ? 'Warning · 1-2s' : p.z != null ? (p.runStatus === 'stop' ? 'Within limits (run rejected on another level)' : 'Pass') : ''} · ${esc(c.operator || '–')}
            ${c.expiredReason ? '<br><span class="r">Expired lot: ' + esc(c.expiredReason) + '</span>' : ''}${(c.history || []).length ? '<br>Edited (' + (c.history.length) + 'x)' : ''}
            ${p.runStatus === 'stop' || fix ? `<br><a href="#/fix/${esc(fix ? fix.stopCheckId : c.id)}">Fix record ›</a>` : ''}`;
        },
      };
    }));
  });
  return mounted;
}

/* ---------- Charts screen ---------- */
let mountedNow = [];
export function leave() { mountedNow.forEach(m => m.destroy()); mountedNow = []; }

export function render(main, params, ctx) {
  const db = R.db, tests = D.activeTests(db);
  if (!tests.length || !db.checks.some(c => !c.deleted)) {
    main.innerHTML = `<div class="pg"><div class="pg-head"><div><div class="hello">Charts</div><h1 class="pg-t">Levey-Jennings charts</h1></div></div>${emptyState('chart', 'No charts yet', 'Your chart appears after the first QC result. ' + whyLink('charts', 'How charts work'), tests.length ? `<button class="btn pri" data-enter="">${I('plus')}Enter QC</button>` : `<a class="btn pri" href="#/wizard">${I('plus')}Set up your first test</a>`)}</div>`;
    return;
  }
  const q = params.q || {};
  const test = R.test(q.test) || tests[0];
  const lots = D.lotsForTest(db, test.id);
  const cur = D.currentLot(db, test.id);
  const nLv = cur ? cur.levels.length : 2;
  const lvSel = q.lv != null ? q.lv : 'all';
  const months = [...new Set(D.liveChecks(db, test.id).map(c => monthOf(c.runDate)))].sort().reverse();
  const period = q.period || 'last30';
  const lotSel = q.lot || 'all';
  const f = { period, lotId: lotSel };
  const mach = R.machine(test.machineId) || {};
  const levels = lvSel === 'all' ? [...Array(nLv).keys()] : [+lvSel];
  const machines = db.machines.filter(m => tests.some(t => t.machineId === m.id));
  main.innerHTML = `<div class="pg"><div class="pg-head"><div><div class="pg-meta">${I('chart', 'sm')}Charts<span class="sep">·</span>${I('cpu', 'sm')}${esc(mach.name || '')}${test.unit ? '<span class="sep">·</span>' + esc(test.unit) : ''}${cur ? '<span class="sep">·</span>lot ' + esc(cur.lotNo || '–') : ''}</div><h1 class="pg-t">${esc(test.name)}</h1></div>
      <div class="row acts"><a class="btn sec hideph" href="#/test/${esc(test.id)}">${I('target', 'sm')}Targets &amp; test page</a><a class="btn sec hideph" href="#/reports">${I('download', 'sm')}PDF</a><button class="btn pri hideph" data-enter="${esc(test.id)}">${I('plus', 'sm')}Enter QC</button></div></div>
    <div class="flt" role="group" aria-label="Chart filters">
      <label class="sr" for="fTest">Test</label><select class="inp" id="fTest">${machines.map(m => `<optgroup label="${esc(m.name)}">${tests.filter(t => t.machineId === m.id).map(t => `<option value="${esc(t.id)}" ${t.id === test.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</optgroup>`).join('')}</select>
      <label class="sr" for="fPer">Period</label><select class="inp" id="fPer"><option value="last30" ${period === 'last30' ? 'selected' : ''}>Last 30 runs</option>${months.map(m => `<option value="${m}" ${period === m ? 'selected' : ''}>${esc(monthShort(m))}</option>`).join('')}<option value="all" ${period === 'all' ? 'selected' : ''}>All results</option></select>
      <div class="seg" id="fLv" role="group" aria-label="Level"><button data-l="all" class="${lvSel === 'all' ? 'on' : ''}" aria-pressed="${lvSel === 'all'}">${nLv === 2 ? 'Both levels' : 'All levels'}</button>${[...Array(nLv).keys()].map(i => `<button data-l="${i}" class="${String(lvSel) === String(i) ? 'on' : ''}" aria-pressed="${String(lvSel) === String(i)}">Level ${i + 1}</button>`).join('')}</div>
      <label class="sr" for="fLot">Lot</label><select class="inp" id="fLot"><option value="all">All lots</option>${lots.map(l => `<option value="${esc(l.id)}" ${lotSel === l.id ? 'selected' : ''}>Lot ${esc(l.lotNo || '–')}</option>`).join('')}</select>
      ${legend()}
    </div>
    <div class="ch-grid"><div class="ch-main"><div class="card chstack">${levels.map(i => chartCard(test.id, i, f, { flat: true })).join('')}</div>${statsTable(test.id, levels, f, (/^\d{4}-\d{2}$/.test(period) ? monthShort(period) : period === 'all' ? 'All results' : 'Last 30 runs') + ' statistics')}</div>
    <aside class="ch-side">${eventsList(test, f)}</aside></div></div>`;
  const setQ = patch => { const nq = Object.assign({ test: test.id, lv: lvSel, period, lot: lotSel }, patch); ctx.go('charts?' + new URLSearchParams(nq).toString()); };
  main.querySelector('#fTest').onchange = e => ctx.go('charts?test=' + e.target.value);
  main.querySelectorAll('#fLv [data-l]').forEach(b => b.onclick = () => setQ({ lv: b.dataset.l }));
  main.querySelector('#fPer').onchange = e => setQ({ period: e.target.value });
  main.querySelector('#fLot').onchange = e => setQ({ lot: e.target.value });
  leave();
  mountedNow = mountCards(main);
}

export function eventsList(test, f) {
  const fmt = R.fmt();
  const ev = R.ev(test.id);
  let checks = ev.checks;
  if (f && /^\d{4}-\d{2}$/.test(f.period || '')) checks = checks.filter(c => monthOf(c.runDate) === f.period);
  const items = [];
  let prevLot = null;
  for (const c of checks) {
    const b = ev.byCheck[c.id];
    if (prevLot && prevLot !== c.lotId) { const l = R.lot(c.lotId); items.push({ d: c.runDate, html: `<span class="chip res">${I('vial')}Lot change</span><span class="grow">Lot ${esc(l.lotNo || '–')} started</span>` }); }
    prevLot = c.lotId;
    if (b.status === 'stop') {
      const fix = R.fixForStop(c.id);
      const plain = D.verdictText('stop', { testName: test.name, machineName: '', flags: b.flags, levelNameOf: id => { const l = R.lot(c.lotId); const i = l.levels.findIndex(x => x.id === id); return D.levelLabel(l.levels[i], i); }, nLevels: R.lot(c.lotId).levels.length });
      items.push({ d: c.runDate, html: `${chip(fix && fix.status === 'resolved' ? 'res' : 'stop')}<span class="grow">${esc(D.ruleLabel(plain.primaryRule))}${c.repeatOf ? ' · repeat' : ''}${fix && fix.status === 'resolved' ? ' → resolved' : ''}</span><a href="#/fix/${esc(c.repeatOf && R.fixForStop(c.repeatOf) ? c.repeatOf : c.id)}">Fix record</a>` });
    } else if (b.status === 'warn') items.push({ d: c.runDate, html: `${chip('warn')}<span class="grow">Outside 2 SD (1-2s)</span>` });
    if (c.deleted) items.push({ d: c.runDate, html: `<span class="chip neutral">${I('trash')}Deleted</span><span class="grow">${esc(c.deleted.reason)}</span>` });
  }
  const last = items.slice(-12).reverse();
  if (!last.length) return '';
  return `<section class="card evts" aria-label="Events"><div class="card-h"><h2>Events</h2><a class="linkbtn r" href="#/fixes">All fixes</a></div>${last.map(x => `<div class="evt"><span class="dt">${esc(fmtDateShort(x.d, fmt))}</span><div class="ev-b">${x.html}</div></div>`).join('')}</section>`;
}
