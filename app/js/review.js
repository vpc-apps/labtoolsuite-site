/* Lab QC – monthly review, sign-off, month lock and amendments (pure functions, no DOM; tested in tests/p4_unit.test.js).

   One review record per month: db.reviews[{ id: 'YYYY-MM', month, status: 'draft' | 'signed' | 'unlocked', … }].
   A signed month is LOCKED: QC entries, edits and back-dated results into it are still accepted (never rejected,
   DESIGN 12.1 #8) but each one is recorded as an AMENDMENT (db.amendments, insert-only, reason required).
   Changes that reach a signed month without an amendment record (for example typed on a device that was offline
   while the month was signed) are found from the record times and shown as "changed after sign-off, no reason". */
import { QC } from './engine.js';
import * as D from './domain.js';
import { monthOf, monthDates, prevMonth, daysInMonth, addDays, fmtNum, fmtDate, dayOf, timeOf } from './util.js';

export const REVIEW_FLAG_DEFAULTS = { cvUpPct: 30, meanShiftSd: 1, sdHigh: 1.5, sdLow: 0.5 };
export const MIN_N_CV = 5;      // both months need this many accepted values before CVs are compared
export const MIN_N_MEAN = 3;    // values needed before a mean shift is flagged
export const CARD_FROM_DAY = 25; // "<Month> review is waiting" appears on Today from this day of the month
export const OVERDUE_AFTER_DAY = 5; // amber dot on Review when last month is still unsigned after this day

/* ---------------------------------------------------------------- basics */
export const monthEnd = month => month + '-' + String(daysInMonth(month)).padStart(2, '0');
export const nextMonth = month => { const [y, m] = month.split('-').map(Number); return m === 12 ? (y + 1) + '-01' : y + '-' + String(m + 1).padStart(2, '0'); };
export function reviewFlags(lab) {
  const f = (lab && lab.reviewFlags) || {};
  const cv = Number(f.cvUpPct), ms = Number(f.meanShiftSd), hi = Number(f.sdHigh), lo = Number(f.sdLow);
  return { cvUpPct: cv > 0 ? cv : REVIEW_FLAG_DEFAULTS.cvUpPct, meanShiftSd: ms > 0 ? ms : REVIEW_FLAG_DEFAULTS.meanShiftSd,
    sdHigh: hi > 1 ? hi : REVIEW_FLAG_DEFAULTS.sdHigh, sdLow: lo > 0 && lo < 1 ? lo : REVIEW_FLAG_DEFAULTS.sdLow };
}
export const reviewOf = (db, month) => (db.reviews || []).find(r => r.month === month && r.id === month) || null;
export const isSigned = rv => !!rv && rv.status === 'signed';
/** The signed review that locks this month, or null. */
export const lockOf = (db, month) => { const r = reviewOf(db, month); return isSigned(r) ? r : null; };
/** Locked months among a list of dates or months ('YYYY-MM-DD' or 'YYYY-MM'). */
export function lockedMonths(db, datesOrMonths) {
  const ms = [...new Set((datesOrMonths || []).filter(Boolean).map(d => monthOf(d)))].sort();
  return ms.filter(m => lockOf(db, m));
}
/** Months that have QC data (newest first), plus the current month. */
export function reviewMonths(db, today) {
  const ms = new Set(db.checks.filter(c => !c.deleted && D.hasValues(c)).map(c => monthOf(c.runDate)));
  for (const r of db.reviews || []) if (/^\d{4}-(0[1-9]|1[0-2])$/.test(r.month || '')) ms.add(r.month);
  ms.add(monthOf(today));
  return [...ms].filter(m => m <= monthOf(today)).sort().reverse();
}
const hasMonthData = (db, month) => db.checks.some(c => !c.deleted && !c.crossover && D.hasValues(c) && monthOf(c.runDate) === month);
/** A month can be signed once its last day has come (entries made later the same day become amendments). */
export const canSignMonth = (month, today) => today >= monthEnd(month);

