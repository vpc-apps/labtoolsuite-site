/* Lab QC – Today: what is due, grouped by machine, action-first. */
import { R } from '../repo.js';
import * as D from '../domain.js';
import { esc, fmtDate, fmtDateShort, fmtDateLong, localTime, plural, weekStart, monthName } from '../util.js';
import { I, chip, ring, spark, learnChip, emptyState, whyLink, openModal, toast, ST } from '../ui.js';
import { openLockTargets, openNewLot } from './testpage.js';
import { offerCard } from './cloud.js';
import { amendReasonFor } from '../lock.js';
import * as RV from '../review.js';
import { betaNote } from './plan.js';

const ORDER_LABEL = { stop: 'Stop', due: 'Due', warn: 'Warning', res: 'Resolved', learning: 'Learning', pass: 'Pass', notrun: 'Not run', notdue: 'Not due today' };

export function render(main, params, ctx) {
  const db = R.db, today = R.today(), fmt = R.fmt();
  const m = D.todayModel(db, today, R.evs());
  const h = new Date().getHours();
  const hello = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  const shift = D.shiftFor(db.lab, localTime());
  const hasTests = D.activeTests(db).length > 0;
  const ms = m.month;
  const monthStat = ms.hasDaily ? `<b>${ms.doneDays} of ${ms.labDays}</b><span>lab days with QC done this month</span>` : ms.hasWeekly ? `<b>${ms.doneWeeks} of ${ms.weeks}</b><span>weeks with QC done this month</span>` : `<b>–</b><span>lab days with QC this month</span>`;

  let html = `<div class="pg"><div class="pg-head"><div><div class="hello">${hello}</div><h1 class="pg-t">Today's QC</h1><div class="pg-sub">${I('calendar', 'sm')} ${esc(fmtDateLong(today, fmt))}${shift ? ' · ' + esc(shift) + ' shift' : ''} ${whyLink('today')}</div></div>
    ${hasTests ? `<div class="pg-stats"><div class="stat" title="QC checks done today out of those due">${ring(m.progress.done, m.progress.total || 0, 46, 5, m.progress.total ? m.progress.done + '/' + m.progress.total : '–')}<div><b>${m.progress.total ? m.progress.done + ' of ' + m.progress.total : 'Nothing due'}</b><span>done today</span></div></div>
      <div class="stat"><span class="cal">${I('calendar')}</span><div>${monthStat}</div></div>
      <button class="btn pri hideph" data-enter="" data-tour="enter">${I('plus')}Enter QC</button></div>` : ''}</div>`;

  html += betaNote('today-beta');
  const offers = R.localOffers();
  if (offers.length) html += offerCard(offers[0], 'today');
  if (m.closed) html += `<div class="closedban">${I('calendar-x', 'lg')}<div><b>${esc(m.closed.reason)}</b> – no QC is due today. Results you enter are still saved.</div></div>`;

  if (m.stops.length) {
    const s = m.stops[0], mach = R.machine(s.test.machineId) || {};
    const others = m.stops.length > 1 ? ` and ${m.stops.length - 1} more` : '';
    html += `<div class="stopban" role="alert"><div class="si">${I('octagon', 'lg')}</div><div><b>${plural(m.stops.length, 'Stop needs', 'Stops need')} fixing</b> <span class="muted">— ${esc(s.test.name)} on ${esc(mach.name || '')}${others}</span>
      <p>QC rejected${s.check.runDate === today ? ' at ' + esc(s.check.runTime || '') : ' on ' + esc(fmtDate(s.check.runDate, fmt))}. Per your SOP, hold ${esc(s.test.name)} patient results until it is resolved.</p></div>
      <a class="btn danger" href="#/fix/${esc(s.check.id)}">${s.fix ? 'Continue fix' : 'Start fix'} ${I('chev-r', 'sm')}</a></div>`;
  }

  const rem = RV.reviewReminder(db, today);
  if (rem.card && rem.overdue) html += `<a class="revban onlyph" href="#/review/${esc(rem.card)}">${I('clip')}<span><b>${esc(monthName(rem.card))} review is waiting</b> – sign the month for your records.</span>${I('chev-r', 'sm')}</a>`;

  let left = '';
  if (!hasTests) {
    left = emptyState('flask', 'Set up your first test', 'Add a machine, the tests you run QC for, your control lot and where the target values come from. It takes a few minutes.', `<a class="btn pri lg" href="#/wizard" data-tour="due">${I('plus')}Set up your first test</a>`);
  } else {
    left = m.groups.map((g, gi) => {
      const lots = [...new Set(g.cards.map(c => c.lot).filter(Boolean))];
      const sub = lots.length === 1 ? (lots[0].product || lots[0].brand ? esc([lots[0].brand, lots[0].product].filter(Boolean).join(' ')) + ' · ' : '') + 'lot ' + esc(lots[0].lotNo || '–') + (lots[0].expiry ? ' (exp ' + esc(fmtDate(lots[0].expiry, fmt)) + ')' : '') : plural(g.cards.length, 'test');
      const body = g.panel ? panelCard(g, today, fmt) : g.cards.map(c => testCard(c, today, fmt)).join('');
      return `<section class="mgroup" aria-label="${esc(g.machine.name)}"><div class="mh">${I('cpu', 'sm')}${esc(g.machine.name)}<span class="cnt">${sub}</span></div>
        ${gi === 0 ? body.replace(/^<(article|div) class="/, '<$1 data-tour="due" class="') : body}</section>`;
    }).join('');
  }

  html += `<div class="today-grid"><div>${left}</div><aside class="rail" aria-label="Tasks and reminders">${rail(m, today, fmt)}</aside></div></div>`;
  main.innerHTML = html;
  bind(main, ctx, today);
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
  if (c.status === 'res') { const lt = c.lastToday; return 'Resolved' + (lt ? ' ' + (lt.runTime || '') : '') + ' · repeat accepted'; }
  const ref = c.lastToday || c.lastAny;
  if (!ref) return '';
  return (ref.runDate === today ? '' : fmtDateShort(ref.runDate, fmt) + ' ') + esc(ref.runTime || '–') + ' · ' + esc(ref.operator || '–');
}

