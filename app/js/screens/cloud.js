/* Lab QC – account features of the cloud app: email-confirmation banner, sign out, account deletion,
   "bring the data on this computer into your account", feedback and the one-time "How was setup?" question. */
import { R } from '../repo.js';
import { removeLocalCopy } from '../repo.js';
import { device } from '../store.js';
import { esc, plural, localDate } from '../util.js';
import { I, openModal, toast, confirmBox } from '../ui.js';
import { authMessage, quietAuthError } from '../fb.js';

export const APP_VERSION = 'p2-2026-12';
export const SUPPORT = 'support@vpcapps.net';

export function userInfo(u) {
  if (!u) return null;
  return { uid: u.uid, email: u.email || '', emailVerified: !!u.emailVerified, name: u.displayName || '', providers: (u.providerData || []).map(p => p.providerId) };
}
const isPasswordUser = () => R.user && R.user.providers.includes('password');

/* ---------- email confirmation ---------- */
export function verifyBanner() {
  if (!R.cloud || !R.user || R.user.emailVerified || !isPasswordUser() || R.sandbox) return '';
  return `<div class="vbanner" role="note">${I('mail')}<span>Please confirm your email address. We sent a link to <b>${esc(R.user.email)}</b>. You can use Lab QC now; inviting staff and paid plans need a confirmed email.</span>
    <span class="vb-acts"><button class="btn sec xs" data-verify-resend>Send again</button><button class="btn pri xs" data-verify-check>I have confirmed it</button></span></div>`;
}
export async function resendVerification() {
  const u = R.fb && R.fb.auth.currentUser; if (!u) return;
  try { await R.fb.A.sendEmailVerification(u, { url: location.origin + '/app/' }); toast('Sent. Check your inbox (and the spam folder) for ' + u.email); }
  catch (e) {
    try { await R.fb.A.sendEmailVerification(u); toast('Sent. Check your inbox (and the spam folder) for ' + u.email); }
    catch (e2) { toast(e2.code === 'auth/too-many-requests' ? 'We just sent one. Please wait a few minutes before asking again.' : authMessage(e2), 'err', 6000); }
  }
}
export async function checkVerified(render) {
  const u = R.fb && R.fb.auth.currentUser; if (!u) return;
  try { await u.reload(); await u.getIdToken(true); } catch (e) { toast(authMessage(e), 'err'); return; }
  R.user = userInfo(R.fb.auth.currentUser);
  if (R.user.emailVerified) { toast('Email confirmed. Thank you!'); render(); }
  else toast('Not confirmed yet. Open the link in the email we sent to ' + R.user.email + ', then try again.', 'err', 6000);
}

/* ---------- sign out ---------- */
export async function signOutFlow() {
  const store = R.home;
  if (store && store.pending > 0) {
    const ok = await confirmBox('Some changes have not reached your account yet',
      `${plural(store.pending, 'change is', 'changes are')} still waiting to sync (this computer looks offline). If you sign out now, ${store.pending === 1 ? 'it' : 'they'} will be lost. Connect to the internet first, or sign out anyway.`, 'Sign out anyway', true);
    if (!ok) return;
  }
  R.signingOut = true;
  try { if (store && store.close) store.close(); } catch (e) { /* ignore */ }
  try { await R.fb.A.signOut(R.fb.auth); } catch (e) { /* ignore */ }
  await clearLocalCache();
  location.replace('/login/?signedout=1');
}
/** Remove this browser's offline copy of the lab (shared bench PCs). Fails quietly when another tab still uses it. */
async function clearLocalCache() {
  try { await R.fb.F.terminate(R.fb.db); await R.fb.F.clearIndexedDbPersistence(R.fb.db); } catch (e) { /* another tab is open */ }
}