/** The month the Review page opens on: last month until it is signed, the current month from the 25th. */
export function defaultReviewMonth(db, today) {
  const cur = monthOf(today), prev = prevMonth(cur);
  if (hasMonthData(db, prev) && !isSigned(reviewOf(db, prev))) return prev;
  if (+today.slice(8, 10) >= CARD_FROM_DAY) return cur;
  return hasMonthData(db, prev) ? prev : cur;
}
/**
 * What Today and the navigation show about reviews.
 * card: the month whose review is waiting (last month while unsigned; this month from the 25th), or null.
 * overdue: last month still unsigned after the 5th (amber dot on Review).
 */
export function reviewReminder(db, today) {
  const cur = monthOf(today), prev = prevMonth(cur), day = +today.slice(8, 10);
  const prevWaiting = hasMonthData(db, prev) && !isSigned(reviewOf(db, prev));
  const curWaiting = day >= CARD_FROM_DAY && hasMonthData(db, cur) && !isSigned(reviewOf(db, cur));
  return { card: prevWaiting ? prev : curWaiting ? cur : null, overdue: prevWaiting && day > OVERDUE_AFTER_DAY, month: prevWaiting ? prev : cur };
}

/* ---------------------------------------------------------------- checks of a month */
const live = c => !c.deleted && !c.crossover && D.hasValues(c);
export function monthChecks(db, testId, month) {
  return db.checks.filter(c => c.testId === testId && live(c) && monthOf(c.runDate) === month).sort(D.cmpChecks);
}
/** Tests with QC in the month (archived ones too, so nothing that was run is missing from the review). */
export function testsInMonth(db, month) {
  const ids = new Set(db.checks.filter(c => live(c) && monthOf(c.runDate) === month).map(c => c.testId));
  const machOrder = id => { const m = D.byId(db.machines, id); return m ? (m.order || 0) : 99; };
  return db.tests.filter(t => ids.has(t.id)).sort((a, b) => machOrder(a.machineId) - machOrder(b.machineId) || (a.order || 0) - (b.order || 0));
}

/** Lab days in the month whose scheduled QC was not complete (closed days and days off are not counted). */
export function missedDays(db, month, today) {
  const tests = D.activeTests(db).filter(t => D.currentLot(db, t.id) && D.scheduleOf(t).type !== 'weekly');
  const out = [];
  for (const d of monthDates(month)) {
    if (d >= today) break;           // today is still open
    const sched = tests.filter(t => D.isScheduled(db, t, d));
    if (!sched.length) continue;
    const missing = sched.filter(t => !D.dayState(db, t, d).done);
    if (missing.length) out.push({ date: d, tests: missing.map(t => t.name) });
  }
  return out;
}

/* ---------------------------------------------------------------- step 1: overview */
/**
 * QC days done (schedules, weekly tests, closed days respected), Pass / Warning / Stop counts, open Stops
 * (in the month and older ones still open: both may be carried forward) and what the previous review carried in.
 */
