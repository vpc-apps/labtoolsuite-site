/* Lab QC – QC records typed on this device that never reached the lab (Stage A #14, multi-user review H3).
   The cloud store keeps every QC write in a local outbox until the server confirms it. When the server refuses it –
   for example because the person was removed from the lab while their device was offline – the record stays in the
   outbox, and the person can download it (CSV to read + JSON with everything) and give it to the lab admin. */
import { dayOf, timeOf } from './util.js';

const KIND = { checks: 'QC result', fixes: 'Fix record', notRun: 'Not run', amendments: 'Amendment' };

/** A CSV a person can read and an admin can re-enter from. db (optional): names of tests / levels when still known. */
export function unsentCsv(records, db) {
  const q = v => { const s = String(v == null ? '' : v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const tests = new Map(((db && db.tests) || []).map(t => [t.id, t]));
  const head = ['record', 'run_date', 'run_time', 'test', 'unit', 'values', 'entered_as', 'note', 'typed_at', 'why_not_sent', 'record_id'];
  const rows = records.map(e => {
    const d = e.doc || {}, t = tests.get(d.testId) || {};
    const vals = d.values ? Object.entries(d.values).map(([k, v]) => k + '=' + v).join('; ') : '';
    const date = d.runDate || d.date || d.month || '';
    const note = d.note || d.reason || d.action || d.summary || '';
    return [KIND[e.col] || e.col, date, d.runTime || '', t.name || d.testId || '', t.unit || '', vals, d.operator || d.by || d.openedBy || '', note, d.enteredAt || e.at || '', e.state === 'rejected' ? 'refused by the server (' + (e.code || '') + ')' : 'not sent yet', d.id || e.id];
  });
  return [head.join(',')].concat(rows.map(r => r.map(q).join(','))).join('\r\n');
}

export function unsentJson(records, lab) {
  return JSON.stringify({ app: 'Lab QC', kind: 'records-not-sent', lab: lab ? { id: lab.id || '', name: lab.name || '' } : null, exportedAt: new Date().toISOString(), records }, null, 2);
}

/** Short text: "3 QC results and 1 fix record". */
export function unsentSummary(records) {
  const n = {}; for (const e of records) n[e.col] = (n[e.col] || 0) + 1;
  const names = { checks: ['QC result', 'QC results'], fixes: ['fix record', 'fix records'], notRun: ['"not run" note', '"not run" notes'], amendments: ['amendment', 'amendments'] };
  return Object.entries(n).map(([c, k]) => k + ' ' + ((names[c] || [c, c])[k === 1 ? 0 : 1])).join(' and ');
}

/** Download both files (browser). */
export function downloadUnsent(records, lab, db) {
  const stamp = dayOf(new Date().toISOString()) + '_' + timeOf(new Date().toISOString()).replace(':', '');
  const save = (name, text, type) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); };
  save('labqc-not-sent-' + stamp + '.csv', unsentCsv(records, db), 'text/csv');
  setTimeout(() => save('labqc-not-sent-' + stamp + '.json', unsentJson(records, lab), 'application/json'), 300);
}
