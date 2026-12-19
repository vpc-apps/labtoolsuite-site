/* Lab QC – Today: what is due, grouped by machine, action-first. */
import { R } from '../repo.js';
import * as D from '../domain.js';
import { esc, fmtDate, fmtDateShort, fmtDateLong, localTime, plural, weekStart, monthName, fmtNum, fmtSD } from '../util.js';
import { I, chip, spark, emptyState, openModal, toast, ST } from '../ui.js';
import { isTech, bannerState } from '../app.js';
import { offerCard } from './cloud.js';
import { openLockTargets, openNewLot } from './testpage.js';
import { amendReasonFor } from '../lock.js';
import * as RV from '../review.js';
import { ensureOperator } from './operator.js';

const ORDER_LABEL = { stop: 'Stop', due: 'Due', warn: 'Warning', res: 'Resolved', learning: 'Not evaluated', pass: 'Pass', notrun: 'Not run', notdue: 'Not due today' };

const view = { filter: 'all' };   // KPI strip filter (Stage 2 #2): all | due | stop | warn

export function render(main, params, ctx) {
  const db = R.db, today = R.today(), fmt = R.fmt();
  const m = D.todayModel(db, today, R.evs());
  const shift = D.shiftFor(db.lab, localTime());
  const hasTests = D.activeTests(db).length > 0;
  const tech = isTech();
  const ban = bannerState();
  const ms = m.month;
  const all = m.groups.flatMap(g => g.cards);
  const nDue = all.filter(c => c.status === 'due').length;
  const nWarn = all.filter(c => c.status === 'warn').length;
  const nStop = m.stops.length;
  const monthKpi = ms.hasDaily ? [ms.doneDays, ms.labDays, 'lab days'] : ms.hasWeekly ? [ms.doneWeeks, ms.weeks, 'weeks'] : null;
  const pct = (a, b) => (b ? Math.round(100 * Math.min(1, a / b)) : 0);
  const kpi = (k, label, v, extra, cls, icon) => `<button type="button" class="kpi ${cls || ''} ${view.filter === k && k !== 'all' ? 'on' : ''}" data-kf="${k}" aria-pressed="${view.filter === k}"><span class="l">${icon ? I(icon, 'sm') : ''}${label}</span><span class="v">${v}${extra || ''}</span></button>`;

  let html = `<div class="pg pg-today"><div class="pg-head"><div><div class="pg-meta">${I('calendar', 'sm')}${esc(fmtDateLong(today, fmt))}${shift ? ' · ' + esc(shift) + ' shift' : ''}</div><h1 class="pg-t">Today's QC</h1></div>
    ${hasTests ? `<div class="acts"><button class="btn pri lg hideph" data-enter="" data-tour="enter">${I('plus')}Enter QC</button></div>` : ''}</div>`;
  if (hasTests) {
    html += `<div class="kpis pg-stats" role="group" aria-label="Today at a glance – each number filters the table">
      ${kpi('all', 'Done today', `${m.progress.done}`, ` <small>of ${plural(m.progress.total, 'test')}</small>${m.progress.unevaluated ? `<small class="unev"> · ${m.progress.unevaluated} not evaluated</small>` : ''}<span class="bar" aria-hidden="true"><i style="width:${pct(m.progress.done, m.progress.total)}%"></i></span>`, '', '')}
      ${kpi('due', 'Due', nDue, '', '', 'clock')}
      ${kpi('stop', 'Open Stops', nStop, '', nStop ? 'stop' : '', 'octagon')}
      ${kpi('warn', 'Warnings today', nWarn, '', nWarn ? 'warn' : '', 'triangle')}
      <div class="kpi static"><span class="l">${esc(monthName(today.slice(0, 7)).split(' ')[0])} so far</span><span class="v">${monthKpi ? `${monthKpi[0]} <small>of ${monthKpi[1]} ${monthKpi[2]}</small><span class="bar" aria-hidden="true"><i style="width:${pct(monthKpi[0], monthKpi[1])}%"></i></span>` : '–'}</span></div></div>`;
  }
  // data found in this browser (beta / on-this-computer lab): a one-time card to bring it into the account
  const offers = R.localOffers();
  if (offers.length && !tech) html += offerCard(offers[0], 'today');
  if (m.closed) html += `<div class="note grey closedban" style="margin-bottom:16px">${I('calendar-x')}<span><b>${esc(m.closed.reason)}</b> – no QC is due today. Results you enter are still saved.</span></div>`;
  if (m.stops.length && ban.stopInBanner) html += stopAlert(m, today, fmt);

  const items = attention(m, today, fmt, ban, tech);
  const setup = setupCard(m, today, tech);
  let left = '';
  if (!hasTests) {
    left = tech ? emptyState('flask', 'No tests yet', 'Your lab admin or supervisor sets up the machines, tests and control lots. Then they appear here.', '')
      : emptyState('flask', 'Set up your first test', 'Add a machine, the tests you run QC for, your control lot and where the target values come from. It takes a few minutes.', `<a class="btn pri lg" href="#/wizard" data-tour="due">${I('plus')}Set up your first test</a>`);
  } else left = table(m, today, fmt);
  // ONE "Needs attention" list: a side panel on desktop, one collapsible row above the table on a phone (Stage 2 #5/#13)
  const wide = !window.matchMedia || !window.matchMedia('(max-width:1180px)').matches;   // phone + tablet: "Needs attention" starts folded above the table (#19)
  const attnHtml = items.length ? `<details class="card attn" ${wide ? 'open' : ''}><summary class="card-h"><h2>${I('info', 'sm')}Needs attention</h2><span class="r cnt">${items.length}</span>${I('chev-d', 'sm')}</summary><div class="attn-b">${items.join('')}</div></details>` : '';
  html += `<div class="today-grid ${items.length ? 'has-attn' : ''} ${setup ? 'has-setup' : ''}"><div class="tmain">${left}</div>${attnHtml}${setup ? `<div class="setupbox">${setup}</div>` : ''}</div></div>`;
  main.innerHTML = html;
  bind(main, ctx, today);
}

