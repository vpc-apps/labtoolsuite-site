/* Lab QC – Settings: lab, staff, machines, tests & controls, rules & schedule (shifts, closed days),
   import CSV / beta data, backup & export, monthly report. */
import { R } from '../repo.js';
import * as D from '../domain.js';
import { QC } from '../engine.js';
import { esc, $, $$, fmtDate, localDate, monthShort, plural, uid, WEEKDAYS, initialsOf, browserTimeZone, dayOf } from '../util.js';
import { I, chip, toast, confirmBox, askReason, openModal, whyLink, friendlyError, fieldError } from '../ui.js';
import { ensureOperator } from './operator.js';
import { readV1 } from '../store.js';
import { monthsWithData, reportHtml, printReport } from '../report.js';
import { maybeTour } from './help.js';
import { signOutFlow, deleteAccountFlow, offerCard, bringInFlow, progressBox } from './cloud.js';
import { removeLocalCopy, v1ToV2 } from '../repo.js';
import { amendReasonFor } from '../lock.js';
import { reviewFlags, REVIEW_FLAG_DEFAULTS, reviewMonths, reviewOf, isSigned } from '../review.js';
import { printAssessor } from '../assessor.js';
import { staffPage } from './staff.js';
import { auditPage } from './audit.js';
import { planPage, featureCard } from './plan.js';
import { auditCsv } from '../auditlog.js';

// Stage 2 #10: Reports is its own page (no Settings rail); Settings is grouped: Lab · People · Analysers & tests · Rules · Data · Plan · Account
const ALL_SECTIONS = [
  ['lab', 'building', 'Lab', 'Lab'], ['staff', 'users', 'People', 'People'], ['machines', 'cpu', 'Machines', 'Analysers & tests'], ['tests', 'flask', 'Tests & controls', 'Analysers & tests'],
  ['rules', 'calendar', 'Rules & schedule', 'Rules'], ['import', 'upload', 'Import', 'Data'], ['backup', 'database', 'Backup & export', 'Data'], ['audit', 'history', 'Audit log', 'Data'], ['plan', 'spark', 'Plan & billing', 'Plan'], ['account', 'user', 'Account', 'Account'], ['about', 'info', 'About & privacy', 'Account'],
  ['reports', 'file', 'Reports', null],
];
// settings only an admin or supervisor may change (the security rules refuse the rest; the page says so)
const MANAGED = ['lab', 'machines', 'tests', 'rules'];
// the "Why?" help topic of each section (screens/help.js)
const SECTION_HELP = { lab: 'labsettings', staff: 'members', machines: 'machines', tests: 'rules', rules: 'schedule', import: 'import', backup: 'backup', audit: 'audit', reports: 'review', account: 'account', plan: 'plan', about: 'backup' };

export function render(main, params, ctx) {
  // Account: signed-in users, and the no-account sample lab (to invite sign-up). Not in the local test mode.
  // Technicians do not see pricing (Plan & billing) – Stage 2 #6.
  const tech = R.cloud && !R.sandbox && R.role() === 'technician';
  const SECTIONS = ALL_SECTIONS.filter(s => (s[0] !== 'account' || R.cloud || R.sampleOnly) && !(tech && s[0] === 'plan'));
  const sec = SECTIONS.some(s => s[0] === params.sec) ? params.sec : 'lab';
  const title = SECTIONS.find(s => s[0] === sec)[2];
  if (sec === 'reports') {
    main.innerHTML = `<div class="pg"><div class="pg-head"><div><div class="pg-meta">${I('file', 'sm')}Monthly</div><h1 class="pg-t">Reports</h1></div><div class="acts"><a class="btn sec" href="#/review">${I('clip', 'sm')}Review &amp; sign</a></div></div><div id="setBody" class="reports-body"></div></div>`;
  } else {
    const nav = SECTIONS.filter(s => s[3]);
    let grp = '';
    main.innerHTML = `<div class="pg"><div class="pg-head"><div><div class="pg-meta">${I('sliders', 'sm')}Settings</div><h1 class="pg-t">${esc(title)}</h1></div>
      <label class="sr" for="secSel">Section</label><select class="inp" id="secSel" style="max-width:260px;display:none">${nav.map(s => `<option value="${s[0]}" ${s[0] === sec ? 'selected' : ''}>${esc(s[3])} · ${s[2]}</option>`).join('')}</select></div>
    <div class="set-grid"><nav class="set-nav" aria-label="Settings sections">${nav.map(s => { const h = s[3] !== grp && s[3] !== s[2] ? `<span class="set-h">${esc(s[3])}</span>` : ''; grp = s[3]; return h + `<a href="#/settings/${s[0]}" class="${s[0] === sec ? 'on' : ''}" ${s[0] === sec ? 'aria-current="page"' : ''}>${I(s[1], 'sm')}${s[2]}</a>`; }).join('')}</nav><div id="setBody"></div></div></div>`;
    const ss = $('#secSel', main);
    if (window.matchMedia('(max-width:760px)').matches) ss.style.display = '';
    ss.onchange = () => ctx.go('settings/' + ss.value);
  }
  const body = $('#setBody', main);
  ({ lab, staff: staffPage, machines, tests, rules, import: importSec, backup, audit: auditPage, reports, account, plan: planPage, about })[sec](body, ctx, params);
  if (MANAGED.includes(sec) && !R.canManage()) {
    body.insertAdjacentHTML('afterbegin', `<div class="note grey" style="margin-bottom:14px">${I('lock')}<span>Only an admin or supervisor can change these settings. Your role: technician – you can enter QC, record fixes and mark “not run”.</span></div>`);
    $$('input,select,textarea,button:not([data-why])', body).forEach(x => { x.disabled = true; });
    $$('a.btn[href="#/wizard"]', body).forEach(x => x.remove());
  }
}

