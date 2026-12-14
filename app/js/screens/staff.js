/* Lab QC – Settings → Staff & roles: staff logins (cloud: roles, join codes, remove, leave) and operators
   (initials picked as "Entered by" on shared bench PCs – every plan, no login needed). */
import { R } from '../repo.js';
import * as D from '../domain.js';
import * as M from '../members.js';
import * as P from '../plans.js';
import { CONFIG } from '../config.js';
import { esc, $, $$, fmtDate, initialsOf } from '../util.js';
import { I, chip, toast, confirmBox, openModal, whyLink } from '../ui.js';
import { upgradeCard, showLimit } from './plan.js';
import { codeState } from '../members.js';

const d = iso => (iso ? fmtDate(String(iso).slice(0, 10), R.fmt()) : '–');
const emailOk = () => !R.user || R.user.emailVerified || !(R.user.providers || []).includes('password');

export function staffPage(body, ctx) {
  const cloud = R.cloud && !R.sandbox;
  body.innerHTML = (cloud ? membersCard() + inviteCard() : localLoginsCard()) + operatorsCard();
  bindOperators(body, ctx);
  if (cloud) bindMembers(body, ctx);
}

/* ---------- staff logins (cloud) ---------- */
function membersCard() {
  const members = R.members() || {}, owner = R.home.ownerUid, me = R.home.uid, admin = R.isAdmin();
  const seats = P.seatStates(members, R.planInfo(), owner);
  const list = M.sortMembers(members, owner);
  const pl = R.planInfo();
  const row = m => {
    const you = m.uid === me, isOwner = m.uid === owner;
    const st = seats[m.uid] || 'active';
    const name = m.name || (m.email ? m.email.split('@')[0] : 'Member');
    const ini = m.initials || initialsOf(name).slice(0, 2) || '?';
    const status = st === 'readonly' ? chip('neutral', 'Read-only (plan limit)', 'sm') : st === 'grace' ? chip('warn', 'Read-only from ' + d(pl.graceEndsAt), 'sm') : chip('pass', 'Active', 'sm');
    const roleCtl = admin && !isOwner
      ? `<label class="sr" for="rl_${esc(m.uid)}">Role of ${esc(name)}</label><select class="inp rolesel" id="rl_${esc(m.uid)}" data-role="${esc(m.uid)}">${M.ROLES.map(r => `<option value="${r}" ${m.role === r ? 'selected' : ''}>${M.ROLE_LABEL[r]}</option>`).join('')}</select>`
      : `<span class="chip ${m.role === 'admin' ? 'vioc' : m.role === 'supervisor' ? 'tealc' : 'neutral'} sm">${esc(M.ROLE_LABEL[m.role] || m.role)}</span>`;
    return `<div class="li mem" data-member="${esc(m.uid)}"><span class="av">${esc(ini)}</span><div class="mem-b"><b>${esc(name)}${you ? ' <span class="muted" style="font-weight:500">(you)</span>' : ''}</b><small>${esc(m.email || '')}${isOwner ? ' · created the lab' : ''}${m.joinedAt ? ' · joined ' + esc(d(m.joinedAt)) : ''}</small><span class="mem-st">${status}</span></div>
      <div class="acts">${roleCtl}${admin && !you && !isOwner ? `<button class="btn ghost xs" data-remove="${esc(m.uid)}" aria-label="Remove ${esc(name)}">${I('trash', 'sm')}Remove</button>` : ''}</div></div>`;
  };
  const meRow = members[me] || {};
  const leave = me !== owner ? `<div class="mem-leave"><button class="btn dangerl sm" id="leaveLab">${I('logout', 'sm')}Leave this lab</button><span class="help">Your account stays; you lose access to this lab's data.</span></div>` : '';
  return `<div class="card set-card" id="membersCard"><h2>Staff logins ${whyLink('members', '')}</h2>
    <p class="help">People who sign in to this lab with their own account. Their role decides what they can change. ${esc(M.ROLE_LABEL.technician)}s enter QC and record fixes; supervisors also change tests, lots and targets and sign the month; admins also manage staff and the plan.</p>
    <div class="list">${list.map(row).join('')}</div>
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
    if (!(await confirmBox(`Remove ${esc(m.name || m.email)} from the lab?`, 'They can no longer open this lab. Everything they entered stays, with their initials and the audit log.', 'Remove', true))) return;
    try { await R.home.removeMember(uid); await R._audit('remove', 'member', uid, { role: m.role, email: m.email }, null, 'Staff login removed: ' + (m.name || m.email)); toast('Removed'); ctx.render(); }
    catch (e) { toast(e.message, 'err', 6000); }
  });
  const lv = $('#leaveLab', body);
  if (lv) lv.onclick = async () => {
    const why = M.leaveProblem(members(), owner, me);
    if (why) { toast(why, 'err', 7000); return; }
    if (!(await confirmBox('Leave ' + esc(R.lab.name) + '?', 'You will no longer see this lab. The lab and everything you entered stay. To come back, ask the admin for a new join code.', 'Leave the lab', true))) return;
    try { await R._audit('leave', 'member', me, null, null, 'Left the lab: ' + (R.memberName() || (R.user && R.user.email) || '')); await R.home.leaveLab(); location.replace('/app/#/welcome'); }
    catch (e) { toast(e.message, 'err', 6000); }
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

/* ---------- operators ("Entered by" initials; every plan, no login) ---------- */
function operatorsCard() {
  const list = R.db.staff;
  return `<div class="card set-card"><h2>Operators (“Entered by”) ${whyLink('operators', '')}</h2><p class="help">Everyone who runs QC, with or without a login. Each QC check is stamped with the initials picked on the device – useful on a shared bench PC that stays signed in. Works on every plan.</p>
    <div class="list">${list.map(s => `<div class="li"><span class="av">${esc(s.initials)}</span><div><b>${esc(s.initials)}${s.name ? ' · ' + esc(s.name) : ''}</b><small>${s.active === false ? 'Inactive – hidden from “Entered by”' : s.initials === R.operator() ? 'Entering QC on this device' : 'Active'}</small></div>
      <div class="acts"><button class="btn sec xs" data-ren="${esc(s.id)}" aria-label="Edit ${esc(s.initials)}">${I('pen', 'sm')}Edit</button><button class="btn ghost xs" data-tog="${esc(s.id)}">${s.active === false ? 'Make active' : 'Make inactive'}</button></div></div>`).join('') || '<p class="muted">No operators yet. Add the initials of everyone who runs QC.</p>'}</div>
    <div class="row" style="margin-top:14px"><input class="inp" id="sIni" maxlength="4" placeholder="Initials" style="max-width:120px;text-transform:uppercase" aria-label="Initials"><input class="inp" id="sName" placeholder="Name (optional)" style="max-width:240px" aria-label="Name"><button class="btn pri" id="sAdd">${I('plus', 'sm')}Add</button></div></div>`;
}
function bindOperators(body, ctx) {
  $('#sAdd', body).onclick = async () => { try { await R.addStaff($('#sIni', body).value, $('#sName', body).value); toast('Added'); ctx.render(); } catch (e) { toast(e.message, 'err'); } };
  $$('[data-tog]', body).forEach(b => b.onclick = async () => { const s = D.byId(R.db.staff, b.dataset.tog); await R.saveStaff(Object.assign({}, s, { active: s.active === false })); ctx.render(); });
  $$('[data-ren]', body).forEach(b => b.onclick = async () => {
    const s = D.byId(R.db.staff, b.dataset.ren);
    const v = await openModal({ title: 'Edit ' + s.initials, body: `<div class="field"><label for="eName">Name</label><input class="inp" id="eName" value="${esc(s.name || '')}"></div><p class="help" style="margin-top:8px">Initials stay the same, because past QC checks are stamped with them.</p>`, actions: [{ label: 'Cancel', cls: 'sec', value: 'cancel' }, { label: 'Save', cls: 'pri', value: 'ok' }], collect: el => el.querySelector('#eName').value.trim() });
    if (v == null || v === 'cancel') return;
    await R.saveStaff(Object.assign({}, s, { name: v })); ctx.render();
  });
}
