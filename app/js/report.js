/* Lab QC – monthly report (print / Save as PDF). Ported from the beta app and restyled.
   The sign-off comes from the monthly review when the month is signed (paper lines otherwise), and changes made
   after sign-off are listed as "Amended after sign-off". The full assessor pack is assessor.js. */
import { R } from './repo.js';
import * as D from './domain.js';
import { QC } from './engine.js';
import { esc, fmtDate, fmtDateShort, fmtNum, monthOf, monthName, localDate, dayOf, timeOf } from './util.js';
import { ljSvg } from './chart.js';
import * as RV from './review.js';
import { showFreeFooter, cssStr } from './assessor.js';

export function monthsWithData() {
  const ms = [...new Set(R.db.checks.filter(c => !c.deleted).map(c => monthOf(c.runDate)))].sort().reverse();
  const cur = monthOf(localDate());
  if (!ms.includes(cur)) ms.unshift(cur);
  return ms;
}

export function reportHtml(month) {
  const db = R.db, fmt = R.fmt(), lab = db.lab || {};
  let h = `<div class="rp"><div class="rp-head"><div><h1>Internal QC monthly report – ${esc(monthName(month))}</h1><div>${esc(lab.name || '')} · generated ${esc(fmtDate(localDate(), fmt))}${R.sandbox ? ' · SAMPLE LAB (practice data)' : ''}</div></div><div style="text-align:right;font-size:11px">Lab QC · Lab Tool Suite<br>a VPC Apps product</div></div>`;
  const summary = [];
  let first = true;
  // every test with results in the month, archived (retired) ones too: a past report never loses a test (FIX_BATCH #2)
  for (const t of RV.testsInMonth(db, month)) {
    const ev = R.ev(t.id);
    const mc = ev.checks.filter(c => monthOf(c.runDate) === month);
    if (!mc.length) continue;
    const mach = R.machine(t.machineId) || {};
    const lot = D.currentLot(db, t.id) || R.lot(mc[mc.length - 1].lotId);
    const nl = Math.max(...[...new Set(mc.map(c => c.lotId))].map(id => (R.lot(id) || { levels: [] }).levels.length), lot ? lot.levels.length : 0);
    const lotIds = [...new Set(mc.map(c => c.lotId))];
    const multi = lotIds.length > 1;
    let rows = '';
    for (let i = 0; i < nl; i++) {
      // statistics PER CONTROL LOT: two lots are two different materials with their own targets (FIX_BATCH #4)
      for (const lid of lotIds) {
        const l = R.lot(lid); if (!l || !l.levels[i]) continue;
        const lc = mc.filter(c => c.lotId === lid && typeof c.values[l.levels[i].id] === 'number');
        if (!lc.length) continue;
        const st = D.levelStats(db, t.id, i, lc, ev);
        const lvId = l.levels[i].id;
        const tgs = [...new Set(lc.map(c => { const tg = c.targets && c.targets[lvId]; return tg ? fmtNum(tg.mean, tg.mean) + ' ± ' + fmtNum(tg.sd, tg.mean) : 'none'; }))];
        const w = lc.filter(c => ev.byCheck[c.id].flags.some(f => f.rule === '1_2s' && f.levelIds.includes(lvId))).length;
        const s = lc.filter(c => ev.byCheck[c.id].flags.some(f => f.kind === 'reject' && f.levelIds.includes(lvId))).length;
        rows += `<tr><td>${esc(D.levelLabel(l.levels[i], i))}${multi ? `<br><span class="rp-lot">lot ${esc(l.lotNo || '–')}</span>` : ''}</td><td class="n">${st.n}${st.excluded ? ' (' + st.excluded + ' left out)' : ''}</td><td class="n">${tgs.join('<br>')}</td><td class="n">${fmtNum(st.mean, st.mean)}</td><td class="n">${fmtNum(st.sd, st.mean)}</td><td class="n">${isFinite(st.cv) ? st.cv.toFixed(2) : '–'}</td><td class="n">${w}</td><td class="n">${s}</td></tr>`;
      }
    }
    const stops = mc.filter(c => ev.byCheck[c.id].status === 'stop');
    const lotNos = lotIds.map(id => (R.lot(id) || {}).lotNo || '–');
    h += `<div class="${first ? '' : 'pb'}"><h2>${esc(t.name)} · ${esc(mach.name || '')}${t.unit ? ' (' + esc(t.unit) + ')' : ''}${t.archived ? ' · retired' : ''}</h2>
      <div style="font-size:11px">Control lot ${esc(lotNos.join(' → '))}${multi ? ' (statistics per lot)' : ''} · rules: ${esc(D.rulesFor(t, nl).map(D.ruleLabel).join(', '))} · schedule: ${esc(D.scheduleText(t, lab))}</div>
      <table><tr><th>Level</th><th class="n">n</th><th class="n">Target ± SD</th><th class="n">Mean</th><th class="n">SD</th><th class="n">CV %</th><th class="n">Warnings</th><th class="n">Stops</th></tr>${rows}</table>`;
    for (let i = 0; i < nl; i++) {
      const pts = [], marks = [];
      let first0 = null, last0 = null, prevLot = null;
      for (const c of mc) {
        const l = R.lot(c.lotId); const lv = l && l.levels[i]; if (!lv || typeof c.values[lv.id] !== 'number') continue;
        const z = ev.byCheck[c.id].z[lv.id]; const tg = c.targets && c.targets[lv.id];
        if (prevLot && prevLot !== c.lotId) marks.push({ at: pts.length, label: 'Lot ' + (l.lotNo || ''), kind: 'lot' });
        prevLot = c.lotId;
        if (tg) { first0 = first0 || tg; last0 = tg; }
        const fl = ev.byCheck[c.id].flags.filter(f => f.levelIds.includes(lv.id));
        pts.push({ z: isFinite(z) ? z : null, s: !isFinite(z) ? 'learning' : fl.some(f => f.kind === 'reject') ? 'stop' : fl.length ? 'warn' : 'pass', d: c.runDate });
      }
      if (!pts.length) continue;
      const step = Math.max(1, Math.ceil(pts.length / 10));
      const xl = pts.map((p, k) => [k, fmtDateShort(p.d, fmt)]).filter(([k]) => k % step === 0 || k === pts.length - 1);
      const two = first0 && last0 && (first0.mean !== last0.mean || first0.sd !== last0.sd);
      const lv0 = (lot && lot.levels[i]) || (R.lot(lotIds[0]) || { levels: [] }).levels[i];
      // the value scale stays: left axis = the first target of the month, right axis = the last one (after the lot / target change)
      h += `<h3>${esc(D.levelLabel(lv0, i))}</h3>${ljSvg({ W: 900, H: 240, pts, mean: first0 ? first0.mean : null, sd: first0 ? first0.sd : null, mean2: two ? last0.mean : null, sd2: two ? last0.sd : null, marks, xl, aria: t.name + ' chart' })}${two ? `<p class="rp-note">Points are placed against the target that applied when they were run. Left scale: ${esc(fmtNum(first0.mean, first0.mean))}, SD ${esc(fmtNum(first0.sd, first0.mean))}; right scale (after the dashed line): ${esc(fmtNum(last0.mean, last0.mean))}, SD ${esc(fmtNum(last0.sd, last0.mean))}.</p>` : ''}`;
    }
    h += `<h3>Stops and corrective actions</h3>${stops.length ? `<table><tr><th>Run</th><th>Rules</th><th>Corrective action</th></tr>${stops.map(c => {
      const f = D.fixCovering(R.db, c.id) || (c.repeatOf ? R.fixForStop(c.repeatOf) : null);
      const NOT_REC = '\u0000not-recorded';
      const act = f ? [Object.keys(f.checklist || {}).filter(k => f.checklist[k]).map(k => k === 'other' ? f.other || 'Other' : D.FIX_ITEMS[k]).join(', '), f.cause ? 'Cause: ' + f.cause : f.causeNotFound ? 'Cause not found (ruled out: ' + (f.ruledOut || '–') + ')' : '', f.action ? 'Action: ' + f.action : '', f.note, f.closedWithoutRepeat ? 'No repeat: ' + f.closedWithoutRepeat : '', f.patients && f.patients.answer ? 'Patients: ' + (f.patients.answer === 'yes' ? (f.patients.count || '?') + ' re-tested' + (f.patients.notifiedWho ? ', told ' + f.patients.notifiedWho : '') : 'none reported') : '', f.status === 'resolved' ? 'Resolved ' + fmtDate(dayOf(f.closedAt), fmt) + (f.closedBy ? ' by ' + f.closedBy : '') + (f.resume && f.resume.by ? ', resume authorised by ' + f.resume.by : '') + (f.reviewedBy ? ', reviewed by ' + f.reviewedBy : '') : 'OPEN'].filter(Boolean).join(' · ') : NOT_REC;
      return `<tr><td>${esc(fmtDate(c.runDate, fmt))} ${esc(c.runTime || '')}${c.repeatOf ? ' (repeat)' : ''}</td><td>${esc(ev.byCheck[c.id].rules.map(D.ruleLabel).join(', '))}</td><td>${act === NOT_REC ? '<b>Not recorded</b>' : esc(act)}</td></tr>`;
    }).join('')}</table>` : '<p>None.</p>'}</div>`;
    summary.push(`<tr><td>${esc(t.name)}</td><td class="n">${mc.length}</td><td class="n">${mc.filter(c => ev.byCheck[c.id].status === 'warn').length}</td><td class="n">${stops.length}</td></tr>`);
    first = false;
  }
  const ms = D.monthDaysStats(db, month, month === monthOf(localDate()) ? localDate() : month + '-31');
  h += summary.length ? `<div class="pb"><h2>Summary</h2><p>QC done on ${ms.doneDays} of ${ms.labDays} lab days${ms.hasWeekly ? ` · ${ms.doneWeeks} of ${ms.weeks} weeks for weekly tests` : ''}.</p><table><tr><th>Test</th><th class="n">QC checks</th><th class="n">Warnings</th><th class="n">Stops</th></tr>${summary.join('')}</table>
    <h3>Review and sign-off</h3>${signOff(month, fmt)}${amendTable(month, fmt)}
    <p class="foot">Calculations: sample SD (n−1); CV% = SD ÷ mean × 100. Statistics leave out values from rejected runs (they stay on the charts). Points are judged against the target that applied when they were run. Rules follow the widely published multirule approach (Westgard-style rules); Westgard Rules is a trademark of Westgard QC, Inc. – Lab QC is not affiliated. Lab QC helps you record and review internal QC; it is not a medical device and does not replace your lab's SOP or quality manager's judgement.</p></div>` : '<p>No QC results in this month.</p>';
  return h + (showFreeFooter(R.plan()) ? '<p class="foot">Made with Lab QC Free · labtoolsuite.com</p>' : '') + '</div>';
}
/** Page footer for the printed report (only while printing, never in the on-screen preview). */
function pageFooter(month) {
  const lab = R.db.lab || {};
  const foot = 'Lab QC · ' + (lab.name || '') + ' · ' + monthName(month) + ' QC report' + (showFreeFooter(R.plan()) ? ' · Made with Lab QC Free' : '');
  return `<style>@page{@bottom-left{content:${cssStr(foot)};font:8pt Arial,sans-serif;color:#475569}@bottom-right{content:"Page " counter(page) " of " counter(pages);font:8pt Arial,sans-serif;color:#475569}}</style>`;
}

