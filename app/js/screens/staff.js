/* Lab QC – Settings → People: staff logins (cloud: roles, join codes, remove, leave) and operators
   (initials picked as "Entered by" on shared bench PCs – every plan, no login needed). */
import { R } from '../repo.js';
import * as D from '../domain.js';
import * as M from '../members.js';
import * as P from '../plans.js';
import { CONFIG } from '../config.js';
import { esc, $, $$, fmtDate, initialsOf, dayOf } from '../util.js';
import { I, chip, toast, confirmBox, openModal, whyLink, friendlyError } from '../ui.js';
import { upgradeCard, showLimit } from './plan.js';
import { codeState } from '../members.js';

const d = iso => (iso ? fmtDate(dayOf(iso), R.fmt()) : '–');
const emailOk = () => !R.user || R.user.emailVerified || !(R.user.providers || []).includes('password');

export function staffPage(body, ctx) {
  const cloud = R.cloud && !R.sandbox;
  // Stage 2 #10: ONE list of people – staff logins and bench operators ("Entered by" initials) together
  body.innerHTML = peopleCard(cloud) + (cloud ? inviteCard() + ownerCard() : localLoginsCard());
  bindOperators(body, ctx);
  if (cloud) { bindMembers(body, ctx); bindOwner(body, ctx); }
}

