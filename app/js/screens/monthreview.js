/* Lab QC – Review & sign (Stage 2 #4): ONE page – the month at a glance, the tests table (flagged first, a "reviewed"
   tick per test, CV this vs last month, Stops, expandable mini charts + a note), lot and target changes, and a sticky
   sign-off panel with a "before you sign" checklist (Sign stays off until every flagged test is reviewed). Sign and lock,
   the signed month (amendments, assessor pack) and unlock by an admin. The review in progress is saved as it goes
   (labs/{lab}/reviews/{YYYY-MM}, status "draft"), so it can be left and resumed on any device. */
import { R } from '../repo.js';
import * as D from '../domain.js';
import * as RV from '../review.js';
import { esc, $, $$, fmtDate, fmtDateShort, monthName, monthShort, plural, dayOf, timeOf } from '../util.js';
import { I, chip, toast, openModal, askReason, emptyState, whyLink, announce, friendlyError, fieldError } from '../ui.js';
import { ljSvg } from '../chart.js';
import { printAssessor } from '../assessor.js';
import { authMessage, quietAuthError } from '../fb.js';
import { featureCard } from './plan.js';

const ui = { month: null, filter: 'flagged', agree: false, comment: '', signer: '', initials: '', open: {} };
const ROLE = { admin: 'Admin', supervisor: 'Supervisor', technician: 'Technician' };

export function render(main, params, ctx) {
  const db = R.db, today = R.today();
  let month = params.id && /^\d{4}-\d{2}$/.test(params.id) ? params.id : RV.defaultReviewMonth(db, today);
  if (month > today.slice(0, 7)) month = today.slice(0, 7);
  if (ui.month !== month) Object.assign(ui, { month, filter: 'flagged', agree: false, comment: '', signer: '', initials: '', open: {} });
  const rv = R.review(month);
  const months = RV.reviewMonths(db, today);
  if (!months.includes(month)) months.push(month);
  const fmt = R.fmt();
  const status = rv ? rv.status : 'none';
  const rem = RV.reviewReminder(db, today);
  const due = rem.overdue && rem.card === month;
  const chipH = status === 'signed' ? `<span class="chip res">${I('lock')}Signed · locked</span>` : status === 'unlocked' ? chip('warn', 'Unlocked – not signed') : chip('warn', due ? 'Not signed · overdue' : 'Not signed');
  const head = `<div class="pg-head rv-head"><div><div class="pg-meta crumb"><a href="#/review">Review &amp; sign</a><span class="sep">/</span>${esc(fmtDate(month + '-01', fmt))} → ${esc(fmtDate(RV.monthEnd(month), fmt))}</div><h1 class="pg-t">${esc(monthName(month))}</h1></div>
      <div class="rv-hr acts">${chipH}<label class="sr" for="rvMonth">Month</label><select class="inp" id="rvMonth">${months.sort().reverse().map(m => { const r = R.review(m); return `<option value="${esc(m)}" ${m === month ? 'selected' : ''}>${esc(monthShort(m))}${RV.isSigned(r) ? ' · signed' : r ? ' · in progress' : ''}</option>`; }).join('')}</select></div></div>`;
  let body;
  const hasData = RV.testsInMonth(db, month).length > 0;
  if (RV.isSigned(rv)) body = signedView(month, rv, fmt);
  else if (!hasData) body = emptyState('clip', 'No QC results in ' + monthName(month), 'There is nothing to review for this month. Pick another month above.', '<a class="btn sec" href="#/today">Back to Today</a>');
  else {
    const ro = !R.canManage();
    body = (status === 'unlocked' ? `<div class="note warn" style="margin-bottom:14px">${I('unlock')}<span><b>Unlocked ${esc(fmtDate(dayOf(rv.lastUnlock.at), fmt))} by ${esc(rv.lastUnlock.by || '–')}:</b> ${esc(rv.lastUnlock.reason)}. Changes are normal edits again. Review and sign again to lock the month.</span></div>` : '')
      + (ro ? `<div class="note grey" style="margin-bottom:14px">${I('info')}<span>You can look at this review. Only an admin or a supervisor of the lab can review and sign the month.</span></div>` : '')
      + page(month, rv, fmt, ro);
  }
  main.innerHTML = `<div class="pg rv-pg">${head}${body}</div>`;
  bind(main, ctx, month, rv);
}

