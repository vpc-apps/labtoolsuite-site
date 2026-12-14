/* Lab QC app – boot, hash router and app shell (desktop sidebar, phone bottom bar). */
import { R } from './repo.js';
import { esc, $, $$, initialsOf, monthName } from './util.js';
import { I, iconSprite, logoMark, logo, toast, openModal } from './ui.js';
import { openStops } from './domain.js';
import { openWhy, maybeTour } from './screens/help.js';
import { openEntry } from './screens/entry.js';
import * as Today from './screens/today.js';
import * as Welcome from './screens/welcome.js';
import * as Wizard from './screens/wizard.js';
import * as Fixes from './screens/fixes.js';
import * as Charts from './screens/charts.js';
import * as TestPage from './screens/testpage.js';
import * as Settings from './screens/settings.js';
import * as More from './screens/more.js';
import * as Grid from './screens/grid.js';
import * as MonthReview from './screens/monthreview.js';
import { reviewReminder } from './review.js';
import { buildSample } from './sample.js';
import { loadFirebase, currentUser, loginUrl, isLocalHost } from './fb.js';
import { FirestoreStore, findLabId } from './firestore_store.js';
import { userInfo, verifyBanner, resendVerification, checkVerified, openFeedback, bringInFlow, dismissOffer } from './screens/cloud.js';
import { localDate } from './util.js';
import { seatBanner } from './screens/plan.js';
import { ROLE_LABEL } from './members.js';

const ROUTES = {
  today: { s: Today, nav: 'today', title: 'Today' },
  enter: { s: Today, nav: 'enter', title: 'Enter QC' },
  fixes: { s: Fixes, nav: 'fixes', title: 'Fixes' },
  fix: { s: Fixes, nav: 'fixes', title: 'Fix steps' },
  charts: { s: Charts, nav: 'charts', title: 'Charts' },
  test: { s: TestPage, nav: 'charts', title: 'Test' },
  grid: { s: Grid, nav: 'enter', title: 'Grid entry' },
  settings: { s: Settings, nav: 'settings', title: 'Settings' },
  reports: { s: Settings, nav: 'reports', title: 'Reports', sec: 'reports' },
  review: { s: MonthReview, nav: 'review', title: 'Review' },
  more: { s: More, nav: 'more', title: 'More' },
  help: { s: More, nav: 'help', title: 'Help' },
  wizard: { s: Wizard, full: true, title: 'Add a test' },
  welcome: { s: Welcome, full: true, title: 'Welcome' },
};

