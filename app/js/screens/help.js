/* Lab QC – built-in help: one help drawer per topic (the ? buttons), and a 3-step first-visit tour (skippable). */
import { openDrawer, I } from '../ui.js';
import { ljSvg } from '../chart.js';
import { device } from '../store.js';
import { $ } from '../util.js';
import { QC } from '../engine.js';
import { RULE_SENTENCES } from '../domain.js';

const pic = (pts, extra = {}) => `<div class="pic">${ljSvg(Object.assign({ W: 380, H: 170, pts: pts.map(z => ({ z, s: Math.abs(z) > 3 ? 'stop' : Math.abs(z) > 2 ? 'warn' : 'pass' })), mean: 100, sd: 3, pad: { l: 40, r: 40, t: 10, b: 10 } }, extra))}</div>`;

export const HELP = {
  today: { title: 'Today', html: `<p><b>Today</b> lists every test that needs QC today, grouped by machine. The most urgent work is at the top: <b>Stop</b> first, then <b>Due</b>, then Warning, Resolved and Pass.</p>
    <h3>Statuses</h3><ul><li><b>Due</b> – QC not entered yet today (or this week for weekly tests).</li><li><b>Pass</b> – QC accepted.</li><li><b>Warning</b> – one result outside 2 SD; no rejection rule broken, QC accepted. Watch the next run.</li><li><b>Stop</b> – QC rejected. Follow your SOP and use Fix steps.</li><li><b>Resolved</b> – a Stop was fixed and a repeat was accepted.</li><li><b>Learning</b> – no targets yet, so results are recorded but not checked.</li></ul>
    <h3>“QC done on N of M lab days”</h3><p>Counts this month's lab days where every scheduled test had QC (or was marked “Not run today”). Closed days and weekly tests are handled, so a weekly lab is never shown as “missed”.</p>
    <h3>Not run today</h3><p>Use it when a test was not run (machine down, no samples, reagent out). It is recorded with the reason, so your records stay complete.</p>` },
  entry: { title: 'Entering QC', html: `<p>Type each control level's result. The <b>gauge</b> shows where the value sits: <b>within 2 SD</b>, <b>2–3 SD</b> or <b>beyond 3 SD</b>.</p>
    <p>The <b>Preview</b> line above Save runs the full rule check on this run <i>plus your earlier results</i>, so what you see before saving is exactly the verdict you get after saving – including rules that need history, such as 2-2s or 10x.</p>
    ${pic([0.4, -0.6, 0.9, -0.2, 2.3, 2.4], { latest: true })}
    <h3>Labels</h3><ul><li><b>Target</b> – the expected mean for this control level and lot.</li><li><b>Warning line</b> – target ± 2 SD.</li><li><b>Stop line</b> – target ± 3 SD.</li></ul>
    <h3>Keyboard</h3><p>Press <b>Enter</b> to move to the next level; on the last level Enter saves. On a phone use the <b>Next ▸</b> button. A decimal comma (101,5) is accepted.</p>
    <h3>Entered by</h3><p>Pick the initials of the person who ran the QC. The choice is remembered on this device.</p>
    <h3>Entering a past result?</h3><p>Change the date and time. Lab QC keeps both the run time and when it was typed, and always checks the rules in run-time order.</p>` },
  verdicts: { title: 'Pass, Warning and Stop', html: `<p>Lab QC uses Westgard-style multirules. The plain sentence comes first and the rule code in brackets.</p>
    <ul><li><b>Pass</b> – “QC accepted … Continue per your lab's SOP.”</li><li><b>Warning (1-2s)</b> – one result is outside 2 SD but no rejection rule is broken. QC is accepted; watch the next run.</li><li><b>Stop</b> – a rejection rule is broken. “Per your SOP, hold patient results until QC is resolved.”</li></ul>
    <p>Lab QC never tells you to release or hold patient results by itself – your lab's SOP decides. It records what happened and what you did.</p>` },
  rules: { title: 'The QC rules', html: `<p>Each rule looks for a typical error pattern. One-off (random) errors: <b>1-3s</b> and <b>R-4s</b>. Drift or shift (systematic) errors: <b>2-2s</b>, <b>4-1s</b>, <b>10x</b> and, for 3 levels, <b>2of3-2s</b> and <b>9x</b>.</p>
    <ul>${QC.ALL_RULES.map(r => `<li><b>${QC.RULES[r].label}</b> – ${RULE_SENTENCES[r]}</li>`).join('')}</ul>
    <p>With 3 control levels the 3-level rule set is chosen automatically: 1-3s, 2of3-2s, R-4s and 9x (within each level). It stops about 2% of good runs, like the 2-level set (about 1.5%). The older 3-level set with 3-1s and 6x stopped about 11% of good runs – staff who see daily false Stops learn to ignore them. If a 3-level run has only 2 levels, both beyond 2 SD on the same side is a 2-2s Stop.</p>
    <p>Each run keeps the rules it was judged with. Changing a test's rules applies to new runs only, so signed months never change. Lab QC is for quantitative (numeric) tests only.</p>` },
  learning: { title: 'Not evaluated: no QC limits yet', html: `<p>A test with no target values cannot be checked: there is nothing to compare with. Lab QC records the results and shows <b>“Not evaluated”</b>. Such a run cannot be accepted and does not count as QC done. Use your SOP's interim limits (bottle insert, or the old lot) before reporting patients.</p>
    <p>To start checking from day one, add the <b>bottle insert range</b>. For a new lot, run it next to the old lot (<b>crossover</b>): the old lot decides while the new one collects data. After <b>20 runs on at least 10 different days</b> (Settings → Rules) Lab QC offers to lock in your own targets, calculated from your accepted runs; values beyond 3 SD are shown so you can keep or leave them out, with a reason.</p>
    <p>If you set up a new lot with “learn using the old lot's CV”, Lab QC sets a provisional target after 10 runs: the mean of those runs, with the SD from the old lot's CV.</p>` },
  targets: { title: 'Where target values come from', html: `<h3>Bottle insert</h3><p>Type the mean and the low–high range printed on the insert. If the range is ±2 SD, the SD is (high − low) ÷ 4; if it is ±3 SD, (high − low) ÷ 6. Lab QC shows the maths. Insert ranges are wide (they cover many labs), so these are <b>temporary targets</b> – switch to your own after 20 runs on 10 or more days.</p>
    ${pic([0.3, -0.6, 0.9, -0.2, 1.3, 0.1, -1.1, 0.5])}
    <h3>Learn from your runs</h3><p>Your own mean and SD from at least 20 runs, ideally over 20 or more days, are the best targets. Until then results are not evaluated – that is why we recommend adding the insert range too.</p>
    <h3>A new lot: crossover</h3><p>A new control lot has different values from the old one, so Lab QC never copies the old lot's mean. Start the new lot <b>side by side</b>: enter both lots in the same run for 2 to 4 weeks. The old lot decides; the new lot's results are recorded without a verdict. Then <b>Switch to the new lot</b> proposes its mean and SD from the crossover runs (and compares its CV with the old lot's). You can also use the old lot's CV with the new lot's first runs.</p>
    <h3>Edit targets</h3><p>Every change needs a reason and is kept in the history. Past results keep the target that applied when they were run, unless you choose to correct results already entered.</p>` },
  lots: { title: 'Control lots and expiry', html: `<p>Each control lot has a lot number, an expiry date and its own targets. Use <b>New control lot</b> on a test page when you open a new lot; a dashed line marks the change on the chart.</p>
    <p>Lab QC warns 30 days before expiry. An expired lot never blocks saving – the tech already ran the control – but you are asked for a reason and the point is flagged on the chart and in reports.</p>
    <p><b>Crossover:</b> a new lot can run next to the current one. Until you switch, the current lot's results decide and the new lot's results are recorded only.</p>
    <p><b>Tip:</b> avoid changing the control lot on the same day as a reagent lot.</p>` },
  fixes: { title: 'Fix steps after a Stop', html: `<p>Fix steps record what you checked and did after a Stop, for your assessor:</p>
    <ul><li><b>What happened</b> – the rule, with the point circled. One-off errors (1-3s, R-4s) are usually a bubble, a bad vial or pipetting. Drift or shift (2-2s, 4-1s, 10x…) points to calibration, reagent or a control that is going off.</li><li><b>Cause and action</b> – the checklist, ordered by the most likely cause, plus the cause you found (or “not found” and what you ruled out) and the action you took. Both are required.</li><li><b>Repeat QC</b> – entered right there and linked to the Stop. Repeating without fixing anything rarely helps.</li><li><b>Patients</b> – were patient results reported since the last accepted QC? Required. The look-back window is filled in for you; if yes, record how many were re-tested, corrected reports and who was told.</li><li><b>Close</b> – after an accepted repeat (or a reason), the person your SOP names authorises testing to resume (in a team: a supervisor or admin) and the Stop becomes <b>Resolved</b>.</li></ul>
    <p>Several Stops in a row on one test with no accepted run in between are one ongoing problem: they share one fix record.</p>` },
  charts: { title: 'Levey-Jennings charts', html: `<p>Each point is one control result. The green line is the target; the shaded bands are within 2 SD (blue-grey), 2–3 SD (amber) and beyond 3 SD (red).</p>
    ${pic([0.2, -0.5, 0.7, -1.1, 0.3, 2.4, 0.1, -3.4, 0.4], { marks: [{ at: 5, label: 'New lot', kind: 'lot' }] })}
    <ul><li>● Pass · ▲ Warning · ✕ Stop · ◆ not evaluated (no QC limits).</li><li>A dashed line marks a new control lot or a target change. Each point is placed against the target that applied when it was run.</li><li>Tap or hover a point for its value, its distance in SD, the rule and a link to the fix record.</li><li>Statistics leave out rejected runs (they stay on the chart), as recommended for QC statistics.</li></ul>` },
  schedule: { title: 'Schedules and closed days', html: `<p>Choose how often each test is run: <b>Daily</b>, <b>Every shift</b>, <b>Weekly</b> or on <b>custom days</b>. Today and the monthly count follow the schedule, so a weekly vet lab is never shown as “missed”.</p><p>Add <b>lab closed days</b> (holidays) and a weekly day off in Settings → Rules & schedule.</p>` },
  edit: { title: 'Correcting a saved result', html: `<p>Typos happen. Edit a result from the test page or right after saving. A <b>reason is required</b>, the old value stays in the result's history and the change is in the audit log.</p><p>Deleting works the same way: the result is kept on record as deleted, with the reason, and no longer counts in charts or rules.</p>` },
  backup: { title: 'Your data and backups', html: `<p>Your lab is saved <b>in your account</b> (Google Cloud, Mumbai) and kept on this device, so Lab QC keeps working offline. Changes sync when you are back online; the dot next to the lab name shows the state. No patient data is needed or stored.</p><ul><li>Download a <b>backup</b> now and then (for example monthly) and keep it with your QC records.</li><li>On a shared bench PC, sign out when you finish (Settings → Account).</li><li>Data from the earlier version on this computer moves into your account with one click (Settings → Import).</li><li>The sample lab is practice data kept only in this browser.</li></ul>` },
  import: { title: 'Importing from Excel or CSV', html: `<p>Save your sheet as CSV with a header row. Required columns: <code>date, test, level, value</code>. Optional: <code>time, run, operator, comment, machine, lot</code>.</p><p>Dates as DD-MM-YYYY, DD/MM/YYYY or YYYY-MM-DD. Test names must match your tests; levels can be the level name (Normal), “Level 1” or “L1”. Rows of the same test, date, time and run become one QC check. Rows already in Lab QC are skipped.</p>` },
  sample: { title: 'The sample lab', html: `<p>The sample lab is a practice lab with made-up data, so you can try everything: entering QC, a Stop and its fix, charts and reports.</p><p>It is kept completely separate from your own lab and is deleted when you exit. A violet ribbon shows while you are in it.</p>` },
  review: { title: 'Monthly review and sign-off', html: `<p>Assessors ask for evidence that QC was <b>reviewed every month</b>. Review walks you through it in four steps and keeps your place, so you can stop and come back on any device.</p>
    <ol class="help-ol"><li><b>Overview</b> – QC done on how many lab days (closed days and schedules respected), Pass / Warning / Stop counts and the Stops that are still open.</li><li><b>Tests</b> – one card per test: small charts per level and the CV this month against last month. A flag appears when the CV rose more than 30% or the mean moved more than 1 SD (you can change both in Settings → Rules &amp; schedule). Mark each card <b>Looks fine</b> or add a note.</li><li><b>Lot changes</b> – new control lots and target changes, with how the targets were set.</li><li><b>Sign</b> – the reviewer, the date and an optional comment. You can sign with open Stops: they are listed and carried into next month's review. If the reviewer also entered most of the month's QC, the sign-off records it.</li></ol>
    <p><b>Locked month.</b> After signing, results can still be entered, corrected or back-dated into the month – nothing is ever refused – but each change asks for a reason and is shown as <b>Amended after sign-off</b>. Only an admin can unlock a signed month, with a reason that is kept.</p>
    <p><b>Assessor pack.</b> From the signed review or Reports: a PDF with a cover page, the sign-off, charts and statistics per test, each Stop with its fix record, lot and target changes and the formulas.</p>` },

  labsettings: { title: 'Lab details', html: `<p>The lab name appears on reports and at the top of the app. The <b>country</b> sets the date format (DD-MM-YYYY, MM/DD/YYYY or YYYY-MM-DD) and the default units for new tests (mg/dL or mmol/L); you can change both. “Kind of lab” is only used for presets such as common tests.</p><p>Only an admin or supervisor can change these settings.</p>` },
  machines: { title: 'Machines', html: `<p>Each analyser or instrument is a machine. Today groups tests by machine, and each machine has its own control lots. Add a machine with the set-up wizard (“Add a test or machine”); rename it here.</p><p>The Free plan includes 1 machine, Lab 3 and Lab Plus unlimited. A limit only stops adding a new machine – the ones you have keep working.</p>` },
  account: { title: 'Your account', html: `<p>You sign in with your email and password, or with Google. Your lab is saved in your account and on this device for offline use.</p><ul><li><b>Shared bench PC:</b> sign out when you finish; this browser's offline copy is removed.</li><li><b>Forgot your password?</b> Reset it by email.</li><li><b>Delete account and lab data</b> removes the lab and everything in it – download a backup first.</li></ul><p>Staff who join a lab with a code have their own account; leaving a lab keeps the account.</p>` },
  members: { title: 'Staff logins, roles and join codes', html: `<p>In a lab with an account, each person can sign in with <b>their own login</b>. Their <b>role</b> decides what they can change:</p>
    <ul><li><b>Technician</b> – enters QC, records fixes and “not run”. Cannot change targets, tests, lots or settings.</li><li><b>Supervisor</b> – also changes tests, lots and targets, and reviews and signs the month.</li><li><b>Admin</b> – also invites staff, changes roles, removes people and looks after the plan.</li></ul>
    <h3>Inviting someone</h3><p>An admin creates a <b>join code</b> in Settings → People (valid for 7 days, for one person or several). The person signs up or logs in, chooses <b>Join an existing lab</b> on the welcome screen and types the code. The role comes with the code, so nobody can pick their own role.</p>
    <h3>Shared bench PC</h3><p>Staff without a login can still be picked as <b>Entered by</b> – the operator list works on every plan.</p>
    <p>The person who created the lab always stays an admin. Anyone else can leave the lab; what they entered stays, with their initials, in the records and the audit log.</p>` },
  audit: { title: 'The audit log', html: `<p>Every change in Lab QC is recorded: who (initials and, in an account, the login), when, and what changed – results added, edited or deleted with their reason, targets, lots, sign-offs, amendments, roles and join codes.</p>
    <p>Entries can never be changed or deleted, not even by an admin. In an account, the server also stamps each entry with the login and the server time.</p>
    <p>The <b>Audit log</b> page (Lab and Lab Plus; open to every lab during the beta) lets you search and filter it. On every plan you can download it as CSV in Backup & export, and it is part of every backup.</p>` },
  plan: { title: 'Plans, limits and the beta', html: `<p><b>Free</b> includes 1 machine, 15 tests and 1 staff login, with every QC rule, charts, fix steps, reports, import and backups. <b>Lab</b> and <b>Lab Plus</b> add machines, staff logins, a different rule set per test, in-app sign-off with month lock and the audit log view.</p>
    <h3>Limits never block your daily QC</h3><p>A limit only stops adding a <b>new</b> machine, test or staff login. Daily QC, editing, charts, history and export always work – also when a lab is over a limit.</p>
    <h3>After a plan change</h3><p>Staff logins beyond the new plan become read-only after a 14-day grace period. Signed months stay signed. Nothing is deleted.</p>
    <h3>The beta</h3><p>During the beta every lab gets all Lab Plus features for free, until the date shown in Settings → Plan & billing. Founding-lab prices apply after the beta.</p>` },
  operators: { title: 'Staff and operators', html: `<p>Add the initials of everyone who runs QC. On each device you pick who is entering; every QC check, edit and fix is stamped with those initials. This works on every plan and needs no separate login.</p>` },
};