function testCard(c, today, fmt) {
  const t = c.test, lot = c.lot;
  const st = c.status;
  const icon = ST[st] ? ST[st].i : 'clock';
  const lv = lot ? lot.levels.length : 0;
  const meta = [plural(lv, 'level')];
  if (D.scheduleOf(t).type !== 'daily') meta.push(D.scheduleText(t, R.lab));
  let warn = '';
  if (c.expiry.expired) warn = ` · <span class="st">${I('triangle', 'xs')} lot expired</span>`;
  else if (c.expiry.soon) warn = ` · <span class="wn">${I('triangle', 'xs')} lot expires in ${plural(c.expiry.daysLeft, 'day')}</span>`;
  const li = c.learning;
  let learn = '';
  if (li.state === 'learning') learn = `<div class="learnchip">${learnChip(li.n, li.need)}</div>`;
  else if (li.state === 'temporary' && li.ready && !li.partial) learn = `<div class="learnchip"><span class="chip tealc sm">${I('target')}Own targets ready</span></div>`;
  const chipHtml = st === 'due' && li.state === 'learning' ? chip('due') : st === 'learning' ? chip('learning', 'Learning') : chip(st, ORDER_LABEL[st]);
  let act;
  if (st === 'stop') act = `<a class="btn danger sm" href="#/fix/${esc(c.stopCheck.id)}">${c.stopFix ? 'Continue fix' : 'Start fix'}${I('chev-r', 'sm')}</a><button class="nrun" data-enter="${esc(t.id)}">Add a check</button>`;
  else if (st === 'due') act = `<button class="btn pri sm" data-enter="${esc(t.id)}">Enter${I('chev-r', 'sm')}</button><button class="nrun" data-notrun="${esc(t.id)}">Not run today</button>`;
  else if (st === 'notrun') act = `<button class="btn ghost sm" data-undonr="${esc(t.id)}">${I('undo', 'sm')}Undo</button>`;
  else act = `<a class="btn sec sm" href="#/test/${esc(t.id)}">Open</a><button class="nrun" data-enter="${esc(t.id)}">Add a check</button>`;
  return `<article class="tc ${st === 'learning' ? 'learning' : st}" aria-label="${esc(t.name)}: ${esc(ORDER_LABEL[st])}"><div class="tc-ic">${I(icon)}</div>
    <div class="tc-main"><div class="tc-t"><a href="#/test/${esc(t.id)}">${esc(t.name)}</a></div><div class="tc-m">${esc(meta.join(' · '))}${warn}</div>${learn}</div>
    <div class="tc-st">${chipHtml}<span class="tc-time">${timeText(c, today, fmt)}</span></div>
    <div class="tc-sp">${spark(c.spark, 100, 32)}</div>
    <div class="tc-act">${act}</div></article>`;
}