function stopAlert(m, today, fmt) {
  const s = m.stops[0], mach = R.machine(s.test.machineId) || {};
  const ev = R.ev(s.test.id), b = ev.byCheck[s.check.id] || { rules: [], z: {} };
  const lot = R.lot(s.check.lotId);
  const rules = (b.rules || []).filter(r => r !== '1_2s').map(D.ruleLabel).join(', ');
  const worst = lot ? lot.levels.map((lv, i) => ({ lv, i, z: b.z[lv.id], v: s.check.values[lv.id] })).filter(x => isFinite(x.z)).sort((a, c) => Math.abs(c.z) - Math.abs(a.z))[0] : null;
  const others = m.stops.length > 1 ? ` <span class="muted">(+${plural(m.stops.length - 1, 'more Stop')})</span>` : '';
  return `<div class="alert stopban" role="alert"><div class="ai si">${I('octagon', 'lg')}</div><div class="at"><div><b>${esc(s.test.name)} on ${esc(mach.name || '')} is stopped</b>${others} <span class="rule-tag">${esc(rules)}${rules ? ' · ' : ''}${s.check.runDate === today ? '' : esc(fmtDateShort(s.check.runDate, fmt)) + ' '}${esc(s.check.runTime || '')} · ${esc(s.check.operator || '–')}</span></div>
    <p>${worst ? `${esc(D.levelLabel(worst.lv, worst.i))} was ${esc(fmtNum(worst.v, worst.v))} ${esc(s.test.unit || '')} (${esc(fmtSD(worst.z))}). ` : ''}Hold ${esc(s.test.name)} patient results as your SOP says until the cause is fixed, a repeat is accepted and testing is authorised to resume.</p></div>
    <a class="btn danger" href="#/fix/${esc(s.check.id)}">${s.fix ? 'Continue fix' : 'Start fix'} ${I('chev-r', 'sm')}</a></div>`;
}