/* ---------- staff logins (cloud) ---------- */
function peopleCard(cloud) {
  const ops = R.db.staff;
  const opRow = (s, inMember) => `<div class="li opr" data-op-row="${esc(s.initials)}"><span class="av">${esc(s.initials)}</span><div><b>${esc(s.name || s.initials)}</b><small>Initials ${esc(s.initials)} · ${s.active === false ? 'inactive – hidden from “Entered by”' : s.initials === R.operator() ? 'entering QC on this device' : 'active'}</small><span class="mem-st"><span class="chip neutral sm">No login</span></span></div>
      <div class="acts"><button class="btn sec xs" data-ren="${esc(s.id)}" aria-label="Edit ${esc(s.initials)}">${I('pen', 'sm')}Edit</button><button class="btn ghost xs" data-tog="${esc(s.id)}">${s.active === false ? 'Make active' : 'Make inactive'}</button></div></div>`;
  const addRow = `<div class="row ppl-add"><span class="help">Add a bench operator (initials only, no login):</span><input class="inp" id="sIni" maxlength="4" placeholder="Initials" style="max-width:110px;text-transform:uppercase" aria-label="Initials"><input class="inp" id="sName" placeholder="Name (optional)" style="max-width:220px" aria-label="Name"><button class="btn sec sm" id="sAdd">${I('plus', 'sm')}Add</button></div>`;
  if (!cloud) return `<div class="card set-card" id="peopleCard"><h2>People</h2><p class="help">Everyone who runs QC. Each QC check is stamped with the initials picked on the device.</p>
    <div class="list ppl">${ops.map(s => opRow(s)).join('') || '<p class="muted">No people yet. Add the initials of everyone who runs QC.</p>'}</div>${addRow}</div>`;
  const members = R.members() || {}, owner = R.home.ownerUid, me = R.home.uid, admin = R.isAdmin();
  const seats = P.seatStates(members, R.planInfo(), owner);
  const list = M.sortMembers(members, owner);
  const pl = R.planInfo();
  const row = m => {
    const you = m.uid === me, isOwner = m.uid === owner;
    const st = seats[m.uid] || 'active';
    const name = m.name || (m.email ? m.email.split('@')[0] : 'Member');
    const ini = m.initials || initialsOf(name).slice(0, 2) || '?';
    const status = st === 'readonly' ? chip('neutral', 'Read-only (plan limit)', 'sm') : st === 'grace' ? chip('warn', 'Read-only from ' + fmtDate(String(pl.graceEndsAt || '').slice(0, 10), R.fmt()), 'sm') : chip('pass', 'Active', 'sm');
    const roleCtl = admin && !isOwner
      ? `<label class="sr" for="rl_${esc(m.uid)}">Role of ${esc(name)}</label><select class="inp rolesel" id="rl_${esc(m.uid)}" data-role="${esc(m.uid)}">${M.ROLES.map(r => `<option value="${r}" ${m.role === r ? 'selected' : ''}>${M.ROLE_LABEL[r]}</option>`).join('')}</select>`
      : `<span class="chip ${m.role === 'admin' ? 'vioc' : m.role === 'supervisor' ? 'tealc' : 'neutral'} sm">${esc(M.ROLE_LABEL[m.role] || m.role)}</span>`;
    return `<div class="li mem" data-member="${esc(m.uid)}"><span class="av">${esc(ini)}</span><div class="mem-b"><b>${esc(name)}${you ? ' <span class="muted" style="font-weight:500">(you)</span>' : ''}</b><small>${esc(m.email || '')}${isOwner ? ' · owner of the lab' : ''}${m.joinedAt ? ' · joined ' + esc(d(m.joinedAt)) : ''} · initials ${esc(ini)}</small><span class="mem-st"><span class="chip tealc sm">${I('user')}Login</span>${status}</span></div>
      <div class="acts">${roleCtl}${admin && !you && !isOwner ? `<button class="btn ghost xs" data-remove="${esc(m.uid)}" aria-label="Remove ${esc(name)}">${I('trash', 'sm')}Remove</button>` : ''}</div></div>`;
  };
  const meRow = members[me] || {};
  const leave = me !== owner ? `<div class="mem-leave"><button class="btn dangerl sm" id="leaveLab">${I('logout', 'sm')}Leave this lab</button><span class="help">Your account stays; you lose access to this lab's data.</span></div>` : '';
  const memberIni = new Set(list.map(m => (m.initials || initialsOf(m.name || (m.email || '').split('@')[0]).slice(0, 2)).toUpperCase()));
  const benchOnly = ops.filter(s => !memberIni.has(String(s.initials).toUpperCase()));
  return `<div class="card set-card" id="membersCard"><h2>People ${whyLink('members', '')}</h2>
    <p class="help">Everyone in this lab: staff with their own login (their role decides what they can change) and bench operators who only pick their initials on a shared PC.</p>
    <div class="list ppl">${list.map(row).join('')}${benchOnly.map(s => opRow(s)).join('')}</div>${addRow}
    <div class="row mem-me"><span class="help">Your name in this lab:</span><label class="sr" for="myName">Your name</label><input class="inp" id="myName" value="${esc(meRow.name || '')}" placeholder="Your name" style="max-width:220px"><label class="sr" for="myIni">Your initials</label><input class="inp" id="myIni" value="${esc(meRow.initials || '')}" placeholder="Initials" maxlength="4" style="max-width:110px;text-transform:uppercase"><button class="btn sec sm" id="mySave">Save</button></div>
    ${leave}</div>`;
}
function inviteCard() {
  if (!R.isAdmin()) return '';
  const check = R.canAdd('staff', 1 + pendingSeats);
  const head = `<h2>Invite staff ${whyLink('members', '')}</h2>`;
  if (!emailOk()) return `<div class="card set-card">${head}<div class="note warn">${I('mail')}<span>Confirm your email address first – inviting staff needs a confirmed email. Use the banner at the top or Settings → Account.</span></div></div>`;
  if (!check.ok) return `<div class="card set-card" id="inviteCard">${head}${upgradeCard(check.title, esc(check.text), check.upgradeTo)}<div id="codeList"></div></div>`;
  return `<div class="card set-card" id="inviteCard">${head}<p class="help">Create a join code and give it to the person (read it out, or send it by message). They sign up at <b>labtoolsuite.com/signup</b>, choose <b>Join an existing lab</b> and type the code. Codes last ${CONFIG.JOIN_CODE_DAYS} days.</p>
    <div class="field" style="margin-top:12px"><span class="lbl" id="ivRoleL">Role</span><div class="seg" role="radiogroup" aria-labelledby="ivRoleL">${['technician', 'supervisor', 'admin'].map((r, i) => `<button type="button" role="radio" aria-checked="${i === 0}" class="${i === 0 ? 'on' : ''}" data-ivrole="${r}">${M.ROLE_LABEL[r]}</button>`).join('')}</div><span class="help" id="ivRoleT">${esc(M.ROLE_TEXT.technician)}</span></div>
    <div class="field" style="margin-top:12px"><span class="lbl" id="ivUseL">How many people?</span><div class="seg" role="radiogroup" aria-labelledby="ivUseL"><button type="button" role="radio" aria-checked="true" class="on" data-ivuse="1">One person</button><button type="button" role="radio" aria-checked="false" data-ivuse="multi">Several people</button></div>
      <div class="row" id="ivMaxRow" hidden style="margin-top:8px"><label for="ivMax" class="help">Up to</label><input class="inp" id="ivMax" type="number" min="2" max="${Math.max(2, Math.min(10, check.left === Infinity ? 10 : check.left))}" value="${Math.max(2, Math.min(3, check.left === Infinity ? 3 : check.left))}" style="max-width:90px"><span class="help">people (${check.left === Infinity ? 'up to 10' : 'your plan has ' + check.left + ' more ' + (check.left === 1 ? 'login' : 'logins')})</span></div></div>
    <div class="row" style="margin-top:14px"><button class="btn pri" id="ivMake">${I('plus', 'sm')}Create join code</button></div>
    <div id="ivOut" aria-live="polite">${lastCode && lastCode.labId === R.home.labId ? codeBox(lastCode) : ''}</div>
    <div id="codeList" style="margin-top:12px"></div></div>`;
}
let pendingSeats = 0;   // uses still open on active codes (they count against the staff limit)
let lastCode = null;    // the code just created (stays shown when the page re-renders)
const codeBox = c => `<div class="codebox"><div class="eyebrow">Join code · ${esc(M.ROLE_LABEL[c.role])}</div><div class="code-big mono" id="newCode">${esc(M.showCode(c.code))}</div><p class="help">Valid until ${esc(d(c.expiresAt))} · ${c.multi ? 'up to ' + c.maxUses + ' people' : 'one person'}. Ask them to sign up or log in at labtoolsuite.com, choose <b>Join an existing lab</b> and type this code.</p><button class="btn sec sm" id="copyCode" data-code="${esc(M.showCode(c.code))}">${I('copy', 'sm')}Copy code</button></div>`;