/* ---------- account deletion ---------- */
export async function deleteAccountFlow(downloadBackup) {
  const lab = R.lab || {}, n = R.db.checks.filter(c => !c.deleted).length;
  const pwUser = isPasswordUser();
  // Only the owner deletes the lab; any other member leaves it (their sign-in is deleted, the lab stays).
  if (R.home && R.home.labId && !R.home.ownerUid) { toast('Could not check who created this lab yet. Wait a moment and try again.', 'err', 6000); return; }
  const owner = !R.home || !R.home.labId || R.home.ownerUid === R.home.uid;
  // the owner cannot take the lab away from other staff without warning: hand it over or remove them first (FIX_BATCH #8)
  if (owner && R.deleteLabProblem && R.deleteLabProblem()) { toast(R.deleteLabProblem(), 'err', 9000); return; }
  const body = (owner ? `<p style="margin-bottom:10px">This permanently deletes:</p>
    <ul class="dl-list"><li>${I('flask', 'sm')}<span>Your lab <b>${esc(lab.name || '')}</b>: ${plural(R.db.tests.length, 'test')}, ${plural(n, 'QC check')}, fixes, targets, settings and the audit log</span></li>
      <li>${I('user', 'sm')}<span>Your account <b>${esc(R.user.email)}</b> and your sign-in</span></li></ul>
    <div class="note warn" style="margin:12px 0">${I('triangle')}<span>This cannot be undone. Download a backup first if you may need these records (for example for an assessment).</span></div>
    <button type="button" class="btn sec sm" id="delBackup">${I('download', 'sm')}Download a backup first</button>`
    : `<p style="margin-bottom:10px">This permanently deletes your account <b>${esc(R.user.email)}</b> and your sign-in, and removes you from <b>${esc(lab.name || '')}</b>.</p>
    <div class="note grey" style="margin:12px 0">${I('flask')}<span>The lab and all its records stay. Only the person who created the lab can delete it.</span></div>`) + `<div class="field" style="margin-top:16px"><label for="delType">Type <b>DELETE</b> to confirm</label><input class="inp" id="delType" autocomplete="off" autocapitalize="characters" spellcheck="false"></div>
    ${pwUser ? `<div class="field" style="margin-top:12px"><label for="delPw">Your password</label><input class="inp" id="delPw" type="password" autocomplete="current-password"></div>` : `<p class="help" style="margin-top:10px">You will be asked to confirm your Google account once more.</p>`}
    <p class="help" id="delErr" style="color:var(--stop);margin-top:8px" hidden></p>`;
  const v = await openModal({
    title: owner ? 'Delete your account and lab data?' : 'Leave this lab and delete your account?', body, wide: true,
    actions: [{ label: 'Cancel', cls: 'sec', value: 'cancel' }, { label: owner ? 'Delete everything' : 'Leave and delete my account', cls: 'danger', value: 'ok', id: 'delGo' }],
    onOpen: el => { const b = el.querySelector('#delBackup'); if (b) b.onclick = () => downloadBackup(); },
    validate: el => {
      const typed = el.querySelector('#delType').value.trim().toUpperCase() === 'DELETE';
      const pw = !pwUser || !!el.querySelector('#delPw').value;
      const e = el.querySelector('#delErr');
      e.hidden = typed && pw; e.textContent = !typed ? 'Type DELETE to confirm.' : 'Enter your password.';
      if (!typed) el.querySelector('#delType').classList.add('bad');
      return typed && pw;
    },
    // everything runs inside the dialog: busy state, cannot be closed, errors shown here (owner feedback 12-18)
    busyLabel: owner ? 'Deleting…' : 'Leaving…', stayOpen: true,
    busyText: (owner ? 'Deleting… ' : 'Leaving the lab… ') + 'this can take up to a minute. Please keep this page open.',
    run: async (el, st) => {
      if (!navigator.onLine) throw plainErr('Deleting needs an internet connection. Connect and try again.');
      const { A } = R.fb, user = R.fb.auth.currentUser;
      // confirm identity first, so we never delete the data and then fail to delete the account
      st.text('Checking it is you…');
      try {
        if (pwUser) await A.reauthenticateWithCredential(user, A.EmailAuthProvider.credential(user.email, el.querySelector('#delPw').value));
        else await A.reauthenticateWithPopup(user, new A.GoogleAuthProvider());
      } catch (e) {
        if (quietAuthError(e)) throw plainErr('');
        throw plainErr(e.code === 'auth/invalid-credential' || e.code === 'auth/wrong-password' ? 'That password is not right. Nothing was deleted.' : authMessage(e) + ' Nothing was deleted.');
      }
      st.text((owner ? 'Deleting… ' : 'Leaving the lab… ') + 'this can take up to a minute. Please keep this page open.');
      try {
        R.signingOut = true;
        if (owner) { if (R.planNeedsCancel()) { st.text('Cancelling your paid plan first…'); await R.cancelPlanForDeletion(); } await R.home.deleteLab((d, t) => st.set(d, t)); }
        else {
          try { await R._audit('leave', 'member', R.home.uid, null, null, 'Left the lab and deleted their account: ' + (R.memberName() || R.user.email || '')); } catch (e) { /* the leave itself matters more */ }
          await R.home.leaveLab();
        }
        st.text('Deleting your account…'); st.set(0, 0);
        await A.deleteUser(user);
        await clearLocalCache();
        device.set('importDismissed', []);
      } catch (e) {
        R.signingOut = false;
        throw plainErr(e.code === 'others' || e.code === 'plan-cancel' ? e.message : 'Could not finish deleting (' + (e.code || e.message) + '). Please try again; it continues where it stopped.');
      }
      st.text('Done. Opening the log-in page…');
      return 'ok';
    },
    runError: e => e.message,
  });
  if (v !== 'ok') return;
  location.replace('/login/?deleted=1');
}
const plainErr = m => Object.assign(new Error(m), { plain: true });

