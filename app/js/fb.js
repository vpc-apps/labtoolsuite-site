/* Lab QC – Firebase loader (Auth + Firestore) for the browser. No build step: the official Firebase JS SDK
   ES modules are loaded from gstatic, pinned to one version (never "latest").

   Emulators: on localhost / 127.0.0.1 ONLY, `?emu=1` switches this browser to the local Firebase emulators
   (demo project, nothing real is touched; `?emu=0` switches back). The switch is ignored on any other host,
   so it can never activate on labtoolsuite.com. */

export const SDK_VERSION = '13.5.0';
const BASE = `https://www.gstatic.com/firebasejs/${SDK_VERSION}/`;

// Public web client config of the "lab-tool-suite" project (not a secret: access is controlled by the security rules).
const PROD = {
  apiKey: 'AIzaSyCSb62MOiJMwLqgLARjgPukhUzB_dyCmNM',
  authDomain: 'lab-tool-suite.firebaseapp.com',
  projectId: 'lab-tool-suite',
  storageBucket: 'lab-tool-suite.firebasestorage.app',
  messagingSenderId: '767179923687',
  appId: '1:767179923687:web:27db614412a67384c30242',
};
const EMU_PROJECT = 'demo-labqc';
const EMU = { auth: 'http://127.0.0.1:9099', fsHost: '127.0.0.1', fsPort: 8085 };
const EMU_KEY = 'labqc_emu';

export function isLocalHost(h) { h = h == null ? location.hostname : h; return h === 'localhost' || h === '127.0.0.1' || h === '[::1]'; }
/** True when this page should use the emulators (localhost + opted in with ?emu=1). */
export function useEmulators() {
  if (!isLocalHost()) return false;
  try {
    const q = new URLSearchParams(location.search).get('emu');
    if (q === '1') localStorage.setItem(EMU_KEY, '1');
    else if (q === '0') localStorage.removeItem(EMU_KEY);
    return localStorage.getItem(EMU_KEY) === '1';
  } catch (e) { return false; }
}

let cache = null;
/**
 * Load and initialise Firebase. `withFirestore` = false for the sign-in pages (they only need Auth).
 * Returns { app, auth, A (auth module), db?, F? (firestore module), emulator }.
 */
export async function loadFirebase(withFirestore = true) {
  if (cache && (cache.db || !withFirestore)) return cache;
  const emu = useEmulators();
  if (!cache) {
    const [appMod, A] = await Promise.all([import(BASE + 'firebase-app.js'), import(BASE + 'firebase-auth.js')]);
    const cfg = emu ? { apiKey: 'demo-key', authDomain: EMU_PROJECT + '.firebaseapp.com', projectId: EMU_PROJECT, appId: 'demo-app' } : PROD;
    const app = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp(cfg);
    const auth = A.getAuth(app);
    if (emu && !auth.emulatorConfig) A.connectAuthEmulator(auth, EMU.auth, { disableWarnings: true });
    auth.useDeviceLanguage();
    cache = { app, auth, A, emulator: emu, project: cfg.projectId };
  }
  if (withFirestore && !cache.db) {
    const F = await import(BASE + 'firebase-firestore.js');
    let db;
    try {
      db = F.initializeFirestore(cache.app, {
        localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }),   // offline + several tabs
        ignoreUndefinedProperties: true,
      });
    } catch (e) {
      // e.g. a browser without IndexedDB (some private windows): work online with a memory cache
      console.warn('Offline storage is not available in this browser; using memory only.', e && e.message);
      db = F.initializeFirestore(cache.app, { localCache: F.memoryLocalCache(), ignoreUndefinedProperties: true });
      cache.memoryOnly = true;
    }
    if (emu) F.connectFirestoreEmulator(db, EMU.fsHost, EMU.fsPort);
    cache.db = db; cache.F = F;
  }
  return cache;
}

