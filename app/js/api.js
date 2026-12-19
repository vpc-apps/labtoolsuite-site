/* Lab QC – calls to the plan-check Worker (products/lab_qc/worker). Used only when CONFIG.PAYMENTS_LIVE or
   CONFIG.TRIAL_LIVE is true; until then the app never contacts it. Every call carries the Firebase ID token,
   which the Worker verifies against Google's public keys. */
import { R } from './repo.js';
import { CONFIG } from './config.js';

export async function apiCall(path, body, opts = {}) {
  // `always`: calls that must work even before payments open (cancelling an existing subscription before a lab is deleted)
  if (!opts.always && !CONFIG.PAYMENTS_LIVE && !CONFIG.TRIAL_LIVE) throw new Error('Payments open soon.');
  const user = R.fb && R.fb.auth && R.fb.auth.currentUser;
  if (!user) throw new Error('Please log in again.');
  if (!navigator.onLine) throw new Error('This needs an internet connection.');
  const token = await user.getIdToken();
  const res = await fetch(CONFIG.API_BASE + path, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(Object.assign({ labId: R.home && R.home.labId }, body || {})),
  });
  let data = {};
  try { data = await res.json(); } catch (e) { /* not JSON */ }
  if (!res.ok) throw new Error(data.error || 'The plan service did not answer (' + res.status + '). Please try again.');
  return data;
}
