/* Lab QC – "Entered by" (FIX_BATCH #9): who is entering QC on this device. Every QC record (result, repeat, fix,
   "not run", correction) names a person: signed in, it is the signed-in person by default; on a shared bench PC
   (or with no login) the initials picked here. Nothing is saved "by –". */
import { R } from '../repo.js';
import { esc } from '../util.js';
import { openModal, toast } from '../ui.js';

/** The picker dialog. Resolves with the initials now in use ('' when cancelled and none is set). */
export async function pickOperator(o) {
  o = o || {};
  const staff = R.db.staff.filter(s => s.active !== false);
  const cur = R.operator();
  const mine = R.defaultOperator();
  const body = `${o.why ? `<div class="note warn" style="margin-bottom:12px"><span>${esc(o.why)}</span></div>` : ''}<p class="muted" style="margin-bottom:12px">Every QC check, fix and correction is stamped with these initials.${R.user ? ' Signed in, your own initials are used unless you pick someone else (for example on a shared bench PC).' : ' Saved on this device only – each bench PC remembers its own.'}</p>
    <div class="ops" id="opPick" role="group" aria-label="Initials">${staff.map(s => `<button type="button" class="op ${s.initials === cur ? 'on' : ''}" aria-pressed="${s.initials === cur}" data-i="${esc(s.initials)}" title="${esc(s.name || s.initials)}">${esc(s.initials)}</button>`).join('')}${mine && !staff.some(s => s.initials === mine) ? `<button type="button" class="op ${mine === cur ? 'on' : ''}" aria-pressed="${mine === cur}" data-i="${esc(mine)}" title="You">${esc(mine)}</button>` : ''}</div>
    <div class="field" style="margin-top:14px"><label for="opNew">Add initials</label><div class="row"><input id="opNew" class="inp" style="max-width:140px;text-transform:uppercase" maxlength="4" placeholder="e.g. RK"><input id="opName" class="inp" style="max-width:220px" placeholder="Name (optional)" aria-label="Name (optional)"></div></div>
    <p class="help" id="opErr" style="color:var(--stop);margin-top:6px" hidden>Pick your initials or add them.</p>`;
  let chosen = cur;
  const v = await openModal({
    title: o.title || 'Who is entering QC?', body,
    actions: [{ label: 'Cancel', cls: 'sec', value: 'cancel' }, { label: 'Use these initials', cls: 'pri', value: 'ok', id: 'opOk' }],
    onOpen: el => el.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { chosen = b.dataset.i; el.querySelectorAll('[data-i]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); }); el.querySelector('#opNew').value = ''; el.querySelector('#opErr').hidden = true; }),
    validate: el => { const ok = !!(chosen || el.querySelector('#opNew').value.trim()); el.querySelector('#opErr').hidden = ok; return ok; },
    collect: el => ({ ini: el.querySelector('#opNew').value.trim(), name: el.querySelector('#opName').value.trim() }),
  });
  if (!v || v === 'cancel') return R.operator();
  try {
    if (v.ini) { const s = await R.addStaff(v.ini, v.name); chosen = s.initials; }
    else if (chosen && !R.db.staff.some(s => s.initials === chosen)) await R.addStaff(chosen, R.memberName());
  } catch (e) { toast(e.message, 'err', 6000); }
  if (chosen) { R.setOperator(chosen); if (!o.quiet) toast('Entering as ' + chosen); }
  return R.operator();
}

/** Before a QC write: make sure a person is picked. Resolves true when there is one. */
export async function ensureOperator(what) {
  if (R.operator()) return true;
  const ini = await pickOperator({ why: (what || 'This') + ' needs to show who did it. Pick your initials first.', quiet: true });
  return !!ini;
}