/* ---------- progress box (cannot be dismissed while working) ---------- */
export function progressBox(title, sub) {
  const scrim = document.createElement('div'); scrim.className = 'scrim top';
  const el = document.createElement('div'); el.className = 'modal prog'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', title);
  el.innerHTML = `<div class="modal-b"><h2 class="pr-t">${esc(title)}</h2><p class="muted pr-s">${esc(sub || '')}</p>
    <div class="pbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i style="width:0%"></i></div><p class="help pr-n" aria-live="polite"></p></div>`;
  document.body.append(scrim, el);
  return {
    set(done, total) { const p = total ? Math.round(100 * done / total) : 0; el.querySelector('.pbar i').style.width = p + '%'; el.querySelector('.pbar').setAttribute('aria-valuenow', p); el.querySelector('.pr-n').textContent = total ? `${done} of ${total}` : ''; },
    text(t) { el.querySelector('.pr-t').textContent = t; },
    close() { scrim.remove(); el.remove(); },
  };
}

/* ---------- data on this computer → account ---------- */
export function offerCard(src, where) {
  const what = src.kind === 'v1' ? 'Lab QC beta data' : 'Lab QC data';
  return `<div class="card migrate" role="region" aria-label="Data found on this computer" data-offer="${esc(src.fp)}"><div class="ic">${I('database', 'lg')}</div>
    <div><b style="font-size:16px">Bring the data on this computer into your account</b><p class="muted" style="font-size:14px">We found ${what} in this browser${src.name ? ': “' + esc(src.name) + '”' : ''} with ${plural(src.tests, 'test')} and ${plural(src.checks, src.results ? 'result' : 'QC check')}. One click copies it into your account – nothing is lost, and the copy on this computer stays until you remove it.</p></div>
    <div class="mg-acts"><button class="btn pri" data-bringin="${esc(src.fp)}">${I('upload', 'sm')}Bring it into my account</button>${where === 'today' ? `<button class="btn ghost sm" data-offer-later="${esc(src.fp)}">Not now</button>` : ''}</div></div>`;
}
/**
 * One click: (create the lab if needed), copy everything, show progress, then ask whether to remove the local copy.
 * Safe to repeat after an interruption (records already in the account are skipped).
 */
