/* Lab QC – Review: the monthly review wizard (Overview → Tests → Lot changes → Sign), sign and lock,
   the signed month (amendments, assessor pack) and unlock by an admin. The review in progress is saved as it goes
   (labs/{lab}/reviews/{YYYY-MM}, status "draft"), so it can be left and resumed on any device. */
import { R } from '../repo.js';
import * as D from '../domain.js';
import * as RV from '../review.js';
import { esc, $, $$, fmtDate, monthName, monthShort, plural } from '../util.js';
import { I, chip, toast, openModal, askReason, emptyState, whyLink, announce } from '../ui.js';
import { ljSvg } from '../chart.js';
import { printAssessor } from '../assessor.js';
import { authMessage, quietAuthError } from '../fb.js';
import { featureCard } from './plan.js';

const STEPS = ['Overview', 'Tests', 'Lot changes', 'Sign'];
const ui = { month: null, step: null, filter: 'all', agree: false, comment: '', signer: '', initials: '', editing: null };
const ROLE = { admin: 'Admin', supervisor: 'Supervisor', technician: 'Technician' };

export function render(main, params, ctx) {
  const db = R.db, today = R.today();
  let month = params.id && /^\d{4}-\d{2}$/.test(params.id) ? params.id : RV.defaultReviewMonth(db, today);
  if (month > today.slice(0, 7)) month = today.slice(0, 7);
  if (ui.month !== month) Object.assign(ui, { month, step: null, filter: 'all', agree: false, comment: '', signer: '', initials: '', editing: null });
  const rv = R.review(month);
  const months = RV.reviewMonths(db, today);
  if (!months.includes(month)) months.push(month);
  const fmt = R.fmt();
  const status = rv ? rv.status : 'none';
  const chipH = status === 'signed' ? `<span class="chip res">${I('lock')}Signed · locked</span>` : status === 'unlocked' ? chip('warn', 'Unlocked – not signed') : chip('warn', 'Not signed');
  const head = `<div class="crumb"><a href="#/today">Today</a>${I('chev-r', 'xs')}Review</div>
    <div class="pg-head rv-head"><div><h1 class="pg-t">${esc(monthName(month))} review</h1><div class="pg-sub">${I('calendar', 'sm')} ${esc(fmtDate(month + '-01', fmt))} → ${esc(fmtDate(RV.monthEnd(month), fmt))} · ${esc(R.lab ? R.lab.name : '')} ${whyLink('review')}</div></div>
      <div class="rv-hr">${chipH}<label class="sr" for="rvMonth">Month</label><select class="inp" id="rvMonth">${months.sort().reverse().map(m => { const r = R.review(m); return `<option value="${esc(m)}" ${m === month ? 'selected' : ''}>${esc(monthShort(m))}${RV.isSigned(r) ? ' · signed' : r ? ' · in progress' : ''}</option>`; }).join('')}</select></div></div>`;
  let body;
  const hasData = RV.testsInMonth(db, month).length > 0;
  if (RV.isSigned(rv)) body = signedView(month, rv, fmt);
  else if (!hasData) body = emptyState('clip', 'No QC results in ' + monthName(month), 'There is nothing to review for this month. Pick another month above.', '<a class="btn sec" href="#/today">Back to Today</a>');
  else {
    const step = ui.step != null ? ui.step : rv && rv.step != null ? Math.min(3, rv.step) : 0;
    ui.step = step;
    const ro = !R.canManage();
    body = (status === 'unlocked' ? `<div class="note warn" style="margin-bottom:14px">${I('unlock')}<span><b>Unlocked ${esc(fmtDate(rv.lastUnlock.at.slice(0, 10), fmt))} by ${esc(rv.lastUnlock.by || '–')}:</b> ${esc(rv.lastUnlock.reason)}. Changes are normal edits again. Review and sign again to lock the month.</span></div>` : '')
      + (ro ? `<div class="note grey" style="margin-bottom:14px">${I('info')}<span>You can look at this review. Only an admin or a supervisor of the lab can review and sign the month.</span></div>` : '')
      + stepper(step) + [overview, tests, lots, sign][step](month, rv, fmt, ro);
  }
  main.innerHTML = `<div class="pg rv-pg">${head}${body}</div>`;
  bind(main, ctx, month, rv);
}