function localLoginsCard() {
  return `<div class="card set-card"><h2>Staff logins ${whyLink('members', '')}</h2><p class="help">${R.sampleOnly || R.sandbox ? 'In a lab with an account, staff sign in with their own login and a role (admin, supervisor, technician). An admin invites them with a join code.' : 'This lab is saved on this computer only, so there are no logins. Create a free account to invite staff with a role.'}</p>${R.sampleOnly ? `<div class="row" style="margin-top:10px"><a class="btn sec sm" href="/signup/">${I('user', 'sm')}Create a free account</a></div>` : ''}</div>`;
}

function codeRow(c) {
  const st = codeState(c);
  const stChip = st === 'active' ? chip('pass', 'Active', 'sm') : st === 'used' ? chip('neutral', 'Used', 'sm') : st === 'expired' ? chip('neutral', 'Expired', 'sm') : chip('neutral', 'Revoked', 'sm');
  return `<div class="li code-li"><span class="av code-av">${I('users', 'sm')}</span><div><b class="mono">${esc(M.showCode(c.code))}</b><small>${esc(M.ROLE_LABEL[c.role] || c.role)} · ${c.uses || 0} of ${c.maxUses || 1} used · ${st === 'active' ? 'valid until ' : 'expiry '}${esc(d(c.expiresAt))}</small></div><div class="acts">${stChip}${st === 'active' ? `<button class="btn ghost xs" data-revoke="${esc(c.code)}">${I('ban', 'sm')}Revoke</button>` : ''}</div></div>`;
}
async function loadCodes(body, ctx) {
  const box = $('#codeList', body); if (!box) return;
  box.innerHTML = '<p class="help">Loading join codes…</p>';
  let codes = [];
  try { codes = await R.home.listJoinCodes(); }
  catch (e) { box.innerHTML = `<p class="help">Join codes could not be loaded (${esc(e.code || e.message)}).</p>`; return; }
  const active = codes.filter(c => codeState(c) === 'active');
  const open = active.reduce((n, c) => n + Math.max(0, (c.maxUses || 1) - (c.uses || 0)), 0);
  if (open !== pendingSeats) { pendingSeats = open; staffPage(body, ctx); return; }   // the limit check counts open codes
  const recent = codes.filter(c => codeState(c) === 'active' || Date.now() - Date.parse(c.createdAt || 0) < 30 * 864e5).slice(0, 12);
  box.innerHTML = recent.length ? `<div class="subh">Join codes</div><div class="list">${recent.map(codeRow).join('')}</div>` : '<p class="help">No join codes yet.</p>';
  $$('[data-revoke]', box).forEach(b => b.onclick = async () => {
    if (!(await confirmBox('Revoke this code?', 'Nobody can join with ' + esc(M.showCode(b.dataset.revoke)) + ' any more. People who already joined stay in the lab.', 'Revoke code'))) return;
    try { await R.home.revokeJoinCode(b.dataset.revoke); toast('Code revoked'); loadCodes(body, ctx); } catch (e) { toast(e.message, 'err', 6000); }
  });
}

