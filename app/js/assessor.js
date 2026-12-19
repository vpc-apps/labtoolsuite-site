/* Lab QC – assessor pack (print / Save as PDF): cover page with index and the sign-off block from the monthly review,
   month summary, one section per test (L-J charts per level, statistics with last month's CV, rule violations paired
   with their fix records), lot and target changes with the evidence of how targets were set, amendments after
   sign-off, and the formulas. Print CSS: app.css "assessor pack"; page footer via @page margin boxes. */
import { R } from './repo.js';
import * as D from './domain.js';
import * as RV from './review.js';
import { esc, fmtDate, fmtDateShort, fmtNum, monthName, localDate, prevMonth, monthShort, dayOf, timeOf } from './util.js';
import { ljSvg } from './chart.js';

const STATUS_WORD = { pass: 'Pass', warn: 'Warning', stop: 'Stop', learning: 'Not evaluated', crossover: 'Crossover (not judged)', empty: '–' };
/** Free plan footer (DESIGN 2.4). TODO(P5): the plan comes from the plan-check Worker; until then 'free' or unknown shows it. */
export const showFreeFooter = plan => !plan || plan === 'free' || plan === 'unknown';
/** A CSS string literal for the page footer: quotes, backslashes and tags from a lab name cannot break out of it. */
export const cssStr = s => '"' + String(s).replace(/[\\"<>\n\r\f]/g, ' ') + '"';

function fixText(f, db, fmt) {
  if (!f) return { status: 'OPEN – no fix started yet (carried forward)', lines: [], open: true };
  const lines = [];
  const ticks = Object.keys(f.checklist || {}).filter(k => f.checklist[k]).map(k => (k === 'other' ? (f.other || 'Other') : D.FIX_ITEMS[k]));
  lines.push(['Checklist', ticks.length ? ticks.join('; ') : 'nothing ticked']);
  if (f.cause || f.causeNotFound) lines.push(['Cause', f.cause ? f.cause : 'not found – ruled out: ' + (f.ruledOut || '–')]);
  if (f.action) lines.push(['Action taken', f.action + (f.preventive ? ' · preventive: ' + f.preventive : '')]);
  const reps = (f.repeatCheckIds || []).map(id => D.byId(db.checks, id)).filter(c => c && !c.deleted);
  const ev = reps.length ? R.ev(f.testId) : null;
  lines.push(['Repeat', reps.length ? reps.map(c => `${fmtDate(c.runDate, fmt)} ${c.runTime || ''} → ${STATUS_WORD[(ev.byCheck[c.id] || {}).status] || '–'}`).join('; ') : (f.closedWithoutRepeat ? 'none – ' + f.closedWithoutRepeat : 'none yet')]);
  const p = f.patients || {};
  lines.push(['Patient impact', p.answer === 'yes' ? 'Patient results were reported since the last passing QC' + [p.retested ? 'retained samples re-tested' : '', p.corrected ? 'corrected reports issued' : '', p.count ? p.count + ' patient results re-tested' : '', p.changed ? p.changed + ' with a significant change' : '', p.reportRef ? 'reports ' + p.reportRef : '', p.notifiedWho ? 'told ' + p.notifiedWho + (p.notifiedAt ? ' ' + String(p.notifiedAt).replace('T', ' ') : '') : ''].filter(Boolean).map(x => '; ' + x).join('') : p.answer === 'no' ? 'No patient results reported since the last passing QC' : 'not answered']);
  if (p.to) lines.push(['Look-back window', String(p.from || '–').replace('T', ' ') + ' → ' + String(p.to).replace('T', ' ')]);
  if (f.resume && f.resume.by) lines.push(['Testing resumed', 'authorised by ' + f.resume.by]);
  if ((f.episodeCheckIds || []).length) lines.push(['Same problem', 'also covers ' + f.episodeCheckIds.length + ' later Stop' + (f.episodeCheckIds.length === 1 ? '' : 's') + ' (no accepted run in between)']);
  if (f.note) lines.push(['Note', f.note]);
  const status = f.status === 'resolved' ? `Resolved ${fmtDate(dayOf(f.closedAt), fmt)}${f.closedBy ? ' by ' + f.closedBy : ''}${f.reviewedBy ? ' · reviewed by ' + f.reviewedBy : ''}` : 'OPEN – carried forward';
  return { status, lines, open: f.status !== 'resolved' };
}

function signOffBlock(rv, ov, amends, fmt) {
  if (!rv || rv.status !== 'signed') {
    const was = rv && rv.periods && rv.periods.length ? rv.periods[rv.periods.length - 1] : null;
    return `<div class="ap-sign un"><div class="ap-sign-h"><b>NOT SIGNED</b><span>${rv && rv.status === 'unlocked' ? 'Unlocked ' + esc(fmtDate(dayOf(rv.lastUnlock.at), fmt)) + ' by ' + esc(rv.lastUnlock.by || '–') + ': ' + esc(rv.lastUnlock.reason || '') : 'The monthly review of this month has not been signed in Lab QC.'}</span></div>
      ${was ? `<p class="ap-small">Earlier signature: ${esc(was.signedBy ? was.signedBy.name || was.signedBy.initials : '–')} on ${esc(fmtDate(dayOf(was.signedAt), fmt))}.</p>` : ''}
      <table class="ap-t"><tr><th style="width:34%">Reviewed by (QC / quality manager)</th><th style="width:33%">Signature</th><th>Date</th></tr><tr><td style="height:34px"></td><td></td><td></td></tr></table></div>`;
  }
  const s = rv.signedBy || {};
  const items = rv.openItems || [];
  return `<div class="ap-sign"><div class="ap-sign-h"><b>SIGNED AND LOCKED</b><span>Monthly review signed in Lab QC${rv.imported ? ' (signed before the lab moved to this account; imported)' : ''}</span></div>
    <table class="ap-kv">
      <tr><th>Reviewed and signed by</th><td><b>${esc(s.name || s.initials || '–')}</b>${s.initials && s.name ? ' (' + esc(s.initials) + ')' : ''}${s.role ? ' · ' + esc(s.role) : ''}</td></tr>
      <tr><th>Date</th><td>${esc(fmtDate(dayOf(rv.signedAt), fmt))} ${esc(timeOf(rv.signedAt))}${rv.signedServerAt && !rv.imported ? ' (time confirmed by the server)' : ''}</td></tr>
      <tr><th>Comment</th><td>${rv.comment ? esc(rv.comment) : '<span class="ap-mut">none</span>'}</td></tr>
      <tr><th>Open items carried forward</th><td>${items.length ? `<ul>${items.map(o => `<li>${esc(o.testName)} – Stop on ${esc(fmtDate(o.runDate, fmt))} ${esc(o.runTime || '')} (${esc((o.rules || []).map(D.ruleLabel).join(', '))}), ${o.fixStatus === 'none' ? 'no fix started' : 'fix in progress'}</li>`).join('')}</ul>` : 'None – all Stops were resolved'}</td></tr>
      ${rv.signerIsMainOperator ? `<tr><th>Note</th><td>The signer is also the main operator of this month${rv.mainOperator ? ' (' + rv.mainOperator.share + '% of the QC entries)' : ''}.</td></tr>` : ''}
      <tr><th>Amended after sign-off</th><td>${amends.length ? amends.length + ' change' + (amends.length === 1 ? '' : 's') + ' – see section “Amendments after sign-off”' : 'No changes since signing'}</td></tr>
    </table>${(rv.periods || []).length ? `<p class="ap-small">Earlier sign-offs of this month: ${rv.periods.map(p => `${esc(p.signedBy ? p.signedBy.name || p.signedBy.initials : '–')} ${esc(fmtDate(dayOf(p.signedAt), fmt))}, unlocked ${esc(fmtDate(dayOf(p.unlockedAt), fmt))} by ${esc(p.unlockedBy || '–')} (${esc(p.unlockReason || '')})`).join('; ')}.</p>` : ''}</div>`;
}

/** HTML of the assessor pack for one month (goes into #print). */
export function assessorHtml(month) {
  const db = R.db, fmt = R.fmt(), lab = db.lab || {};
  const evs = R.evs();
  const rv = RV.reviewOf(db, month);
  const ov = RV.monthOverview(db, month, R.today(), evs);
  const cfg = RV.reviewFlags(lab);
  const cards = RV.testReviews(db, month, evs, cfg);
  const changes = RV.lotTargetChanges(db, month);
  const amends = RV.amendmentsFor(db, month, fmt);
  const pm = prevMonth(month);
  const free = showFreeFooter(R.plan());
  const foot = `Lab QC · ${lab.name || ''} · ${monthName(month)} assessor pack${R.sandbox ? ' · SAMPLE LAB (practice data)' : ''}${free ? ' · Made with Lab QC Free' : ''}`;
  let h = `<style>@page{size:auto;margin:14mm 13mm 17mm}@page{@bottom-left{content:${cssStr(foot)};font:8pt Inter,Arial,sans-serif;color:#475569}@bottom-right{content:"Page " counter(page) " of " counter(pages);font:8pt Inter,Arial,sans-serif;color:#475569}}</style>`;
  h += `<div class="ap">`;
  // ---------- cover ----------
  const idx = ['Sign-off', 'Month summary'].concat(cards.map(c => 'Test: ' + c.test.name + (c.machine ? ' (' + c.machine + ')' : '')), ['Lot and target changes', 'Amendments after sign-off', 'Formulas and notes']);
  h += `<section class="ap-cover"><div class="ap-brand"><span class="ap-mark"></span>Lab QC · Lab Tool Suite<small>a VPC Apps product</small></div>
    <div class="ap-title"><div class="ap-eye">Internal quality control</div><h1>Assessor pack</h1><div class="ap-month">${esc(monthName(month))}</div><div class="ap-lab">${esc(lab.name || '')}${R.sandbox ? ' · SAMPLE LAB (practice data)' : ''}</div>
    <div class="ap-gen">Generated ${esc(fmtDate(localDate(), fmt))} · ${cards.length} test${cards.length === 1 ? '' : 's'} · ${ov.counts.checks} QC checks</div></div>
    <h2 class="ap-h2">1. Sign-off</h2>${signOffBlock(rv, ov, amends, fmt)}
    <h2 class="ap-h2">Contents</h2><ol class="ap-index">${idx.map(x => `<li>${esc(x)}</li>`).join('')}</ol>
    ${free ? '<p class="ap-free">Made with Lab QC Free · labtoolsuite.com</p>' : ''}</section>`;
  // ---------- summary ----------
  const c = ov.counts;
  h += `<section class="ap-sec"><h2 class="ap-h2">2. Month summary</h2>
    <div class="ap-kpis"><div><span>QC done</span><b>${ov.of ? `${ov.done} of ${ov.of} ${esc(ov.unit)}` : '–'}</b><small>${ov.pct != null ? ov.pct + '%' : ''}</small></div><div><span>QC checks</span><b>${c.checks}</b></div><div><span>Pass</span><b>${c.pass}</b></div><div><span>Warning</span><b>${c.warn}</b></div><div><span>Stop</span><b>${c.stop}</b><small>${c.resolved} resolved</small></div><div><span>Open at sign-off</span><b>${rv && rv.status === 'signed' ? (rv.openItems || []).length : ov.openItems.length}</b></div></div>
    ${ov.days.hasWeekly && ov.days.hasDaily ? `<p class="ap-small">Weekly tests: ${ov.days.doneWeeks} of ${ov.days.weeks} weeks done.</p>` : ''}
    <p class="ap-small">Lab days count only days when QC was scheduled: closed days, the weekly day off and days before a test was set up are left out. Today is counted only once its QC is complete.</p>
    ${ov.missed.length ? `<h3 class="ap-h3">Lab days without complete QC (${ov.missed.length})</h3><table class="ap-t"><tr><th style="width:22%">Date</th><th>Tests not done</th></tr>${ov.missed.slice(0, 31).map(m => `<tr><td>${esc(fmtDate(m.date, fmt))}</td><td>${esc(m.tests.join(', '))}</td></tr>`).join('')}</table>` : ''}
    ${ov.carriedIn.length ? `<h3 class="ap-h3">Carried in from ${esc(monthName(pm))}</h3><table class="ap-t"><tr><th>Test</th><th>Stop</th><th>Status now</th></tr>${ov.carriedIn.map(o => `<tr><td>${esc(o.testName)}</td><td>${esc(fmtDate(o.runDate, fmt))} ${esc(o.runTime || '')}</td><td>${o.nowStatus === 'resolved' ? 'Resolved ' + esc(fmtDate(dayOf(o.closedAt), fmt)) + (o.closedBy ? ' by ' + esc(o.closedBy) : '') : o.nowStatus === 'cleared' ? 'No longer a Stop (result corrected)' : '<b>Still open</b>'}</td></tr>`).join('')}</table>` : ''}
    <h3 class="ap-h3">Tests</h3><table class="ap-t"><tr><th>Test</th><th>Machine</th><th class="n">QC checks</th><th class="n">Warnings</th><th class="n">Stops</th><th>Review</th></tr>${cards.map(x => { const n = rv && rv.tests ? rv.tests[x.test.id] : null; return `<tr><td>${esc(x.test.name)}</td><td>${esc(x.machine)}</td><td class="n">${x.n}</td><td class="n">${x.warns}</td><td class="n">${x.stops}</td><td>${n && n.ok ? 'Looks fine' : ''}${n && n.note ? (n.ok ? ' · ' : '') + 'Note: ' + esc(n.note) : ''}${!n || (!n.ok && !n.note) ? '<span class="ap-mut">not marked</span>' : ''}${x.flagged ? ' <span class="ap-flag">flagged</span>' : ''}</td></tr>`; }).join('')}</table>
    ${ov.mainOperator ? `<p class="ap-small">Most QC entries this month: ${esc(ov.mainOperator.initials)} (${Math.round(ov.mainOperator.share * 100)}% of ${ov.mainOperator.total}).</p>` : ''}</section>`;
  // ---------- tests ----------
  cards.forEach((x, ti) => {
    const t = x.test, ev = evs[t.id] || R.ev(t.id);
    const mc = RV.monthChecks(db, t.id, month);
    const nl = Math.max(0, ...x.lots.map(l => l.levels.length));
    const note = rv && rv.tests ? rv.tests[t.id] : null;
    h += `<section class="ap-sec ap-test"><h2 class="ap-h2">${ti + 3}. ${esc(t.name)} · ${esc(x.machine)}${x.unit ? ' (' + esc(x.unit) + ')' : ''}</h2>
      <p class="ap-small">Control lot${x.lots.length > 1 ? 's' : ''} ${esc(x.lots.map(l => (l.lotNo || '–') + (l.expiry ? ' (exp ' + fmtDate(l.expiry, fmt) + ')' : '')).join(', '))} · rules ${esc(D.rulesFor(t, nl).map(D.ruleLabel).join(', '))} · ${esc(D.scheduleText(t, lab))}</p>
      <table class="ap-t"><tr><th>Level</th><th class="n">n</th><th class="n">Mean</th><th class="n">SD</th><th class="n">CV %</th><th class="n">CV % ${esc(monthShort(pm))}</th><th class="n">Mean vs target</th><th>Target ± SD used</th></tr>
      ${x.levels.map(lv => { const tgs = [...new Set(mc.map(c => { const l = D.byId(db.lots, c.lotId); const lvl = l && l.levels[lv.idx]; const tg = lvl && c.targets && c.targets[lvl.id]; return tg ? fmtNum(tg.mean, tg.mean) + ' ± ' + fmtNum(tg.sd, tg.mean) : null; }).filter(Boolean))]; return `<tr><td>${esc(lv.name)}</td><td class="n">${lv.n}${lv.excluded ? ' <span class="ap-mut">(' + lv.excluded + ' rejected left out)</span>' : ''}</td><td class="n">${fmtNum(lv.mean, lv.mean)}</td><td class="n">${fmtNum(lv.sd, lv.mean)}</td><td class="n">${isFinite(lv.cv) ? lv.cv.toFixed(2) : '–'}</td><td class="n">${isFinite(lv.prev.cv) ? lv.prev.cv.toFixed(2) : '–'}</td><td class="n">${isFinite(lv.zMean) ? (lv.zMean >= 0 ? '+' : '−') + Math.abs(lv.zMean).toFixed(2) + ' SD' : '–'}</td><td>${esc(tgs.join('; ') || 'none (learning)')}</td></tr>`; }).join('')}</table>
      ${x.flags.length ? `<div class="ap-flags">${x.flags.map(f => `<div>⚠ ${esc(f.text)}</div>`).join('')}</div>` : ''}
      ${note && (note.ok || note.note) ? `<p class="ap-small"><b>Review:</b> ${note.ok ? 'Looks fine' : ''}${note.note ? (note.ok ? ' · ' : '') + esc(note.note) : ''}${note.by ? ' (' + esc(note.by) + ')' : ''}</p>` : ''}
      <div class="ap-charts">${x.levels.map(lv => { const step = Math.max(1, Math.ceil(lv.pts.length / 8)); const xl = lv.pts.map((p, k) => [k, fmtDateShort(p.d, fmt)]).filter(([k]) => k % step === 0 || k === lv.pts.length - 1); return `<figure class="ap-fig"><figcaption>${esc(lv.name)} – z-score against the target that applied (± SD)</figcaption>${ljSvg({ W: 860, H: x.levels.length >= 3 ? 148 : 185, pts: lv.pts, xl, aria: t.name + ' ' + lv.name + ' Levey-Jennings chart' })}</figure>`; }).join('')}</div>`;
    // rule violations + fixes
    const stops = mc.filter(c => (ev.byCheck[c.id] || {}).status === 'stop' && !c.repeatOf);
    const rejectedRepeats = mc.filter(c => (ev.byCheck[c.id] || {}).status === 'stop' && c.repeatOf);
    const warns = mc.filter(c => (ev.byCheck[c.id] || {}).status === 'warn');
    const lvlName = (c, id) => { const l = D.byId(db.lots, c.lotId); const i = l ? l.levels.findIndex(z => z.id === id) : -1; return i >= 0 ? D.levelLabel(l.levels[i], i) : ''; };
    h += `<h3 class="ap-h3">Rule violations and corrective actions</h3>`;
    if (!stops.length && !warns.length) h += `<p class="ap-small">No warnings and no Stops this month.</p>`;
    for (const c of stops) {
      const b = ev.byCheck[c.id];
      const f = db.fixes.find(z => z.stopCheckId === c.id);
      const ft = fixText(f, db, fmt);
      const vals = Object.entries(c.values).map(([id, v]) => `${lvlName(c, id)} ${v}${isFinite(b.z[id]) ? ' (' + (b.z[id] >= 0 ? '+' : '−') + Math.abs(b.z[id]).toFixed(1) + ' SD)' : ''}`).join(', ');
      h += `<div class="ap-fix ${ft.open ? 'open' : ''}"><div class="ap-fix-h"><b>Stop · ${esc(fmtDate(c.runDate, fmt))} ${esc(c.runTime || '')}</b><span>${esc(b.flags.filter(z => z.kind === 'reject').map(z => D.ruleLabel(z.rule) + ': ' + D.describeRule(z, id => lvlName(c, id), Object.keys(c.values).length)).join('; '))}</span></div>
        <table class="ap-kv"><tr><th>Results</th><td>${esc(vals)} · by ${esc(c.operator || '–')}</td></tr>${ft.lines.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}<tr><th>Status</th><td><b>${esc(ft.status)}</b></td></tr></table></div>`;
    }
    if (rejectedRepeats.length) h += `<p class="ap-small">Rejected repeats (part of the fix records above): ${esc(rejectedRepeats.map(c => fmtDate(c.runDate, fmt) + ' ' + (c.runTime || '')).join(', '))}.</p>`;
    if (warns.length) h += `<table class="ap-t ap-warn"><tr><th style="width:26%">Warning (1-2s)</th><th>Level and value</th><th style="width:14%">By</th></tr>${warns.map(c => { const b = ev.byCheck[c.id]; const f = b.flags.find(z => z.rule === '1_2s'); return `<tr><td>${esc(fmtDate(c.runDate, fmt))} ${esc(c.runTime || '')}</td><td>${esc((f ? f.levelIds : []).map(id => lvlName(c, id) + ' ' + c.values[id] + ' (' + (b.z[id] >= 0 ? '+' : '−') + Math.abs(b.z[id]).toFixed(1) + ' SD)').join(', '))}</td><td>${esc(c.operator || '–')}</td></tr>`; }).join('')}</table>`;
    // how targets were set (evidence)
    const evd = RV.targetEvidenceForTest(db, t.id, month);
    if (evd.length) h += `<h3 class="ap-h3">How the targets were set</h3><table class="ap-t"><tr><th style="width:15%">Lot</th><th style="width:20%">Level</th><th>Evidence</th><th style="width:14%">Set on</th></tr>${evd.map(e => `<tr><td>${esc(e.lot.lotNo || '–')}</td><td>${esc(e.level)}</td><td>${esc(e.evidence)}</td><td>${e.from ? esc(fmtDate(e.from, fmt)) : ''}${e.by ? ' · ' + esc(e.by) : ''}</td></tr>`).join('')}</table>`;
    h += `</section>`;
  });
  const n0 = cards.length + 3;
  // ---------- lot and target changes ----------
  h += `<section class="ap-sec"><h2 class="ap-h2">${n0}. Lot and target changes in ${esc(monthName(month))}</h2>`;
  if (!changes.length) h += `<p class="ap-small">No control lot or target changes this month.</p>`;
  else h += `<table class="ap-t"><tr><th style="width:14%">Date</th><th>Change</th><th>Evidence</th></tr>${changes.map(ch => `<tr><td>${esc(fmtDate(ch.date, fmt))}</td><td>${esc(ch.text)}${ch.tests && ch.kind !== 'targets' ? '<br><span class="ap-mut">' + esc(ch.tests.join(', ')) + '</span>' : ''}${ch.by ? '<br><span class="ap-mut">by ' + esc(ch.by) + '</span>' : ''}</td><td>${ch.kind === 'targets' ? ch.levels.map(l => `${esc(l.name)}: ${esc(l.evidence)}`).join('<br>') + (ch.reason ? `<br><span class="ap-mut">Reason: ${esc(ch.reason)}</span>` : '') : ch.kind === 'lot-new' ? 'Targets for the new lot: see the targets rows and each test\'s “How the targets were set”.' : ''}</td></tr>`).join('')}</table>`;
  h += `</section>`;
  // ---------- amendments ----------
  h += `<section class="ap-sec"><h2 class="ap-h2">${n0 + 1}. Amendments after sign-off</h2>`;
  if (!rv || !(rv.signedAt || (rv.periods || []).length)) h += `<p class="ap-small">The month has not been signed, so there are no amendments.</p>`;
  else if (!amends.length) h += `<p class="ap-small">No changes were made to ${esc(monthName(month))} after it was signed.</p>`;
  else h += `<p class="ap-small">Changes made after the month was signed. They were accepted and are shown here as “Amended after sign-off”.</p><table class="ap-t"><tr><th style="width:16%">When</th><th style="width:9%">By</th><th>What changed</th><th style="width:30%">Reason</th></tr>${amends.map(a => `<tr><td>${esc(fmtDate(dayOf(a.at), fmt))} ${esc(timeOf(a.at))}</td><td>${esc(a.by || '–')}</td><td>Amended after sign-off: ${esc(a.summary)}</td><td>${a.recorded ? esc(a.reason) : '<i>No reason recorded – entered on a device that had not synced the sign-off</i>'}</td></tr>`).join('')}</table>`;
  h += `</section>`;
  // ---------- formulas ----------
  h += `<section class="ap-keep ap-tail"><h2 class="ap-h2">${n0 + 2}. Formulas and notes</h2><table class="ap-kv ap-formulas">
    <tr><th>Mean</th><td>x̄ = Σx ÷ n</td></tr><tr><th>Standard deviation</th><td>SD = √( Σ(x − x̄)² ÷ (n − 1) ) (sample SD)</td></tr><tr><th>Coefficient of variation</th><td>CV% = SD ÷ mean × 100</td></tr>
    <tr><th>Distance from target</th><td>z = (value − target mean) ÷ target SD, using the target that applied when the run was made (shown on the charts as ± SD)</td></tr>
    <tr><th>Statistics</th><td>Values from rejected runs (Stops) are left out of n, mean, SD and CV; they stay on the charts. Mean, SD and CV are calculated on the control lot with the most results in the month (two lots are never mixed); the distance from target uses every accepted result.</td></tr>
    <tr><th>Review flags</th><td>“CV up” when this month's CV is more than ${cfg.cvUpPct}% above last month's (both months with ${RV.MIN_N_CV}+ accepted values); “mean moved” when the average distance from target changed by more than ${cfg.meanShiftSd} SD since last month (or is more than ${cfg.meanShiftSd} SD from target when last month has no data).</td></tr>
    <tr><th>Rules</th><td>Warning: 1-2s. Stop (2 levels): 1-3s, 2-2s, R-4s, 4-1s, 10x. Stop (3 levels): 1-3s, 2of3-2s, R-4s, 9x (runs before 19-12-2026: 1-3s, 2of3-2s, R-4s, 3-1s, 6x). Each run is judged with the rules in force when it was entered. Labs may choose their own rule set per test.</td></tr>
    <tr><th>Target sources</th><td>Bottle insert (range read as ±2 or ±3 SD: SD = (high − low) ÷ 2k), own targets from accepted runs (shown with n), copied from the previous lot, or entered by hand with a reason. Every change is kept in the target history and the audit log.</td></tr></table>
    <p class="ap-small">Rules follow the widely published multirule approach (Westgard-style rules); Westgard Rules is a trademark of Westgard QC, Inc. – Lab QC is not affiliated. Lab QC helps you record and review internal QC and helps you meet QC record requirements (ISO 15189, NABL 112, CLIA); it is not a medical device and does not replace your lab's SOP or your quality manager's judgement.</p>
    ${free ? '<p class="ap-free">Made with Lab QC Free · labtoolsuite.com</p>' : ''}</section>`;
  return h + '</div>';
}

/** Open the print window with the assessor pack (choose "Save as PDF"). */
export async function printAssessor(month) {
  const el = document.getElementById('print');
  el.innerHTML = assessorHtml(month);
  try { await R.setFlag('reportTried', new Date().toISOString()); } catch (e) { /* technicians may not write meta in some roles */ }
  R.milestone('first_report');
  setTimeout(() => window.print(), 60);
}