export function monthOverview(db, month, today, evs) {
  evs = evs || {};
  const ev = id => evs[id] || (evs[id] = D.evaluateTest(db, id));
  const end = monthEnd(month);
  const ms = D.monthDaysStats(db, month, today <= end ? today : month + '-31');
  const counts = { checks: 0, pass: 0, warn: 0, stop: 0, learning: 0, resolved: 0 };
  for (const t of testsInMonth(db, month)) {
    const e = ev(t.id);
    for (const c of monthChecks(db, t.id, month)) {
      const st = (e.byCheck[c.id] || {}).status || 'learning';
      counts.checks++;
      if (st in counts) counts[st]++;
      if (st === 'stop') {
        const f = D.fixCovering(db, c.id) || (c.repeatOf ? db.fixes.find(x => x.stopCheckId === c.repeatOf) : null);
        if (f && f.status === 'resolved' && !c.repeatOf) counts.resolved++;
      }
    }
  }
  const open = D.openStops(db, Object.fromEntries(db.tests.map(t => [t.id, ev(t.id)]))).filter(s => s.check.runDate <= end);
  const openItems = open.map(s => openItem(db, s)).sort((a, b) => (a.runDate < b.runDate ? -1 : 1));
  const pm = prevMonth(month), prv = reviewOf(db, pm);
  const carriedIn = prv && prv.openItems ? prv.openItems.map(it => {
    const f = db.fixes.find(x => x.stopCheckId === it.checkId);
    const c = D.byId(db.checks, it.checkId);
    const stillStop = c && !c.deleted && (ev(it.testId).byCheck[c.id] || {}).status === 'stop';
    return Object.assign({}, it, { nowStatus: f && f.status === 'resolved' ? 'resolved' : stillStop ? 'open' : 'cleared', closedAt: f && f.status === 'resolved' ? f.closedAt : null, closedBy: f ? f.closedBy : '' });
  }) : [];
  const useDays = ms.hasDaily;
  const done = useDays ? ms.doneDays : ms.doneWeeks, of = useDays ? ms.labDays : ms.weeks;
  return {
    month, days: ms, done, of, unit: useDays ? 'lab days' : 'weeks', pct: of ? Math.round(done / of * 100) : null,
    counts, openItems, openInMonth: openItems.filter(o => monthOf(o.runDate) === month), openOlder: openItems.filter(o => monthOf(o.runDate) < month),
    carriedIn, missed: missedDays(db, month, today), mainOperator: mainOperator(db, month), tests: testsInMonth(db, month).length,
  };
}
export function openItem(db, s) {
  return {
    checkId: s.check.id, testId: s.test.id, testName: s.test.name, machine: (D.byId(db.machines, s.test.machineId) || {}).name || '',
    runDate: s.check.runDate, runTime: s.check.runTime || '', rules: (s.ev.rules || []).filter(r => D.REJECT_PRIORITY.includes(r)),
    fixId: s.fix ? s.fix.id : null, fixStatus: s.fix ? s.fix.status : 'none',
  };
}

/** The person who entered most QC checks in the month (initials as stamped on the checks). */
export function mainOperator(db, month) {
  const n = {};
  let total = 0;
  for (const c of db.checks) {
    if (!live(c) || monthOf(c.runDate) !== month) continue;
    total++;
    const o = String(c.operator || '').trim().toUpperCase();
    if (o && o !== '–') n[o] = (n[o] || 0) + 1;
  }
  const best = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
  return best ? { initials: best[0], n: best[1], total, share: total ? best[1] / total : 0 } : null;
}
/** Is the signer also the month's main operator? (recorded on the sign-off; DESIGN 12.2) */
export function signerIsMainOperator(db, month, initials) {
  const m = mainOperator(db, month);
  return !!(m && initials && String(initials).trim().toUpperCase() === m.initials);
}

/* ---------------------------------------------------------------- step 2: one card per test */
/**
 * One level (by position) over a set of checks: chart points, and statistics of the accepted values on the lot with
 * the most results in the set (a CV over two lots would mix two different control materials; ties → the later lot).
 */
function levelSeries(db, checks, idx, ev) {
  const pts = [], vals = [], zs = [], tsd = [];
  let lotId = null, excluded = 0;
  const per = new Map();
  for (const c of checks) { const l = D.byId(db.lots, c.lotId); if (l && l.levels[idx] && typeof c.values[l.levels[idx].id] === 'number') per.set(l.id, (per.get(l.id) || 0) + 1); }
  for (const [id, n] of per) if (lotId == null || n >= per.get(lotId)) lotId = id;
  for (const c of checks) {
    const lot = D.byId(db.lots, c.lotId); const lv = lot && lot.levels[idx];
    if (!lv || typeof c.values[lv.id] !== 'number') continue;
    const b = ev.byCheck[c.id] || { z: {}, flags: [], status: 'learning' };
    const z = b.z[lv.id];
    const fl = b.flags.filter(f => f.levelIds.includes(lv.id));
    pts.push({ z: isFinite(z) ? z : null, s: !isFinite(z) ? 'learning' : fl.some(f => f.kind === 'reject') ? 'stop' : fl.length ? 'warn' : 'pass', d: c.runDate, checkId: c.id, v: c.values[lv.id] });
    if (b.status === 'stop') { excluded++; continue; }        // rejected runs are left out of the statistics
    if (isFinite(z)) zs.push(z);
    if (c.lotId === lotId) { vals.push(c.values[lv.id]); const t = c.targets && c.targets[lv.id]; if (D.validTarget(t)) tsd.push(t); }
  }
  const st = QC.stats(vals);
  const zm = zs.length ? zs.reduce((a, b) => a + b, 0) / zs.length : NaN;
  // the SD the limits were built on (the latest target of the month on that lot) – Stage A #10
  const tg = tsd[tsd.length - 1] || null;
  return { pts, n: st.n, mean: st.mean, sd: st.sd, cv: st.cv, excluded, lotId, zMean: zm, zN: zs.length, targetSd: tg ? tg.sd : NaN, targetCv: tg && tg.mean ? tg.sd / Math.abs(tg.mean) * 100 : NaN };
}

