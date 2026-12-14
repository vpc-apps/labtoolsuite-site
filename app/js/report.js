/* Lab QC – monthly report (print / Save as PDF). Ported from the beta app and restyled.
   The sign-off comes from the monthly review when the month is signed (paper lines otherwise), and changes made
   after sign-off are listed as "Amended after sign-off". The full assessor pack is assessor.js. */
import { R } from './repo.js';
import * as D from './domain.js';
import { QC } from './engine.js';
import { esc, fmtDate, fmtDateShort, fmtNum, monthOf, monthName, localDate } from './util.js';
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
  for (const t of D.activeTests(db)) {
    const ev = R.ev(t.id);
    const mc = ev.checks.filter(c => monthOf(c.runDate) === month);
    if (!mc.length) continue;
    const mach = R.machine(t.machineId) || {};
    const lot = D.currentLot(db, t.id) || R.lot(mc[0].lotId);
    const nl = lot.levels.length;
    let rows = '';
    for (let i = 0; i < nl; i++) {
      const st = D.levelStats(db, t.id, i, mc, ev);
      const lvChecks = mc.filter(c => { const l = R.lot(c.lotId); return l.levels[i] && typeof c.values[l.levels[i].id] === 'number'; });
      if (!lvChecks.length) continue;
      const tgs = [...new Set(lvChecks.map(c => { const l = R.lot(c.lotId); const tg = c.targets && c.targets[l.levels[i].id]; return tg ? fmtNum(tg.mean, tg.mean) + ' ± ' + fmtNum(tg.sd, tg.mean) : 'none'; }))];
      const w = lvChecks.filter(c => { const l = R.lot(c.lotId); return ev.byCheck[c.id].flags.some(f => f.rule === '1_2s' && f.levelIds.includes(l.levels[i].id)); }).length;
      const s = lvChecks.filter(c => { const l = R.lot(c.lotId); return ev.byCheck[c.id].flags.some(f => f.kind === 'reject' && f.levelIds.includes(l.levels[i].id)); }).length;
      rows += `<tr><td>${esc(D.levelLabel(lot.levels[i], i))}</td><td class="n">${st.n}${st.excluded ? ' (' + st.excluded + ' left out)' : ''}</td><td class="n">${tgs.join('<br>')}</td><td class="n">${fmtNum(st.mean, st.mean)}</td><td class="n">${fmtNum(st.sd, st.mean)}</td><td class="n">${isFinite(st.cv) ? st.cv.toFixed(2) : '–'}</td><td class="n">${w}</td><td class="n">${s}</td></tr>`;
    }
    const stops = mc.filter(c => ev.byCheck[c.id].status === 'stop');
    h += `<div class="${first ? '' : 'pb'}"><h2>${esc(t.name)} · ${esc(mach.name || '')}${t.unit ? ' (' + esc(t.unit) + ')' : ''}</h2>
      <div style="font-size:11px">Control lot ${esc([...new Set(mc.map(c => R.lot(c.lotId).lotNo || '–'))].join(', '))} · rules: ${esc(D.rulesFor(t, nl).map(D.ruleLabel).join(', '))} · schedule: ${esc(D.scheduleText(t, lab))}</div>
      <table><tr><th>Level</th><th class="n">n</th><th class="n">Target ± SD</th><th class="n">Mean</th><th class="n">SD</th><th class="n">CV %</th><th class="n">Warnings</th><th class="n">Stops</th></tr>${rows}</table>`;
    for (let i = 0; i < nl; i++) {
      const pts = [];
      let single = null, same = true;
      for (const c of mc) { const l = R.lot(c.lotId); const lv = l.levels[i]; if (!lv || typeof c.values[lv.id] !== 'number') continue; const z = ev.byCheck[c.id].z[lv.id]; const tg = c.targets && c.targets[lv.id]; if (tg) { if (single && (single.mean !== tg.mean || single.sd !== tg.sd)) same = false; single = single || tg; } const fl = ev.byCheck[c.id].flags.filter(f => f.levelIds.includes(lv.id)); pts.push({ z: isFinite(z) ? z : null, s: !isFinite(z) ? 'learning' : fl.some(f => f.kind === 'reject') ? 'stop' : fl.length ? 'warn' : 'pass', d: c.runDate }); }
      if (!pts.length) continue;
      const step = Math.max(1, Math.ceil(pts.length / 10));
      const xl = pts.map((p, k) => [k, fmtDateShort(p.d, fmt)]).filter(([k]) => k % step === 0 || k === pts.length - 1);
      h += `<h3>${esc(D.levelLabel(lot.levels[i], i))}</h3>${ljSvg({ W: 900, H: 240, pts, mean: same && single ? single.mean : null, sd: same && single ? single.sd : null, xl, aria: t.name + ' chart' })}`;
    }
    h += `<h3>Stops and corrective actions</h3>${stops.length ? `<table><tr><th>Run</th><th>Rules</th><th>Corrective action</th></tr>${stops.map(c => {
      const f = R.fixForStop(c.id) || (c.repeatOf ? R.fixForStop(c.repeatOf) : null);
      const NOT_REC = '\u0000not-recorded';
      const act = f ? [Object.keys(f.checklist || {}).filter(k => f.checklist[k]).map(k => k === 'other' ? f.other || 'Other' : D.FIX_ITEMS[k]).join(', '), f.note, f.closedWithoutRepeat ? 'No repeat: ' + f.closedWithoutRepeat : '', f.status === 'resolved' ? 'Resolved ' + fmtDate((f.closedAt || '').slice(0, 10), fmt) + (f.closedBy ? ' by ' + f.closedBy : '') + (f.reviewedBy ? ', reviewed by ' + f.reviewedBy : '') : 'OPEN'].filter(Boolean).join(' · ') : NOT_REC;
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
  return `<style>@page{@bottom-left{content:${cssStr(foot)};font:8pt Arial,sans-serif;color:#4B5A6B}@bottom-right{content:"Page " counter(page) " of " counter(pages);font:8pt Arial,sans-serif;color:#4B5A6B}}</style>`;
}

function signOff(month, fmt) {
  const rv = RV.reviewOf(R.db, month);
  if (RV.isSigned(rv)) {
    const s = rv.signedBy || {};
    return `<table><tr><th style="width:34%">Reviewed and signed in Lab QC by${rv.imported ? ' (signed on this computer before the lab moved to the account; imported)' : ''}</th><th style="width:33%">Comment</th><th>Date</th></tr><tr><td>${esc(s.name || s.initials || '')}${s.initials && s.name ? ' (' + esc(s.initials) + ')' : ''}${s.role ? ' · ' + esc(s.role) : ''}</td><td>${esc(rv.comment || '–')}</td><td>${esc(fmtDate(rv.signedAt.slice(0, 10), fmt))}</td></tr>
      <tr><th>Open items carried forward</th><td colspan="2">${(rv.openItems || []).length ? esc(rv.openItems.map(o => o.testName + ' (Stop ' + fmtDate(o.runDate, fmt) + ')').join(', ')) : 'None'}${rv.signerIsMainOperator ? ' · The signer is also the main operator of this month.' : ''}</td></tr>
      <tr><th>Approved by (laboratory head)</th><th>Signature</th><th>Date</th></tr><tr><td style="height:40px"></td><td></td><td></td></tr></table>`;
  }
  return `<table><tr><th style="width:34%">Reviewed by (QC / quality manager)</th><th style="width:33%">Signature</th><th>Date</th></tr><tr><td style="height:40px"></td><td></td><td></td></tr><tr><th>Approved by (laboratory head)</th><th>Signature</th><th>Date</th></tr><tr><td style="height:40px"></td><td></td><td></td></tr></table>`;
}
function amendTable(month, fmt) {
  const a = RV.amendmentsFor(R.db, month, fmt);
  if (!a.length) return '';
  return `<h3>Amended after sign-off</h3><table><tr><th style="width:22%">When</th><th style="width:10%">By</th><th>What changed</th><th style="width:30%">Reason</th></tr>${a.map(x => `<tr><td>${esc(fmtDate(x.at.slice(0, 10), fmt))} ${esc(new Date(x.at).toTimeString().slice(0, 5))}</td><td>${esc(x.by || '–')}</td><td>Amended after sign-off: ${esc(x.summary)}</td><td>${x.recorded ? esc(x.reason) : 'No reason recorded'}</td></tr>`).join('')}</table>`;
}

export async function printReport(month) {
  const el = document.getElementById('print');
  el.innerHTML = pageFooter(month) + reportHtml(month);
  await R.setFlag('reportTried', new Date().toISOString());
  R.milestone('first_report');
  setTimeout(() => window.print(), 50);
}