/* ---------------------------------------------------------------- the single page */
function overviewData(month) { return RV.monthOverview(R.db, month, R.today(), R.evs()); }
function testCards(month) { return RV.testReviews(R.db, month, R.evs(), RV.reviewFlags(R.lab)); }
function openList(items, fmt, carry) {
  if (!items.length) return '';
  return `<ul class="rv-open">${items.map(o => `<li><span class="tc-ic">${I('octagon', 'sm')}</span><span><b>${esc(o.testName)}</b> <span class="muted">· ${esc(o.machine)}</span><br><small>Stop ${esc(fmtDate(o.runDate, fmt))} ${esc(o.runTime || '')} · ${esc(o.rules.map(D.ruleLabel).join(', '))} · ${o.fixStatus === 'none' ? 'no fix started' : 'fix in progress'}</small></span><a class="btn sec xs" href="#/fix/${esc(o.checkId)}">${o.fixStatus === 'none' ? 'Start fix' : 'Continue fix'}</a></li>`).join('')}</ul>${carry ? `<p class="help">You can sign with open items: they are listed on the sign-off and carried into ${esc(monthName(RV.nextMonth(carry)))}'s review.</p>` : ''}`;
}
function arrowHtml(a) {
  // Stage A #22: for a CV, down is better – say it in words next to the arrow, never an arrow alone
  if (a === 'up') return `<span class="ar up" title="CV up more than the flag limit">${I('arrow-up', 'xs')}worse</span>`;
  if (a === 'upf') return `<span class="ar fl" title="CV up a little (below the flag limit)">${I('arrow-up', 'xs')}slightly worse</span>`;
  if (a === 'dn') return `<span class="ar dn" title="CV down">${I('arrow-dn', 'xs')}better</span>`;
  return '';
}
function page(month, rv, fmt, ro) {
  const ov = overviewData(month);
  const cards = testCards(month);
  const notes = (rv && rv.tests) || {};
  const cfg = RV.reviewFlags(R.lab);
  const prog = RV.reviewProgress(rv, cards);
  const flagged = cards.filter(c => c.flagged);
  const flaggedDone = flagged.filter(c => RV.isReviewed(c, notes[c.test.id])).length;   // flagged: tick + note (Stage A #10)
  const ch = RV.lotTargetChanges(R.db, month);
  const c = ov.counts;
  const pm = monthShort(RV.prevMonth(month)).slice(0, 3), cm = monthShort(month).slice(0, 3);
  const sorted = cards.slice().sort((a, b) => (b.flagged - a.flagged) || (b.stops - a.stops));
  const list = ui.filter === 'todo' ? sorted.filter(x => !RV.isReviewed(x, notes[x.test.id])) : ui.filter === 'all' ? cards.slice() : sorted;
  const kpi = (l, v, extra, cls, icon) => `<div class="kpi static ${cls || ''}"><span class="l">${icon ? I(icon, 'sm') : ''}${l}</span><span class="v">${v}${extra || ''}</span></div>`;
  const kpis = `<div class="kpis pg-stats rv-kpis" role="group" aria-label="${esc(monthName(month))} at a glance">
    ${kpi('QC ' + esc(ov.unit), ov.of ? ov.done : '–', ov.of ? ` <small>of ${ov.of}</small><span class="bar" aria-hidden="true"><i style="width:${ov.pct || 0}%"></i></span>` : '')}
    ${kpi('QC results', c.checks)}
    ${kpi('Stops', c.stop, ` <small>· ${ov.openItems.length} open</small>`, c.stop ? 'stop' : '', 'octagon')}
    ${kpi('Warnings', c.warn, '', c.warn ? 'warn' : '', 'triangle')}
    ${kpi('Lot / target changes', ch.length)}</div>`;
  const row = x => {
    const n = notes[x.test.id] || {}, ok = RV.isReviewed(x, n), open = !!ui.open[x.test.id];
    const stopsOpen = ov.openItems.filter(o => o.testId === x.test.id).length;
    return `<tr class="rc ${x.flagged ? 'flagged' : ''} ${ok ? 'ok' : ''}" data-t="${esc(x.test.id)}">
      <td class="rvck">${ro ? (ok ? I('check', 'sm') : '') : `<input type="checkbox" class="rvchk" data-ok="${esc(x.test.id)}" ${ok ? 'checked' : ''} aria-label="Reviewed: ${esc(x.test.name)}">`}</td>
      <td class="tname"><b>${esc(x.test.name)}</b><small>${esc(x.machine)}${x.unit ? ' · ' + esc(x.unit) : ''}</small>${x.flags.map(f => `<span class="rc-flag">${I('triangle', 'xs')}${esc(f.text)}</span>`).join('')}${n.note && !open ? `<span class="rc-note">${I('note', 'xs')}${esc(n.note)}</span>` : ''}</td>
      <td class="n">${x.n}</td>
      <td class="cvc">${x.levels.map(lv => `<span class="cvl"><span class="cvv"><span class="lvn">L${lv.idx + 1}</span><span>${isFinite(lv.cv) ? lv.cv.toFixed(1) + '%' : '–'}</span><span class="muted">(${isFinite(lv.prev.cv) ? lv.prev.cv.toFixed(1) + '%' : '–'})</span>${arrowHtml(RV.cvArrow(lv.cvChange, cfg))}</span>${isFinite(lv.targetCv) ? `<span class="muted tcv" title="CV of the SD your limits are built on">limits ${lv.targetCv.toFixed(1)}%</span>` : ''}</span>`).join('')}</td>
      <td class="rvstops">${x.stops ? `<b>${x.stops}</b> ${stopsOpen ? `<span class="v-s">${stopsOpen} open</span>` : '<span class="muted">resolved</span>'}` : '<span class="muted"><span class="rv-sl">Stops </span>0</span>'}</td>
      <td class="act"><button type="button" class="btn ghost sm" data-expand="${esc(x.test.id)}" aria-expanded="${open}" aria-controls="rx-${esc(x.test.id)}">${open ? 'Hide' : 'Chart'}</button></td></tr>
      ${open ? `<tr class="expand" id="rx-${esc(x.test.id)}"><td colspan="6"><div class="mini2 rc-ch" style="grid-template-columns:repeat(${Math.max(1, x.levels.length)},1fr)">${x.levels.map(lv => `<figure class="mc"><figcaption>${esc(lv.name)} · ${esc(monthName(month).split(' ')[0])}</figcaption>${ljSvg({ W: 300, H: 96, compact: true, zr: 3.7, inset: 4, pts: lv.pts, aria: x.test.name + ' ' + lv.name })}</figure>`).join('')}</div>
        ${ro ? (n.note ? `<p class="rc-note">${esc(n.note)}</p>` : '') : `<div class="note-row rc-edit"><label class="sr" for="nt-${esc(x.test.id)}">Review note for ${esc(x.test.name)}</label><input class="inp" id="nt-${esc(x.test.id)}" maxlength="1000" placeholder="${x.flagged ? 'Note required for a flagged test' : 'Add a review note (optional)'} – e.g. CV up after noisy vials mid-month" value="${esc(n.note || '')}"><button type="button" class="btn sec" data-notesave="${esc(x.test.id)}">Save note</button><button type="button" class="btn pri" data-fine="${esc(x.test.id)}">${I('check-circle', 'sm')}Looks fine</button></div><span class="help" id="nterr-${esc(x.test.id)}" style="color:var(--stop)" hidden></span>`}</td></tr>` : ''}`;
  };
  const testsCard = `<section class="card rv-tests" aria-label="Tests"><div class="card-h rv-tool"><h2>Tests</h2><span class="sub"><b>${prog.done} of ${prog.total} reviewed</b></span>
      <div class="seg r" role="group" aria-label="Show"><button type="button" class="${ui.filter === 'all' ? 'on' : ''}" aria-pressed="${ui.filter === 'all'}" data-filter="all">All</button><button type="button" class="${ui.filter === 'flagged' ? 'on' : ''}" aria-pressed="${ui.filter === 'flagged'}" data-filter="flagged">Flagged first (${flagged.length})</button><button type="button" class="${ui.filter === 'todo' ? 'on' : ''}" aria-pressed="${ui.filter === 'todo'}" data-filter="todo">Not reviewed</button></div></div>
    ${list.length ? `<div class="tscroll"><table class="t rvt"><thead><tr><th class="rvck">Done</th><th>Test</th><th class="n">Results</th><th>CV ${esc(cm)} (${esc(pm)})</th><th>Stops</th><th class="act"><span class="sr">Chart</span></th></tr></thead><tbody>${list.map(row).join('')}</tbody></table></div>` : `<div class="card-b"><div class="note info">${I('check-circle')}<span>Every test is marked as reviewed.</span></div></div>`}
    <p class="help rv-flaghelp">Flagged when CV rises more than ${cfg.cvUpPct}% on last month, the mean moves more than ${cfg.meanShiftSd} SD, or the month's SD is more than ${cfg.sdHigh}× or less than ${cfg.sdLow}× the SD your limits are built on. A flagged test needs a short note before it counts as reviewed. ${R.canManage() ? '<a class="linkbtn" href="#/settings/rules">Change limits</a>' : ''}</p></section>`;
  const lotsCard = `<section class="card rv-lots" aria-label="Lot and target changes"><div class="card-h"><h2>Lot and target changes</h2><span class="sub">${ch.length}</span></div><div class="card-b">${ch.length ? `<ul class="rv-changes">${ch.map(x => `<li><span class="rv-ci ${x.kind}">${I(x.kind === 'targets' ? 'target' : 'vial', 'sm')}</span><div><b>${esc(fmtDate(x.date, fmt))}</b> · ${esc(x.text)}${x.kind !== 'targets' && x.tests && x.tests.length ? `<div class="help">${esc(x.tests.join(', '))}</div>` : ''}
      ${x.kind === 'targets' ? `<ul class="rv-ev">${x.levels.map(l => `<li><b>${esc(l.name)}</b>: ${esc(l.evidence)}</li>`).join('')}</ul>${x.reason ? `<div class="help">Reason: ${esc(x.reason)}${x.by ? ' · by ' + esc(x.by) : ''}</div>` : x.by ? `<div class="help">by ${esc(x.by)}</div>` : ''}` : ''}</div></li>`).join('')}</ul>` : `<p class="muted">The control lots and targets stayed the same in ${esc(monthName(month))}.</p>`}</div></section>`;
  const ovCard = `<section class="card rv-ov" aria-label="Stops and lab days"><div class="card-h"><h2>Stops and lab days</h2></div><div class="card-b">
      ${ov.openItems.length ? `<h3 class="rv-h3">Open Stops</h3>${openList(ov.openItems, fmt, month)}` : `<p class="muted">No open Stops. Every rejected run of ${esc(monthName(month))} has a resolved fix.</p>`}
      ${ov.carriedIn.length ? `<h3 class="rv-h3">Carried in from ${esc(monthName(RV.prevMonth(month)))}</h3><ul class="ckl">${ov.carriedIn.map(o => `<li>${I(o.nowStatus === 'open' ? 'octagon' : 'wrench', 'sm')}<span><b>${esc(o.testName)}</b> – Stop ${esc(fmtDate(o.runDate, fmt))}: ${o.nowStatus === 'resolved' ? 'resolved ' + esc(fmtDate(dayOf(o.closedAt), fmt)) : o.nowStatus === 'cleared' ? 'no longer a Stop' : '<b>still open</b>'}</span></li>`).join('')}</ul>` : ''}
      ${ov.missed.length ? `<h3 class="rv-h3">Lab days without complete QC (${ov.missed.length})</h3><ul class="ckl rv-missed">${ov.missed.slice(0, 8).map(m => `<li>${I('calendar-x', 'sm')}<span><b>${esc(fmtDate(m.date, fmt))}</b> – ${esc(m.tests.slice(0, 4).join(', '))}${m.tests.length > 4 ? ' +' + (m.tests.length - 4) : ''}</span></li>`).join('')}</ul>${ov.missed.length > 8 ? `<p class="help">…and ${ov.missed.length - 8} more (all listed in the assessor pack).</p>` : ''}` : ''}
      <p class="help">Results: ${c.pass} Pass · ${c.warn} Warning · ${c.stop} Stop · ${c.resolved} Resolved${c.learning ? ' · ' + c.learning + ' not evaluated (no QC limits)' : ''}. Only days with scheduled QC count.</p></div></section>`;
  return `${kpis}<div class="rv-grid"><div class="rv-left">${testsCard}${ovCard}${lotsCard}</div><aside class="rv-side">${signPanel(month, rv, fmt, ro, { ov, cards, flagged, flaggedDone, ch })}</aside></div>`;
}