/* ---------- the table: one group per analyser (Stage 2 #2) ---------- */
function shown(c) {
  if (view.filter === 'due') return c.status === 'due';
  if (view.filter === 'stop') return c.status === 'stop';
  if (view.filter === 'warn') return c.status === 'warn';
  return true;
}
function table(m, today, fmt) {
  const nLv = Math.min(3, Math.max(1, ...m.groups.filter(g => !g.panel).flatMap(g => g.cards.map(c => (c.lot ? c.lot.levels.length : 1)))));
  const cols = 5 + nLv;
  const head = `<thead><tr><th scope="col">Test</th>${[...Array(nLv).keys()].map(i => `<th scope="col" class="n c-l${i + 1}">Level ${i + 1}</th>`).join('')}<th scope="col">Result</th><th scope="col" class="c-when">Run</th><th scope="col" class="c-trend">Last 20 runs</th><th scope="col" class="act"><span class="sr">Action</span></th></tr></thead>`;
  let body = '', any = false;
  m.groups.forEach((g, gi) => {
    const cards = g.cards.filter(shown);
    if (!cards.length && view.filter !== 'all') return;
    any = true;
    const lots = [...new Set(g.cards.map(c => c.lot).filter(Boolean))];
    const l = lots.length === 1 ? lots[0] : null;
    const exp = l ? D.lotExpiry(l, today) : {};
    const lotTxt = l ? `${esc([l.brand, l.product].filter(Boolean).join(' '))}${l.brand || l.product ? ' · ' : ''}lot ${esc(l.lotNo || '–')}${l.expiry ? ` · <span class="${exp.expired ? 'v-s' : exp.soon ? 'v-w' : ''}">exp ${esc(fmtDate(l.expiry, fmt))}${exp.expired ? ' (expired)' : exp.soon ? ' (' + plural(exp.daysLeft, 'day') + ')' : ''}</span>` : ''}` : plural(g.cards.length, 'test');
    const due = g.cards.filter(c => c.status === 'due');
    const act = due.length ? `<a class="btn pri sm" href="#/enter/${esc(g.machine.id)}">${I('grid', 'sm')}Enter ${due.length} due</a>` : `<a class="btn sec sm" href="#/enter/${esc(g.machine.id)}">${I('grid', 'sm')}Enter QC</a>`;
    body += `<tr class="grp"><td colspan="${cols}"><div class="grp-h">${I('cpu', 'sm')}<b>${esc(g.machine.name)}</b><span class="grp-lot">${lotTxt}</span><span class="r">${act}</span></div></td></tr>`;
    if (g.panel) body += panelRow(g, cards, nLv, today, fmt, gi === 0);
    else body += cards.map((c, k) => row(c, nLv, today, fmt, gi === 0 && k === 0)).join('');
  });
  if (!any) body = `<tr><td colspan="${cols}" class="empty-row">Nothing to show for this filter. <button type="button" class="linkbtn" data-kf="all">Show all tests</button></td></tr>`;
  return `<div class="card ttab"><table class="t t-today" aria-label="Today's QC by analyser">${head}<tbody>${body}</tbody></table></div>`;
}