export async function bringInFlow(src, opts = {}) {
  if (!navigator.onLine) { toast('Connect to the internet to bring the data in. Nothing has changed.', 'err', 6000); return false; }
  const prog = progressBox('Bringing your data into your account…', 'Please keep this page open. If it stops, run it again – it continues where it stopped.');
  let r;
  try {
    if (opts.createLab) await opts.createLab();
    r = await R.bringIn(src, (d, t) => prog.set(d, t));
  } catch (e) {
    prog.close();
    toast('Could not finish (' + (e.code || e.message) + '). Nothing was lost – try again.', 'err', 8000);
    return false;
  }
  prog.close();
  const ren = r.renamed && r.renamed.length ? `<p class="help" style="margin-top:8px">Your account already had a test with the same name on the same machine, so the copy is called “… (from this computer)”: ${esc(r.renamed.join(', '))}.</p>` : '';
  const v = await openModal({
    title: 'Your data is in your account',
    body: `<div class="note info">${I('check-circle')}<span><b>${plural(r.tests, 'test')}</b> and <b>${plural(r.checks, src.results ? 'result' : 'QC check')}</b> from this computer are now saved in your account${r.skipped ? ` (${plural(r.skipped, 'record')} were already there)` : ''}.</span></div>${ren}
      <p class="muted" style="margin-top:12px">The copy on this computer is kept until you remove it. You can also remove it later in Settings → Backup & export.</p>`,
    actions: [{ label: 'Keep the copy for now', cls: 'sec', value: 'keep' }, { label: 'Remove the copy from this computer', cls: 'pri', value: 'remove' }],
  });
  if (v === 'remove') { removeLocalCopy(src); toast('The copy on this computer was removed. Your data is safe in your account.'); }
  return true;
}
export function dismissOffer(fp) { const d = device.get('importDismissed', []) || []; if (!d.includes(fp)) d.push(fp); device.set('importDismissed', d); }