/**
 * The review card of one test: small L-J charts per level, CV this month vs last month (with an arrow),
 * and the flags "CV up more than X%" and "mean moved more than Y SD" (thresholds from Settings).
 * The mean shift compares the average z-score (distance from target in SD) of the two months, so a lot change
 * in between does not look like a shift; with no data last month it is compared with the target itself.
 */
export function testReview(db, testId, month, ev, flagsCfg) {
  const t = D.byId(db.tests, testId);
  ev = ev || D.evaluateTest(db, testId);
  const cfg = flagsCfg || reviewFlags(db.lab);
  const cur = monthChecks(db, testId, month), prv = monthChecks(db, testId, prevMonth(month));
  const lots = [...new Set(cur.map(c => c.lotId))].map(id => D.byId(db.lots, id)).filter(Boolean);
  const nl = Math.max(0, ...lots.map(l => l.levels.length));
  const refLot = lots[lots.length - 1] || D.currentLot(db, testId);
  const levels = [], flags = [];
  for (let i = 0; i < nl; i++) {
    const a = levelSeries(db, cur, i, ev), b = levelSeries(db, prv, i, ev);
    if (!a.pts.length) continue;
    const name = D.levelLabel(refLot && refLot.levels[i], i);
    const cvChange = isFinite(a.cv) && isFinite(b.cv) && b.cv > 0 ? (a.cv - b.cv) / b.cv * 100 : null;
    const sdRatio = isFinite(a.sd) && a.targetSd > 0 ? a.sd / a.targetSd : null;
    const lv = { idx: i, name, pts: a.pts, n: a.n, mean: a.mean, sd: a.sd, cv: a.cv, excluded: a.excluded, prev: { n: b.n, mean: b.mean, sd: b.sd, cv: b.cv }, cvChange, zMean: a.zMean, prevZMean: b.zMean, shift: null, targetSd: a.targetSd, targetCv: a.targetCv, sdRatio };
    // observed SD vs the SD the limits are built on (Stage A #10): limits too tight (> 1.5×) or too wide (< 0.5×)
    if (sdRatio != null && a.n >= MIN_N_CV && (sdRatio > cfg.sdHigh || sdRatio < cfg.sdLow))
      flags.push({ kind: 'sd', idx: i, text: `${name}: observed SD ${fmtNum(a.sd, a.mean, true)} is ${sdRatio.toFixed(1)}× the target SD ${fmtNum(a.targetSd, a.mean, true)} (CV ${a.cv.toFixed(1)}% vs ${a.targetCv.toFixed(1)}%) – limits may be too ${sdRatio > 1 ? 'tight' : 'wide'}` });
    if (cvChange != null && a.n >= MIN_N_CV && b.n >= MIN_N_CV && cvChange > cfg.cvUpPct)
      flags.push({ kind: 'cv', idx: i, text: `CV on ${name} up ${Math.round(cvChange)}% (${b.cv.toFixed(1)}% → ${a.cv.toFixed(1)}%)` });
    if (a.zN >= MIN_N_MEAN) {
      const base = b.zN >= MIN_N_MEAN ? b.zMean : 0;
      lv.shift = a.zMean - base;
      if (Math.abs(lv.shift) > cfg.meanShiftSd) {
        const sgn = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1);
        flags.push({ kind: 'mean', idx: i, text: b.zN >= MIN_N_MEAN
          ? `${name} mean moved ${sgn(lv.shift)} SD since last month (${sgn(b.zMean)} → ${sgn(a.zMean)} SD from target)`
          : `${name} mean is ${sgn(a.zMean)} SD from target this month` });
      }
    }
    levels.push(lv);
  }
  const st = cur.map(c => (ev.byCheck[c.id] || {}).status);
  return {
    test: t, machine: (D.byId(db.machines, t.machineId) || {}).name || '', unit: t.unit || '', levels, flags, flagged: flags.length > 0,
    n: cur.length, stops: st.filter(s => s === 'stop').length, warns: st.filter(s => s === 'warn').length, lots,
  };
}
export function testReviews(db, month, evs, flagsCfg) {
  evs = evs || {};
  return testsInMonth(db, month).map(t => testReview(db, t.id, month, evs[t.id] || (evs[t.id] = D.evaluateTest(db, t.id)), flagsCfg));
}
/** Arrow for a CV change: 'up' (above the flag threshold), 'upf' (up a little), 'dn', 'fl' (flat), or null. */
export function cvArrow(cvChange, cfg) {
  if (cvChange == null || !isFinite(cvChange)) return null;
  if (cvChange > (cfg || REVIEW_FLAG_DEFAULTS).cvUpPct) return 'up';
  if (cvChange > 2) return 'upf';
  if (cvChange < -2) return 'dn';
  return 'fl';
}