function panelCard(g, today, fmt) {
  const cards = g.cards;
  const counts = {};
  for (const c of cards) counts[c.status] = (counts[c.status] || 0) + 1;
  const worst = cards[0] ? cards[0].status : 'due';
  const lot = cards.find(c => c.lot) ? cards.find(c => c.lot).lot : null;
  const due = cards.filter(c => c.status === 'due');
  const stopC = cards.find(c => c.status === 'stop');
  const order = ['stop', 'due', 'warn', 'res', 'learning', 'pass', 'notrun', 'notdue'];
  return `<div class="panelcard ${worst}" aria-label="${esc(g.machine.name)} panel"><div class="pc-top"><div class="tc-ic">${I('grid')}</div>
      <div><h3>${esc(g.machine.name)} · control panel</h3><div class="tc-m">${plural(cards.length, 'parameter')} · ${plural(lot ? lot.levels.length : 0, 'level')}${lot && lot.expiry ? ' · lot ' + esc(lot.lotNo) : ''}</div></div>
      ${stopC ? `<a class="btn danger sm" href="#/fix/${esc(stopC.stopCheck.id)}">Start fix: ${esc(stopC.test.name)}${I('chev-r', 'sm')}</a>` : due.length ? `<a class="btn pri" href="#/grid/${esc(g.machine.id)}">${I('grid', 'sm')}Enter grid (${due.length} due)</a>` : `<a class="btn sec sm" href="#/grid/${esc(g.machine.id)}">${I('grid', 'sm')}Grid entry</a>`}</div>
    <div class="pc-counts">${order.filter(k => counts[k]).map(k => chip(k === 'learning' ? 'learning' : k, counts[k] + ' ' + ORDER_LABEL[k], 'sm')).join('')}</div>
    <div class="pc-list">${cards.map(c => `<a class="pc-item ${c.status}" href="${c.status === 'stop' ? '#/fix/' + esc(c.stopCheck.id) : '#/test/' + esc(c.test.id)}" title="${esc(c.test.name)}: ${esc(ORDER_LABEL[c.status])}">${I(ST[c.status] ? ST[c.status].i : 'clock')}<span>${esc(c.test.name)}</span>${c.learning.state === 'learning' ? `<small class="muted" style="margin-left:auto;font-weight:600">${c.learning.n}/20</small>` : ''}</a>`).join('')}</div>
    ${due.length ? `<div style="margin-top:10px;text-align:right"><button class="nrun" data-notrun-panel="${esc(g.machine.id)}">Not run today (all ${due.length} due)</button></div>` : ''}</div>`;
}