function stepper(cur) {
  return `<nav class="hstep rv-steps" aria-label="Review steps">${STEPS.map((t, i) => `<button type="button" class="hs ${i < cur ? 'done' : i === cur ? 'cur' : ''}" data-step="${i}" ${i === cur ? 'aria-current="step"' : ''}><span class="n">${i < cur ? I('check', 'xs') : i + 1}</span>${t}</button>`).join('')}</nav>`;
}
const navRow = (back, next) => `<div class="fx-nav rv-nav">${back != null ? `<button class="btn sec" data-step="${back}">${I('chev-l')}${STEPS[back]}</button>` : '<span></span>'}${next != null ? `<button class="btn pri" data-step="${next}">Continue to ${STEPS[next]} ${I('chev-r')}</button>` : '<span></span>'}</div>`;

/* ---------------------------------------------------------------- step 1 */
function overviewData(month) { return RV.monthOverview(R.db, month, R.today(), R.evs()); }
function counts(c) {
  return `<div class="counts"><span class="chip pass">${I('check-circle')}Pass ${c.pass}</span><span class="chip warn">${I('triangle')}Warning ${c.warn}</span><span class="chip stop">${I('octagon')}Stop ${c.stop}</span><span class="chip res">${I('wrench')}Resolved ${c.resolved}</span>${c.learning ? `<span class="chip learning">${I('trend')}Not checked ${c.learning}</span>` : ''}</div>`;
}
function openList(items, fmt, carry) {
  if (!items.length) return '';
  return `<ul class="rv-open">${items.map(o => `<li><span class="tc-ic">${I('octagon', 'sm')}</span><span><b>${esc(o.testName)}</b> <span class="muted">· ${esc(o.machine)}</span><br><small>Stop ${esc(fmtDate(o.runDate, fmt))} ${esc(o.runTime || '')} · ${esc(o.rules.map(D.ruleLabel).join(', '))} · ${o.fixStatus === 'none' ? 'no fix started' : 'fix in progress'}</small></span><a class="btn sec xs" href="#/fix/${esc(o.checkId)}">${o.fixStatus === 'none' ? 'Start fix' : 'Continue fix'}</a></li>`).join('')}</ul>${carry ? `<p class="help">You can sign with open items: they are listed on the sign-off and carried into ${esc(monthName(RV.nextMonth(carry)))}'s review.</p>` : ''}`;
}
function overview(month, rv, fmt) {
  const ov = overviewData(month);
  const pct = ov.pct != null ? ` <small>of ${ov.of} (${ov.pct}%)</small>` : '';
  let h = `<div class="rv-ov"><div class="card rcard rv-card"><h2 class="rv-h">Month at a glance</h2>
    <div class="kpis"><div class="kpi"><span>QC done</span><b>${ov.of ? ov.done : '–'}${pct}</b><small class="kpi-u">${esc(ov.unit)} with all scheduled QC done</small></div><div class="kpi"><span>QC checks</span><b>${ov.counts.checks}</b><small class="kpi-u">${plural(ov.tests, 'test')}</small></div>
      <div class="kpi"><span>Open Stops</span><b style="color:${ov.openItems.length ? 'var(--stop)' : 'var(--pass)'}">${ov.openItems.length}</b><small class="kpi-u">${ov.openItems.length ? 'carried forward if you sign' : 'ready to sign'}</small></div></div>
    ${counts(ov.counts)}
    ${ov.days.hasWeekly && ov.days.hasDaily ? `<p class="help" style="margin-top:10px">Weekly tests: ${ov.days.doneWeeks} of ${ov.days.weeks} weeks done.</p>` : ''}
    <p class="help" style="margin-top:10px">Only days with scheduled QC count: closed days, the weekly day off and days before a test was set up are left out.</p></div>
    <div class="card rcard rv-card"><h2 class="rv-h">${ov.openItems.length ? 'Open Stops' : 'Stops'}</h2>${ov.openItems.length ? openList(ov.openItems, fmt, month) : `<div class="note info">${I('check-circle')}<span>No open Stops. Every rejected run of ${esc(monthName(month))} has a resolved fix.</span></div>`}
    ${ov.carriedIn.length ? `<h3 class="rv-h3">Carried in from ${esc(monthName(RV.prevMonth(month)))}</h3><ul class="ckl">${ov.carriedIn.map(o => `<li>${I(o.nowStatus === 'open' ? 'octagon' : 'wrench', 'sm')}<span><b>${esc(o.testName)}</b> – Stop ${esc(fmtDate(o.runDate, fmt))}: ${o.nowStatus === 'resolved' ? 'resolved ' + esc(fmtDate((o.closedAt || '').slice(0, 10), fmt)) : o.nowStatus === 'cleared' ? 'no longer a Stop' : '<b>still open</b>'}</span></li>`).join('')}</ul>` : ''}
    ${ov.missed.length ? `<h3 class="rv-h3">Lab days without complete QC (${ov.missed.length})</h3><ul class="ckl rv-missed">${ov.missed.slice(0, 8).map(m => `<li>${I('calendar-x', 'sm')}<span><b>${esc(fmtDate(m.date, fmt))}</b> – ${esc(m.tests.slice(0, 4).join(', '))}${m.tests.length > 4 ? ' +' + (m.tests.length - 4) : ''}</span></li>`).join('')}</ul>${ov.missed.length > 8 ? `<p class="help">…and ${ov.missed.length - 8} more (all listed in the assessor pack).</p>` : ''}` : ''}</div></div>`;
  return h + navRow(null, 1);
}