/* ---------------------------------------------------------------- step 3: lot and target changes */
/** Plain evidence of how a target was set (insert / learned with n / copied / by hand / migrated). */
export function targetEvidence(t, db) {
  if (!t) return 'No target';
  const m = fmtNum(t.mean, t.mean), s = fmtNum(t.sd, t.mean);
  const temp = t.temporary ? ' (temporary)' : '';
  switch (t.source) {
    case 'insert': return t.insert ? `Bottle insert range ${fmtNum(t.insert.lo, t.mean)}–${fmtNum(t.insert.hi, t.mean)} read as ±${t.insert.k || 2} SD → target ${m}, SD ${s}${temp}` : `From the bottle insert → target ${m}, SD ${s}${temp}`;
    case 'learned': {
      if (t.provisional) return `Provisional: mean of the first 10 runs (${m}), SD ${s} from the previous lot's CV${temp}`;
      const n = t.n || (String(t.reason || '').match(/from (\d+) accepted/) || [])[1];
      return `Own targets from ${n ? n + ' ' : ''}accepted runs → target ${m}, SD ${s}${temp}`;
    }
    case 'crossover': return `From ${t.n ? t.n + ' ' : ''}crossover runs next to the old lot → target ${m}, SD ${s}${temp}`;
    case 'copied': return `Copied from the previous lot${(String(t.reason || '').match(/lot (\S+)/) || [])[1] ? ' ' + String(t.reason).match(/lot (\S+)/)[1] : ''} → target ${m}, SD ${s}${temp}`;
    case 'migrated': return `Brought in from the Lab QC beta → target ${m}, SD ${s}`;
    default: return `Entered by hand${t.reason ? ' (' + t.reason + ')' : ''} → target ${m}, SD ${s}${temp}`;
  }
}
// stamps (UTC) are turned into the lab's local day first (FIX_BATCH #7)
const inMonth = (stamp, month) => !!stamp && dayOf(stamp).slice(0, 7) === month;
const lotName = l => [l.brand, l.product].filter(Boolean).join(' ') + (l.lotNo ? ' lot ' + l.lotNo : '');
/**
 * Lot and target changes of the month: new lots, retired lots, and target records added (with their evidence).
 * Dates come from the records themselves (lot openedAt/retiredAt, target createdAt), which are also in the audit log.
 */