export function parseHash() {
  const h = (location.hash || '#/today').replace(/^#\/?/, '');
  const [path, qs] = h.split('?');
  const parts = path.split('/').filter(Boolean);
  const q = Object.fromEntries(new URLSearchParams(qs || ''));
  return { name: parts[0] || 'today', id: parts[1] ? decodeURIComponent(parts[1]) : null, sub: parts[2] || null, q };
}
export function go(path) { const h = '#/' + path.replace(/^#?\/?/, ''); if (location.hash === h) render(); else location.hash = h; }

const ctx = {
  go, render: () => render(),
  openEntry: (testId, opts) => openEntry(ctx, testId, opts),
  why: topic => openWhy(topic),
  enterSandbox: async () => { await R.enterSandbox(buildSample); go('today'); toast('Sample lab opened – practice data only'); },
  exitSandbox: async () => {
    if (R.sampleOnly) { location.href = '/app/'; return; }   // no account: back to the app entry (log in or sign up)
    await R.exitSandbox(); go(R.lab ? 'today' : 'welcome'); toast('Sample lab closed. Back to your own lab.');
  },
};

/* ---------- sync state (cloud) ---------- */
let online = typeof navigator === 'undefined' || navigator.onLine !== false;
function syncState() {
  if (R.sandbox) return { cls: 'sbx', t: 'Sample lab · practice data' };
  if (!R.cloud) return { cls: '', t: 'Saved on this computer' };
  const n = (R.home && R.home.pending) || 0;
  if (!online) return { cls: 'off', t: n ? `Offline · ${n} ${n === 1 ? 'change' : 'changes'} to sync` : 'Offline · changes will sync', short: n ? 'Offline · ' + n : 'Offline' };
  if (n) return { cls: 'busy', t: 'Saving…' };
  return { cls: 'ok', t: 'Saved in your account' };
}
function updateSync() {
  const s = syncState();
  document.querySelectorAll('[data-sync]').forEach(el => { el.textContent = s.t; el.dataset.state = s.cls; });
  document.querySelectorAll('[data-syncdot]').forEach(el => { el.dataset.state = s.cls; el.setAttribute('aria-label', s.t); el.title = s.t; });
  document.querySelectorAll('[data-sync-short]').forEach(el => { el.textContent = s.short || ''; el.dataset.state = s.cls; });
}

function sidebar(nav, stopsN, rvDue) {
  const it = (id, ic, t, extra = '', path) => `<a class="nv ${nav === id ? 'on' : ''}" href="#/${path || id}" ${nav === id ? 'aria-current="page"' : ''}>${I(ic)}${t}${extra}</a>`;
  const lab = R.lab || { name: 'My lab' };
  const op = R.operator();
  return `<aside class="sb" aria-label="Main navigation">${logo('Lab QC')}
    <a class="labsw ${R.sandbox ? 'sbx' : ''}" href="#/settings/lab"><span class="av">${esc(initialsOf(lab.name).slice(0, 2) || 'L')}</span><span><b>${esc(lab.name)}</b><small class="sync" data-sync data-state="${syncState().cls}">${esc(syncState().t)}</small></span></a>
    <div class="sbh">DAILY</div>${it('today', 'home', 'Today')}<a class="nv ${nav === 'enter' ? 'on' : ''}" href="#/enter" data-enter-nav>${I('plus')}Enter QC</a>${it('fixes', 'wrench', 'Fixes', stopsN ? `<span class="bdg" aria-label="${stopsN} open">${stopsN}</span>` : '').replace('<a ', '<a data-tour="fixes" ')}
    <div class="sbh">WEEKLY · MONTHLY</div>${it('charts', 'chart', 'Charts')}${it('review', 'clip', 'Review', rvDue ? `<span class="dot" role="img" aria-label="${esc(rvDue)}" title="${esc(rvDue)}"></span>` : '')}${it('reports', 'file', 'Reports')}
    <div class="grow"></div>${it('settings', 'sliders', 'Settings')}${it('help', 'help', 'Help')}<a class="nv" href="#" data-feedback>${I('note')}Feedback</a>
    <div class="me"><div class="av">${esc(op || '?')}</div><div><b>${op ? esc(op) : 'Who is entering?'}</b><small>${op ? 'Entering QC' : 'Pick your initials'}</small></div><button data-op>Change</button></div></aside>`;
}
function bottomBar(nav, stopsN, rvDue) {
  const it = (id, ic, t, extra = '', path) => `<a class="${nav === id ? 'on' : ''}" href="#/${path || id}" ${nav === id ? 'aria-current="page"' : ''}>${I(ic, 'lg')}${t}${extra}</a>`;
  return `<nav class="bb" aria-label="Main navigation">${it('today', 'home', 'Today')}${it('fixes', 'wrench', 'Fixes', stopsN ? `<span class="bdg">${stopsN}</span>` : '').replace('<a ', '<a data-tour="fixes" ')}<a href="#/enter" aria-label="Enter QC" data-enter-nav data-tour="enter"><span class="plus">${I('plus')}</span></a>${it('charts', 'chart', 'Charts')}${it('more', 'more', 'More', rvDue ? `<span class="dot" role="img" aria-label="${esc(rvDue)}"></span>` : '')}</nav>`;
}
function deletingBanner() {
  if (!R.cloud || R.sandbox || !R.home || !R.home.deleting) return '';
  return `<div class="vbanner del" role="alert">${I('triangle')}<span><b>Deleting this lab was started but did not finish.</b> The lab is frozen: new entries are not saved. Finish in Settings → Account.</span><span class="vb-acts"><a class="btn danger xs" href="#/settings/account">Finish deleting</a></span></div>`;
}
function ribbon() {
  if (!R.sandbox) return '';
  if (R.sampleOnly) return `<div class="ribbon" role="note">${I('spark', 'sm')}<b>SAMPLE LAB</b><span class="rb-l">– practice data, nothing is saved to an account</span><a class="btn rb-cta" href="/signup/">${I('user', 'sm')}<span class="rb-long">Create a free account to save your own lab</span><span class="rb-short">Create free account</span></a><button class="btn rb-x" data-exit-sandbox aria-label="Exit sample lab">${I('logout', 'sm')}<span class="rb-long">Exit</span></button></div>`;
  return `<div class="ribbon" role="note">${I('spark', 'sm')}<b>SAMPLE LAB</b><span class="rb-l">– practice data, never mixed with your own lab</span><button class="btn" data-exit-sandbox>${I('logout', 'sm')}Exit sample lab</button></div>`;
}

let current = null;
let enterOpenedFor = null;   // #/enter opens the entry sheet once per visit, not on every re-render
export function render() {
  const r = parseHash();
  // first run: no lab yet → Welcome (the sample lab always has one)
  if (!R.lab && r.name !== 'welcome') { go('welcome'); return; }
  const route = ROUTES[r.name] || ROUTES.today;
  if (current && current.leave) { try { current.leave(); } catch (e) { /* ignore */ } }
  if (r.name === 'review' && r.id && !/^\d{4}-\d{2}$/.test(r.id)) r.id = null;
  const app = $('#app');
  document.body.classList.toggle('has-ribbon', R.sandbox);
  const stopsN = R.lab ? openStops(R.db, R.evs()).length : 0;
  const rem = R.lab ? reviewReminder(R.db, R.today()) : {};
  const rvDue = rem.overdue ? monthName(rem.card) + ' is not signed yet' : '';
  if (route.full) {
    app.innerHTML = ribbon() + verifyBanner() + '<div id="main"></div>';
  } else {
    const lab = R.lab || {};
    const ss = syncState();
    app.innerHTML = ribbon() + deletingBanner() + seatBanner() + verifyBanner() + `<div class="app">${sidebar(route.nav, stopsN, rvDue)}<div class="app-main">
      <header class="mtop">${logoMark(30)}<div class="ttl">${esc(route.title)}<small>${esc(lab.name || '')}</small></div><span class="sp"></span>${R.cloud && !R.sandbox ? `<span class="syncpill" data-sync-short data-state="${ss.cls}" aria-hidden="true">${esc(ss.short || '')}</span><span class="syncdot" data-syncdot data-state="${ss.cls}" role="img" aria-label="${esc(ss.t)}" title="${esc(ss.t)}"></span>` : ''}
      <button class="icon-btn" data-go="help" aria-label="Help">${I('help')}</button><button class="av" data-op aria-label="Who is entering QC">${esc(R.operator() || '?')}</button></header>
      <main id="main" tabindex="-1"></main>${bottomBar(route.nav, stopsN, rvDue)}</div></div>`;
  }
  document.title = route.title + ' · Lab QC';
  current = route.s;
  const main = $('#main');
  try { route.s.render(main, Object.assign({}, r, { sec: r.name === 'reports' ? 'reports' : r.id }), ctx); }
  catch (e) { console.error(e); main.innerHTML = `<div class="pg"><div class="note stop">${I('triangle')}<span>Something went wrong showing this page: ${esc(e.message)}</span></div></div>`; }
  if (r.name === 'enter' && enterOpenedFor !== location.hash) { enterOpenedFor = location.hash; setTimeout(() => ctx.openEntry(r.id || null, { fromNav: true }), 0); }
  if (!route.full) maybeTour();
}

export async function pickOperator() {
  const staff = R.db.staff.filter(s => s.active !== false);
  const cur = R.operator();
  const body = `<p class="muted" style="margin-bottom:12px">Every QC check is stamped with these initials. Saved on this device only – each bench PC remembers its own.</p>
    <div class="ops" id="opPick">${staff.map(s => `<button class="op ${s.initials === cur ? 'on' : ''}" data-i="${esc(s.initials)}" title="${esc(s.name || s.initials)}">${esc(s.initials)}</button>`).join('')}</div>
    <div class="field" style="margin-top:14px"><label for="opNew">Add initials</label><div class="row"><input id="opNew" class="inp" style="max-width:140px;text-transform:uppercase" maxlength="4" placeholder="e.g. RK"><input id="opName" class="inp" style="max-width:220px" placeholder="Name (optional)" aria-label="Name (optional)"></div></div>`;
  let chosen = cur;
  const v = await openModal({
    title: 'Who is entering QC?', body,
    actions: [{ label: 'Cancel', cls: 'sec', value: 'cancel' }, { label: 'Use these initials', cls: 'pri', value: 'ok' }],
    onOpen: el => el.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { chosen = b.dataset.i; el.querySelectorAll('[data-i]').forEach(x => x.classList.toggle('on', x === b)); el.querySelector('#opNew').value = ''; }),
    collect: el => ({ ini: el.querySelector('#opNew').value.trim(), name: el.querySelector('#opName').value.trim() }),
  });
  if (!v || v === 'cancel') return;
  if (v.ini) { const s = await R.addStaff(v.ini, v.name); chosen = s.initials; }
  if (chosen) { R.setOperator(chosen); toast('Entering as ' + chosen); render(); }
}

/* ---------- global events ---------- */
document.addEventListener('click', async e => {
  const t = e.target;
  const g = t.closest('[data-go]'); if (g) { e.preventDefault(); go(g.dataset.go); return; }
  const w = t.closest('[data-why]'); if (w) { e.preventDefault(); openWhy(w.dataset.why); return; }
  const en = t.closest('[data-enter]'); if (en) { e.preventDefault(); ctx.openEntry(en.dataset.enter || null); return; }
  if (t.closest('[data-enter-nav]')) { e.preventDefault(); ctx.openEntry(null, { fromNav: true }); return; }
  if (t.closest('[data-op]')) { e.preventDefault(); pickOperator(); return; }
  if (t.closest('[data-exit-sandbox]')) { e.preventDefault(); ctx.exitSandbox(); return; }
  if (t.closest('[data-reload]')) { location.reload(); return; }
  if (t.closest('[data-feedback]')) { e.preventDefault(); openFeedback(); return; }
  if (t.closest('[data-verify-resend]')) { e.preventDefault(); resendVerification(); return; }
  if (t.closest('[data-verify-check]')) { e.preventDefault(); checkVerified(render); return; }
  const bi = t.closest('[data-bringin]');
  if (bi) { e.preventDefault(); const src = R.localOffers().find(s => s.fp === bi.dataset.bringin); if (src && await bringInFlow(src)) render(); return; }
  const ol = t.closest('[data-offer-later]');
  if (ol) { e.preventDefault(); dismissOffer(ol.dataset.offerLater); toast('OK. You can bring it in later from Settings → Import.'); render(); return; }
  if (t.closest('[data-skip]')) { const m = $('#main'); if (m) { m.setAttribute('tabindex', '-1'); m.focus(); } return; }
});
window.addEventListener('hashchange', () => { if (!/^#\/enter/.test(location.hash)) enterOpenedFor = null; render(); window.scrollTo(0, 0); });
window.addEventListener('unhandledrejection', e => { console.error(e.reason); toast((e.reason && e.reason.message) || 'Something went wrong', 'err', 5000); });

/* ---------- boot ----------
   /app/?sample=1  → the sample lab, no account needed (nothing leaves the browser)
   /app/?local=1   → (localhost only, for tests) the P1 lab on this computer
   /app/           → signed-in users: their lab in the cloud. Signed out → /login/?next=/app/ */
function screen(html) { $('#app').innerHTML = `<div class="bootscr">${logo('Lab QC')}${html}</div>`; }
function fatal(title, text, btn) { screen(`<div class="card bootcard"><h1>${esc(title)}</h1><p class="muted">${text}</p><div class="row" style="margin-top:16px">${btn || '<button class="btn pri" data-reload>Try again</button>'}</div></div>`); }

async function openCloud() {
  screen('<p class="muted bootmsg">Opening your lab…</p>');
  let fb;
  try { fb = await loadFirebase(true); }
  catch (e) { console.warn(e); fatal('Lab QC could not start', 'The sign-in service could not be reached. Check the internet connection and try again.'); return false; }
  const user = await currentUser(fb);
  if (!user) { location.replace(loginUrl(location.pathname + location.hash)); return false; }
  R.fb = fb; R.user = userInfo(user);
  let labId;
  try { labId = await findLabId(fb.F, fb.db, user.uid); }
  catch (e) {
    if (e.code === 'offline-first-open') { fatal('You are offline', 'This device has not opened your lab before, so there is no offline copy yet. Connect to the internet once; after that Lab QC also works offline here.'); return false; }
    throw e;
  }
  const store = new FirestoreStore({ fs: fb.F, db: fb.db, uid: user.uid, labId, member: { email: user.email || '', name: user.displayName || '' } });
  store.onSync(updateSync);
  store.onError((err, what) => {
    console.warn('Lab QC sync:', what, err && err.code);
    if (err && err.code === 'permission-denied') toast(/^listen/.test(what || '') ? 'You no longer have access to this lab.' : 'A change was not accepted by the server (' + what + '). Your role may not allow it.', 'err', 7000);
  });
  try { await store.open(); }
  catch (e) {
    if (e && e.code === 'permission-denied') {
      // the lab is gone or we are no longer a member (for example a deletion that stopped half-way):
      // finish removing an owner's half-deleted lab document, then let the user start again
      try { await fb.F.deleteDoc(fb.F.doc(fb.db, 'labs', labId)); } catch (x) { /* not ours or already gone */ }
      fatal('No access to this lab', 'Your account is no longer a member of its lab (it may have been deleted). You can start a new lab, ask the lab admin, or write to support@vpcapps.net.',
        `<button class="btn pri" data-newlab>Start a new lab</button><a class="btn sec" href="/login/">Log in with another account</a>`);
      document.addEventListener('click', async ev => {
        if (!ev.target.closest('[data-newlab]')) return;
        try { await fb.F.deleteDoc(fb.F.doc(fb.db, 'users', user.uid)); location.reload(); } catch (x) { toast('Could not reset (' + (x.code || x.message) + ')', 'err'); }
      });
      return false;
    }
    if (e && e.code === 'open-timeout') { fatal('Your lab could not be opened', 'The connection to your account is too slow or blocked (a firewall or proxy may block it). Check the internet connection and try again.'); return false; }
    throw e;
  }
  await R.openStore(store);
  // just joined with a code (Welcome): add my initials to the "Entered by" list and pick them on this device
  try {
    const j = JSON.parse(sessionStorage.getItem('labqc_joined') || 'null');
    if (j && R.lab) {
      sessionStorage.removeItem('labqc_joined');
      if (j.initials) { await R.addStaff(j.initials, j.name); R.setOperator(j.initials); }
      await R._audit('join', 'member', user.uid, null, { role: j.role }, 'Joined the lab as ' + (ROLE_LABEL[j.role] || j.role) + ': ' + (j.name || user.email || ''));
      setTimeout(() => toast('Welcome to ' + R.lab.name + '. You joined as ' + (ROLE_LABEL[j.role] || j.role) + '.', '', 5000), 400);
    }
  } catch (e) { console.warn('join follow-up', e); }
  fb.A.onAuthStateChanged(fb.auth, u => {
    if (!u) { if (!R.signingOut) location.replace(loginUrl(location.pathname + location.hash)); return; }
    R.user = userInfo(u);
  });
  // anonymous milestone: came back on a later day than setup
  const ms = store.milestones;
  if (ms.setup_done && !ms.returned_next_day && localDate() > ms.setup_done) {
    const days = Math.round((new Date(localDate()) - new Date(ms.setup_done)) / 864e5);
    R.milestone('returned_next_day', { days_to_return: days });
  }
  return true;
}

(async function boot() {
  document.body.insertAdjacentHTML('afterbegin', iconSprite());
  const q = new URLSearchParams(location.search);
  const mode = q.get('sample') === '1' ? 'sample' : (isLocalHost() && q.get('local') === '1') ? 'local' : 'cloud';
  try {
    if (mode === 'sample') await R.openSample(buildSample);
    else if (mode === 'local') await R.open(R.wantsSandbox());
    else if (!(await openCloud())) return;
  } catch (e) {
    console.error(e);
    fatal('Lab QC could not start', 'Something went wrong while opening your lab (' + esc(e.code || e.message || 'error') + '). Please try again.');
    return;
  }
  R.onChange(info => { if (info.external) { render(); if (!info.initial) toast(R.cloud && !R.sandbox ? 'Updated from another device or tab' : 'Updated from another tab'); } });
  window.addEventListener('online', () => { online = true; updateSync(); if (R.cloud && !R.sandbox) toast('Back online. Syncing your changes…'); });
  window.addEventListener('offline', () => { online = false; updateSync(); if (R.cloud && !R.sandbox) toast('You are offline. Keep working – changes sync when you are back online.', '', 5000); });
  render();
  window.LabQCApp = { R, go, render, ctx };
})();

export { ctx };