function rail(m, today, fmt) {
  const db = R.db;
  let h = '';
  const rem = RV.reviewReminder(db, today);
  if (rem.card) {
    const cards = RV.testReviews(db, rem.card, R.evs(), RV.reviewFlags(db.lab));
    const flagged = cards.filter(c => c.flagged).length;
    const lotsN = RV.lotTargetChanges(db, rem.card).filter(c => c.kind === 'lot-new').length;
    const open = D.openStops(db, R.evs()).filter(s => s.check.runDate <= RV.monthEnd(rem.card)).length;
    const bits = [flagged ? plural(flagged, 'flagged test') : '', lotsN ? plural(lotsN, 'lot change') : '', open ? plural(open, 'open Stop') : ''].filter(Boolean);
    const things = flagged + lotsN + open;
    const started = !!R.review(rem.card);
    h += `<div class="card rcard revcard ${rem.overdue ? 'overdue' : ''}"><h3>${I('clip', 'sm')} ${esc(monthName(rem.card))} review is waiting</h3><p>${things ? `${plural(things, 'thing')} to look at before you sign: ${esc(bits.length > 1 ? bits.slice(0, -1).join(', ') + ' and ' + bits[bits.length - 1] : bits[0])}.` : `${plural(cards.length, 'test')} to look over; nothing is flagged.`}${rem.overdue ? ' Assessors expect each month to be reviewed and signed.' : ''}</p><a class="btn sec sm block" style="margin-top:12px" href="#/review/${esc(rem.card)}">${started ? 'Continue review' : 'Start review'} ${I('chev-r', 'sm')}</a></div>`;
  }
  const draft = db.meta.wizardDraft;
  if (draft && draft.tests && draft.tests.length) h += `<div class="card rcard resumecard"><h3>${I('flask', 'sm')} Finish setting up</h3><p>${esc(draft.tests.map(t => t.name).join(', '))} – saved at step ${(draft.step || 0) + 1} of 5.</p><a class="btn sec sm block" style="margin-top:12px" href="#/wizard">Resume set-up ${I('chev-r', 'sm')}</a></div>`;
  for (const t of m.ready.slice(0, 3)) h += `<div class="card rcard readycard"><div class="lot"><div class="ic">${I('target')}</div><div><h3>Your own targets are ready</h3><p>${esc(t.name)} has 20 accepted runs on this lot. Review the mean and SD and lock them in.</p><button class="linkbtn" style="margin-top:6px" data-lock="${esc(t.id)}">Review and lock in ${I('arrow-r', 'sm')}</button></div></div></div>`;
  for (const a of m.lotAlerts.slice(0, 3)) {
    const tests = (a.lot.testIds || []).map(id => R.test(id)).filter(Boolean);
    h += `<div class="card rcard lotcard ${a.expired ? 'expired' : ''}"><div class="lot"><div class="ic">${I('vial')}</div><div><h3>${a.expired ? 'Control lot has expired' : 'Control lot ends soon'}</h3><p>${esc([a.lot.brand, a.lot.product].filter(Boolean).join(' ') || 'Control')} lot ${esc(a.lot.lotNo || '–')} ${a.expired ? 'expired on' : 'expires on'} ${esc(fmtDate(a.lot.expiry, fmt))}${a.expired ? '' : ' (' + plural(a.daysLeft, 'day') + ')'}. ${a.expired ? 'Results are flagged until you set up the new lot.' : 'Set up the new lot early so you can overlap.'}</p><button class="linkbtn" style="margin-top:6px" data-newlot="${esc(tests[0] ? tests[0].id : '')}">New control lot ${I('arrow-r', 'sm')}</button></div></div></div>`;
  }
  const flags = db.meta.flags || {};
  const items = [
    ['Add your lab', !!db.lab, ''],
    ['Add your first test', D.activeTests(db).length > 0, '<a class="btn sec xs" href="#/wizard">Do it</a>'],
    ['Enter your first QC', db.checks.length > 0, '<button class="btn sec xs" data-enter="">Do it</button>'],
    ['Download a backup', !!flags.backupAt, '<a class="btn sec xs" href="#/settings/backup">Do it</a>'],
    ['Try the monthly report', !!flags.reportTried, '<a class="btn sec xs" href="#/reports">Do it</a>'],
  ];
  const done = items.filter(x => x[1]).length;
  if (done < items.length && !flags.checklistHidden) {
    h += `<div class="card rcard"><h3>Finish setting up</h3><p>${done} of ${items.length} done</p><div class="pbar" role="progressbar" aria-valuemin="0" aria-valuemax="${items.length}" aria-valuenow="${done}"><i style="width:${done / items.length * 100}%"></i></div>
      <ul class="ckl">${items.map(x => `<li class="${x[1] ? 'done' : ''}"><span class="cc">${x[1] ? I('check') : ''}</span>${x[0]}${x[1] ? '' : x[2]}</li>`).join('')}</ul>
      <button class="linkbtn" style="font-size:13px;margin-top:6px" data-hidecl>Hide this list</button></div>`;
  }
  if (!R.sandbox && !h) h += `<div class="card rcard"><h3>${I('shield', 'sm')} Your data</h3><p>${R.cloud ? 'Saved in your account and kept on this device for offline use. Download a backup for your own records now and then.' : 'Saved in this browser on this computer. Download a backup regularly.'}</p><a class="linkbtn" href="#/settings/backup" style="margin-top:6px">Backup ${I('arrow-r', 'sm')}</a></div>`;
  return h;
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
  main.querySelectorAll('[data-notrun]').forEach(b => b.onclick = async () => {
    const t = R.test(b.dataset.notrun);
    const reason = await askNotRun('Not run today: ' + t.name);
    if (!reason) return;
    const am = await amendReasonFor([today], '"Not run today"'); if (!am) return;
    await R.setNotRun(t.id, today, reason, am.reason); toast(t.name + ' marked as not run today'); ctx.render();
  });
  main.querySelectorAll('[data-notrun-panel]').forEach(b => b.onclick = async () => {
    const m = R.machine(b.dataset.notrunPanel);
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