/* ---------- account (cloud) ---------- */
// Only the person who created the lab can delete it (security review C1); everyone else can only leave.
const isLabOwner = () => !!(R.home && R.home.uid && R.home.ownerUid === R.home.uid);
function account(body, ctx) {
  if (!R.cloud) {
    body.innerHTML = `<div class="card set-card"><h2>Save your own lab</h2><p class="help">You are looking at the sample lab without an account. Create a free account to set up your own lab: it is saved in your account and works on the bench PC and your phone, even offline.</p>
      <div class="row" style="margin-top:14px"><a class="btn pri" href="/signup/">${I('user', 'sm')}Create a free account</a><a class="btn sec" href="/login/">Log in</a></div></div>`;
    return;
  }
  const u = R.user || {};
  const how = u.providers && u.providers.includes('google.com') ? (u.providers.includes('password') ? 'Google, and email + password' : 'Google') : 'Email and password';
  const role = { admin: 'Admin', supervisor: 'Supervisor', technician: 'Technician' }[R.home && R.home.role] || '–';
  body.innerHTML = `<div class="card set-card"><h2>Your account</h2>
      <dl class="acct">
        <div><dt>Email</dt><dd><b>${esc(u.email || '–')}</b> ${u.emailVerified || !u.providers.includes('password') ? chip('pass', 'Confirmed', 'sm') : chip('warn', 'Not confirmed yet', 'sm')}</dd></div>
        <div><dt>Signs in with</dt><dd>${esc(how)}</dd></div>
        <div><dt>Role in ${esc(R.lab ? R.lab.name : 'this lab')}</dt><dd>${esc(role)}</dd></div>
        <div><dt>Plan</dt><dd>${esc(R.planInfo().label)}${R.planInfo().isBeta ? ' (beta)' : R.planInfo().isTrial ? ' (trial)' : ''} · <a class="linkbtn" href="#/settings/plan" style="min-height:24px">Plan & billing</a></dd></div>
      </dl>
      ${!u.emailVerified && u.providers.includes('password') ? `<div class="row" style="margin-top:12px"><button class="btn sec sm" data-verify-resend>${I('mail', 'sm')}Send the confirmation email again</button><button class="btn ghost sm" data-verify-check>I have confirmed it</button></div>` : ''}
      ${u.providers.includes('password') ? `<p class="help" style="margin-top:12px">Forgot your password or want a new one? <a class="linkbtn" href="/reset-password/?email=${encodeURIComponent(u.email || '')}">Reset it by email</a></p>` : ''}</div>
    <div class="card set-card"><h2>Sign out</h2><p class="help">On a shared bench PC, sign out when you finish. Your lab stays in your account; this browser's offline copy is removed.</p>
      <button class="btn sec" id="signOut">${I('logout', 'sm')}Sign out</button></div>
    ${isLabOwner() && R.lab ? deleteLabCard() : ''}
    ${isLabOwner() || !R.home || !R.home.labId
    ? `<div class="card set-card danger-zone"><h2>Delete account and lab data</h2><p class="help">Deletes your account and your lab <b>${esc(R.lab ? R.lab.name : '')}</b> with all its tests, QC results, fixes and audit log. This cannot be undone; download a backup first.</p>
      ${R.deleteLabProblem() ? `<div class="note warn" style="margin:10px 0" id="delBlocked">${I('users')}<span>${esc(R.deleteLabProblem())} <a class="linkbtn" href="#/settings/staff">People</a></span></div>` : ''}
      <button class="btn dangerl" id="delAcct" ${R.deleteLabProblem() ? 'disabled' : ''}>${I('trash', 'sm')}Delete account and lab data</button></div>`
    : `<div class="card set-card danger-zone"><h2>Leave this lab and delete my account</h2><p class="help">Deletes your sign-in and removes you from <b>${esc(R.lab ? R.lab.name : '')}</b>. The lab and all its records stay with the person who created it; only they can delete the lab.</p>
      <button class="btn dangerl" id="delAcct">${I('trash', 'sm')}Leave this lab and delete my account</button></div>`}`;
  $('#signOut', body).onclick = () => signOutFlow();
  $('#delAcct', body).onclick = () => deleteAccountFlow(downloadBackup);
  const dl = $('#delLab', body); if (dl) dl.onclick = () => deleteLabFlow();
}
/* FIX_BATCH #13: the owner deletes this one lab and keeps the account (typed confirmation in the page, no browser dialog). */
function deleteLabCard() {
  const why = R.deleteLabProblem();
  return `<div class="card set-card danger-zone" id="delLabCard"><h2>Delete this lab</h2><p class="help">Deletes <b>${esc(R.lab.name)}</b> with all its tests, QC results, fixes, reviews and audit log. Your account stays: you can then start a new lab or join another one. This cannot be undone; download a backup first.</p>
    ${why ? `<div class="note warn" style="margin:10px 0">${I('users')}<span>${esc(why)} <a class="linkbtn" href="#/settings/staff">People</a></span></div>` : ''}
    <button class="btn dangerl" id="delLab" ${why ? 'disabled' : ''}>${I('trash', 'sm')}Delete this lab…</button></div>`;
}
async function deleteLabFlow() {
  const why = R.deleteLabProblem(); if (why) { toast(why, 'err', 8000); return; }
  const name = (R.lab && R.lab.name) || '';
  const n = R.db.checks.filter(c => !c.deleted).length;
  const v = await openModal({
    title: 'Delete ' + name + '?', wide: true, alert: true,
    body: `<p style="margin-bottom:10px">This permanently deletes the lab <b>${esc(name)}</b>: ${plural(R.db.tests.length, 'test')}, ${plural(n, 'QC check')}, fixes, targets, reviews and the audit log. Your account is kept.</p>
      <div class="note warn" style="margin:12px 0">${I('triangle')}<span>This cannot be undone. Download a backup first if you may need these records (for example for an assessment).</span></div>
      ${R.planNeedsCancel() ? `<div class="note info" style="margin:12px 0" id="dlPlan">${I('lock')}<span>Your paid plan is cancelled first, so you are not charged again. If that cannot be done, nothing is deleted.</span></div>` : ''}
      <button type="button" class="btn sec sm" id="dlBackup">${I('download', 'sm')}Download a backup first</button>
      <div class="field" style="margin-top:16px"><label for="dlType">Type the lab name <b>${esc(name)}</b> to confirm</label><input class="inp" id="dlType" autocomplete="off" spellcheck="false"></div>
      <p class="help" id="dlErr" style="color:var(--stop);margin-top:8px" hidden>Type the lab name exactly as shown.</p>`,
    actions: [{ label: 'Cancel', cls: 'sec', value: 'cancel' }, { label: 'Delete the lab', cls: 'danger', value: 'ok', id: 'dlGo' }],
    onOpen: el => { el.querySelector('#dlBackup').onclick = () => downloadBackup(); },
    validate: el => { const ok = el.querySelector('#dlType').value.trim().toLowerCase() === name.trim().toLowerCase(); el.querySelector('#dlErr').hidden = ok; if (!ok) el.querySelector('#dlType').classList.add('bad'); return ok; },
    // the deletion runs inside the dialog: busy state, cannot be closed, error shown here (owner feedback 12-18)
    busyLabel: 'Deleting…', busyText: 'Deleting… this can take up to a minute. Please keep this page open.', stayOpen: true,
    run: async (el, st) => {
      if (!navigator.onLine) throw Object.assign(new Error('Deleting needs an internet connection. Connect and try again.'), { plain: true });
      R.signingOut = true;
      try { await R.deleteThisLab((d, t) => st.set(d, t)); }
      catch (e) { R.signingOut = false; throw e; }
      st.text('The lab is deleted. Opening the start page…'); st.set(0, 0);
      return 'ok';
    },
    runError: e => e.plain ? e.message : 'Could not delete the lab: ' + friendlyError(e) + ' Try again; it continues where it stopped.',
  });
  if (v !== 'ok') return;
  location.replace('/app/?labdeleted=1#/welcome');
}
async function downloadBackup() {
  try {
    const data = await R.exportAll();
    download('labqc-backup-' + localDate() + (R.sandbox ? '-sample' : '') + '.json', JSON.stringify(data, null, 1), 'application/json');
    await R.setFlag('backupAt', new Date().toISOString());
    toast('Backup downloaded');
  } catch (e) { toast('Could not make the backup: ' + (e.code || e.message), 'err', 6000); }
}