/* ---------------------------------------------------------------- step 2 */
function arrowHtml(a) {
  if (a === 'up') return `<span class="ar up" title="Up more than the flag limit">${I('arrow-up', 'xs')}</span>`;
  if (a === 'upf') return `<span class="ar fl" title="Up a little">${I('arrow-up', 'xs')}</span>`;
  if (a === 'dn') return `<span class="ar dn" title="Down">${I('arrow-dn', 'xs')}</span>`;
  if (a === 'fl') return '<span class="ar fl" title="About the same">–</span>';
  return '';
}
function testCards(month) { return RV.testReviews(R.db, month, R.evs(), RV.reviewFlags(R.lab)); }
function tests(month, rv, fmt, ro) {
  const cards = testCards(month);
  const notes = (rv && rv.tests) || {};
  const cfg = RV.reviewFlags(R.lab);
  const prog = RV.reviewProgress(rv, cards);
  const flagged = cards.filter(c => c.flagged);
  const list = (ui.filter === 'flagged' ? flagged : cards).slice().sort((a, b) => (b.flagged - a.flagged) || (b.stops - a.stops));
  const pm = monthShort(RV.prevMonth(month)).slice(0, 3), cm = monthShort(month).slice(0, 3);
  const card = c => {
    const n = notes[c.test.id] || {}, ok = !!n.ok;
    const st = ok ? chip('pass', 'Looks fine') : c.flagged ? chip('warn', 'Check') : n.note ? chip('res', 'Note added') : chip('due', 'To review');
    return `<article class="card rc ${c.flagged && !ok ? 'flag' : ok ? 'ok' : ''}" data-t="${esc(c.test.id)}" aria-label="${esc(c.test.name)}"><div class="rc-h"><div><b>${esc(c.test.name)}</b><span>${esc(c.machine)}${c.unit ? ' · ' + esc(c.unit) : ''}</span></div>${st}</div>
      <div class="rc-ch" style="grid-template-columns:repeat(${Math.max(1, c.levels.length)},1fr)">${c.levels.map(lv => `<figure>${ljSvg({ W: 150, H: 84, compact: true, zr: 3.7, inset: 4, pts: lv.pts, aria: c.test.name + ' ' + lv.name })}<figcaption>${esc(lv.name.replace(/^Level \d+ \((.*)\)$/, '$1'))}</figcaption></figure>`).join('')}</div>
      <table class="cvt"><tr><th>CV</th><th>${esc(cm)}</th><th>${esc(pm)}</th><th><span class="sr">Change</span></th></tr>${c.levels.map(lv => `<tr><td>${esc(lv.name.replace(/^Level \d+ \((.*)\)$/, '$1'))}</td><td>${isFinite(lv.cv) ? lv.cv.toFixed(1) + '%' : '–'}</td><td class="muted">${isFinite(lv.prev.cv) ? lv.prev.cv.toFixed(1) + '%' : '–'}</td><td>${arrowHtml(RV.cvArrow(lv.cvChange, cfg))}</td></tr>`).join('')}</table>
      <div class="rc-meta">${plural(c.n, 'QC check')}${c.warns ? ' · ' + plural(c.warns, 'warning') : ''}${c.stops ? ' · <b class="st">' + plural(c.stops, 'Stop') + '</b>' : ''}</div>
      ${c.flags.map(f => `<div class="rc-flag">${I('triangle', 'sm')}<span>${esc(f.text)}</span></div>`).join('')}
      ${n.note && ui.editing !== c.test.id ? `<div class="note grey rc-note">${I('note', 'sm')}<span>${esc(n.note)}</span></div>` : ''}
      ${ui.editing === c.test.id ? `<div class="rc-edit"><label class="sr" for="nt-${esc(c.test.id)}">Note for ${esc(c.test.name)}</label><textarea class="inp" id="nt-${esc(c.test.id)}" rows="3" maxlength="1000" placeholder="What did you notice? e.g. reagent lot change on 18-11">${esc(n.note || '')}</textarea><div class="row"><button class="btn pri sm" data-notesave="${esc(c.test.id)}">Save note</button><button class="btn ghost sm" data-notecancel>Cancel</button></div></div>` : ''}
      ${ro ? '' : `<div class="rc-act"><button class="btn ${ok ? 'okd' : 'sec'}" data-ok="${esc(c.test.id)}" aria-pressed="${ok}">${I('check', 'sm')}Looks fine</button><button class="btn ghost" data-note="${esc(c.test.id)}">${I('note', 'sm')}${n.note ? 'Edit note' : 'Add note'}</button></div>`}</article>`;
  };
  return `<div class="rv-tool"><b>${prog.done} of ${prog.total} reviewed</b><div class="pbar" role="progressbar" aria-valuemin="0" aria-valuemax="${prog.total}" aria-valuenow="${prog.done}"><i style="width:${prog.total ? prog.done / prog.total * 100 : 0}%"></i></div><span class="muted rv-left">${prog.left.length ? `${prog.left.length} left${flagged.length ? ' – flagged tests first' : ''}` : 'All reviewed'}</span>
      <div class="seg" role="group" aria-label="Show"><button class="${ui.filter === 'all' ? 'on' : ''}" data-filter="all">All</button><button class="${ui.filter === 'flagged' ? 'on' : ''}" data-filter="flagged">Flagged (${flagged.length})</button></div></div>
    <p class="help rv-flaghelp">Flags: CV up more than ${cfg.cvUpPct}% on last month, or the mean moved more than ${cfg.meanShiftSd} SD. <a class="linkbtn" href="#/settings/rules">Change the limits</a></p>
    ${list.length ? `<div class="rv-grid">${list.map(card).join('')}</div>` : `<div class="note info">${I('check-circle')}<span>No flagged tests this month.</span></div>`}${navRow(0, 2)}`;
}