function shownCheck(c) {
  if (c.status === 'stop') return c.stopCheck;
  if (['pass', 'warn', 'res', 'learning'].includes(c.status)) return c.lastToday || null;
  return null;
}
function lvCells(c, nLv) {
  const chk = shownCheck(c), lot = chk ? R.lot(chk.lotId) : c.lot;
  const b = chk ? (R.ev(c.test.id).byCheck[chk.id] || { z: {} }) : null;
  let out = '';
  for (let i = 0; i < nLv; i++) {
    const lv = lot && lot.levels[i];
    if (!lv) { out += `<td class="n c-l${i + 1}"></td>`; continue; }
    const v = chk ? chk.values[lv.id] : undefined;
    if (typeof v !== 'number') { out += `<td class="n c-l${i + 1}"><span class="empty" aria-label="not entered">—</span></td>`; continue; }
    const z = b.z[lv.id], a = Math.abs(z), cls = !isFinite(z) ? '' : a > 3 ? 's' : a > 2 ? 'w' : '';
    out += `<td class="n c-l${i + 1}"><span class="val ${cls ? 'v-' + cls : ''}">${esc(fmtNum(v, v))}</span>${isFinite(z) ? `<span class="sd ${cls}">${esc(fmtSD(z))}</span>` : '<span class="sd">not evaluated</span>'}</td>`;
  }
  return out;
}
function resultCell(c) {
  const st = c.status;
  const chk = shownCheck(c);
  const b = chk ? R.ev(c.test.id).byCheck[chk.id] : null;
  let rule = '';
  if (st === 'stop' && b) rule = (b.rules || []).filter(r => r !== '1_2s').map(D.ruleLabel).join(', ');
  else if (st === 'warn') rule = '1-2s';
  else if (st === 'res' && c.lastToday) { const st0 = R.db.checks.find(x => x.testId === c.test.id && x.runDate === c.lastToday.runDate && R.ev(c.test.id).byCheck[x.id] && R.ev(c.test.id).byCheck[x.id].status === 'stop'); const b0 = st0 ? R.ev(c.test.id).byCheck[st0.id] : null; rule = b0 ? (b0.rules || []).filter(r => r !== '1_2s').map(D.ruleLabel).join(', ') : ''; }
  const li = c.learning;
  const ch = st === 'due' && li.state === 'learning' ? chip('due') : st === 'learning' ? chip('learning', 'Not evaluated') : chip(st, ORDER_LABEL[st]);
  return `<td class="res-c">${ch}${rule ? `<span class="rule-tag">${esc(rule)}</span>` : ''}</td>`;
}
function row(c, nLv, today, fmt, first) {
  const t = c.test, st = c.status;
  const flags = [];
  if (c.expiry.expired) flags.push(`<span class="flag s">${I('triangle', 'xs')}lot expired</span>`);
  if (c.learning.state === 'learning' && st !== 'learning') flags.push(`<span class="flag">no QC limits – not evaluated</span>`);
  if (c.crossover) flags.push(`<span class="flag" title="New lot ${esc(c.crossover.lot.lotNo || '')} runs next to the current lot; the current lot decides">crossover lot ${esc(c.crossover.lot.lotNo || '–')} · ${c.crossover.n} run${c.crossover.n === 1 ? '' : 's'}</span>`);
  if (D.scheduleOf(t).type !== 'daily') flags.push(`<span class="flag">${esc(D.scheduleText(t, R.lab))}</span>`);
  let act;
  if (st === 'stop') act = `<a class="btn danger sm" href="#/fix/${esc(c.stopCheck.id)}">${c.stopFix ? 'Continue fix' : 'Start fix'}</a>`;
  else if (st === 'due') act = `<button class="btn sec sm" data-enter="${esc(t.id)}" aria-label="Enter QC for ${esc(t.name)}">Enter</button>`;
  else if (st === 'notrun') act = `<button class="btn ghost sm" data-undonr="${esc(t.id)}">${I('undo', 'sm')}Undo</button>`;
  else act = `<a class="btn ghost sm" href="#/charts?test=${esc(t.id)}" aria-label="Chart for ${esc(t.name)}">Chart</a>`;
  const more = `<details class="rowmenu"><summary aria-label="More actions for ${esc(t.name)}">${I('more', 'sm')}</summary><div class="menu" role="group" aria-label="More actions for ${esc(t.name)}">
    ${st !== 'due' ? `<button type="button" data-enter="${esc(t.id)}">${I('plus', 'sm')}Add a check</button>` : ''}${st === 'due' ? `<button type="button" data-notrun="${esc(t.id)}">${I('ban', 'sm')}Not run today</button>` : ''}<a href="#/test/${esc(t.id)}">${I('flask', 'sm')}Test page</a><a href="#/charts?test=${esc(t.id)}">${I('chart', 'sm')}Chart</a></div></details>`;
  return `<tr class="qrow is-${st}" data-tn="${esc(t.name)}" ${first ? 'data-tour="due"' : ''} aria-label="${esc(t.name)}: ${esc(ORDER_LABEL[st])}">
    <td class="tname"><a href="#/test/${esc(t.id)}"><b>${esc(t.name)}</b></a><small>${esc(t.unit || '')}${flags.length ? '' : ''}</small>${flags.length ? `<span class="flags">${flags.join('')}</span>` : ''}</td>
    ${lvCells(c, nLv)}${resultCell(c)}<td class="runc c-when">${timeText(c, today, fmt)}</td><td class="c-trend">${spark(c.spark, 104, 26)}</td><td class="act"><span class="act-in">${act}${more}</span></td></tr>`;
}
function panelRow(g, cards, nLv, today, fmt, first) {
  const counts = {};
  for (const c of g.cards) counts[c.status] = (counts[c.status] || 0) + 1;
  const order = ['stop', 'warn', 'res', 'due', 'learning', 'pass', 'notrun', 'notdue'];
  const lot = (g.cards.find(c => c.lot) || {}).lot;
  const stopC = g.cards.find(c => c.status === 'stop');
  const due = g.cards.filter(c => c.status === 'due');
  const filled = g.cards.reduce((n, c) => n + (c.lastToday ? (R.lot(c.lastToday.lotId) || { levels: [] }).levels.filter(l => typeof c.lastToday.values[l.id] === 'number').length : 0), 0);
  const total = g.cards.length * (lot ? lot.levels.length : 1);
  const act = stopC ? `<a class="btn danger sm" href="#/fix/${esc(stopC.stopCheck.id)}">Start fix: ${esc(stopC.test.name)}</a>` : due.length ? `<a class="btn sec sm" href="#/enter/${esc(g.machine.id)}">Enter</a>` : `<a class="btn ghost sm" href="#/enter/${esc(g.machine.id)}">Open</a>`;
  const worst = order.find(k => counts[k]) || 'due';
  const learn = g.cards.filter(c => c.learning.state === 'learning').sort((a, b) => b.learning.n - a.learning.n);
  return `<tr class="qrow panelrow is-${worst}" ${first ? 'data-tour="due"' : ''} data-panel="${esc(g.machine.id)}"><td class="tname"><b>${esc(g.machine.name)} panel</b><small>${plural(g.cards.length, 'parameter')} · ${plural(lot ? lot.levels.length : 0, 'level')}</small>${learn.length ? `<span class="flags"><span class="flag">${learn.length > 1 ? learn.length + ' tests' : '1 test'} with no QC limits – not evaluated (${learn[0].learning.n}/${learn[0].learning.need} runs)</span></span>` : ''}</td>
    <td class="n" colspan="${nLv}"><span class="muted">${filled} of ${total} values today</span></td>
    <td class="res-c" colspan="2"><span class="pc-counts">${order.filter(k => counts[k]).map(k => chip(k, counts[k] + ' ' + ORDER_LABEL[k], 'sm')).join('')}</span></td>
    <td class="c-trend"><details class="pc-more"><summary>Show ${g.cards.length}</summary><span class="pc-list">${cards.map(c => `<a class="pc-item ${c.status}" href="${c.status === 'stop' ? '#/fix/' + esc(c.stopCheck.id) : '#/test/' + esc(c.test.id)}">${I(ST[c.status] ? ST[c.status].i : 'clock', 'sm')}<span>${esc(c.test.name)}</span></a>`).join('')}</span></details></td>
    <td class="act"><span class="act-in">${act}${due.length ? `<details class="rowmenu"><summary aria-label="More actions for ${esc(g.machine.name)}">${I('more', 'sm')}</summary><div class="menu" role="group"><button type="button" data-notrun-panel="${esc(g.machine.id)}">${I('ban', 'sm')}Not run today (all ${due.length} due)</button></div></details>` : ''}</span></td></tr>`;
}