function bindMembers(body, ctx) {
  const members = () => R.members() || {};
  const owner = R.home.ownerUid, me = R.home.uid;
  const roGuard = () => { try { R._guard(); return false; } catch (e) { toast(e.message, 'err', 6000); return true; } };
  $$('[data-role]', body).forEach(s => s.onchange = async () => {
    const uid = s.dataset.role, role = s.value, m = members()[uid];
    if (roGuard()) { s.value = m.role; return; }
    const why = M.roleChangeProblem(members(), owner, me, uid, role);
    if (why) { toast(why, 'err', 6000); s.value = m.role; return; }
    if (!(await confirmBox(`Make ${esc(m.name || m.email)} ${M.ROLE_LABEL[role].toLowerCase()}?`, esc(M.ROLE_TEXT[role]), 'Change role'))) { s.value = m.role; return; }
    try { await R.home.setRole(uid, role); await R._audit('role', 'member', uid, { role: m.role }, { role }, 'Role changed: ' + (m.name || m.email) + ' → ' + M.ROLE_LABEL[role]); toast('Role changed'); ctx.render(); }
    catch (e) { toast(e.message, 'err', 6000); s.value = m.role; }
  });
  $$('[data-remove]', body).forEach(b => b.onclick = async () => {
    const uid = b.dataset.remove, m = members()[uid];
    if (roGuard()) return;
    const why = M.removeProblem(members(), owner, me, uid);
    if (why) { toast(why, 'err', 6000); return; }
    // Stage A #14: results still on their device (typed offline) would not reach the lab after the removal
    if (!(await confirmBox(`Remove ${esc(m.name || m.email)} from the lab?`, `They can no longer open this lab. Everything that reached the lab stays, with their initials and the audit log.<br><br><b>Before you remove them:</b> ${esc(m.name || m.email)} may have results on their phone or computer that have not reached the server yet (for example typed offline). Ask them to connect and open Lab QC first. If you remove them now, their app keeps those results as a file they can download and give to you.`, 'Remove', true))) return;
    try { await R.home.removeMember(uid); await R._audit('remove', 'member', uid, { role: m.role, email: m.email }, null, 'Staff login removed: ' + (m.name || m.email)); toast('Removed'); ctx.render(); }
    catch (e) { toast(e.message, 'err', 6000); }
  });
  const lv = $('#leaveLab', body);
  if (lv) lv.onclick = async () => {
    const why = M.leaveProblem(members(), owner, me);
    if (why) { toast(why, 'err', 7000); return; }
    // the leave runs inside the dialog: busy state, cannot be closed, error shown here (owner feedback 12-18)
    const v = await openModal({
      title: 'Leave ' + R.lab.name + '?', body: `<p class="muted" style="font-size:15px">You will no longer see this lab. The lab and everything you entered stay. To come back, ask the admin for a new join code.</p>`,
      actions: [{ label: 'Cancel', cls: 'sec', value: 'cancel' }, { label: 'Leave the lab', cls: 'danger', value: 'ok', id: 'leaveGo' }],
      busyLabel: 'Leaving…', busyText: 'Leaving the lab… this can take up to a minute. Please keep this page open.',
      run: async () => {
        if (!navigator.onLine) throw new Error('Leaving needs an internet connection. Connect and try again.');
        try { await R._audit('leave', 'member', me, null, null, 'Left the lab: ' + (R.memberName() || (R.user && R.user.email) || '')); } catch (e) { /* the leave itself matters more */ }
        await R.home.leaveLab();
        return 'ok';
      },
      runError: e => 'Could not leave the lab: ' + friendlyError(e),
    });
    if (v === 'ok') location.replace('/app/#/welcome');
  };
  const ms = $('#mySave', body);
  if (ms) ms.onclick = async () => {
    const name = $('#myName', body).value.trim(), initials = $('#myIni', body).value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    try { await R.home.updateMyProfile({ name, initials }); if (initials) await R.addStaff(initials, name); toast('Saved'); ctx.render(); } catch (e) { toast(e.message, 'err'); }
  };
  // invite
  let role = 'technician', multi = false;
  $$('[data-ivrole]', body).forEach(b => b.onclick = () => { role = b.dataset.ivrole; $$('[data-ivrole]', body).forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); }); $('#ivRoleT', body).textContent = M.ROLE_TEXT[role]; });
  $$('[data-ivuse]', body).forEach(b => b.onclick = () => { multi = b.dataset.ivuse === 'multi'; $$('[data-ivuse]', body).forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); }); $('#ivMaxRow', body).hidden = !multi; });
  const mk = $('#ivMake', body);
  if (mk) mk.onclick = async () => {
    if (roGuard()) return;
    const maxUses = multi ? Math.max(2, Math.min(10, +$('#ivMax', body).value || 2)) : 1;
    const check = R.canAdd('staff', maxUses + pendingSeats);
    if (!check.ok) { await showLimit(check); return; }
    mk.disabled = true;
    try {
      const c = await R.home.createJoinCode({ code: M.newJoinCode(), role, multi, maxUses, days: CONFIG.JOIN_CODE_DAYS });
      await R._audit('create', 'joinCode', c.code.slice(0, 3) + '…', null, { role, maxUses }, 'Join code created for ' + M.ROLE_LABEL[role] + (multi ? ' (' + maxUses + ' people)' : ''));
      lastCode = Object.assign({ labId: R.home.labId }, c);
      $('#ivOut', body).innerHTML = codeBox(lastCode);
      mk.disabled = false;
      loadCodes(body, ctx);
    } catch (e) { mk.disabled = false; toast(e.code === 'permission-denied' ? 'The server did not accept the code. Only an admin can invite staff.' : e.message, 'err', 6000); }
  };
  if (!body.dataset.copyBound) body.dataset.copyBound = '1', body.addEventListener('click', async e => {
    const cb = e.target.closest('#copyCode'); if (!cb) return;
    try { await navigator.clipboard.writeText(cb.dataset.code); toast('Copied'); } catch (x) { toast('Select the code and copy it', 'err'); }
  });
  loadCodes(body, ctx);
}