/* ---------------------------------------------------------------- step 3 */
function lots(month, rv, fmt) {
  const ch = RV.lotTargetChanges(R.db, month);
  const icon = k => (k === 'targets' ? 'target' : 'vial');
  const h = ch.length ? `<div class="card rcard rv-card"><h2 class="rv-h">Lot and target changes in ${esc(monthName(month))}</h2><ul class="rv-changes">${ch.map(c => `<li><span class="rv-ci ${c.kind}">${I(icon(c.kind), 'sm')}</span><div><b>${esc(fmtDate(c.date, fmt))}</b> · ${esc(c.text)}${c.kind !== 'targets' && c.tests && c.tests.length ? `<div class="help">${esc(c.tests.join(', '))}</div>` : ''}
      ${c.kind === 'targets' ? `<ul class="rv-ev">${c.levels.map(l => `<li><b>${esc(l.name)}</b>: ${esc(l.evidence)}</li>`).join('')}</ul>${c.reason ? `<div class="help">Reason: ${esc(c.reason)}${c.by ? ' · by ' + esc(c.by) : ''}</div>` : c.by ? `<div class="help">by ${esc(c.by)}</div>` : ''}` : ''}</div></li>`).join('')}</ul>
      <p class="help" style="margin-top:12px">Every change is also in the audit log. The assessor pack shows, for each test, how the targets used this month were set.</p></div>`
    : `<div class="card rcard rv-card">${emptyState('history', 'No lot or target changes', `The control lots and targets stayed the same in ${esc(monthName(month))}.`, '')}</div>`;
  return h + navRow(1, 3);
}