export function lotTargetChanges(db, month) {
  const out = [];
  for (const l of db.lots) {
    const tests = (l.testIds || []).map(id => D.byId(db.tests, id)).filter(Boolean);
    if (inMonth(l.openedAt, month)) {
      const prev = tests[0] ? D.previousLot(db, tests[0].id, l.id) : null;
      out.push({ kind: 'lot-new', date: dayOf(l.openedAt), lot: l, prevLot: prev, tests: tests.map(t => t.name),
        text: (prev ? lotName(prev) + ' → ' : 'New control lot ') + lotName(l) + (l.expiry ? ' (expires ' + fmtDate(l.expiry, (db.lab && db.lab.dateFormat) || 'DMY') + ')' : '') });
    }
    if (inMonth(l.retiredAt, month)) out.push({ kind: 'lot-retired', date: dayOf(l.retiredAt), lot: l, tests: tests.map(t => t.name), text: lotName(l) + ' retired' });
  }
  const groups = {};
  for (const tg of db.targets) {
    const at = tg.createdAt || '';
    if (!inMonth(at, month) || tg.removed) continue;
    const k = tg.testId + '|' + tg.lotId + '|' + dayOf(at) + '|' + tg.source + '|' + (tg.reason || '');
    (groups[k] = groups[k] || []).push(tg);
  }
  for (const list of Object.values(groups)) {
    const t0 = list[0], test = D.byId(db.tests, t0.testId), lot = D.byId(db.lots, t0.lotId);
    if (!test || !lot) continue;
    const levels = list.map(tg => { const i = lot.levels.findIndex(l => l.id === tg.levelId); return { name: D.levelLabel(lot.levels[i], i), evidence: targetEvidence(tg, db), target: tg }; }).sort((a, b) => (a.name < b.name ? -1 : 1));
    out.push({ kind: 'targets', date: dayOf(t0.createdAt), test: test.name, testId: test.id, lot, by: t0.by || '', reason: t0.reason || '', source: t0.source, provisional: !!t0.provisional, levels,
      text: `${test.name}: targets ${t0.source === 'manual' ? 'changed' : 'set'} for ${lotName(lot) || 'the lot'} (${sourceWord(t0)})` });
  }
  const KO = { 'lot-new': 0, 'lot-retired': 1, targets: 2 };
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : KO[a.kind] - KO[b.kind]));
}
const sourceWord = t => t.provisional ? 'automatic provisional target' : ({ insert: 'from the bottle insert', learned: 'own targets from accepted runs', crossover: 'from the crossover runs', copied: 'copied from the previous lot', migrated: 'brought in from the beta', manual: 'entered by hand' }[t.source] || t.source);

/** For each lot used in the month: the targets that applied to its results and how they were set (assessor evidence). */
export function targetEvidenceForTest(db, testId, month) {
  const cur = monthChecks(db, testId, month);
  const out = [];
  const seen = new Set();
  for (const c of cur) {
    const lot = D.byId(db.lots, c.lotId); if (!lot) continue;
    lot.levels.forEach((lv, i) => {
      const snap = c.targets && c.targets[lv.id];
      if (!snap || !snap.targetId || seen.has(snap.targetId)) return;
      seen.add(snap.targetId);
      const tg = D.byId(db.targets, snap.targetId) || Object.assign({ id: snap.targetId }, snap);
      out.push({ lot, level: D.levelLabel(lv, i), idx: i, target: tg, evidence: targetEvidence(tg, db), from: tg.createdAt ? dayOf(tg.createdAt) : '', by: tg.by || '' });
    });
  }
  return out.sort((a, b) => (a.lot.openedAt || '') < (b.lot.openedAt || '') ? -1 : (a.lot.openedAt || '') > (b.lot.openedAt || '') ? 1 : a.idx - b.idx);
}

/* ---------------------------------------------------------------- sign, lock, unlock */
/** Periods during which the month was signed: [{ from, to }] (to = null while it is still signed). */
export function signedPeriods(rv) {
  if (!rv) return [];
  const out = (rv.periods || []).filter(p => p && typeof p.signedAt === 'string').map(p => ({ from: p.signedAt, to: p.unlockedAt || null, sig: p }));
  if (rv.status === 'signed' && rv.signedAt) out.push({ from: rv.signedAt, to: null, sig: rv });
  return out;
}
const during = (at, periods) => !!at && periods.some(p => at > p.from && (!p.to || at < p.to));
/**
 * The signed periods on the SERVER clock (Stage A #12): from the server time of the signature (signedServerAt) – for a
 * review brought in from a backup, from the moment it was imported (importedAt) – until the unlock. Periods without a
 * server time (signed on this computer, older imports) are left out: there is nothing to compare with.
 */
