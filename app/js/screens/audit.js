/* Lab QC – Settings → Audit log: who changed what, newest first (Lab and Lab Plus; unlocked during the beta / trial).
   The audit log is insert-only. In the cloud it is read on demand (one read per entry), not kept in memory.
   The CSV download stays in Backup & export on every plan (export is never limited). */
import { R } from '../repo.js';
import { esc, $, fmtDate, timeOf, dayOf } from '../util.js';
import { I, whyLink, emptyState } from '../ui.js';
import { featureCard } from './plan.js';
import { auditKind, auditLogin, loginLabel, auditTime } from '../auditlog.js';

const ACTIONS = [['', 'Everything'], ['create', 'Added'], ['edit', 'Edited'], ['delete', 'Deleted'], ['update', 'Changed'], ['sign', 'Signed'], ['amend', 'Amendments'], ['unlock', 'Unlocked'], ['role', 'Roles and staff']];
const PAGE = 100;

export function auditPage(body, ctx) {
  if (!R.can('audit')) {
    body.innerHTML = `<div class="card set-card"><h2>Audit log ${whyLink('audit', '')}</h2><p class="help">Every change in Lab QC is recorded (who, when, what), on every plan. Viewing it here is part of Lab and Lab Plus. You can always download it as CSV in Backup & export.</p></div>${featureCard('audit', 'The record is kept on Free too and is in every backup and CSV export.')}`;
    return;
  }
  body.innerHTML = `<div class="card set-card"><h2>Audit log ${whyLink('audit', '')}</h2><p class="help">Every change, newest first. Entries cannot be changed or deleted. ${R.cloud && !R.sandbox ? 'The time and the login come from the server; "entered as" shows the initials picked on the device.' : ''}</p>
    <div class="row au-filters"><label class="sr" for="auQ">Search the audit log</label><input class="inp" id="auQ" type="search" placeholder="Search: test, initials, reason…" style="max-width:300px"><label class="sr" for="auA">Kind of change</label><select class="inp" id="auA" style="max-width:200px">${ACTIONS.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></div>
    <div id="auList" aria-live="polite"><p class="help">Loading…</p></div></div>`;
  let all = [], shown = PAGE;
  const mem = R.members() || {};
  // Stage A #15: server time + real login; the typed initials are only "entered as"; the kind comes from the entry type
  const row = e => {
    const t = auditTime(e), srv = !!e.serverAt, l = auditLogin(e, mem), lg = loginLabel(l);
    return `<tr${e.imported ? ' class="au-imp"' : ''}><td class="nowrap">${esc(fmtDate(dayOf(t), R.fmt()))} <span class="muted">${esc(timeOf(t))}</span>${R.cloud && !R.sandbox && !srv ? '<br><span class="small muted">device time</span>' : ''}</td>
      <td>${lg ? `<span class="au-login">${esc(lg)}</span>` : ''}${e.by ? `${lg ? '<br>' : ''}<span class="small muted">entered as ${esc(e.by)}</span>` : (lg ? '' : '–')}</td>
      <td><b class="au-kind">${esc(auditKind(e))}</b>${e.imported ? ' <span class="small muted">(imported)</span>' : ''}<br>${esc(e.summary || '')}</td></tr>`;
  };
  const draw = () => {
    const q = $('#auQ', body).value.trim().toLowerCase(), a = $('#auA', body).value;
    const rows = all.filter(e => (!a || e.action === a || (a === 'role' && ['role', 'remove', 'leave'].includes(e.action)) || (a === 'role' && e.entity === 'joinCode'))
      && (!q || [e.summary, e.by, e.entity, e.action, auditKind(e), loginLabel(auditLogin(e, mem))].join(' ').toLowerCase().includes(q)));
    const box = $('#auList', body);
    if (!all.length) { box.innerHTML = emptyState('history', 'No entries yet', 'Changes appear here as soon as anything is entered or changed.'); return; }
    if (!rows.length) { box.innerHTML = '<p class="help" style="margin-top:12px">No entries match.</p>'; return; }
    box.innerHTML = `<div class="tblwrap"><table class="autbl"><caption class="sr">Audit log entries</caption><thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">What</th></tr></thead><tbody>${rows.slice(0, shown).map(row).join('')}</tbody></table></div>
      <p class="help" style="margin-top:8px">${rows.length > shown ? `Showing ${shown} of ${rows.length}. <button class="linkbtn" id="auMore">Show more</button>` : `${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}`}</p>`;
    const more = $('#auMore', body); if (more) more.onclick = () => { shown += PAGE; draw(); };
  };
  R.auditLog().then(log => { all = log.slice().sort((x, y) => String(auditTime(y)).localeCompare(String(auditTime(x)))); draw(); },
    e => { $('#auList', body).innerHTML = `<div class="note warn">${I('triangle')}<span>The audit log could not be read (${esc(e.code || e.message)}). Check the connection and try again.</span></div>`; });
  $('#auQ', body).oninput = () => { shown = PAGE; draw(); };
  $('#auA', body).onchange = () => { shown = PAGE; draw(); };
}