function timeText(c, today, fmt) {
  const ds = c.dayState;
  if (c.status === 'stop' && c.stopCheck) return (c.stopCheck.runDate === today ? '' : fmtDateShort(c.stopCheck.runDate, fmt) + ' ') + esc(c.stopCheck.runTime || '') + ' · ' + esc(c.stopCheck.operator || '–');
  if (c.status === 'due') {
    if (ds.weekly) return 'Due this week';
    if (c.slots > 1) return c.doneCount + ' of ' + c.slots + ' shifts done';
    return c.lastAny ? 'Last: ' + fmtDateShort(c.lastAny.runDate, fmt) : 'Not entered yet';
  }
  if (c.status === 'notrun') { const nr = ds.notRun || (ds.weekly ? R.db.notRun.filter(n => n.testId === c.test.id && n.date <= today).sort((a, b) => (a.date < b.date ? 1 : -1))[0] : null) || {}; return esc(nr.reason || 'Not run') + (nr.by ? ' · ' + esc(nr.by) : ''); }
  if (c.status === 'notdue') return c.lastAny ? 'Last: ' + fmtDateShort(c.lastAny.runDate, fmt) : 'Not scheduled today';
  if (c.status === 'res') { const lt = c.lastToday; return lt ? esc(lt.runTime || '') + ' · ' + esc(lt.operator || '–') : 'Repeat accepted'; }
  const ref = c.lastToday || c.lastAny;
  if (!ref) return '';
  return (ref.runDate === today ? '' : fmtDateShort(ref.runDate, fmt) + ' ') + esc(ref.runTime || '–') + ' · ' + esc(ref.operator || '–');
}