/** The first auth state (signed-in user or null), after finishing a Google redirect sign-in if one is pending. */
export function currentUser(fb) {
  return new Promise(resolve => {
    const un = fb.A.onAuthStateChanged(fb.auth, u => { un(); resolve(u); });
  });
}

/** Where to go after signing in: only paths on this site (no open redirects). */
export function safeNext(raw, fallback = '/app/') {
  const n = String(raw || '');
  // browsers strip tabs/newlines while parsing ("/\t/evil.com" → "//evil.com"), so reject every control char and space
  if (!n.startsWith('/') || n.startsWith('//') || /[\x00-\x20\\]/.test(n) || /^\/[^/]*:/.test(n)) return fallback;
  try {
    const base = typeof location !== 'undefined' && location.origin && location.origin !== 'null' ? location.origin : 'https://labtoolsuite.com';
    const u = new URL(n, base);
    if (u.origin !== new URL(base).origin) return fallback;
    return u.pathname + u.search + u.hash;
  } catch (e) { return fallback; }
}
/** /login/?next=… for the current page (keeps the app screen, e.g. #/settings). */
export function loginUrl(next) {
  const n = next || (location.pathname + location.search.replace(/([?&])(emu|sample)=[^&]*&?/g, '$1').replace(/[?&]$/, '') + location.hash);
  return '/login/?next=' + encodeURIComponent(n).replace(/%2F/g, '/');
}

/** Friendly sign-in error messages (Firebase Auth error codes). Unknown codes get a generic line. */
export function authMessage(err) {
  const c = (err && err.code) || '';
  const M = {
    'auth/email-already-in-use': 'There is already an account with this email. Log in instead, or reset your password.',
    'auth/invalid-email': 'This email address does not look right.',
    'auth/missing-email': 'Please enter your email address.',
    'auth/missing-password': 'Please enter your password.',
    'auth/weak-password': 'Please choose a longer password (at least 8 characters).',
    'auth/password-does-not-meet-requirements': 'Please choose a stronger password (at least 8 characters, mixing letters and numbers).',
    'auth/invalid-credential': 'Email or password is not right. Check both, or reset your password.',
    'auth/invalid-login-credentials': 'Email or password is not right. Check both, or reset your password.',
    'auth/wrong-password': 'Email or password is not right. Check both, or reset your password.',
    'auth/user-not-found': 'Email or password is not right. Check both, or reset your password.',
    'auth/user-disabled': 'This account has been switched off. Write to support@vpcapps.net.',
    'auth/too-many-requests': 'Too many attempts. Please wait a few minutes and try again, or reset your password.',
    'auth/network-request-failed': 'No connection. Check the internet and try again.',
    'auth/popup-blocked': 'The browser blocked the Google window. Allow pop-ups for this site, or try again.',
    'auth/account-exists-with-different-credential': 'This email already has an account with a password. Log in with your email and password.',
    'auth/credential-already-in-use': 'This Google account is already linked to another Lab QC account.',
    'auth/operation-not-allowed': 'This way of signing in is not switched on yet. Please use email and password.',
    'auth/unauthorized-domain': 'Sign-in is not set up for this web address yet. Please use labtoolsuite.com.',
    'auth/requires-recent-login': 'For your safety, please confirm your password (or Google account) again.',
    'auth/expired-action-code': 'This link has expired. Please ask for a new one.',
    'auth/invalid-action-code': 'This link is not valid any more. Please ask for a new one.',
    'auth/web-storage-unsupported': 'This browser blocks the storage that sign-in needs. Turn off private mode or allow site data.',
    'auth/internal-error': 'Something went wrong on our side. Please try again in a moment.',
  };
  return M[c] || 'Something went wrong (' + (c.replace('auth/', '') || 'unknown') + '). Please try again.';
}
/** Errors that mean "the user closed the Google window" – nothing to show. */
export const quietAuthError = err => ['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled'].includes(err && err.code);