/* ---------------------------------------------------------------- the sticky sign-off panel */
function signerChoices() { return R.db.staff.filter(s => s.active !== false); }
function signPanel(month, rv, fmt, ro, d) {
  const { ov, flagged, flaggedDone, ch } = d;
  const canSign = RV.canSignMonth(month, R.today());
  const cloud = !!R.user;   // signed in: the signer IS the signed-in account (FIX_BATCH #10)
  ui.initials = cloud ? R.defaultOperator() : '';
  if (!ui.signer && !cloud) { const sc = signerChoices(); ui.signer = sc.some(x => x.initials === R.operator()) ? R.operator() : (sc[0] || {}).initials || ''; }
  const initials = cloud ? ui.initials : ui.signer;
  const main = ov.mainOperator;
  const isMain = RV.signerIsMainOperator(R.db, month, initials);
  const flaggedOk = flaggedDone === flagged.length;
  const lots = ch.filter(x => x.kind !== 'targets').length;
  const pre = [
    [ov.of && ov.done === ov.of ? 'ok' : 'wn', ov.of ? `QC done on ${ov.done} of ${ov.of} ${esc(ov.unit)}` : 'QC days', ov.missed.length ? `${plural(ov.missed.length, 'lab day')} without complete QC (listed on the left)` : 'Closed days and the weekly day off are left out'],
    [ov.openItems.length ? 'wn' : 'ok', ov.openItems.length ? `${plural(ov.openItems.length, 'open Stop')} will carry into ${esc(monthName(RV.nextMonth(month)).split(' ')[0])}` : 'No open Stops', ov.openItems.length ? ov.openItems.slice(0, 2).map(o => esc(o.testName) + ' · ' + esc(fmtDateShort(o.runDate, fmt))).join(' · ') : 'Every Stop has a resolved fix'],
    [flaggedOk ? 'ok' : 'todo', flagged.length ? 'Review flagged tests' : 'No flagged tests', flagged.length ? `${flaggedDone} of ${flagged.length} done (note required) – before signing` : 'CV, SD and mean are within your flag limits'],
    ['ok', ch.length ? `${plural(ch.length, 'lot or target change')} documented` : 'No lot or target changes', lots ? 'Listed on the left and in the assessor pack' : 'Every change is also in the audit log'],
  ];
  const icon = k => k === 'ok' ? `<span class="pi ok">${I('check-circle', 'sm')}</span>` : k === 'wn' ? `<span class="pi wn">${I('triangle', 'sm')}</span>` : `<span class="pi todo-ic">${I('clock', 'sm')}</span>`;
  const preList = `<ul class="pre" aria-label="Before you sign">${pre.map(p => `<li class="${p[0]}">${icon(p[0])}<span>${p[1]}<small>${p[2]}</small></span></li>`).join('')}</ul>`;
  if (!R.can('signoff')) return `<section class="card rv-sign sticky" aria-label="Sign-off"><div class="card-h"><h2>Sign-off</h2></div><div class="card-b">${preList}<p class="muted" style="margin-top:12px">On the Free plan the month is signed on paper: print the monthly report – it has sign-off lines – and keep the signed copy with your QC records.</p>
      <div class="row" style="margin:12px 0"><a class="btn pri" href="#/reports">${I('printer', 'sm')}Print the monthly report</a></div>${featureCard('signoff', 'In-app sign-off locks the month and records later changes as amendments.')}</div></section>`;
  const staff = signerChoices();
  const who = cloud ? (R.memberName() || (R.user || {}).email || '') : '';
  const signerBox = cloud
    ? `<div class="signer sigbox" id="sgAcct"><span class="op-av lg" aria-hidden="true">${esc(initials || '?')}</span><div><b>${esc(who)}</b><small>${R.role() && R.cloud && !R.sandbox ? esc(ROLE[R.role()] || '') + ' · ' : ''}signed in as ${esc((R.user || {}).email || '')}</small></div></div>`
    : `<div class="field"><label for="sgWho">Reviewed and signed by</label><select class="inp" id="sgWho">${staff.length ? staff.map(s => `<option value="${esc(s.initials)}" ${s.initials === ui.signer ? 'selected' : ''}>${esc(s.initials)}${s.name ? ' – ' + esc(s.name) : ''}</option>`).join('') : '<option value="">Add staff in Settings → People first</option>'}</select><span class="help">On this computer there is no log-in, so pick the person signing.</span></div>`;
  const ready = ui.agree && canSign && flaggedOk && (initials || cloud);
  return `<section class="card rv-sign sticky" aria-label="Sign-off"><div class="card-h"><h2>Sign-off</h2></div><div class="card-b">${preList}
    ${signerBox}
    ${isMain ? `<div class="info rv-mainop">${I('info', 'sm')}<span>${esc(initials)} entered ${Math.round(main.share * 100)}% of ${esc(monthName(month))}'s ${main.total} QC checks, more than anyone else (main operator). You can still sign; the sign-off records that the reviewer was also the main operator.</span></div>` : ''}
    ${ro ? '' : `<label class="fl" for="sgCom">Comment <span class="muted" style="font-weight:500">(goes on the report)</span></label><textarea class="inp" id="sgCom" rows="3" maxlength="1000" placeholder="e.g. Urea shift after the reagent lot change is being watched">${esc(ui.comment)}</textarea>
    <label class="agree ${ui.agree ? 'on' : ''}" id="rvAgree"><span class="tick">${I('check')}</span><span>I have reviewed all QC results, Stops and their fixes for ${esc(monthName(month))}.</span></label>
    ${!canSign ? `<div class="note grey" style="margin-bottom:12px">${I('calendar')}<span>You can sign ${esc(monthName(month))} from ${esc(fmtDate(RV.monthEnd(month), fmt))}, its last day. Your review notes are saved until then.</span></div>` : ''}
    ${!flaggedOk ? `<p class="help rv-need" style="margin-bottom:8px">${I('clock', 'xs')} Review the ${plural(flagged.length - flaggedDone, 'flagged test')} first: open it, write a short note and press "Looks fine".</p>` : ''}
    <button class="btn pri lg block" id="rvSign" ${ready ? '' : 'disabled'}>${I('lock')}Sign and lock ${esc(monthName(month).split(' ')[0])}</button>
    <p class="help" style="margin-top:8px;text-align:center">${cloud ? `You will confirm your ${R.user && R.user.providers.includes('password') ? 'password' : 'Google account'}. ` : ''}Nothing is deleted; later edits become amendments.</p>`}</div></section>`;
}

/* ---------------------------------------------------------------- signed month */
/** Who brought an imported review in (Stage A #16): the login's name or e-mail. */
function importer(rv) { const m = (R.members() || {})[rv.importedByUid]; return m ? (m.name || m.email || '') : ''; }
function signedView(month, rv, fmt) {
  const s = rv.signedBy || {};
  const amends = RV.amendmentsFor(R.db, month, fmt);
  const late = amends.filter(a => a.late && a.action === 'add').length, odd = amends.filter(a => a.unexplained).length;
  const cards = testCards(month);
  const notes = rv.tests || {};
  const sum = rv.summary || {};
  const at = rv.signedAt || '';
  return `<div class="card locked"><div class="ic">${I('lock', 'xl')}</div><h2>${esc(monthName(month))} is signed and locked</h2>
      <p class="muted lk-p">Signed by <b>${esc(s.name || s.initials || '–')}</b>${s.role ? ' (' + esc(s.role) + ')' : ''}${s.email ? ' · account ' + esc(s.email) : ''} on ${esc(fmtDate(dayOf(at), fmt))} at ${esc(timeOf(at))}${rv.signedServerAt || s.uid ? ' · password confirmed' : ''}. Any change from now on is recorded as an amendment.${rv.imported ? ' Signed in previous lab (imported) – not signed in this account, signature not verified' + (rv.importedAt ? ': brought in on ' + esc(fmtDate(dayOf(rv.importedAt), fmt)) + ' ' + esc(timeOf(rv.importedAt)) + (importer(rv) ? ' by ' + esc(importer(rv)) : '') : '') + '.' : ''}</p>
      ${rv.comment ? `<p class="lk-c">“${esc(rv.comment)}”</p>` : ''}
      <div class="lk-acts"><button class="btn pri" data-assessor>${I('download')}Download assessor pack (PDF)</button><a class="btn sec" href="#/today">Back to Today</a></div></div>
    <div class="sign-grid" style="margin-top:20px"><div class="card rcard rv-card"><h2 class="rv-h">Sign-off</h2>
      <dl class="sumlist"><dt>QC done</dt><dd>${sum.of ? `${sum.done} of ${sum.of} ${esc(sum.unit || 'lab days')} (${sum.pct}%)` : '–'}</dd><dt>Results</dt><dd>${sum.pass || 0} Pass · ${sum.warn || 0} Warning · ${sum.stop || 0} Stop · ${sum.resolved || 0} Resolved</dd>
        <dt>Open items</dt><dd>${(rv.openItems || []).length ? (rv.openItems || []).map(o => `${esc(o.testName)} (Stop ${esc(fmtDate(o.runDate, fmt))})`).join(', ') + ' – carried into ' + esc(monthName(RV.nextMonth(month))) : 'None'}</dd>
        ${rv.signerIsMainOperator ? `<dt>Note</dt><dd>The signer is also the main operator${rv.mainOperator ? ' (' + rv.mainOperator.share + '% of the QC)' : ''}</dd>` : ''}</dl>
      ${cards.filter(c => (notes[c.test.id] || {}).note).length ? `<h3 class="rv-h3">Notes from the test review</h3><ul class="ckl">${cards.filter(c => (notes[c.test.id] || {}).note).map(c => `<li>${I('note', 'sm')}<span><b>${esc(c.test.name)}</b> – ${esc(notes[c.test.id].note)}</span></li>`).join('')}</ul>` : ''}
      ${(rv.periods || []).length ? `<h3 class="rv-h3">Earlier sign-offs</h3><ul class="ckl">${rv.periods.map(p => `<li>${I('unlock', 'sm')}<span>${esc(p.signedBy ? p.signedBy.name || p.signedBy.initials : '–')} ${esc(fmtDate(dayOf(p.signedAt), fmt))} – unlocked ${esc(fmtDate(dayOf(p.unlockedAt), fmt))} by ${esc(p.unlockedBy || '–')}: ${esc(p.unlockReason || '')}</span></li>`).join('')}</ul>` : ''}</div>
    <div class="card rcard rv-card"><h2 class="rv-h">Amended after sign-off <span class="cnt-pill">${amends.length}</span></h2>
      ${late ? `<div class="note warn" style="margin-bottom:10px" data-late>${I('clock')}<span><b>${late} result${late === 1 ? '' : 's'} reached the server after ${esc(monthName(month))} was signed</b> (typed on a device that was offline). ${late === 1 ? 'It was' : 'They were'} not part of what was signed – check ${late === 1 ? 'it' : 'them'} below.</span></div>` : ''}
      ${odd ? `<div class="note stop" style="margin-bottom:10px" data-unexplained>${I('triangle')}<span><b>Records changed without an amendment</b>: ${odd} change${odd === 1 ? '' : 's'} to this month's QC records reached the server after the sign-off with no amendment explaining ${odd === 1 ? 'it' : 'them'}. Check the audit log.</span></div>` : ''}
      ${amends.length ? `<ul class="rv-amend">${amends.map(a => `<li class="${a.recorded ? '' : 'unrec'}"><span class="am-ic">${I('pen', 'sm')}</span><div><b>${esc(a.summary)}</b><div class="help">${esc(fmtDate(dayOf(a.at), fmt))} ${esc(timeOf(a.at))} · ${esc(a.by || '–')}</div><div class="am-r">${esc(RV.amendNote(a, fmt))}</div></div></li>`).join('')}</ul>` : `<p class="muted">No changes since ${esc(monthName(month))} was signed.</p>`}
      ${R.isAdmin() ? `<div class="rv-unlock"><h3 class="rv-h3">Unlock this month</h3><p class="help">Only when the review itself must be redone (for example a wrong month was signed). Corrections do not need an unlock: they are saved as amendments. The unlock and its reason are kept in the audit log and on the assessor pack.</p><button class="btn dangerl sm" id="rvUnlock">${I('unlock', 'sm')}Unlock month…</button></div>` : ''}</div></div>`;
}

/* ---------------------------------------------------------------- saving + events */
function draftOf(month) {
  const rv = R.review(month);
  return rv ? JSON.parse(JSON.stringify(rv)) : { id: month, month, status: 'draft', step: 0, tests: {}, periods: [] };
}
async function saveDraft(month, change) {
  if (!R.canManage()) return;
  const d = draftOf(month);
  if (RV.isSigned(d)) return;
  change(d);
  try { await R.saveReviewDraft(d); } catch (e) { toast(e.message, 'err', 5000); }
}

/** Re-login before signing or unlocking in the cloud (password or Google). Resolves true when confirmed. */
export async function reauthenticate(title) {
  // anyone signed in confirms their password (or Google account) again – also in the sample lab (FIX_BATCH #10)
  if (!R.user || !R.fb || !R.fb.auth || !R.fb.auth.currentUser) return true;
  if (!navigator.onLine) { toast('Signing needs an internet connection. Connect and try again.', 'err', 6000); return false; }
  const { A } = R.fb, user = R.fb.auth.currentUser;
  const pw = R.user && R.user.providers.includes('password');
  const v = await openModal({
    title: title || 'Confirm it is you',
    body: `<p class="muted" style="margin-bottom:12px">For your safety, confirm ${pw ? 'your password' : 'your Google account'} once more. Signed in as <b>${esc(R.user.email)}</b>.</p>${pw ? `<div class="field"><label for="raPw">Password</label><input class="inp" id="raPw" type="password" autocomplete="current-password"></div><p class="help" id="raErr" style="color:var(--stop);margin-top:6px" hidden>Enter your password.</p>` : ''}`,
    actions: [{ label: 'Cancel', cls: 'sec', value: 'cancel' }, { label: pw ? 'Confirm' : 'Confirm with Google', cls: 'pri', value: 'ok', id: 'raGo' }],
    validate: el => { if (!pw) return true; const ok = !!el.querySelector('#raPw').value; el.querySelector('#raErr').hidden = ok; return ok; },
    collect: el => ({ pw: pw ? el.querySelector('#raPw').value : '' }),
  });
  if (!v || v === 'cancel') return false;
  try {
    if (pw) await A.reauthenticateWithCredential(user, A.EmailAuthProvider.credential(user.email, v.pw));
    else await A.reauthenticateWithPopup(user, new A.GoogleAuthProvider());
    await user.getIdToken(true);
    return true;
  } catch (e) {
    if (!quietAuthError(e)) toast(['auth/invalid-credential', 'auth/wrong-password', 'auth/invalid-login-credentials'].includes(e.code) ? 'That password is not right. Nothing was signed.' : authMessage(e), 'err', 7000);
    return false;
  }
}

function bind(main, ctx, month, rv) {
  const rerender = () => ctx.render();
  const ms = $('#rvMonth', main); if (ms) ms.onchange = () => ctx.go('review/' + ms.value);
  $$('[data-filter]', main).forEach(b => b.onclick = () => { ui.filter = b.dataset.filter; rerender(); const f = $(`[data-filter="${ui.filter}"]`, $('#main')); if (f) f.focus(); });
  const keepFocus = sel => { const f = $(sel, $('#main')); if (f) f.focus(); };
  $$('[data-ok]', main).forEach(b => b.onchange = async () => {
    const id = b.dataset.ok, on = b.checked;
    const card = testCards(month).find(c => c.test.id === id);
    const n0 = (draftOf(month).tests || {})[id] || {};
    if (on && card && card.flagged && !String(n0.note || '').trim()) {
      // a flagged test is marked reviewed only with a note (Stage A #10)
      b.checked = false; ui.open[id] = true; rerender(); fieldError($('#nt-' + CSS.escape(id), $('#main')), 'Write a short note for this flagged test first, then press "Looks fine".'); return;
    }
    await saveDraft(month, d => { const n = d.tests[id] || {}; n.ok = on; n.at = new Date().toISOString(); n.by = R.signerName(); d.tests[id] = n; });
    rerender(); keepFocus(`[data-ok="${CSS.escape(id)}"]`);
  });
  $$('[data-expand]', main).forEach(b => b.onclick = () => { const id = b.dataset.expand; ui.open[id] = !ui.open[id]; rerender(); keepFocus(ui.open[id] ? '#nt-' + CSS.escape(id) : `[data-expand="${CSS.escape(id)}"]`); });
  const saveNote = async (id, alsoOk) => {
    const ta = $('#nt-' + CSS.escape(id), main);
    const txt = ta ? ta.value.trim().slice(0, 1000) : '';
    const card = testCards(month).find(c => c.test.id === id);
    if (alsoOk && card && card.flagged && !txt) { const e = $('#nterr-' + CSS.escape(id), main); if (e) { e.hidden = false; e.textContent = 'A note is required for a flagged test: say why it is fine or what you did.'; } if (ta) { ta.classList.add('bad'); ta.focus(); } return; }
    await saveDraft(month, d => { const n = d.tests[id] || {}; n.note = txt; if (alsoOk) n.ok = true; n.at = new Date().toISOString(); n.by = R.signerName(); d.tests[id] = n; });
    if (alsoOk) ui.open[id] = false;
    toast(alsoOk ? 'Marked as reviewed' : txt ? 'Note saved' : 'Note removed'); rerender(); keepFocus(`[data-ok="${CSS.escape(id)}"]`);
  };
  $$('[data-notesave]', main).forEach(b => b.onclick = () => saveNote(b.dataset.notesave, false));
  $$('[data-fine]', main).forEach(b => b.onclick = () => saveNote(b.dataset.fine, true));
  $$('.rc-edit input', main).forEach(inp => inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); saveNote(inp.id.slice(3), false); } });
  const ag = $('#rvAgree', main);
  if (ag) { ag.tabIndex = 0; ag.setAttribute('role', 'checkbox'); ag.setAttribute('aria-checked', String(ui.agree)); const t = e => { e.preventDefault(); ui.agree = !ui.agree; rerender(); keepFocus('#rvAgree'); }; ag.onclick = t; ag.onkeydown = e => { if (e.key === ' ' || e.key === 'Enter') t(e); }; }
  const com = $('#sgCom', main);
  if (com) com.oninput = () => { ui.comment = com.value; };
  const who = $('#sgWho', main);
  if (who) who.onchange = () => { ui.signer = who.value; rerender(); };
  const sb = $('#rvSign', main);
  if (sb) sb.onclick = async () => {
    if (sb.disabled) return;
    const cloud = !!R.user;
    const initials = (cloud ? ui.initials : ui.signer).trim().toUpperCase();
    if (!initials && !cloud) { const w = who; if (w) fieldError(w, 'Pick the person signing first'); else toast('Pick the person signing first', 'err'); return; }
    if (!(await reauthenticate('Confirm it is you to sign ' + monthName(month)))) return;
    const st = R.db.staff.find(s => s.initials === initials);
    // repo.signReview replaces name, role and uid with the signed-in account's own
    const by = cloud ? { name: R.memberName() || R.user.email, initials, role: R.cloud && !R.sandbox ? ROLE[R.role()] || '' : '', uid: R.cloud && !R.sandbox ? R.user.uid : '' } : { name: (st && st.name) || initials, initials, role: '', uid: '' };
    sb.disabled = true;
    try {
      // the draft notes go into the signed record
      const rvNow = await R.signReview(month, by, ui.comment, ctx);
      ui.agree = false; ui.comment = '';
      announce(monthName(month) + ' signed and locked.');
      toast(monthName(month) + ' is signed and locked');
      if (rvNow.signerIsMainOperator) setTimeout(() => toast('Recorded: the signer is also the main operator of the month'), 600);
      rerender(); window.scrollTo(0, 0);
    } catch (e) { sb.disabled = false; toast('Could not sign: ' + friendlyError(e), 'err', 7000); }
  };
  const ap = $('[data-assessor]', main); if (ap) ap.onclick = () => printAssessor(month);
  const ul = $('#rvUnlock', main);
  if (ul) ul.onclick = async () => {
    const reason = await askReason({ title: 'Unlock ' + monthName(month) + '?', text: 'The signature is kept in the review history and the audit log. The month can then be reviewed and signed again.', label: 'Reason for unlocking', reasons: ['Wrong month was signed', 'Review must be redone', 'Signed by the wrong person'], okLabel: 'Unlock month', danger: true });
    if (!reason) return;
    if (!(await reauthenticate('Confirm it is you to unlock ' + monthName(month)))) return;
    try { await R.unlockReview(month, reason); toast(monthName(month) + ' is unlocked'); rerender(); }
    catch (e) { toast('Could not unlock: ' + friendlyError(e), 'err', 7000); }
  };
}