/* ---------- Needs attention (Stage 2 #5) – role-aware (#6) ---------- */
function todo(icon, cls, title, text, link) {
  return `<div class="todo"><div class="ti ${cls || ''}">${I(icon, 'sm')}</div><div><b>${title}</b>${text ? `<p>${text}</p>` : ''}${link || ''}</div></div>`;
}
function attention(m, today, fmt, ban, tech) {
  const db = R.db, out = [];
  if (ban.rest.includes('stop')) for (const s of m.stops.slice(0, 3)) out.push(todo('octagon', 'stop', `${esc(s.test.name)} is stopped`, `Hold ${esc(s.test.name)} patient results as your SOP says until the cause is fixed, a repeat is accepted and testing is authorised to resume.`, `<a href="#/fix/${esc(s.check.id)}">${s.fix ? 'Continue fix' : 'Start fix'} →</a>`));
  if (ban.rest.includes('grace')) { const pl = R.planInfo(); out.push(todo('clock', 'warn', 'The lab\'s plan changed', `Your login becomes read-only on ${esc(fmtDate(pl.graceEndsAt, fmt))} unless the plan changes.`, '')); }
  if (ban.rest.includes('verify') && R.user) out.push(todo('mail', '', 'Confirm your email address', `We sent a link to ${esc(R.user.email)}. Inviting staff and paid plans need a confirmed email.`, `<button type="button" class="linkbtn" data-verify-resend>Send again</button> <button type="button" class="linkbtn" data-verify-check>I have confirmed it</button>`));
  if (!tech) {
    const rem = RV.reviewReminder(db, today);
    if (rem.card) {
      const cards = RV.testReviews(db, rem.card, R.evs(), RV.reviewFlags(db.lab));
      const flagged = cards.filter(c => c.flagged).length;
      const started = !!R.review(rem.card);
      out.push(`<div class="todo" data-kind="review"><div class="ti ${rem.overdue ? 'warn' : ''}">${I('clip', 'sm')}</div><div><b>${esc(monthName(rem.card))} is not signed</b><p>${flagged ? plural(flagged, 'test') + ' flagged for review.' : plural(cards.length, 'test') + ' to look over; nothing is flagged.'}${rem.overdue ? ' Your SOP decides when a month must be signed.' : ''}</p><a href="#/review/${esc(rem.card)}">${started ? 'Continue review' : 'Review ' + esc(monthName(rem.card).split(' ')[0])} →</a></div></div>`);
    }
    const draft = db.meta.wizardDraft;
    if (draft && draft.tests && draft.tests.length) out.push(todo('flask', '', 'Finish setting up', `${esc(draft.tests.map(t => t.name).join(', '))} – saved at step ${(draft.step || 0) + 1} of 5.`, `<a href="#/wizard">Resume set-up →</a>`));
    for (const t of m.ready.slice(0, 3)) out.push(`<div class="todo" data-kind="targets"><div class="ti">${I('target', 'sm')}</div><div><b>Own targets ready: ${esc(t.name)}</b><p>20 accepted runs on this lot. Review the mean and SD and lock them in.</p><button type="button" class="linkbtn" data-lock="${esc(t.id)}">Review and lock in →</button></div></div>`);
  }
  for (const a of m.lotAlerts.slice(0, 3)) {
    const tests = (a.lot.testIds || []).map(id => R.test(id)).filter(Boolean);
    const can = !tech;
    out.push(`<div class="todo" data-kind="lot"><div class="ti ${a.expired ? 'stop' : 'warn'}">${I('vial', 'sm')}</div><div><b>${esc([a.lot.brand, a.lot.product].filter(Boolean).join(' ') || 'Control')} lot ${esc(a.lot.lotNo || '–')} ${a.expired ? 'has expired' : 'ends in ' + plural(a.daysLeft, 'day')}</b><p>${a.expired ? 'Results are flagged until the new lot is set up.' : 'Start the new lot early so both lots overlap for a few runs.'}</p>${can ? `<button type="button" class="linkbtn" data-newlot="${esc(tests[0] ? tests[0].id : '')}">Set up new lot →</button>` : ''}</div></div>`);
  }
  return out;
}

