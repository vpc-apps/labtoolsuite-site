/* Lab QC – staff logins: roles and join codes (pure helpers; the Firestore writes are in firestore_store.js).

   Invites work by JOIN CODE (DESIGN 12.2), so no email sender is needed:
     * an admin creates a code with a role (technician / supervisor / admin), valid for 7 days, single or multi use;
     * the new person signs up or logs in, chooses "Join an existing lab" on Welcome and types the code;
     * one batch writes their membership (role taken from the code), counts the use on the code and points
       users/{uid} at the lab. The security rules check the code (exists, not revoked, not expired, uses left, same
       role), so nobody can pick their own role and no server is needed.
   Code documents: joinCodes/{code} = { labId } (lets the joiner find the lab) and
                   labs/{labId}/joinCodes/{code} = { code, role, multi, maxUses, uses, usedBy, expiresAt, createdAt, createdBy, revoked } */

export const ROLES = ['admin', 'supervisor', 'technician'];
export const ROLE_LABEL = { admin: 'Admin', supervisor: 'Supervisor', technician: 'Technician' };
export const ROLE_TEXT = {
  admin: 'Everything, plus staff, roles and the plan.',
  supervisor: 'Enters QC, edits tests, lots and targets, reviews and signs the month.',
  technician: 'Enters QC, records fixes and "not run". Cannot change targets, tests or settings.',
};
// no 0/O, 1/I/L: easy to read out and type
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LEN = 10;
export const CODE_RE = new RegExp('^[' + CODE_ALPHABET + ']{' + CODE_LEN + '}$');

/** A random join code (crypto random; about 49 bits). */
export function newJoinCode(rand) {
  const bytes = rand ? rand(CODE_LEN) : (() => { const b = new Uint8Array(CODE_LEN); globalThis.crypto.getRandomValues(b); return b; })();
  let s = '';
  for (let i = 0; i < CODE_LEN; i++) s += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return s;
}
/** Tidy what a person typed: upper case, no spaces or dashes; "abcde-fghjk" → "ABCDEFGHJK". */
export function cleanCode(typed) { return String(typed || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
export function isCodeFormat(c) { return CODE_RE.test(c); }
/** Shown as two groups for reading out: ABCDE-FGHJK */
export function showCode(c) { return String(c || '').replace(/^(.{5})(.+)$/, '$1-$2'); }

/** State of a code at `now`: 'active' | 'used' | 'expired' | 'revoked'. */
export function codeState(c, now = Date.now()) {
  if (!c) return 'revoked';
  if (c.revoked) return 'revoked';
  if ((c.uses || 0) >= (c.maxUses || 1)) return 'used';
  const exp = typeof c.expiresAt === 'string' ? Date.parse(c.expiresAt) : c.expiresAt && c.expiresAt.toMillis ? c.expiresAt.toMillis() : +c.expiresAt;
  if (!(exp > now)) return 'expired';
  return 'active';
}
/** Why joining with this code fails, or '' when it can be used. */
export function codeProblem(c, now = Date.now()) {
  const s = codeState(c, now);
  return s === 'active' ? '' : {
    revoked: 'This code is not valid. Check it, or ask your lab admin for a new one.',
    used: 'This code has already been used. Ask your lab admin for a new one.',
    expired: 'This code has expired (codes last 7 days). Ask your lab admin for a new one.',
  }[s];
}

/** Admins in the member list. */
export const adminsOf = members => Object.values(members || {}).filter(m => m && m.role === 'admin');
/**
 * Can `me` change `target`'s role to `role`? The lab owner always stays an admin, so a lab never loses its last admin.
 * Returns '' when allowed, otherwise the reason.
 */
export function roleChangeProblem(members, ownerUid, meUid, targetUid, role) {
  const me = members[meUid], t = members[targetUid];
  if (!me || me.role !== 'admin') return 'Only an admin can change roles.';
  if (!t) return 'This person is no longer in the lab.';
  if (!ROLES.includes(role)) return 'Unknown role.';
  if (targetUid === ownerUid && role !== 'admin') return 'The person who created the lab always stays an admin.';
  if (t.role === 'admin' && role !== 'admin' && adminsOf(members).length <= 1) return 'A lab needs at least one admin.';
  return '';
}
export function removeProblem(members, ownerUid, meUid, targetUid) {
  const me = members[meUid];
  if (!me || me.role !== 'admin') return 'Only an admin can remove people.';
  if (targetUid === meUid) return 'To leave the lab yourself, use "Leave this lab".';
  if (targetUid === ownerUid) return 'The person who created the lab cannot be removed.';
  if (members[targetUid] && members[targetUid].role === 'admin' && adminsOf(members).length <= 1) return 'A lab needs at least one admin.';
  return '';
}
export function leaveProblem(members, ownerUid, meUid) {
  if (meUid === ownerUid) return 'You created this lab, so you cannot leave it. To close it, delete your account and lab data.';
  const me = members[meUid];
  if (me && me.role === 'admin' && adminsOf(members).length <= 1) return 'You are the only admin. Make someone else an admin first.';
  return '';
}
/** Members in display order: owner, admins, supervisors, technicians; then by name. */
export function sortMembers(members, ownerUid) {
  const rank = { admin: 0, supervisor: 1, technician: 2 };
  return Object.values(members || {}).filter(Boolean).sort((a, b) => (b.uid === ownerUid) - (a.uid === ownerUid) || (rank[a.role] ?? 3) - (rank[b.role] ?? 3) || String(a.name || a.email || '').localeCompare(String(b.name || b.email || '')));
}