export function serverPeriods(rv) {
  if (!rv) return [];
  const out = [];
  for (const p of rv.periods || []) if (p && typeof p.signedServerAt === 'string') out.push({ from: p.signedServerAt, to: p.unlockedAt || null });
  const start = rv.imported ? rv.importedAt : rv.signedServerAt;
  if (rv.status === 'signed' && typeof start === 'string') out.push({ from: start, to: null });
  return out;
}
/**
 * Build the signed review record (pure). sig: { at, by: { name, initials, role, uid }, comment, overview, tests }.
 * Records the open items carried forward and whether the signer is the month's main operator.
 */
export function signedReview(db, rv, month, sig) {
  const base = rv ? JSON.parse(JSON.stringify(rv)) : { id: month, month, tests: {}, periods: [] };
  const ov = sig.overview;
  const main = mainOperator(db, month);
  return Object.assign(base, {
    id: month, month, status: 'signed', step: 3,
    signedAt: sig.at, signedBy: sig.by, signedByUid: sig.by.uid || '', comment: String(sig.comment || '').trim(),
    openItems: ov.openItems.map(o => Object.assign({}, o)),
    signerIsMainOperator: signerIsMainOperator(db, month, sig.by.initials),
    mainOperator: main ? { initials: main.initials, share: Math.round(main.share * 100) } : null,
    summary: { done: ov.done, of: ov.of, unit: ov.unit, pct: ov.pct, checks: ov.counts.checks, pass: ov.counts.pass, warn: ov.counts.warn, stop: ov.counts.stop, resolved: ov.counts.resolved, tests: ov.tests, flagged: (sig.tests || []).filter(x => x.flagged).map(x => x.test.name) },
    periods: base.periods || [],
    imported: false,
  });
}
/** Unlock (admin, reason required): the signature moves into the history; the month is editable again. */
export function unlockedReview(rv, u) {
  if (!isSigned(rv)) throw new Error('Only a signed month can be unlocked');
  if (!String(u.reason || '').trim()) throw new Error('A reason is required to unlock a signed month');
  const n = JSON.parse(JSON.stringify(rv));
  const period = { signedAt: rv.signedAt, signedBy: rv.signedBy, comment: rv.comment || '', openItems: rv.openItems || [], signerIsMainOperator: !!rv.signerIsMainOperator, unlockedAt: u.at, unlockedBy: u.by, unlockReason: String(u.reason).trim() };
  if (rv.signedServerAt && !rv.imported) period.signedServerAt = rv.signedServerAt;
  n.periods = (rv.periods || []).concat([period]);
  n.status = 'unlocked';
  n.lastUnlock = { at: u.at, by: u.by, uid: u.uid || '', reason: String(u.reason).trim() };
  return n;
}

/** An amendment record (insert-only): a change made to a month after it was signed. */
export function makeAmendment(o) {
  return {
    id: o.id, month: o.month, entity: o.entity, entityId: o.entityId || null, action: o.action, reason: String(o.reason || '').trim(),
    summary: o.summary || '', by: o.by || '', at: o.at, signedAt: o.signedAt || null, testId: o.testId || null,
  };
}

/**
 * "Amended after sign-off" list for a month: amendment records, plus changes found in the data that have no
 * amendment record (made on a device that had not synced the signature; shown without a reason).
 */