function signOff(month, fmt) {
  const rv = RV.reviewOf(R.db, month);
  if (RV.isSigned(rv)) {
    const s = rv.signedBy || {};
    return `<table><tr><th style="width:34%">Reviewed and signed in Lab QC by${rv.imported ? ' (signed in previous lab – imported)' : ''}</th><th style="width:33%">Comment</th><th>Date</th></tr><tr><td>${esc(s.name || s.initials || '')}${s.initials && s.name ? ' (' + esc(s.initials) + ')' : ''}${s.role ? ' · ' + esc(s.role) : ''}</td><td>${esc(rv.comment || '–')}</td><td>${esc(fmtDate(dayOf(rv.signedAt), fmt))}</td></tr>
      <tr><th>Open items carried forward</th><td colspan="2">${(rv.openItems || []).length ? esc(rv.openItems.map(o => o.testName + ' (Stop ' + fmtDate(o.runDate, fmt) + ')').join(', ')) : 'None'}${rv.signerIsMainOperator ? ' · The signer is also the main operator of this month.' : ''}</td></tr>
      <tr><th>Approved by (laboratory head)</th><th>Signature</th><th>Date</th></tr><tr><td style="height:40px"></td><td></td><td></td></tr></table>`;
  }
  return `<table><tr><th style="width:34%">Reviewed by (QC / quality manager)</th><th style="width:33%">Signature</th><th>Date</th></tr><tr><td style="height:40px"></td><td></td><td></td></tr><tr><th>Approved by (laboratory head)</th><th>Signature</th><th>Date</th></tr><tr><td style="height:40px"></td><td></td><td></td></tr></table>`;
}
function amendTable(month, fmt) {
  const a = RV.amendmentsFor(R.db, month, fmt);
  if (!a.length) return '';
  return `<h3>Amended after sign-off</h3><table><tr><th style="width:22%">When</th><th style="width:10%">By</th><th>What changed</th><th style="width:30%">Reason</th></tr>${a.map(x => `<tr><td>${esc(fmtDate(dayOf(x.at), fmt))} ${esc(timeOf(x.at))}</td><td>${esc(x.by || '–')}</td><td>Amended after sign-off: ${esc(x.summary)}</td><td>${x.recorded ? esc(x.reason) : esc(RV.amendNote(x, fmt))}</td></tr>`).join('')}</table>`;
}

export async function printReport(month) {
  const el = document.getElementById('print');
  el.innerHTML = pageFooter(month) + reportHtml(month);
  await R.setFlag('reportTried', new Date().toISOString());
  R.milestone('first_report');
  setTimeout(() => window.print(), 50);
}