/* ---------- lab ---------- */
function lab(body, ctx) {
  const L = R.lab;
  body.innerHTML = `<div class="card set-card"><h2>Lab details</h2><p class="help">Shown on reports and at the top of the app.</p>
    <div class="grid2"><div class="field"><label for="lName">Lab name</label><input class="inp" id="lName" value="${esc(L.name)}"></div>
    <div class="field"><label for="lCtry">Country</label><select class="inp" id="lCtry">${D.COUNTRIES.map(c => `<option value="${c.id}" ${c.id === L.country ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
    <div class="field"><label for="lFmt">Date format</label><select class="inp" id="lFmt">${[['DMY', 'DD-MM-YYYY'], ['MDY', 'MM/DD/YYYY'], ['YMD', 'YYYY-MM-DD']].map(([v, n]) => `<option value="${v}" ${L.dateFormat === v ? 'selected' : ''}>${n} (${fmtDate(localDate(), v)})</option>`).join('')}</select></div>
    <div class="field"><label for="lUnits">Default units for new tests</label><select class="inp" id="lUnits"><option value="conv" ${L.units !== 'SI' ? 'selected' : ''}>Conventional (mg/dL)</option><option value="SI" ${L.units === 'SI' ? 'selected' : ''}>SI (mmol/L)</option></select></div>
    <div class="field"><label for="lType">Kind of lab</label><select class="inp" id="lType">${D.LAB_TYPES.map(([v, n]) => `<option value="${v}" ${L.labType === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
    <div class="field"><label for="lTz">Time zone</label><select class="inp" id="lTz">${tzOptions(L.timeZone || browserTimeZone())}</select><span class="help">“Today”, sign-off dates and fix dates use this zone, wherever the computer is.</span></div></div>
    <div class="row" style="margin-top:16px"><button class="btn pri" id="lSave">Save lab details</button></div></div>`;
  $('#lSave', body).onclick = async () => {
    const n = Object.assign({}, L, { name: $('#lName', body).value.trim() || L.name, country: $('#lCtry', body).value, dateFormat: $('#lFmt', body).value, units: $('#lUnits', body).value, labType: $('#lType', body).value, timeZone: $('#lTz', body).value || L.timeZone || '' });
    await R.saveLab(n); toast('Lab details saved'); ctx.render();
  };
}

function tzOptions(cur) {
  let zones = [];
  try { zones = Intl.supportedValuesOf('timeZone'); } catch (e) { zones = []; }
  if (cur && !zones.includes(cur)) zones = [cur].concat(zones);
  if (!zones.length) zones = [cur || 'UTC'];
  return zones.map(z => `<option value="${esc(z)}" ${z === cur ? 'selected' : ''}>${esc(z.replace(/_/g, ' '))}</option>`).join('');
}

/* ---------- machines ---------- */
function machines(body, ctx) {
  const ms = R.db.machines;
  body.innerHTML = `<div class="card set-card"><h2>Machines <a class="btn sec sm" href="#/wizard">${I('plus', 'sm')}Add a test or machine</a></h2><p class="help">Analysers and instruments. New machines are added with the set-up wizard.</p>
    <div class="list">${ms.map(m => `<div class="li"><span class="av" style="border-radius:10px;background:var(--teal-t);color:var(--teal)">${I('cpu', 'sm')}</span><div><b>${esc(m.name)}</b><small>${esc([m.maker, m.model].filter(Boolean).join(' ') || '–')} · ${plural(D.testsOfMachine(R.db, m.id).length, 'test')}</small></div><div class="acts"><button class="btn sec xs" data-ren="${esc(m.id)}">${I('pen', 'sm')}Rename</button></div></div>`).join('') || '<p class="muted">No machines yet.</p>'}</div></div>`;
  $$('[data-ren]', body).forEach(b => b.onclick = async () => {
    const m = R.machine(b.dataset.ren);
    const v = await openModal({ title: 'Rename machine', body: `<div class="field"><label for="mN">Name shown on Today</label><input class="inp" id="mN" value="${esc(m.name)}"></div>`, actions: [{ label: 'Cancel', cls: 'sec', value: 'cancel' }, { label: 'Save', cls: 'pri', value: 'ok' }], collect: el => el.querySelector('#mN').value.trim() });
    if (!v || v === 'cancel') return;
    await R.saveMachine(Object.assign({}, m, { name: v })); ctx.render();
  });
}

/* ---------- tests & controls ---------- */
function tests(body, ctx, params) {
  const db = R.db, fmt = R.fmt();
  const focus = params.q && params.q.test;
  const ms = db.machines.filter(m => db.tests.some(t => t.machineId === m.id));
  body.innerHTML = `<div class="card set-card"><h2>Tests & controls <a class="btn sec sm" href="#/wizard">${I('plus', 'sm')}Add tests</a></h2><p class="help">Rule set, schedule and allowable error per test. Control lots and targets are on each test's page.</p></div>
    ${ms.map(m => `<div class="mh" style="margin-top:18px">${I('cpu', 'sm')}${esc(m.name)}</div>${db.tests.filter(t => t.machineId === m.id).sort((a, b) => (a.order || 0) - (b.order || 0)).map(t => testRow(t, fmt, focus === t.id)).join('')}`).join('') || '<p class="muted">No tests yet.</p>'}`;
  $$('[data-tsave]', body).forEach(b => b.onclick = async () => {
    const t = Object.assign({}, R.test(b.dataset.tsave)), box = b.closest('[data-tbox]');
    const rs = box.querySelector('[data-rs].on').dataset.rs;
    const rules = $$('[data-rl].on', box).map(x => x.dataset.rl);
    if (rs === 'custom' && !rules.length) { const f = box.querySelector('[data-rl]'); if (f) fieldError(f, 'Choose at least one rule', { after: f.parentElement }); else toast('Choose at least one rule', 'err'); return; }
    const sct = box.querySelector('[data-sct].on').dataset.sct;
    const days = $$('[data-dy].on', box).map(x => +x.dataset.dy);
    if (sct === 'custom' && !days.length) { const f = box.querySelector('[data-dy]'); if (f) fieldError(f, 'Pick at least one day', { after: f.parentElement }); else toast('Pick at least one day', 'err'); return; }
    Object.assign(t, { allowNonPositive: !!box.querySelector('[data-f="np"]').checked, name: box.querySelector('[data-f="name"]').value.trim() || t.name, unit: box.querySelector('[data-f="unit"]').value.trim(), tea: box.querySelector('[data-f="tea"]').value.trim(), ruleset: R.can('perTestRules') ? rs : t.ruleset, rules: R.can('perTestRules') ? (rs === 'custom' ? rules : undefined) : t.rules, schedule: sct === 'custom' ? { type: 'custom', days } : { type: sct } });
    try { await R.saveTest(t); } catch (e) { toast(friendlyError(e), 'err', 7000); return; }
    toast(t.name + ' saved'); ctx.render();
  });
  $$('[data-rs]', body).forEach(b => b.onclick = () => { const box = b.closest('[data-tbox]'); $$('[data-rs]', box).forEach(x => x.classList.toggle('on', x === b)); box.querySelector('[data-custom-rules]').hidden = b.dataset.rs !== 'custom'; });
  $$('[data-rl]', body).forEach(b => b.onclick = () => b.classList.toggle('on'));
  $$('[data-sct]', body).forEach(b => b.onclick = () => { const box = b.closest('[data-tbox]'); $$('[data-sct]', box).forEach(x => x.classList.toggle('on', x === b)); box.querySelector('[data-days]').hidden = b.dataset.sct !== 'custom'; });
  $$('[data-dy]', body).forEach(b => b.onclick = () => b.classList.toggle('on'));
  $$('[data-arch]', body).forEach(b => b.onclick = async () => {
    const t = R.test(b.dataset.arch);
    if (t.archived) { await R.saveTest(Object.assign({}, t, { archived: false })); ctx.render(); return; }
    const r = await askReason({ title: 'Stop QC for ' + t.name + '?', text: 'The test disappears from Today and entry. All its results, charts and fixes are kept and can be brought back.', reasons: ['Test no longer offered', 'Moved to another machine'], okLabel: 'Archive test' });
    if (!r) return; await R.saveTest(Object.assign({}, t, { archived: true, archivedReason: r })); ctx.render();
  });
  if (focus) { const el = body.querySelector(`[data-tbox="${CSS.escape(focus)}"]`); if (el) setTimeout(() => el.scrollIntoView({ block: 'start' }), 30); }
}
function testRow(t, fmt, open) {
  const lot = D.currentLot(R.db, t.id), nl = lot ? lot.levels.length : 2;
  const rs = t.ruleset === 'custom' ? 'custom' : t.ruleset === 'two' || t.ruleset === 'three' ? t.ruleset : 'auto';
  const sc = D.scheduleOf(t);
  return `<details class="adv" data-tbox="${esc(t.id)}" ${open ? 'open' : ''} style="margin-top:8px"><summary><span>${esc(t.name)} <span class="muted" style="font-weight:500;font-size:13.5px">· ${esc(t.unit || '')} · ${esc(D.scheduleText(t, R.lab))} · ${esc(rs === 'auto' ? 'recommended rules' : rs === 'custom' ? 'custom rules' : rs === 'three' ? '3-level rules' : '2-level rules')}${lot ? ' · lot ' + esc(lot.lotNo || '–') : ''}${t.archived ? ' · archived' : ''}</span></span>${I('chev-d')}</summary><div>
    <div class="grid3"><div class="field"><label for="tn_${esc(t.id)}">Name</label><input class="inp" id="tn_${esc(t.id)}" data-f="name" value="${esc(t.name)}"></div><div class="field"><label for="tu_${esc(t.id)}">Unit</label><input class="inp" id="tu_${esc(t.id)}" data-f="unit" value="${esc(t.unit || '')}" ${D.testHasResults(R.db, t.id) ? `readonly aria-describedby="tul_${esc(t.id)}" data-locked="1"` : ''}>${D.testHasResults(R.db, t.id) ? `<span class="help" id="tul_${esc(t.id)}">${I('lock', 'xs')} Locked: this test has results in ${esc(t.unit || 'this unit')}. To use another unit, archive this test and add a new one (the history is kept).</span>` : ''}</div><div class="field"><label for="te_${esc(t.id)}">TEa % (optional)</label><input class="inp" id="te_${esc(t.id)}" data-f="tea" inputmode="decimal" value="${esc(t.tea || '')}"></div></div>
    <div class="subh">Rule set</div>${R.can('perTestRules') ? '' : `<p class="help rs-lock">${I('lock', 'xs')} Every test uses the recommended rules for its number of levels (all rules, 2 and 3 levels – free on every plan). A different rule set per test is part of Lab and Lab Plus. <a class="linkbtn" href="#/settings/plan" style="min-height:24px">See plans</a></p>`}<div class="seg"><button data-rs="auto" class="${rs === 'auto' ? 'on' : ''}" ${R.can('perTestRules') ? '' : 'disabled'}>Recommended (${nl >= 3 ? '3-level' : '2-level'})</button><button data-rs="two" class="${rs === 'two' ? 'on' : ''}" ${R.can('perTestRules') ? '' : 'disabled'}>2-level</button><button data-rs="three" class="${rs === 'three' ? 'on' : ''}" ${R.can('perTestRules') ? '' : 'disabled'}>3-level</button><button data-rs="custom" class="${rs === 'custom' ? 'on' : ''}" ${R.can('perTestRules') ? '' : 'disabled'}>Custom</button></div>
    <div class="cbgrid" data-custom-rules style="margin-top:10px" ${rs === 'custom' ? '' : 'hidden'}>${QC.ALL_RULES.map(x => `<button type="button" class="cb ${(t.rules || D.rulesFor(t, nl)).includes(x) ? 'on' : ''}" data-rl="${x}"><span class="tick">${I('check')}</span><b>${QC.RULES[x].label}</b>&nbsp;<span class="muted" style="font-size:13px">${esc(D.RULE_SENTENCES[x].split(' – ')[0])}</span></button>`).join('')}</div>
    <label class="agree np-opt"><input type="checkbox" data-f="np" id="np_${esc(t.id)}" ${t.allowNonPositive ? 'checked' : ''}><span><b>Can be zero or negative</b><br><span class="help">For tests such as base excess or anion gap. Values of 0 or below are then normal results, not a “Check value – decimal slip?”. Your SOP decides which tests need this.</span></span></label>
    <div class="subh">Schedule</div><div class="seg">${[['daily', 'Daily'], ['shift', 'Every shift'], ['weekly', 'Weekly'], ['custom', 'Custom days']].map(([v, n]) => `<button data-sct="${v}" class="${sc.type === v ? 'on' : ''}">${n}</button>`).join('')}</div>
    <div class="daysel" data-days ${sc.type === 'custom' ? '' : 'hidden'}>${[1, 2, 3, 4, 5, 6, 0].map(d => `<button data-dy="${d}" class="${(sc.days || []).includes(d) ? 'on' : ''}">${WEEKDAYS[d]}</button>`).join('')}</div>
    <div class="row" style="margin-top:16px"><button class="btn pri sm" data-tsave="${esc(t.id)}">Save ${esc(t.name)}</button><a class="btn sec sm" href="#/test/${esc(t.id)}">Lot & targets</a><button class="btn ghost sm" data-arch="${esc(t.id)}">${t.archived ? 'Bring back' : 'Archive'}</button></div></div></details>`;
}

/* ---------- rules & schedule: shifts, days off, closed days ---------- */
function rules(body, ctx) {
  const L = R.lab, fmt = R.fmt();
  const shifts = (L.shifts && L.shifts.length ? L.shifts : D.DEFAULT_SHIFTS).map(s => Object.assign({}, s));
  const closed = R.db.closedDays.slice().sort((a, b) => (a.date < b.date ? 1 : -1));
  body.innerHTML = `<div class="card set-card"><h2>QC rules ${whyLink('rules', '')}</h2><p class="help">Every test uses the recommended rules for its number of levels unless you change it in Tests & controls.</p>
      <ul class="rules-list">${QC.DEFAULT_RULES.map(x => `<li>${chip(QC.RULES[x].kind === 'warning' ? 'warn' : 'stop', QC.RULES[x].label, 'sm')}<span>${esc(D.RULE_SENTENCES[x])}</span></li>`).join('')}</ul><p class="help" style="margin-top:8px" data-fpr2>2 levels: expected false Stops on good runs ${esc(D.EXPECTED_FALSE_STOPS.two)}.</p>
      <p class="help" style="margin-top:8px" data-fpr3><b>3 levels:</b> 1-2s warning; 1-3s, 2of3-2s, R-4s and 9x (nine in a row on one side of the target, within each level) stop. If a 3-level run has only 2 levels, both beyond 2 SD on the same side is a 2-2s Stop. Expected false Stops on good runs ${esc(D.EXPECTED_FALSE_STOPS.three)} (the earlier set with 3-1s and 6x: ${esc(D.EXPECTED_FALSE_STOPS.threeV1)}). 3-1s and 6x can be added per test (custom rules) if your SOP needs them – more rules catch shifts sooner but stop more good runs.</p>
      <p class="help" style="margin-top:8px">Each run keeps the rules it was judged with: changing a rule set applies to new runs only, so signed months never change. Lab QC is for quantitative (numeric) tests; qualitative QC (positive/negative) is not supported yet.</p></div>
    <div class="card set-card" id="ownTgCard"><h2>Own targets</h2><p class="help">Lab QC offers your own mean and SD once a lot has this many accepted runs on this many different days. A few busy days give an SD that is too small. Your SOP decides; many labs use 20 runs on 20 days.</p>
      <div class="flagrow"><div class="field"><label for="oRuns">Runs at least</label><input class="inp" id="oRuns" type="number" min="10" max="100" step="1" value="${D.ownTargetNeed(R.db).runs}" ${R.canManage() ? '' : 'disabled'}></div><div class="field"><label for="oDays">On at least (different days)</label><input class="inp" id="oDays" type="number" min="1" max="100" step="1" value="${D.ownTargetNeed(R.db).days}" ${R.canManage() ? '' : 'disabled'}></div></div>
      <div class="row" style="margin-top:12px">${R.canManage() ? '<button class="btn pri sm" id="oSave">Save</button><button class="btn ghost sm" id="oReset">Use the defaults (20 runs, 10 days)</button>' : '<span class="help">Only an admin or supervisor can change these.</span>'}</div></div>
    <div class="card set-card" id="rvFlagsCard"><h2>Monthly review flags ${whyLink('review', '')}</h2><p class="help">In the monthly review a test card is flagged when its CV rose more than this much on last month, its mean moved more than this many SD, or the month's SD is far from the SD your limits are built on (limits too tight or too wide). A flagged test needs a note before it counts as reviewed.</p>
      <div class="flagrow"><div class="field"><label for="fCv">CV up by more than (%)</label><input class="inp" id="fCv" type="number" min="5" max="200" step="1" value="${reviewFlags(L).cvUpPct}" ${R.canManage() ? '' : 'disabled'}></div><div class="field"><label for="fMs">Mean moved more than (SD)</label><input class="inp" id="fMs" type="number" min="0.2" max="5" step="0.1" value="${reviewFlags(L).meanShiftSd}" ${R.canManage() ? '' : 'disabled'}></div>
        <div class="field"><label for="fSh">Month SD more than (× the target SD)</label><input class="inp" id="fSh" type="number" min="1.1" max="5" step="0.1" value="${reviewFlags(L).sdHigh}" ${R.canManage() ? '' : 'disabled'}></div><div class="field"><label for="fSl">Month SD less than (× the target SD)</label><input class="inp" id="fSl" type="number" min="0.1" max="0.9" step="0.05" value="${reviewFlags(L).sdLow}" ${R.canManage() ? '' : 'disabled'}></div></div>
      <div class="row" style="margin-top:12px">${R.canManage() ? '<button class="btn pri sm" id="fSave">Save flags</button><button class="btn ghost sm" id="fReset">Use the defaults (30%, 1 SD, 1.5× / 0.5×)</button>' : '<span class="help">Only an admin or supervisor can change these.</span>'}</div></div>
    <div class="card set-card"><h2>Shifts</h2><p class="help">Used to label each QC check and for tests run “every shift”. The shift is picked from the run time.</p>
      <div id="shRows">${shifts.map((s, i) => `<div class="row" style="margin-bottom:8px"><input class="inp" data-sn="${i}" value="${esc(s.name)}" style="max-width:200px" aria-label="Shift name"><input class="inp" type="time" data-ss="${i}" value="${esc(s.start)}" style="max-width:150px" aria-label="Start time"><button class="icon-btn" data-sdel="${i}" aria-label="Remove shift">${I('x')}</button></div>`).join('')}</div>
      <div class="row"><button class="btn sec sm" id="shAdd">${I('plus', 'sm')}Add shift</button><button class="btn pri sm" id="shSave">Save shifts</button></div></div>
    <div class="card set-card"><h2>Lab closed days ${whyLink('schedule', '')}</h2><p class="help">No QC is due on these days and they do not count as missed.</p>
      <div class="subh">Weekly day off</div><div class="daysel" id="wkOff">${[1, 2, 3, 4, 5, 6, 0].map(d => `<button data-off="${d}" class="${(L.closedWeekdays || []).includes(d) ? 'on' : ''}" aria-pressed="${(L.closedWeekdays || []).includes(d)}">${WEEKDAYS[d]}</button>`).join('')}</div>
      <div class="subh" style="margin-top:18px">Holidays and other closed days</div>
      <div class="row"><input class="inp" type="date" id="cdDate" style="max-width:190px" aria-label="Closed date"><input class="inp" id="cdReason" placeholder="Reason, e.g. Public holiday" style="max-width:260px" aria-label="Reason"><button class="btn pri sm" id="cdAdd">${I('plus', 'sm')}Add closed day</button></div>
      <div class="list" style="margin-top:10px">${closed.map(d => `<div class="li"><span class="av" style="border-radius:10px;background:#F1F5F9;color:var(--mut)">${I('calendar-x', 'sm')}</span><div><b>${esc(fmtDate(d.date, fmt))}</b><small>${esc(d.reason || 'Lab closed')}</small></div><div class="acts"><button class="btn ghost xs" data-cdel="${esc(d.id)}">${I('trash', 'sm')}Remove</button></div></div>`).join('') || '<p class="muted" style="margin-top:6px">No closed days added.</p>'}</div></div>`;
  const readShifts = () => $$('[data-sn]', body).map((n, i) => ({ id: shifts[i] ? shifts[i].id : uid(), name: n.value.trim() || 'Shift ' + (i + 1), start: $(`[data-ss="${i}"]`, body).value || '00:00' }));
  const fs = $('#fSave', body);
  if (fs) fs.onclick = async () => {
    const cv = Number($('#fCv', body).value), ms = Number($('#fMs', body).value), sh = Number($('#fSh', body).value), sl = Number($('#fSl', body).value);
    const bad = [[!(cv >= 5 && cv <= 200), '#fCv', 'Use 5–200%'], [!(ms >= 0.2 && ms <= 5), '#fMs', 'Use 0.2–5 SD'], [!(sh > 1 && sh <= 5), '#fSh', 'Use 1.1–5×'], [!(sl > 0 && sl < 1), '#fSl', 'Use 0.1–0.9×']].filter(x => x[0]);
    if (bad.length) { bad.slice().reverse().forEach(([, sel, msg], i) => fieldError($(sel, body), msg, { focus: i === bad.length - 1 })); return; }
    await R.saveLab(Object.assign({}, L, { reviewFlags: { cvUpPct: cv, meanShiftSd: ms, sdHigh: sh, sdLow: sl } })); toast('Review flags saved'); ctx.render();
  };
  const os = $('#oSave', body);
  if (os) os.onclick = async () => {
    const r = Math.round(Number($('#oRuns', body).value)), d = Math.round(Number($('#oDays', body).value));
    if (!(r >= 10 && r <= 100)) { fieldError($('#oRuns', body), 'Use 10–100 runs'); return; }
    if (!(d >= 1 && d <= 100) || d > r) { fieldError($('#oDays', body), d > r ? 'Not more days than runs' : 'Use 1–100 days'); return; }
    await R.saveLab(Object.assign({}, L, { ownTargets: { runs: r, days: d } })); toast('Own-target minimum saved'); ctx.render();
  };
  const orr = $('#oReset', body);
  if (orr) orr.onclick = async () => { const n = Object.assign({}, L); delete n.ownTargets; await R.saveLab(n); toast('Own targets: 20 runs on 10 days'); ctx.render(); };
  const fr = $('#fReset', body);
  if (fr) fr.onclick = async () => { const n = Object.assign({}, L); delete n.reviewFlags; await R.saveLab(n); toast('Review flags back to the defaults'); ctx.render(); };
  $('#shAdd', body).onclick = async () => { const s = readShifts(); s.push({ id: uid(), name: 'Shift ' + (s.length + 1), start: '12:00' }); await R.saveLab(Object.assign({}, L, { shifts: s })); ctx.render(); };
  $$('[data-sdel]', body).forEach(b => b.onclick = async () => { const s = readShifts(); if (s.length <= 1) { toast('Keep at least one shift', 'err'); return; } s.splice(+b.dataset.sdel, 1); await R.saveLab(Object.assign({}, L, { shifts: s })); ctx.render(); });
  $('#shSave', body).onclick = async () => { await R.saveLab(Object.assign({}, L, { shifts: readShifts() })); toast('Shifts saved'); ctx.render(); };
  $$('[data-off]', body).forEach(b => b.onclick = async () => { const d = +b.dataset.off; const s = new Set(L.closedWeekdays || []); s.has(d) ? s.delete(d) : s.add(d); await R.saveLab(Object.assign({}, L, { closedWeekdays: [...s] })); ctx.render(); });
  $('#cdAdd', body).onclick = async () => { const d = $('#cdDate', body).value; if (!d) { toast('Pick a date', 'err'); return; } if (R.db.closedDays.some(x => x.date === d)) { toast('That day is already closed', 'err'); return; } const am = await amendReasonFor([d], 'A closed day'); if (!am) return; await R.addClosedDay(d, $('#cdReason', body).value.trim(), am.reason); toast('Closed day added'); ctx.render(); };
  $$('[data-cdel]', body).forEach(b => b.onclick = async () => { const d = R.db.closedDays.find(x => x.id === b.dataset.cdel); const am = await amendReasonFor([d && d.date], 'Removing this closed day'); if (!am) return; await R.removeClosedDay(b.dataset.cdel, am.reason); ctx.render(); });
}

/* ---------- import ---------- */
function importSec(body, ctx) {
  const v1 = !R.sandbox && !R.cloud ? readV1() : null;
  const migrated = (R.db.meta.flags || {}).migratedFromV1;
  const offers = R.localOffers(true);
  body.innerHTML = `${offers.map(s => offerCard(s, 'settings')).join('')}${v1 && !migrated ? `<div class="card set-card"><h2>Beta data found</h2><p class="help">${v1.tests.length} tests and ${(v1.results || []).length} results from the earlier Lab QC beta are in this browser.</p>
      ${R.db.tests.length ? `<div class="note warn">${I('info')}<span>Beta data can be brought into an empty lab only. Download a backup of this lab first, then use “Delete all data on this computer” in Backup & export, and bring the beta data in from the Welcome screen.</span></div>` : `<button class="btn pri" id="bringIn">${I('download', 'sm')}Bring my beta data in</button>`}</div>` : ''}
    <div class="card set-card"><h2>Import QC results from CSV ${whyLink('import', '')}</h2><p class="help">Save your sheet as CSV with a header row: <code>date, test, level, value</code> and optionally <code>time, run, operator, comment, machine, lot</code>. Dates as DD-MM-YYYY, DD/MM/YYYY or YYYY-MM-DD.</p>
      ${R.db.tests.length ? '' : `<div class="note warn" style="margin-bottom:12px">${I('info')}<span>Set up your tests first – imported rows are matched to test and level names. <a class="linkbtn" href="#/wizard">Set up a test</a></span></div>`}
      <div class="field"><label for="csvFile">CSV file</label><input type="file" id="csvFile" accept=".csv,text/csv" class="inp" style="padding-top:10px"></div>
      <div class="field" style="margin-top:12px"><label for="csvText">…or paste the CSV</label><textarea class="inp" id="csvText" rows="6" placeholder="date,test,level,value,time,operator&#10;14-12-2026,Glucose,Normal,101.5,08:12,RK"></textarea></div>
      <div class="row" style="margin-top:12px"><button class="btn pri" id="csvGo">${I('eye', 'sm')}Check the rows</button></div><div id="csvOut" style="margin-top:12px" aria-live="polite"></div></div>
    ${lastImportCard()}`;
  $$('[data-bringin]', body).forEach(b => b.onclick = async e => { e.stopPropagation(); const src = offers.find(s => s.fp === b.dataset.bringin); if (src && await bringInFlow(src)) ctx.render(); });
  const bi = $('#bringIn', body);
  if (bi) bi.onclick = async () => { try { const db = await R.migrateFromV1({ name: R.lab ? R.lab.name : '', country: R.lab ? R.lab.country : 'IN' }); toast(`Beta data brought in: ${db.tests.length} tests, ${db.checks.length} QC checks`); ctx.go('today'); } catch (e) { toast(e.message, 'err', 6000); } };
  $('#csvFile', body).onchange = e => { const f = e.target.files[0]; if (f) f.text().then(t => { $('#csvText', body).value = t; }); };
  // FIX_BATCH #12: check → preview table → Import / Cancel; the last import can be undone
  $('#csvGo', body).onclick = () => {
    const out = $('#csvOut', body);
    const rows = QC.parseCSV($('#csvText', body).value || '');
    if (!rows.length) { out.innerHTML = `<div class="note warn">${I('info')}<span>No rows found. The first line must be the header.</span></div>`; return; }
    const r = D.importRows(R.db, rows, R.fmt());
    const fmt = R.fmt();
    const errs = r.errors.length ? `<div class="note warn" style="margin-top:10px">${I('info')}<span><b>${plural(r.errors.length, 'row')}</b> will be skipped:</span></div><ul class="help" style="margin-top:8px;list-style:disc;padding-left:20px">${r.errors.slice(0, 50).map(e => `<li>${esc(e)}</li>`).join('')}</ul>` : '';
    if (!r.checks.length) { out.innerHTML = `<div class="note warn">${I('info')}<span>Nothing to import: no row could be used.</span></div>${errs}`; return; }
    out.innerHTML = `<div class="note info">${I('eye')}<span><b>Preview: ${plural(r.checks.length, 'QC check')}</b> from ${plural(rows.length - r.errors.length, 'row')}. Nothing is saved until you press Import.</span></div>
      <div class="csvprev"><table><caption class="sr">Rows to import</caption><thead><tr><th scope="col">Date</th><th scope="col">Time</th><th scope="col">Test</th><th scope="col">Lot</th><th scope="col">Values</th><th scope="col">By</th></tr></thead><tbody>${r.preview.map(x => `<tr><td>${esc(fmtDate(x.date, fmt))}</td><td>${esc(x.time || '–')}</td><td>${esc(x.test)}${x.machine ? ' <span class="muted">· ' + esc(x.machine) + '</span>' : ''}</td><td>${esc(x.lot || '–')}</td><td>${esc(x.values.map(v => v.level + ': ' + v.value).join(' · '))}</td><td>${esc(x.operator || R.operator() || '–')}</td></tr>`).join('')}</tbody></table></div>
      ${errs}<div class="row" style="margin-top:12px"><button class="btn pri" id="csvImport">${I('upload', 'sm')}Import ${plural(r.checks.length, 'QC check')}</button><button class="btn sec" id="csvCancel">Cancel</button></div>`;
    $('#csvCancel', body).onclick = () => { out.innerHTML = `<p class="help">Import cancelled. Nothing was saved.</p>`; };
    $('#csvImport', body).onclick = async () => {
      if (r.checks.some(c => !c.operator) && !(await ensureOperator('Imported results'))) return;
      const am = await amendReasonFor(r.checks.map(c => c.runDate), 'Some imported rows'); if (!am) return;
      $('#csvImport', body).disabled = true;
      let res;
      try { res = await R.importChecks(r.checks, { amendReason: am.reason }); }
      catch (e) { $('#csvImport', body).disabled = false; toast(friendlyError(e), 'err', 7000); return; }
      toast(plural(res.n, 'QC check') + ' imported');
      importSec(body, ctx);
      $('#csvOut', body).innerHTML = `<div class="note info">${I('check-circle')}<span><b>${plural(res.n, 'QC check')}</b> imported${r.errors.length ? ` · ${plural(r.errors.length, 'row')} skipped` : ''}. You can undo this import below.</span></div>`;
    };
  };
  const ub = $('#undoImport', body);
  if (ub) ub.onclick = async () => {
    const li = R.flag('lastImport'); if (!li) return;
    if (!(await confirmBox('Undo the last import?', `The ${plural(li.n, 'QC check')} from that import are deleted with the reason “CSV import undone”. They stay on record as deleted, like any deleted result.`, 'Undo import', true))) return;
    if (!(await ensureOperator('Undoing an import'))) return;
    try { const n = await R.undoImport(li.id); toast(plural(n, 'imported result') + ' removed'); importSec(body, ctx); }
    catch (e) { toast(friendlyError(e), 'err', 7000); }
  };
}
function lastImportCard() {
  const li = R.flag('lastImport');
  if (!li || li.undoneAt) return '';
  const left = R.db.checks.filter(c => c.importId === li.id && !c.deleted).length;
  if (!left) return '';
  return `<div class="card set-card" id="lastImportCard"><h2>Last import</h2><p class="help">${plural(left, 'QC check')} imported on ${esc(fmtDate(dayOf(li.at), R.fmt()))}${li.by ? ' by ' + esc(li.by) : ''}.</p><button class="btn dangerl" id="undoImport">${I('undo', 'sm')}Undo this import</button></div>`;
}

/* ---------- backup & export ---------- */
function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
function backup(body, ctx) {
  const flags = R.db.meta.flags || {};
  const nChecks = R.db.checks.filter(c => !c.deleted).length;
  const cloud = R.cloud && !R.sandbox;
  const kept = R.localCopiesKept();
  const last = flags.backupAt ? ' Last backup: ' + esc(fmtDate(dayOf(flags.backupAt), R.fmt())) + '.' : '';
  body.innerHTML = `<div class="card set-card"><h2>Backup ${whyLink('backup', '')}</h2><p class="help">${cloud ? 'Your lab is saved in your account and kept on this device for offline use. A backup file is your own copy for your QC records – download one now and then (for example monthly).' : 'Your QC data is saved only in this browser on this computer. Download a backup regularly (for example weekly) and keep it with your QC records.'}${last}</p>
      <div class="row"><button class="btn pri" id="bkDown">${I('download', 'sm')}Download backup (.json)</button>${R.canManage() ? `<label class="btn sec" for="bkFile" style="cursor:pointer">${I('upload', 'sm')}Restore from backup</label>` : ''}<input type="file" id="bkFile" accept=".json,application/json" class="sr" ${R.canManage() ? '' : 'disabled'}></div>
      ${cloud ? `<p class="help" style="margin-top:10px">Restoring adds the records from a backup to this lab. Nothing in your account is deleted or overwritten.</p>` : ''}</div>
    <div class="card set-card"><h2>Export</h2><p class="help">For Excel or your records: one row per level per QC check, with targets, z, status, rules, operator and edits.</p>
      <div class="row"><button class="btn sec" id="csvDown">${I('download', 'sm')}Results as CSV (${nChecks})</button><button class="btn sec" id="auditDown">${I('history', 'sm')}Audit log as CSV${cloud ? '' : ' (' + R.db.auditLog.length + ')'}</button></div></div>
    ${kept.map(s => `<div class="card set-card"><h2>Copy on this computer</h2><p class="help">The data that was on this computer before you had an account (${s.name ? '“' + esc(s.name) + '”, ' : ''}${plural(s.tests, 'test')}) is already in your account. The old copy is still in this browser.</p><button class="btn sec" data-rmcopy="${esc(s.fp)}">${I('trash', 'sm')}Remove the copy from this computer</button></div>`).join('')}
    ${cloud ? `<div class="card set-card"><h2>Delete your lab</h2><p class="help">To delete your account together with all lab data, go to <a class="linkbtn" href="#/settings/account">Settings → Account</a>.</p></div>`
      : `<div class="card set-card danger-zone"><h2>Delete all data</h2><p class="help">Removes ${R.sandbox ? 'the sample lab' : 'every test, result and setting'} from this computer. Download a backup first.</p><button class="btn dangerl" id="wipe">${I('trash', 'sm')}Delete all data on this computer</button></div>`}`;
  $('#bkDown', body).onclick = async () => { await downloadBackup(); ctx.render(); };
  $('#csvDown', body).onclick = () => download('labqc-results-' + localDate() + '.csv', D.checksToCSV(R.db), 'text/csv');
  $('#auditDown', body).onclick = async () => {
    let log; try { log = await R.auditLog(); } catch (e) { toast('Could not read the audit log (' + (e.code || e.message) + '). Check the connection.', 'err', 6000); return; }
    // Stage A #15: server time, login (name, e-mail, uid) and "entered as" initials in every row
    download('labqc-audit-' + localDate() + '.csv', auditCsv(log, R.members() || {}), 'text/csv');
  };
  $$('[data-rmcopy]', body).forEach(b => b.onclick = async () => {
    const s = kept.find(x => x.fp === b.dataset.rmcopy); if (!s) return;
    if (!(await confirmBox('Remove the copy from this computer?', 'The data is already in your account, so nothing is lost. Only the old copy in this browser is removed.', 'Remove the copy'))) return;
    removeLocalCopy(s); toast('Removed from this computer'); ctx.render();
  });
  $('#bkFile', body).onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    let data; try { data = JSON.parse(await f.text()); } catch (x) { toast('This file is not a Lab QC backup', 'err'); return; }
    const isV1 = data && Array.isArray(data.tests) && !data.schema;
    if (!(data && (data.schema === 2 || isV1))) { toast('This file is not a Lab QC backup', 'err'); e.target.value = ''; return; }
    const from = `${data.lab ? ' of “' + esc(data.lab.name) + '”' : ''}${data.exportedAt ? ' from ' + esc(fmtDate(dayOf(data.exportedAt), R.fmt())) : ''}`;
    const ok = cloud
      ? await confirmBox('Restore this backup?', `The records in the backup${from} are added to this lab. Records already in your account are kept as they are; nothing is deleted. ${isV1 ? 'It is a beta backup and will be converted.' : ''}`, 'Add the backup')
      : await confirmBox('Restore this backup?', `Restoring <b>replaces all data</b> on this computer with the backup${from}. ${isV1 ? 'It is a beta backup and will be converted.' : ''}`, 'Replace and restore', true);
    if (!ok) { e.target.value = ''; return; }
    if (cloud && !navigator.onLine) { toast('Restoring needs an internet connection. Connect and try again.', 'err', 6000); e.target.value = ''; return; }
    const prog = cloud ? progressBox('Restoring your backup…', 'Please keep this page open.') : null;
    try {
      if (isV1) data = v1ToV2(data, R.lab || {});
      await R.importAll(data, prog ? (d, t) => prog.set(d, t) : undefined);
      if (prog) prog.close();
      toast('Backup restored'); ctx.go('today');
    } catch (x) { if (prog) prog.close(); toast('The backup could not be restored: ' + friendlyError(x), 'err', 8000); }
  };
  if ($('#wipe', body)) $('#wipe', body).onclick = async () => {
    const r = await askReason({ title: 'Delete all data?', text: 'This cannot be undone. Type the reason to confirm (kept nowhere – the data is gone).', reasons: ['Start again', 'Leaving Lab QC'], okLabel: 'Delete everything', danger: true });
    if (!r) return;
    if (R.sandbox) { await ctx.exitSandbox(); return; }
    await R.wipe(); toast('All data deleted from this computer'); ctx.go('welcome');
  };
}

/* ---------- reports ---------- */
function reports(body, ctx) {
  const ms = monthsWithData();
  const sel = ms[0];
  body.innerHTML = `<div class="card set-card"><h2>Monthly QC report</h2><p class="help">Statistics, Levey-Jennings charts, Stops with their corrective actions and the sign-off from the monthly review (paper lines when the month is not signed). In the print window choose “Save as PDF”.</p>
      <div class="row"><label class="sr" for="rpM">Month</label><select class="inp" id="rpM" style="max-width:240px">${ms.map(m => `<option value="${esc(m)}">${esc(monthShort(m))}</option>`).join('')}</select><button class="btn pri" id="rpGo">${I('printer', 'sm')}Download PDF / Print</button></div></div>
    <div class="card set-card"><h2>Assessor pack</h2><p class="help">One PDF for your assessor: a cover page with the sign-off from the monthly review, charts and statistics per test, every Stop with its fix record, lot and target changes with how the targets were set, amendments after sign-off and the formulas.</p>
      <div class="row"><label class="sr" for="apM">Month</label><select class="inp" id="apM" style="max-width:260px">${reviewMonths(R.db, R.today()).map(m => { const r = reviewOf(R.db, m); return `<option value="${esc(m)}">${esc(monthShort(m))}${isSigned(r) ? ' · signed' : ' · not signed'}</option>`; }).join('')}</select><button class="btn pri" id="apGo">${I('download', 'sm')}Assessor pack (PDF)</button><a class="btn sec" id="apRev" href="#/review">${I('clip', 'sm')}Monthly review</a></div>
      <p class="help" id="apNote" style="margin-top:8px"></p></div>
    <div class="card set-card" style="overflow:auto"><div class="eyebrow" style="margin-bottom:8px">Preview</div><div id="rpPrev" class="rp-screen"></div></div>`;
  // the preview's own title is a level-2 heading on this page (one h1 per screen)
  const prev = () => { const el = $('#rpPrev', body); el.innerHTML = reportHtml($('#rpM', body).value); el.querySelectorAll('h1').forEach(h => { const n = document.createElement('h2'); n.className = h.className + ' rp-h1'; n.innerHTML = h.innerHTML; h.replaceWith(n); }); };
  $('#rpM', body).onchange = prev;
  $('#rpGo', body).onclick = () => printReport($('#rpM', body).value);
  const apNote = () => { const m = $('#apM', body).value; const r = reviewOf(R.db, m); $('#apRev', body).href = '#/review/' + m; $('#apNote', body).textContent = isSigned(r) ? 'Signed – the sign-off block is filled from the review.' : 'Not signed yet – the pack says “Not signed”. Review and sign the month first for a complete pack.'; };
  $('#apM', body).onchange = apNote; apNote();
  $('#apGo', body).onclick = () => printAssessor($('#apM', body).value);
  prev();
}

/* ---------- about ---------- */
function about(body, ctx) {
  body.innerHTML = `<div class="card set-card"><h2>Your data and privacy</h2><p>${R.cloud && !R.sandbox
    ? 'Lab QC stores QC values, lab settings and staff initials and names – never patient data. Your lab is saved in your account in Google Cloud Firestore (Mumbai, India) and on this device for offline use. Only members of your lab can read it. Sign-in is handled by Firebase Authentication. Feedback you send and anonymous milestones (for example “first QC entered”, as a date) help us improve Lab QC; they contain no QC values.'
    : R.sampleOnly ? 'This is the sample lab: practice data kept only in this browser. Nothing is sent to an account.'
    : 'Lab QC stores QC values, lab and staff initials – never patient data. In this mode everything is saved in this browser on this computer; nothing is uploaded.'}</p>
    <p class="help" style="margin-top:8px"><a class="linkbtn" href="/legal/privacy/" target="_blank" rel="noopener">Privacy policy</a> · <a class="linkbtn" href="/security/" target="_blank" rel="noopener">Security</a> · <a class="linkbtn" href="/legal/terms/" target="_blank" rel="noopener">Terms</a></p></div>
    <div class="card set-card"><h2>Help</h2><div class="row"><button class="btn sec sm" data-why="today">Today</button><button class="btn sec sm" data-why="entry">Entering QC</button><button class="btn sec sm" data-why="verdicts">Pass, Warning, Stop</button><button class="btn sec sm" data-why="rules">The rules</button><button class="btn sec sm" data-why="targets">Targets</button><button class="btn sec sm" data-why="fixes">Fix steps</button><button class="btn sec sm" data-why="charts">Charts</button></div>
      <button class="btn ghost" id="tourAgain" style="margin-top:10px">${I('play', 'sm')}Show the quick tour again</button></div>
    <div class="card set-card"><h2>About</h2><p class="help">Lab QC · Lab Tool Suite · a VPC Apps product · support@vpcapps.net</p><p class="help" style="margin-top:8px">Lab QC helps you record and review internal quality control. It is not a medical device, does not make a laboratory accredited and does not replace your lab's SOP or your quality manager's judgement. Rules follow the widely published multirule approach (Westgard-style rules). Westgard Rules is a trademark of Westgard QC, Inc.; Lab QC is not affiliated with Westgard QC.</p></div>`;
  $('#tourAgain', body).onclick = () => { ctx.go('today'); setTimeout(() => maybeTour(true), 200); };
}
