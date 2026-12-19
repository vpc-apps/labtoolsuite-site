/* Lab QC – sign-up, log-in and reset-password pages (body[data-page] = signup | login | reset). */
import { loadFirebase, safeNext, authMessage, quietAuthError, useEmulators } from './fb.js';

const $ = s => document.querySelector(s);
const page = document.body.dataset.page;
const params = new URLSearchParams(location.search);
const next = safeNext(params.get('next'));
let busy = false;

function showErr(msg) { const e = $('#err'); if (!e) return; e.textContent = msg || ''; e.classList.toggle('show', !!msg); if (msg) e.scrollIntoView({ block: 'nearest' }); }
function showInfo(msg) { const e = $('#info'); if (!e) return; e.textContent = msg || ''; e.classList.toggle('show', !!msg); }
function setBusy(btn, on) { busy = on; if (!btn) return; btn.classList.toggle('busy', on); btn.disabled = on; btn.setAttribute('aria-busy', on ? 'true' : 'false'); }
const go = () => location.replace(next);
const emailOk = v => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);

// links between the pages keep ?next=
document.querySelectorAll('[data-keep-next]').forEach(a => { if (params.get('next')) a.href = a.getAttribute('href') + '?next=' + encodeURIComponent(next).replace(/%2F/g, '/'); });
if (params.get('email') && $('#email')) $('#email').value = params.get('email');
// /pricing/ "Start free – reserve founding price" → /signup/?plan=lab|labplus: remember the choice in this browser; the app
// offers to reserve it in Settings → Plan & billing once the lab exists (Stage A #21, owner decision D1). Nothing is charged.
if (['lab', 'labplus'].includes(params.get('plan'))) {
  try { localStorage.setItem('labqc_plan_interest', JSON.stringify({ tier: params.get('plan'), at: new Date().toISOString() })); } catch (e) { /* private mode */ }
  if (page === 'signup') showInfo('Everything is free until 30 June 2027. After you set up your lab, reserve the ' + (params.get('plan') === 'lab' ? 'Lab' : 'Lab Plus') + ' founding price in Settings → Plan & billing – nothing is charged.');
}
if (useEmulators()) document.body.insertAdjacentHTML('beforeend', '<span class="emu-tag">Local test (emulators)</span>');

// password show / hide
document.querySelectorAll('[data-show]').forEach(b => b.addEventListener('click', () => {
  const inp = document.getElementById(b.getAttribute('aria-controls'));
  const show = inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  b.setAttribute('aria-pressed', String(show));
  b.querySelector('span').textContent = show ? 'Hide' : 'Show';
  inp.focus();
}));

/* ---------- password strength (a hint only; Firebase decides what is accepted) ---------- */
const COMMON = ['password', '12345678', '123456789', 'qwerty', 'abc12345', 'password1', 'iloveyou', '11111111', 'labqc123', 'letmein1', 'admin123', 'welcome1'];
export function strength(pw, email) {
  if (!pw) return { s: 0, t: 'At least 8 characters. A few words or a mix of letters and numbers works well.' };
  const low = pw.toLowerCase();
  if (pw.length < 8) return { s: 1, t: `Too short: ${pw.length} of 8 characters.` };
  if (COMMON.includes(low) || /^(.)\1+$/.test(pw) || (email && low.includes(String(email).split('@')[0].toLowerCase()) && pw.length < 14)) return { s: 1, t: 'Too easy to guess. Try a few unrelated words.' };
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(r => r.test(pw)).length;
  if (pw.length >= 14 || (pw.length >= 12 && kinds >= 3)) return { s: 4, t: '<b>Strong</b> password.' };
  if (pw.length >= 10 && kinds >= 2) return { s: 3, t: '<b>Good</b>. Longer is even better.' };
  return { s: 2, t: '<b>OK</b>. Add a word or two to make it stronger.' };
}
if (page === 'signup') {
  const pw = $('#password'), meter = document.querySelector('.meter'), hint = $('#pwhint');
  pw.addEventListener('input', () => { const r = strength(pw.value, $('#email').value); meter.dataset.s = r.s; hint.innerHTML = r.t; });
  $('#terms').addEventListener('change', () => { $('#termsRow').classList.remove('bad'); });
}
if (page === 'login') {
  const f = $('#forgot');
  f.addEventListener('click', e => { const v = $('#email').value.trim(); if (v) { e.preventDefault(); location.href = '/reset-password/?email=' + encodeURIComponent(v); } });
  if (params.get('deleted') === '1') showInfo('Your account and your lab data have been deleted. Thank you for trying Lab QC.');
  if (params.get('signedout') === '1') showInfo('You are signed out.');
}