export function openWhy(topic) {
  const h = HELP[topic] || HELP.today;
  return openDrawer(h.title, h.html + `<p class="help" style="margin-top:22px">Lab QC helps you record and review internal QC. It is not a medical device and does not replace your lab's SOP or your quality manager's judgement.</p>`);
}

/* ---------- 3-step tour ---------- */
const STEPS = [
  { sel: '[data-tour="due"]', t: 'This is what is due today', p: 'Every test that needs QC today, grouped by machine. The most urgent work is at the top.' },
  { sel: '[data-tour="enter"]', t: 'Tap to enter results', p: 'Type each level. The gauge and the preview tell you Pass, Warning or Stop before you save.' },
  { sel: '[data-tour="fixes"]', t: 'Stops come here', p: 'After a Stop, guided fix steps record what you checked, the repeat and patient impact.' },
];
export function maybeTour(force) {
  if (!force && device.get('tourDone', false)) return;
  if (!force && !(location.hash === '' || location.hash.startsWith('#/today'))) return;
  setTimeout(() => runTour(), 350);
}
export function runTour() {
  if (document.querySelector('.tour-pop') || document.querySelector('.sheet,.modal,.drawer')) return;
  const firstEl = document.querySelector(STEPS[0].sel);
  if (!firstEl) return;
  let i = 0;
  const hole = document.createElement('div'); hole.className = 'tour-hole';
  const pop = document.createElement('div'); pop.className = 'tour-pop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Quick tour');
  document.body.append(hole, pop);
  const end = () => { hole.remove(); pop.remove(); window.scrollTo(0, 0); device.set('tourDone', true); window.removeEventListener('resize', place); document.removeEventListener('keydown', key, true); };
  const key = e => { if (e.key === 'Escape') end(); };
  document.addEventListener('keydown', key, true);
  const target = () => { const els = [...document.querySelectorAll(STEPS[i].sel)].filter(x => x.offsetParent !== null); return els[0]; };
  function place() {
    const el = target();
    if (!el) { if (i < STEPS.length - 1) { i++; place(); } else end(); return; }
    let r = el.getBoundingClientRect();
    if (r.top < 60 || r.bottom > window.innerHeight - 220) { window.scrollTo(0, Math.max(0, window.scrollY + r.top - 120)); r = el.getBoundingClientRect(); }
    const pad = 6;
    Object.assign(hole.style, { left: (r.left - pad) + 'px', top: (r.top - pad) + 'px', width: (r.width + pad * 2) + 'px', height: (r.height + pad * 2) + 'px' });
    pop.innerHTML = `<div class="eyebrow">Quick tour · ${i + 1} of ${STEPS.length}</div><h3>${STEPS[i].t}</h3><p>${STEPS[i].p}</p>
      <div class="row"><button class="btn ghost sm" data-skip-tour>Skip tour</button><div class="dots">${STEPS.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('')}</div><button class="btn pri sm" data-next-tour>${i === STEPS.length - 1 ? 'Done' : 'Next'} ${I('chev-r', 'sm')}</button></div>`;
    const pw = Math.min(340, window.innerWidth - 24);
    let left = Math.min(Math.max(12, r.left), window.innerWidth - pw - 12);
    let top = r.bottom + 14;
    if (top + 190 > window.innerHeight) top = Math.max(12, r.top - 200);
    Object.assign(pop.style, { left: left + 'px', top: top + 'px' });
    pop.querySelector('[data-skip-tour]').onclick = end;
    pop.querySelector('[data-next-tour]').onclick = () => { if (i >= STEPS.length - 1) end(); else { i++; place(); } };
    pop.querySelector('[data-next-tour]').focus();
  }
  window.addEventListener('resize', place);
  place();
}