/* Onboarding (Stage 2 #12): done items get a green check (no strike-through); one clear next step; after the first QC
   entry it collapses to a "Setup n/5" pill; hidden 7 days after the first entry or when hidden by hand. Not for technicians. */
function setupCard(m, today, tech) {
  const db = R.db;
  if (tech || R.sandbox) return '';
  const flags = db.meta.flags || {};
  const items = [
    ['Add your lab', !!db.lab, ''],
    ['Add your first test', D.activeTests(db).length > 0, '<a class="btn pri sm" href="#/wizard">Add a test</a>'],
    ['Enter your first QC', db.checks.length > 0, '<button class="btn pri sm" data-enter="">Enter QC</button>'],
    ['Download a backup', !!flags.backupAt, '<a class="btn pri sm" href="#/settings/backup">Download a backup</a>'],
    ['Try the monthly report', !!flags.reportTried, '<a class="btn pri sm" href="#/reports">Open reports</a>'],
  ];
  const done = items.filter(x => x[1]).length;
  if (done === items.length || flags.checklistHidden) return '';
  const first = db.checks.filter(c => !c.deleted).map(c => c.runDate).sort()[0];
  if (first && (new Date(today) - new Date(first)) / 864e5 > 7 && db.checks.length) return '';
  const next = items.find(x => !x[1]);
  const list = `<ol class="ckl">${items.map(x => `<li class="${x[1] ? 'done' : x === next ? 'next' : ''}"><span class="cc" aria-hidden="true">${x[1] ? I('check') : ''}</span><span>${x[0]}</span>${x[1] ? '<span class="sr">(done)</span>' : x === next ? '<span class="sr">(next step)</span>' : ''}</li>`).join('')}</ol>`;
  if (db.checks.length) return `<details class="card setup-pill"><summary><span>Setup <b>${done}/${items.length}</b></span><span class="muted">Next: ${next[0]}</span>${I('chev-d', 'sm')}</summary><div class="card-b">${list}<div class="next-act">${next[2]}</div><button class="linkbtn" data-hidecl>Hide this list</button></div></details>`;
  return `<section class="card setup" aria-label="Set-up checklist"><div class="card-h"><h2>Get started</h2><span class="r cnt">${done} of ${items.length}</span></div><div class="card-b">${list}<div class="next-act"><span class="muted">Next step:</span> ${next[2]}</div><button class="linkbtn" data-hidecl>Hide this list</button></div></section>`;
}

