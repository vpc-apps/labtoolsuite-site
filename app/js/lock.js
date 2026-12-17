/* Lab QC – month lock in the UI: before a change lands in a signed month, ask for the amendment reason.
   The change is never refused (DESIGN 12.1 #8): it is saved and recorded as "Amended after sign-off". */
import { R } from './repo.js';
import { esc, monthName, fmtDate, dayOf } from './util.js';
import { askReason } from './ui.js';

export const AMEND_REASONS = ['Result found later (paper log)', 'Typed on the wrong day', 'Correction after the review', 'Entered on a device that was offline'];

/** Short line for forms: "November 2026 is signed – a change is recorded as an amendment." ('' when not locked) */
export function lockNote(dates) {
  const ms = R.lockedMonths(dates);
  if (!ms.length) return '';
  return `${ms.map(monthName).join(' and ')} ${ms.length > 1 ? 'are' : 'is'} signed and locked. Saving is still allowed; the change is recorded as an amendment after sign-off.`;
}

/**
 * When any of these dates is in a signed month, ask for the reason (required).
 * Resolves with { reason } (reason '' when nothing is locked) or null when the user cancels.
 */
export async function amendReasonFor(dates, what) {
  const ms = R.lockedMonths(dates);
  if (!ms.length) return { reason: '' };
  const rv = R.lockOf(ms[0]);
  const who = rv && rv.signedBy ? (rv.signedBy.name || rv.signedBy.initials || '') : '';
  const reason = await askReason({
    title: `${monthName(ms[0])} is signed`,
    text: `${esc(what || 'This change')} goes into ${esc(ms.map(monthName).join(' and '))}, which was signed${who ? ' by ' + esc(who) : ''}${rv && rv.signedAt ? ' on ' + esc(fmtDate(dayOf(rv.signedAt), R.fmt())) : ''}. It will be saved and shown on the review and the report as <b>Amended after sign-off</b>.`,
    label: 'Reason for the amendment', reasons: AMEND_REASONS, okLabel: 'Save as amendment', placeholder: 'Why is this month being changed after sign-off?',
  });
  return reason ? { reason } : null;
}