/* ---------- hand the lab over to another admin (FIX_BATCH #8) ---------- */
function ownerCard() {
  if (!R.isOwner()) return '';
  const admins = M.sortMembers(R.members() || {}, R.home.ownerUid).filter(m => m.uid !== R.home.uid && m.role === 'admin');
  return `<div class="card set-card" id="ownerCard"><h2>Lab owner</h2><p class="help">You own this lab. The owner is the only person who can delete it. If you are leaving, hand the lab over to another admin first – the lab and all its records then stay with the staff. After handing it over you can leave the lab or delete your own account.</p>
    ${admins.length ? `<div class="row" style="margin-top:12px"><label class="sr" for="ownTo">New owner</label><select class="inp" id="ownTo" style="max-width:280px">${admins.map(m => `<option value="${esc(m.uid)}">${esc(m.name || m.email || 'Admin')}${m.email ? ' · ' + esc(m.email) : ''}</option>`).join('')}</select><button class="btn sec" id="ownGo">${I('users', 'sm')}Hand the lab over…</button></div>`
    : `<div class="note grey" style="margin-top:10px">${I('info')}<span>Only an admin can own the lab. Make someone an admin first (change their role above), then hand the lab over here.</span></div>`}</div>`;
}
function bindOwner(body, ctx) {
  const b = $('#ownGo', body); if (!b) return;
  b.onclick = async () => {
    const to = $('#ownTo', body).value, m = (R.members() || {})[to]; if (!m) return;
    const v = await openModal({ title: 'Hand ' + R.lab.name + ' over?', alert: true,
      body: `<p class="muted">${esc(m.name || m.email)} becomes the owner of <b>${esc(R.lab.name)}</b>. You stay an admin. Only the new owner can then delete the lab. This is recorded in the audit log.</p>`,
      actions: [{ label: 'Cancel', cls: 'sec', value: 'cancel' }, { label: 'Hand the lab over', cls: 'pri', value: 'ok', id: 'ownOk' }] });
    if (v !== 'ok') return;
    b.disabled = true;
    try { await R.transferOwnership(to); toast((m.name || m.email) + ' now owns the lab'); ctx.render(); }
    catch (e) { b.disabled = false; toast(friendlyError(e), 'err', 7000); }
  };
}