async function askNotRun(title) {
  const v = await openModal({
    title, body: `<p class="muted" style="margin-bottom:12px">Recorded with the reason, so today's records stay complete.</p><div class="tags" id="nrr">${D.NOT_RUN_REASONS.map((r, i) => `<button class="tag ${i === 0 ? 'on' : ''}" data-r="${esc(r)}">${esc(r)}</button>`).join('')}</div><div class="field" style="margin-top:12px"><label for="nrOther">Details (optional)</label><input id="nrOther" class="inp" placeholder="e.g. lamp replaced, service booked"></div>`,
    actions: [{ label: 'Cancel', cls: 'sec', value: 'cancel' }, { label: 'Mark as not run', cls: 'pri', value: 'ok' }],
    onOpen: el => el.querySelectorAll('[data-r]').forEach(b => b.onclick = () => el.querySelectorAll('[data-r]').forEach(x => x.classList.toggle('on', x === b))),
    collect: el => { const r = el.querySelector('#nrr .on'); const o = el.querySelector('#nrOther').value.trim(); return [r ? r.dataset.r : 'Other', o].filter(Boolean).join(' – '); },
  });
  return v && v !== 'cancel' ? v : null;
}

function bind(main, ctx, today) {
  main.querySelectorAll('[data-kf]').forEach(b => b.onclick = () => { view.filter = view.filter === b.dataset.kf && b.dataset.kf !== 'all' ? 'all' : b.dataset.kf; ctx.render(); const f = main.querySelector(`[data-kf="${view.filter}"]`); if (f) f.focus(); });
  // close an open row menu when another opens
  main.querySelectorAll('details.rowmenu').forEach(d => d.addEventListener('toggle', () => { if (d.open) main.querySelectorAll('details.rowmenu[open]').forEach(x => { if (x !== d) x.open = false; }); }));
  main.querySelectorAll('[data-notrun]').forEach(b => b.onclick = async () => {
    const t = R.test(b.dataset.notrun);
    if (!(await ensureOperator('"Not run today"'))) return;
    const reason = await askNotRun('Not run today: ' + t.name);
    if (!reason) return;
    const am = await amendReasonFor([today], '"Not run today"'); if (!am) return;
    await R.setNotRun(t.id, today, reason, am.reason); toast(t.name + ' marked as not run today'); ctx.render();
  });
  main.querySelectorAll('[data-notrun-panel]').forEach(b => b.onclick = async () => {
    const m = R.machine(b.dataset.notrunPanel);
    if (!(await ensureOperator('"Not run today"'))) return;
    const reason = await askNotRun('Not run today: ' + m.name);
    if (!reason) return;
    const due = D.testsOfMachine(R.db, m.id).filter(t => { const ds = D.dayState(R.db, t, today); return ds.scheduled && !ds.done; });
    const am = await amendReasonFor([today], '"Not run today"'); if (!am) return;
    for (const t of due) await R.setNotRun(t.id, today, reason, am.reason);
    toast(plural(due.length, 'test') + ' marked as not run today'); ctx.render();
  });
  main.querySelectorAll('[data-undonr]').forEach(b => b.onclick = async () => { const t = R.test(b.dataset.undonr); await R.undoNotRun(t.id, today, D.scheduleOf(t).type === 'weekly' ? weekStart(today) : null); ctx.render(); });
  main.querySelectorAll('[data-lock]').forEach(b => b.onclick = () => openLockTargets(b.dataset.lock, ctx));
  main.querySelectorAll('[data-newlot]').forEach(b => b.onclick = () => openNewLot(b.dataset.newlot, ctx));
  const hc = main.querySelector('[data-hidecl]'); if (hc) hc.onclick = async () => { await R.setFlag('checklistHidden', true); ctx.render(); };
}