/* ---------------------------------------------------------------- step 4 */
function signerChoices() { return R.db.staff.filter(s => s.active !== false); }
function sign(month, rv, fmt, ro) {
  const ov = overviewData(month);
  const cards = testCards(month);
  const prog = RV.reviewProgress(rv, cards);
  const notes = (rv && rv.tests) || {};
  const ch = RV.lotTargetChanges(R.db, month);
  const canSign = RV.canSignMonth(month, R.today());
  const cloud = R.cloud && !R.sandbox;
  if (!ui.initials) ui.initials = cloud ? (R.memberInitials() || R.operator() || '') : '';
  if (!ui.signer && !cloud) { const ch = signerChoices(); ui.signer = ch.some(x => x.initials === R.operator()) ? R.operator() : (ch[0] || {}).initials || ''; }
  const initials = cloud ? ui.initials : ui.signer;
  const main = ov.mainOperator;
  const isMain = RV.signerIsMainOperator(R.db, month, initials);
  const staff = signerChoices();
  const signerBox = cloud
    ? `<div class="sigbox"><span class="sg">${esc(initials || '?')}</span><div><b style="font-size:14px">Reviewed by ${esc(R.memberName() || (R.user || {}).email || '')}${R.role() ? ' · ' + esc(ROLE[R.role()] || '') : ''}</b><div class="help">Signed in as ${esc((R.user || {}).email || '')} · ${esc(fmtDate(R.today(), fmt))}</div></div></div>
       <div class="field"><label for="sgIni">Your initials <span class="muted" style="font-weight:500">(as used in “Entered by”)</span></label><input class="inp" id="sgIni" maxlength="4" style="max-width:140px;text-transform:uppercase" value="${esc(ui.initials)}"></div>`
    : `<div class="field"><label for="sgWho">Reviewed and signed by</label><select class="inp" id="sgWho">${staff.length ? staff.map(s => `<option value="${esc(s.initials)}" ${s.initials === ui.signer ? 'selected' : ''}>${esc(s.initials)}${s.name ? ' – ' + esc(s.name) : ''}</option>`).join('') : '<option value="">Add staff in Settings → Staff first</option>'}</select><span class="help">On this computer there is no log-in, so pick the person signing.</span></div>
       <div class="sigbox"><span class="sg">${esc(initials || '?')}</span><div><b style="font-size:14px">Reviewed by ${esc(initials || '–')}</b><div class="help">${esc(fmtDate(R.today(), fmt))}</div></div></div>`;
  const notesList = cards.filter(c => (notes[c.test.id] || {}).note);
  const left = `<div class="card rcard rv-card"><h2 class="rv-h">Month at a glance</h2>
      <div class="kpis"><div class="kpi"><span>QC done</span><b>${ov.of ? ov.done : '–'}${ov.pct != null ? ` <small>of ${ov.of} (${ov.pct}%)</small>` : ''}</b></div><div class="kpi"><span>Open Stops</span><b style="color:${ov.openItems.length ? 'var(--stop)' : 'var(--pass)'}">${ov.openItems.length} <small>${ov.openItems.length ? 'carried forward' : 'ready to sign'}</small></b></div></div>
      ${counts(ov.counts)}
      ${notesList.length ? `<h3 class="rv-h3">Notes from the test review</h3><ul class="ckl">${notesList.map(c => `<li>${I('note', 'sm')}<span><b>${esc(c.test.name)}</b> – ${esc(notes[c.test.id].note)}</span></li>`).join('')}</ul>` : ''}
      ${ch.length ? `<h3 class="rv-h3">Lot and target changes</h3><ul class="ckl">${ch.slice(0, 6).map(c => `<li>${I(c.kind === 'targets' ? 'target' : 'vial', 'sm')}<span>${esc(c.text)} on ${esc(fmtDate(c.date, fmt))}</span></li>`).join('')}${ch.length > 6 ? `<li><span class="muted">…and ${ch.length - 6} more</span></li>` : ''}</ul>` : ''}
      ${ov.openItems.length ? `<h3 class="rv-h3">Open items carried forward</h3>${openList(ov.openItems, fmt, month)}` : ''}</div>`;
  const right = `<div class="card rcard rv-card"><h2 class="rv-h">Sign the month</h2><p class="muted">Once signed, ${esc(monthName(month))} is locked. Later entries and edits are still saved, and kept as amendments.</p>
      ${signerBox}
      ${prog.left.length ? `<div class="note warn" style="margin-top:12px">${I('triangle')}<span>${plural(prog.left.length, 'test is', 'tests are')} not marked as reviewed: ${esc(prog.left.map(c => c.test.name).join(', '))}. <button class="linkbtn" data-step="1">Review them</button></span></div>` : ''}
      ${isMain ? `<div class="note vio rv-mainop" style="margin-top:12px">${I('info')}<span>${esc(initials)} is the main operator of ${esc(monthName(month))}: ${Math.round(main.share * 100)}% of its ${main.total} QC checks, more than anyone else. You can still sign; the sign-off records that the reviewer is also the main operator.</span></div>` : ''}
      <div class="field" style="margin-top:14px"><label for="sgCom">Comment <span class="muted" style="font-weight:500">(optional)</span></label><textarea class="inp" id="sgCom" rows="2" maxlength="1000" placeholder="e.g. Urea shift after the reagent lot change is being watched">${esc(ui.comment)}</textarea></div>
      <label class="agree ${ui.agree ? 'on' : ''}" id="rvAgree"><span class="tick">${I('check')}</span><span>I have reviewed all QC results, Stops and their fixes for ${esc(monthName(month))}.</span></label>
      ${!canSign ? `<div class="note grey" style="margin-bottom:12px">${I('calendar')}<span>You can sign ${esc(monthName(month))} from ${esc(fmtDate(RV.monthEnd(month), fmt))}, its last day. Your review notes are saved until then.</span></div>` : ''}
      ${ro ? '' : `<button class="btn pri lg block" id="rvSign" ${ui.agree && canSign && initials ? '' : 'disabled'}>${I('pen')}Sign and lock ${esc(monthName(month).split(' ')[0])}</button>`}
      ${cloud ? `<p class="help" style="margin-top:8px">${I('lock', 'xs')} You will be asked to confirm your ${R.user && R.user.providers.includes('password') ? 'password' : 'Google account'} before signing.</p>` : ''}</div>`;
  // Free: no in-app sign-off – the "print and sign on paper" version (signed months stay signed after a downgrade)
  const paper = `<div class="card rcard rv-card"><h2 class="rv-h">Sign the month</h2><p class="muted">On the Free plan the month is signed on paper: print the monthly report – it has sign-off lines – and keep the signed copy with your QC records.</p>
      <div class="row" style="margin:12px 0"><a class="btn pri" href="#/reports">${I('printer', 'sm')}Print the monthly report</a></div>${featureCard('signoff', 'In-app sign-off locks the month and records later changes as amendments.')}</div>`;
  return `<div class="sign-grid">${left}${R.can('signoff') ? right : paper}</div>${navRow(2, null)}`;
}