/* ---------- Firebase ---------- */
let fb = null;
const ready = loadFirebase(false).then(x => { fb = x; return x; }).catch(e => { showErr('Could not load sign-in. Check the internet connection and reload the page.'); console.warn(e); throw e; });

ready.then(async () => {
  if (page === 'reset') return;
  // finish a Google sign-in that fell back to a full-page redirect
  let came = false; try { came = sessionStorage.getItem('labqc_gredirect') === '1'; sessionStorage.removeItem('labqc_gredirect'); } catch (e) { /* ignore */ }
  try {
    const r = await fb.A.getRedirectResult(fb.auth);
    if (r && r.user) { go(); return; }
    // back from Google without a result: browsers that block third-party storage stop the redirect flow
    if (came && !fb.auth.currentUser) showErr('Google sign-in could not finish in this browser. Please allow pop-ups for this site and press “Continue with Google” again, or use email and password.');
  } catch (e) { if (!quietAuthError(e)) showErr(authMessage(e)); }
  // already signed in → straight to the app
  const un = fb.A.onAuthStateChanged(fb.auth, u => { un(); if (u && !busy) go(); });
}).catch(() => {});

async function sendVerification(user) {
  try { await fb.A.sendEmailVerification(user, { url: location.origin + '/app/' }); }
  catch (e) { try { await fb.A.sendEmailVerification(user); } catch (e2) { /* the banner in the app offers "Send again" */ } }
}

$('#form').addEventListener('submit', async e => {
  e.preventDefault();
  showErr(''); showInfo('');
  const btn = $('#submit');
  const email = $('#email').value.trim();
  if (!emailOk(email)) { showErr(email ? 'This email address does not look right.' : 'Please enter your email address.'); $('#email').classList.add('bad'); $('#email').setAttribute('aria-invalid', 'true'); $('#email').setAttribute('aria-describedby', 'err'); $('#email').focus(); return; }
  $('#email').classList.remove('bad');
  if (page === 'reset') {
    setBusy(btn, true);
    try {
      await ready;
      try { await fb.A.sendPasswordResetEmail(fb.auth, email, { url: location.origin + '/login/?email=' + encodeURIComponent(email) }); }
      catch (x) { if (x && x.code === 'auth/user-not-found') { /* do not reveal whether an account exists */ } else if (x && /continue-uri|unauthorized/.test(x.code || '')) await fb.A.sendPasswordResetEmail(fb.auth, email); else throw x; }
      $('#ask').hidden = true; $('#done').classList.add('show');
      $('#doneText').textContent = `If an account exists for ${email}, we have sent a link to reset the password. It can take a minute; check the spam folder too.`;
    } catch (x) { showErr(authMessage(x)); }
    finally { setBusy(btn, false); }
    return;
  }
  const pw = $('#password').value;
  if (!pw) { showErr('Please enter your password.'); $('#password').focus(); return; }
  if (page === 'signup') {
    if (pw.length < 8) { showErr('Please choose a password with at least 8 characters.'); $('#password').focus(); return; }
    if (!$('#terms').checked) { showErr('Please tick the box to agree to the Terms and the Privacy policy.'); $('#termsRow').classList.add('bad'); $('#terms').focus(); return; }
  }
  setBusy(btn, true);
  try {
    await ready;
    if (page === 'signup') {
      const cred = await fb.A.createUserWithEmailAndPassword(fb.auth, email, pw);
      await sendVerification(cred.user);
    } else {
      await fb.A.signInWithEmailAndPassword(fb.auth, email, pw);
    }
    go();
  } catch (x) {
    setBusy(btn, false);
    showErr(authMessage(x));
    if (page === 'login' && /credential|password|user-not-found/.test(x.code || '')) $('#password').select();
  }
});

$('#again') && $('#again').addEventListener('click', () => { $('#done').classList.remove('show'); $('#ask').hidden = false; $('#email').focus(); });

const g = $('#google');
if (g) g.addEventListener('click', async () => {
  showErr('');
  if (page === 'signup' && !$('#terms').checked) { showErr('Please tick the box to agree to the Terms and the Privacy policy first.'); $('#termsRow').classList.add('bad'); $('#terms').focus(); return; }
  setBusy(g, true);
  try {
    await ready;
    const provider = new fb.A.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try { await fb.A.signInWithPopup(fb.auth, provider); go(); }
    catch (x) {
      if (x && ['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/web-storage-unsupported'].includes(x.code)) {
        try { sessionStorage.setItem('labqc_gredirect', '1'); } catch (e) { /* ignore */ }
        await fb.A.signInWithRedirect(fb.auth, provider);   // the page reloads; getRedirectResult finishes it
        return;
      }
      throw x;
    }
  } catch (x) { setBusy(g, false); if (!quietAuthError(x)) showErr(authMessage(x)); }
});
