/* Lab QC – audit log rows for the screen and the CSV (Stage A #15, multi-user review H4).
   Each entry is shown with the SERVER time and the real LOGIN (stamped by the server rules), the initials typed on the
   device as "entered as", and a kind label that comes from the entry type (action + entity) – never only from the free
   summary text, so a made-up "Month signed by …" summary cannot pass as a signature.
   Entries brought in from a backup are labelled "imported" with the login of the old lab when it is known.
   Entries from before 2026-12 have no e-mail / name stored: the name then comes from the current staff list. */

const ACTION = {
  create: 'Added', update: 'Changed', delete: 'Deleted', edit: 'Edited', confirm: 'Confirmed', amend: 'Amended after sign-off',
  retarget: 'Re-checked', crossover: 'Crossover', import: 'Imported', restore: 'Backup restored', migrate: 'Beta data', 'beta-note': 'Beta note',
  join: 'Joined', leave: 'Left', remove: 'Removed', role: 'Role changed', owner: 'Ownership', sign: 'Month signed', unlock: 'Month unlocked',
  profile: 'Own name changed', revoke: 'Code revoked',
};
const ENTITY = {
  lab: 'lab', machine: 'machine', test: 'test', lot: 'control lot', target: 'target', check: 'QC result', closedDay: 'closed day',
  fix: 'fix', joinCode: 'join code', notRun: 'not run', review: 'review', staff: 'operator', member: 'staff login',
};

/** "Month signed", "Added · QC result", … ('' parts left out). */
export function auditKind(e) {
  const a = ACTION[e.action] || e.action || '', n = ENTITY[e.entity] || e.entity || '';
  if (['sign', 'unlock', 'restore', 'profile', 'revoke', 'amend', 'join', 'leave', 'owner'].includes(e.action)) return a;
  return [a, n].filter(Boolean).join(' · ');
}

/**
 * The login of an entry: { name, email, uid, note }. members = uid → { name, email } (the lab's staff logins now).
 * note: 'left the lab' | 'imported – login of the old lab' | 'older entry' | ''.
 */
export function auditLogin(e, members) {
  const m = members || {};
  if (e.imported) {
    const o = e.orig || {};
    const name = o.login || (o.uid && m[o.uid] && m[o.uid].name) || '';
    return { name, email: o.email || '', uid: o.uid || '', note: 'imported from a backup' + (e.uid ? ' (brought in by ' + (who(m, e) || 'this lab') + ')' : '') };
  }
  if (!e.uid) return { name: '', email: '', uid: '', note: '' };   // this computer / sample lab: no logins
  const cur = m[e.uid];
  return { name: (cur && cur.name) || e.login || '', email: e.email || (cur && cur.email) || '', uid: e.uid, note: cur ? '' : 'no longer in the lab' };
}
function who(m, e) { const c = m[e.uid]; return (c && (c.name || c.email)) || e.login || e.email || ''; }

/** One line for the screen: login label (name · e-mail), or '' when there is none (this computer). */
export function loginLabel(l) {
  const main = [l.name, l.email].filter(Boolean).join(' · ') || (l.uid ? 'login ' + l.uid.slice(0, 6) + '…' : '');
  return main + (l.note ? (main ? ' – ' : '') + l.note : '');
}

/** The CSV of the whole log: server time and login first (newest last, as stored). */
export function auditCsv(log, members) {
  const q = v => { const s = String(v == null ? '' : v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const head = ['server_time', 'login_name', 'login_email', 'login_uid', 'login_note', 'entered_as', 'device_time', 'kind', 'action', 'entity', 'entity_id', 'summary', 'imported'];
  const rows = log.map(e => { const l = auditLogin(e, members); return [e.serverAt || '', l.name, l.email, l.uid, l.note, e.by || '', e.at || '', auditKind(e), e.action, e.entity, e.entityId, e.summary, e.imported ? 'yes' : '']; });
  return [head.join(',')].concat(rows.map(r => r.map(q).join(','))).join('\r\n');
}

/** Sort key: the server time when there is one, else the device time. */
export const auditTime = e => e.serverAt || e.at || '';