/* ---------------------------------------------------------------- signed month */
function signedView(month, rv, fmt) {
  const s = rv.signedBy || {};
  const amends = RV.amendmentsFor(R.db, month, fmt);
  const cards = testCards(month);
  const notes = rv.tests || {};
  const sum = rv.summary || {};
  const at = rv.signedAt || '';
  return `<div class="hstep rv-steps">${STEPS.map(t => `<div class="hs done"><span class="n">${I('check', 'xs')}</span>${t}</div>`).join('')}</div>
    <div class="card locked"><div class="ic">${I('lock', 'xl')}</div><h2>${esc(monthName(month))} is signed and locked</h2>
      <p class="muted lk-p">Signed by <b>${esc(s.name || s.initials || '–')}</b>${s.role ? ' (' + esc(s.role) + ')' : ''} on ${esc(fmtDate(at.slice(0, 10), fmt))} at ${esc(new Date(at).toTimeString().slice(0, 5))}. Any change from now on is recorded as an amendment.${rv.imported ? ' Signed before the lab moved to this account (imported).' : ''}</p>
      ${rv.comment ? `<p class="lk-c">“${esc(rv.comment)}”</p>` : ''}
      <div class="lk-acts"><button class="btn pri" data-assessor>${I('download')}Download assessor pack (PDF)</button><a class="btn sec" href="#/today">Back to Today</a></div></div>
    <div class="sign-grid" style="margin-top:20px"><div class="card rcard rv-card"><h2 class="rv-h">Sign-off</h2>
      <dl class="sumlist"><dt>QC done</dt><dd>${sum.of ? `${sum.done} of ${sum.of} ${esc(sum.unit || 'lab days')} (${sum.pct}%)` : '–'}</dd><dt>Results</dt><dd>${sum.pass || 0} Pass · ${sum.warn || 0} Warning · ${sum.stop || 0} Stop · ${sum.resolved || 0} Resolved</dd>
        <dt>Open items</dt><dd>${(rv.openItems || []).length ? (rv.openItems || []).map(o => `${esc(o.testName)} (Stop ${esc(fmtDate(o.runDate, fmt))})`).join(', ') + ' – carried into ' + esc(monthName(RV.nextMonth(month))) : 'None'}</dd>
        ${rv.signerIsMainOperator ? `<dt>Note</dt><dd>The signer is also the main operator${rv.mainOperator ? ' (' + rv.mainOperator.share + '% of the QC)' : ''}</dd>` : ''}</dl>
      ${cards.filter(c => (notes[c.test.id] || {}).note).length ? `<h3 class="rv-h3">Notes from the test review</h3><ul class="ckl">${cards.filter(c => (notes[c.test.id] || {}).note).map(c => `<li>${I('note', 'sm')}<span><b>${esc(c.test.name)}</b> – ${esc(notes[c.test.id].note)}</span></li>`).join('')}</ul>` : ''}
      ${(rv.periods || []).length ? `<h3 class="rv-h3">Earlier sign-offs</h3><ul class="ckl">${rv.periods.map(p => `<li>${I('unlock', 'sm')}<span>${esc(p.signedBy ? p.signedBy.name || p.signedBy.initials : '–')} ${esc(fmtDate(p.signedAt.slice(0, 10), fmt))} – unlocked ${esc(fmtDate((p.unlockedAt || '').slice(0, 10), fmt))} by ${esc(p.unlockedBy || '–')}: ${esc(p.unlockReason || '')}</span></li>`).join('')}</ul>` : ''}</div>
    <div class="card rcard rv-card"><h2 class="rv-h">Amended after sign-off <span class="cnt-pill">${amends.length}</span></h2>
      ${amends.length ? `<ul class="rv-amend">${amends.map(a => `<li class="${a.recorded ? '' : 'unrec'}"><span class="am-ic">${I('pen', 'sm')}</span><div><b>${esc(a.summary)}</b><div class="help">${esc(fmtDate(a.at.slice(0, 10), fmt))} ${esc(new Date(a.at).toTimeString().slice(0, 5))} · ${esc(a.by || '–')}</div><div class="am-r">${a.recorded ? 'Reason: ' + esc(a.reason) : 'No reason recorded – entered on a device that had not synced the sign-off'}</div></div></li>`).join('')}</ul>` : `<p class="muted">No changes since ${esc(monthName(month))} was signed.</p>`}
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
  if (!R.cloud || R.sandbox) return true;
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
  $$('[data-step]', main).forEach(b => b.onclick = async e => {
    e.preventDefault();
    const s = +b.dataset.step; if (isNaN(s)) return;
    ui.step = s;
    await saveDraft(month, d => { d.step = s; });
    rerender(); window.scrollTo(0, 0);
  });
  $$('[data-filter]', main).forEach(b => b.onclick = () => { ui.filter = b.dataset.filter; rerender(); });
  $$('[data-ok]', main).forEach(b => b.onclick = async () => {
    const id = b.dataset.ok;
    await saveDraft(month, d => { const n = d.tests[id] || {}; n.ok = !n.ok; n.at = new Date().toISOString(); n.by = R.signerName(); d.tests[id] = n; d.step = 1; });
    rerender();
  });
  $$('[data-note]', main).forEach(b => b.onclick = () => { ui.editing = b.dataset.note; rerender(); const ta = $('#nt-' + CSS.escape(b.dataset.note), main); if (ta) ta.focus(); });
  $$('[data-notecancel]', main).forEach(b => b.onclick = () => { ui.editing = null; rerender(); });
  $$('[data-notesave]', main).forEach(b => b.onclick = async () => {
    const id = b.dataset.notesave, ta = $('#nt-' + CSS.escape(id), main);
    const txt = ta ? ta.value.trim().slice(0, 1000) : '';
    await saveDraft(month, d => { const n = d.tests[id] || {}; n.note = txt; n.at = new Date().toISOString(); n.by = R.signerName(); d.tests[id] = n; d.step = 1; });
    ui.editing = null; toast(txt ? 'Note saved' : 'Note removed'); rerender();
  });
  const ag = $('#rvAgree', main);
  if (ag) ag.onclick = e => { e.preventDefault(); ui.agree = !ui.agree; rerender(); };
  const com = $('#sgCom', main);
  if (com) com.oninput = () => { ui.comment = com.value; };
  const ini = $('#sgIni', main);
  if (ini) {
    ini.oninput = () => { ui.initials = ini.value.trim().toUpperCase().slice(0, 4); const g = $('.sigbox .sg', main); if (g) g.textContent = ui.initials || '?'; const b = $('#rvSign', main); if (b) b.disabled = !(ui.agree && RV.canSignMonth(month, R.today()) && ui.initials); };
    ini.onchange = () => rerender();      // updates the "signer is also the main operator" note
  }
  const who = $('#sgWho', main);
  if (who) who.onchange = () => { ui.signer = who.value; rerender(); };
  const sb = $('#rvSign', main);
  if (sb) sb.onclick = async () => {
    if (sb.disabled) return;
    const cloud = R.cloud && !R.sandbox;
    const initials = (cloud ? ui.initials : ui.signer).trim().toUpperCase();
    if (!initials) { toast('Enter your initials first', 'err'); return; }
    if (!(await reauthenticate('Confirm it is you to sign ' + monthName(month)))) return;
    const st = R.db.staff.find(s => s.initials === initials);
    const by = cloud ? { name: R.memberName() || R.user.email, initials, role: ROLE[R.role()] || '', uid: R.user.uid } : { name: (st && st.name) || initials, initials, role: '', uid: '' };
    sb.disabled = true;
    try {
      // the draft notes go into the signed record
      const rvNow = await R.signReview(month, by, ui.comment, ctx);
      ui.agree = false; ui.comment = '';
      announce(monthName(month) + ' signed and locked.');
      toast(monthName(month) + ' is signed and locked');
      if (rvNow.signerIsMainOperator) setTimeout(() => toast('Recorded: the signer is also the main operator of the month'), 600);
      rerender(); window.scrollTo(0, 0);
    } catch (e) { sb.disabled = false; toast('Could not sign: ' + (e.code || e.message), 'err', 7000); }
  };
  const ap = $('[data-assessor]', main); if (ap) ap.onclick = () => printAssessor(month);
  const ul = $('#rvUnlock', main);
  if (ul) ul.onclick = async () => {
    const reason = await askReason({ title: 'Unlock ' + monthName(month) + '?', text: 'The signature is kept in the review history and the audit log. The month can then be reviewed and signed again.', label: 'Reason for unlocking', reasons: ['Wrong month was signed', 'Review must be redone', 'Signed by the wrong person'], okLabel: 'Unlock month', danger: true });
    if (!reason) return;
    if (!(await reauthenticate('Confirm it is you to unlock ' + monthName(month)))) return;
    try { await R.unlockReview(month, reason); ui.step = 0; toast(monthName(month) + ' is unlocked'); rerender(); }
    catch (e) { toast('Could not unlock: ' + (e.code || e.message), 'err', 7000); }
  };
}