/* ---------- feedback ---------- */
const KINDS = [['idea', 'An idea'], ['problem', 'Something is wrong'], ['question', 'A question'], ['praise', 'Something I like']];
function mailto(subject, text) { return `mailto:${SUPPORT}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text || '')}`; }
function sendFeedback(doc) {
  const { F, db } = R.fb;
  const data = Object.assign({ appVersion: APP_VERSION, at: F.serverTimestamp() }, doc);
  // not awaited: with offline persistence it is queued and sent when back online
  return F.addDoc(F.collection(db, 'feedback'), data).then(() => true, e => { console.warn('feedback', e && e.code); return false; });
}
export async function openFeedback() {
  const canStore = R.cloud && R.fb && R.user;
  const body = `<p class="muted" style="margin-bottom:12px">Tell us what works, what does not, or what your lab needs. We read every message.</p>
    <div class="field"><span class="lbl" id="fbkL">What is it about?</span><div class="tags" role="radiogroup" aria-labelledby="fbkL">${KINDS.map(([k, n], i) => `<button type="button" class="tag ${i === 0 ? 'on' : ''}" role="radio" aria-checked="${i === 0}" data-fk="${k}">${n}</button>`).join('')}</div></div>
    <div class="field" style="margin-top:12px"><label for="fbMsg">Your message</label><textarea class="inp" id="fbMsg" rows="5" maxlength="4000" placeholder="For example: I would like to see the CV for each month on the chart."></textarea>
      <span class="help">Please do not include patient details.</span><span class="help" id="fbErr" style="color:var(--stop)" hidden>Please write a few words.</span></div>
    ${canStore ? `<label class="tickline" style="margin-top:10px"><input type="checkbox" id="fbReply"><span>You may reply to me at <b>${esc(R.user.email)}</b></span></label>` : ''}
    <p class="help" style="margin-top:12px">${I('mail', 'xs')} Prefer email? Write to <a class="linkbtn" href="${mailto('Lab QC feedback', '')}" id="fbMail">${SUPPORT}</a></p>`;
  let kind = 'idea';
  const v = await openModal({
    title: 'Send feedback', body,
    actions: [{ label: 'Cancel', cls: 'sec', value: 'cancel' }, { label: canStore ? 'Send feedback' : 'Write the email', cls: 'pri', value: 'ok', id: 'fbSend' }],
    onOpen: el => el.querySelectorAll('[data-fk]').forEach(b => b.onclick = () => { kind = b.dataset.fk; el.querySelectorAll('[data-fk]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); }); }),
    validate: el => { const ok = !!el.querySelector('#fbMsg').value.trim(); el.querySelector('#fbErr').hidden = ok; return ok; },
    collect: el => ({ msg: el.querySelector('#fbMsg').value.trim().slice(0, 4000), reply: !!(el.querySelector('#fbReply') && el.querySelector('#fbReply').checked) }),
  });
  if (!v || v === 'cancel') return;
  const page = (location.hash || '#/today').replace(/^#\/?/, '').split(/[/?]/)[0].slice(0, 40) || 'today';
  if (!canStore) { location.href = mailto('Lab QC feedback (' + KINDS.find(k => k[0] === kind)[1] + ')', v.msg); return; }
  const doc = { kind, message: v.msg, page };
  if (v.reply && R.user.email) doc.email = R.user.email;
  sendFeedback(doc);
  toast(navigator.onLine ? 'Thank you! Your feedback was sent.' : 'Thank you! It will be sent when you are back online.');
}

/** After the first finished setup wizard, ask once (per lab and per device). */
export async function askSetupRating() {
  if (!R.cloud || R.sandbox || !R.fb || R.flag('setupRated') || device.get('setupRated')) return;
  device.set('setupRated', true);
  await R.setFlag('setupRated', localDate());
  const faces = ['Very hard', 'Hard', 'OK', 'Easy', 'Very easy'];
  let rating = 0;
  const v = await openModal({
    title: 'How was setup?',
    body: `<p class="muted" style="margin-bottom:14px;outline:none" tabindex="-1" autofocus>One quick question – it helps us make Lab QC easier for the next lab.</p>
      <div class="rate" role="radiogroup" aria-label="How easy was setup, 1 to 5">${faces.map((f, i) => `<button type="button" class="rt" role="radio" aria-checked="false" data-rt="${i + 1}"><b>${i + 1}</b><span>${f}</span></button>`).join('')}</div>
      <div class="field" style="margin-top:14px"><label for="rtMsg">Anything that was confusing? <span class="muted" style="font-weight:500">(optional)</span></label><textarea class="inp" id="rtMsg" rows="3" maxlength="2000"></textarea></div>
      <span class="help" id="rtErr" style="color:var(--stop)" hidden>Pick a number from 1 to 5, or press Skip.</span>`,
    actions: [{ label: 'Skip', cls: 'sec', value: 'cancel' }, { label: 'Send', cls: 'pri', value: 'ok', id: 'rtSend' }],
    onOpen: el => el.querySelectorAll('[data-rt]').forEach(b => b.onclick = () => { rating = +b.dataset.rt; el.querySelectorAll('[data-rt]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); }); el.querySelector('#rtErr').hidden = true; }),
    validate: el => { el.querySelector('#rtErr').hidden = rating > 0; return rating > 0; },
    collect: el => el.querySelector('#rtMsg').value.trim().slice(0, 2000),
  });
  if (v == null || v === 'cancel') return;
  const doc = { kind: 'setup', rating, page: 'wizard' };
  if (v) doc.message = v;
  sendFeedback(doc);
  toast('Thank you!');
}
