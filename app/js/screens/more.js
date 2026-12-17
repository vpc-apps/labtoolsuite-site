/* Lab QC – More (phone menu) and the Help page. (Review has its own screen: monthreview.js) */
import { R } from '../repo.js';
import { esc, monthName } from '../util.js';
import { reviewReminder } from '../review.js';
import { I, whyLink } from '../ui.js';
import { HELP, maybeTour } from './help.js';

export function render(main, params, ctx) {
  if (params.name === 'help') return help(main, ctx);
  const it = (href, ic, t, sub, dot) => `<a href="${href}"><span class="ic">${I(ic)}</span><span>${t}${sub ? `<br><small class="muted" style="font-weight:500">${sub}</small>` : ''}</span>${dot ? '<span class="dot" aria-hidden="true"></span>' : ''}${I('chev-r')}</a>`;
  const tech = R.cloud && !R.sandbox && R.role() === 'technician';
  const rem = R.lab && !tech ? reviewReminder(R.db, R.today()) : {};
  main.innerHTML = `<div class="pg narrow"><div class="pg-head"><div><h1 class="pg-t">More</h1><div class="pg-sub">${esc(R.lab ? R.lab.name : '')}${R.sandbox ? ' · sample lab' : ''} ${whyLink('today', 'Help')}</div></div></div>
    <div class="more-list">${it('#/review', 'clip', 'Review', rem.card ? esc(monthName(rem.card)) + ' review is waiting' : 'Monthly review and sign-off', rem.overdue)}${it('#/reports', 'file', 'Reports', 'Monthly PDF report')}${it('#/settings/tests', 'flask', 'Tests & controls')}${it('#/settings/staff', 'users', 'People', R.cloud && !R.sandbox ? 'Logins, roles, bench operators' : 'Bench operators')}${it('#/settings/rules', 'calendar', 'Rules & schedule', 'Shifts and closed days')}${it('#/settings/import', 'upload', 'Import CSV')}${it('#/settings/backup', 'database', 'Backup & export')}${it('#/settings/audit', 'history', 'Audit log', 'Who changed what')}${it('#/settings/lab', 'building', 'Lab settings')}${R.cloud || R.sampleOnly ? it('#/settings/account', 'user', 'Account', R.cloud && R.user ? esc(R.user.email) + ' · sign out' : 'Create a free account') : ''}${tech ? '' : it('#/settings/plan', 'spark', 'Plan & billing', esc(R.planInfo().label) + (R.planInfo().isBeta ? ' · beta' : ''))}${it('#/help', 'help', 'Help')}<a href="#" data-feedback><span class="ic">${I('note')}</span><span>Send feedback<br><small class="muted" style="font-weight:500">Ideas, problems, questions</small></span>${I('chev-r')}</a></div></div>`;
}

function help(main, ctx) {
  const keys = ['today', 'entry', 'verdicts', 'rules', 'learning', 'targets', 'lots', 'fixes', 'charts', 'schedule', 'edit', 'operators', 'members', 'import', 'backup', 'audit', 'sample', 'review', 'plan'];
  main.innerHTML = `<div class="pg narrow"><div class="pg-head"><div><div class="hello">Help</div><h1 class="pg-t">How Lab QC works</h1><div class="pg-sub">Short answers in plain words. The ? button at the top opens this page from any screen.</div></div><button class="btn sec" id="tour">${I('spark', 'sm')}Quick tour</button></div>
    <div class="more-list">${keys.map(k => `<a href="#/help" data-why="${k}"><span class="ic">${I('help')}</span><span>${esc(HELP[k].title)}</span>${I('chev-r')}</a>`).join('')}</div>
    <p class="help" style="margin-top:18px">Questions or ideas: <button class="linkbtn" data-feedback style="min-height:24px">send feedback</button> or write to support@vpcapps.net · Lab QC is not a medical device and does not replace your lab's SOP.</p></div>`;
  main.querySelector('#tour').onclick = () => { ctx.go('today'); setTimeout(() => maybeTour(true), 250); };
}