/* ---------- operators ("Entered by" initials; every plan, no login) ---------- */
function bindOperators(body, ctx) {
  if (!$('#sAdd', body)) return;
  $('#sAdd', body).onclick = async () => { try { await R.addStaff($('#sIni', body).value, $('#sName', body).value); toast('Added'); ctx.render(); } catch (e) { toast(e.message, 'err'); } };
  $$('[data-tog]', body).forEach(b => b.onclick = async () => { const s = D.byId(R.db.staff, b.dataset.tog); await R.saveStaff(Object.assign({}, s, { active: s.active === false })); ctx.render(); });
  $$('[data-ren]', body).forEach(b => b.onclick = async () => {
    const s = D.byId(R.db.staff, b.dataset.ren);
    const v = await openModal({ title: 'Edit ' + s.initials, body: `<div class="field"><label for="eName">Name</label><input class="inp" id="eName" value="${esc(s.name || '')}"></div><p class="help" style="margin-top:8px">Initials stay the same, because past QC checks are stamped with them.</p>`, actions: [{ label: 'Cancel', cls: 'sec', value: 'cancel' }, { label: 'Save', cls: 'pri', value: 'ok' }], collect: el => el.querySelector('#eName').value.trim() });
    if (v == null || v === 'cancel') return;
    await R.saveStaff(Object.assign({}, s, { name: v })); ctx.render();
  });
}