export function amendmentsFor(db, month, fmt) {
  const rv = reviewOf(db, month);
  const periods = signedPeriods(rv);
  const recs = (db.amendments || []).filter(a => a.month === month && typeof a.at === 'string').map(a => Object.assign({ recorded: true }, a));
  const known = new Set(recs.map(a => a.entityId).filter(Boolean));
  const found = [];
  const srv = serverPeriods(rv);
  if (periods.length) {
    for (const c of db.checks) {
      if (monthOf(c.runDate) !== month && !(c.history || []).some(h => h.before && monthOf(h.before.runDate) === month)) continue;
      if (known.has(c.id)) continue;
      const t = D.byId(db.tests, c.testId) || { name: '?' };
      let when = [c.enteredAt, c.editedAt, c.deleted && c.deleted.at].filter(Boolean).filter(at => during(at, periods)).sort()[0];
      let action = c.deleted && during(c.deleted.at, periods) ? 'delete' : c.editedAt && during(c.editedAt, periods) ? 'edit' : 'add';
      let late = false;
      if (!when && srv.length) {
        // Stage A #12: typed before the sign-off on a device that was offline, but it reached the server after it
        if (during(c.receivedAt, srv)) { when = c.receivedAt; action = 'add'; late = true; }
        else if (during(c.savedAt, srv)) { when = c.savedAt; action = c.deleted ? 'delete' : 'edit'; late = true; }
      }
      if (!when) continue;
      found.push({ recorded: false, late, id: 'u_' + c.id, month, entity: 'check', entityId: c.id, action, reason: '', by: c.operator || '', at: when, testId: c.testId, typedAt: late ? (action === 'add' ? c.enteredAt : c.editedAt || (c.deleted && c.deleted.at) || '') : '',
        summary: `${t.name} ${fmt ? fmtDate(c.runDate, fmt) : c.runDate}${c.runTime ? ' ' + c.runTime : ''}: result ${action === 'add' ? 'added' : action === 'edit' ? 'changed' : 'deleted'}${late ? ' (reached the server after the sign-off)' : ''}` });
    }
    // Stage A #16: a QC month document written after the sign-off with no record explaining it (not through the app)
    for (const m of db.checkDocs || []) {
      if (m.month !== month || !during(m.savedAt, srv)) continue;
      const items = db.checks.filter(c => c.testId === m.testId && monthOf(c.runDate) === month);
      if (items.some(c => c.savedAt === m.savedAt) || (m.lastMove && m.lastMove.at === m.savedAt)) continue;
      const t = D.byId(db.tests, m.testId) || { name: '?' };
      found.push({ recorded: false, unexplained: true, id: 'd_' + m.key + '_' + m.savedAt, month, entity: 'checks', entityId: null, action: 'edit', reason: '', by: '', at: m.savedAt, testId: m.testId,
        summary: `${t.name}: QC records of ${month} were changed on the server after the sign-off, and no amendment explains it` });
    }
  }
  return recs.concat(found).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}
/** The "reason" column of an amended-after-sign-off row (shared by the review page, the report and the assessor pack). */
export function amendNote(a, fmt) {
  if (a.recorded) return 'Reason: ' + a.reason;
  if (a.unexplained) return 'No amendment recorded – these records were changed outside the normal editing in Lab QC (check the audit log).';
  if (a.late) return 'No reason recorded – ' + (a.typedAt ? 'typed ' + (fmt ? fmtDate(dayOf(a.typedAt), fmt) : dayOf(a.typedAt)) + ' ' + timeOf(a.typedAt) + ' ' : '') + 'on a device that was offline; it reached the server after the sign-off and was not part of what was signed.';
  return 'No reason recorded – entered on a device that had not synced the sign-off';
}
/** How many results reached the server after the month was signed (typed offline before the signature – Stage A #12). */
export function lateArrivals(db, month) { return amendmentsFor(db, month).filter(a => a.late && a.action === 'add').length; }

/** Is a test reviewed? A flagged test needs the tick AND a note (Stage A #10); others: the tick or a note. */
export function isReviewed(card, x) {
  if (!x) return false;
  const note = !!String(x.note || '').trim();
  return card && card.flagged ? !!x.ok && note : !!x.ok || note;
}
/** How far the draft review is: tests marked "Looks fine" or with a note (flagged tests: tick + note). */
export function reviewProgress(rv, cards) {
  const notes = (rv && rv.tests) || {};
  const done = cards.filter(c => isReviewed(c, notes[c.test.id]));
  return { done: done.length, total: cards.length, left: cards.filter(c => !done.includes(c)) };
}

export { prevMonth, addDays };
