/* Lab QC – plans in the app: Settings → Plan & billing, upgrade cards (limits and paid features), the beta note,
   read-only / grace banners. Payments and the trial go through the plan-check Worker and stay switched off until
   CONFIG.PAYMENTS_LIVE / CONFIG.TRIAL_LIVE are true (config.js). */
import { R } from '../repo.js';
import { CONFIG } from '../config.js';
import * as P from '../plans.js';
import { esc, fmtDate } from '../util.js';
import { I, chip, openModal, toast } from '../ui.js';
import { apiCall } from '../api.js';

// plan dates are calendar days stored as UTC end-of-day (not moments): keep the stored day
const d = iso => (iso ? fmtDate(iso.slice(0, 10), R.fmt()) : '–');
const lim = n => (n === Infinity ? 'Unlimited' : String(n));
const price = t => { const p = CONFIG.PRICES[t]; if (!p) return (R.lab && R.lab.country === 'IN') ? '₹0' : '$0'; return (R.lab && R.lab.country === 'IN') ? `₹${p.inr.toLocaleString('en-IN')}/yr + GST` : `$${p.usd}/yr`; };
/* Stage A #21 / owner decision D1: paid plans are OPTIONAL founding-lab plans until the beta ends; the free promise stays.
   No e-mail link: "Reserve founding price" records the wanted plan on the lab (lab.foundingInterest – an ordinary lab
   setting, written by an admin or supervisor; the plan itself stays server-only). /pricing/ → /signup/?plan=… keeps the
   choice in this browser (INTEREST_KEY) until the lab exists. */
export const INTEREST_KEY = 'labqc_plan_interest';
export function pendingInterest() {
  try { const v = JSON.parse(localStorage.getItem(INTEREST_KEY) || 'null'); return v && P.TIERS[v.tier] && v.tier !== 'free' ? v : null; } catch (e) { return null; }
}
export function reservedText(fi) { return fi && P.TIERS[fi.tier] ? `Founding price reserved: ${P.TIERS[fi.tier].label} (${d(fi.at)})` : ''; }
function reserveButton(tier) {
  const fi = R.lab && R.lab.foundingInterest;
  if (fi && P.TIERS[fi.tier]) return `<span class="chip tealc sm reserved">${I('lock', 'xs')}${esc(reservedText(fi))}</span>`;
  return `<button type="button" class="btn ghost sm" data-reserve="${esc(tier || 'lab')}">${I('lock', 'sm')}Reserve founding price</button>`;
}
export async function reserveFounding(tier) {
  if (!P.TIERS[tier] || tier === 'free') tier = 'lab';
  if (!R.cloud || R.sandbox) { toast(R.sandbox || R.sampleOnly ? 'This is the sample lab – nothing is reserved. Sign up free to reserve the founding price for your lab.' : 'Reserving a price needs a lab in an account (sign up free).', '', 6000); return false; }
  if (!R.canManage()) { toast('Only a lab admin or supervisor can reserve a plan. Ask your lab admin.', 'err', 6000); return false; }
  const lab = Object.assign({}, R.lab, { foundingInterest: { tier, at: new Date().toISOString(), by: (R.user && R.user.email) || '' } });
  await R.saveLab(lab);
  try { localStorage.removeItem(INTEREST_KEY); } catch (e) { /* ignore */ }
  toast(`Founding price reserved for ${P.TIERS[tier].label}. Nothing is charged; everything stays free until ${d(CONFIG.BETA_ENDS_AT + 'T23:59:59Z')}.`, '', 6000);
  return true;
}

/** The buttons under every upgrade card: see plans · upgrade (or "Payments open soon") · founding-lab list. */
function upgradeButtons(tier, here) {
  const pay = CONFIG.PAYMENTS_LIVE && R.isAdmin() && R.cloud && !R.sandbox
    ? `<button class="btn pri sm" data-checkout="${esc(tier || 'lab')}">${I('arrow-up', 'sm')}${R.planInfo().isBeta ? `Choose ${esc(P.TIERS[tier || 'lab'].label)} now – optional, founding price` : `Upgrade to ${esc(P.TIERS[tier || 'lab'].label)}`}</button>`
    : `<button class="btn pri sm" disabled aria-describedby="payNote">${I('arrow-up', 'sm')}Upgrade</button><span class="help" id="payNote">Payments open soon</span>`;
  return `<div class="row up-acts">${pay}${here ? '' : '<a class="btn sec sm" href="#/settings/plan">See plans</a>'}${reserveButton(tier)}</div>`;
}
/** A friendly card instead of a blocked action (limits, paid features). Nothing already in the lab is ever locked. */
export function upgradeCard(title, text, tier) {
  return `<div class="card upcard" role="note"><div class="up-ic">${I('spark', 'lg')}</div><div class="up-b"><b class="up-t">${esc(title)}</b><p class="muted">${text}</p>${upgradeButtons(tier)}</div></div>`;
}
export function featureCard(feature, extra) {
  const f = P.FEATURES[feature];
  return upgradeCard(`${f.name}: Lab and Lab Plus`, `Your lab is on ${esc(R.planInfo().label)}. ${extra || ''} Everything you already recorded stays as it is.`, f.min);
}
/** Show the limit card as a dialog. `check` comes from R.canAdd(). */
export async function showLimit(check) {
  await openModal({ title: check.title, body: `<p class="muted" style="margin-bottom:14px">${esc(check.text)}</p>${upgradeButtons(check.upgradeTo)}`, actions: [{ label: 'OK', cls: 'sec', value: 'ok' }] });
}

/** Small "Beta – all features free until …" note (Today, Plan & billing, Account). */
export function betaNote(cls = '') {
  const pl = R.planInfo();
  if (pl.demo || !(pl.isBeta || pl.isTrial)) return '';
  return `<a class="betanote ${cls}" href="#/settings/plan">${I('spark', 'sm')}<span><b>${esc(P.planNote(pl, x => fmtDate(x, R.fmt())))}</b>${pl.isBeta ? '<span class="bn-sub"> · Paid plans optional until then</span>' : ''}</span>${I('chev-r', 'sm')}</a>`;
}
/** App-wide banners: my login is read-only (seat beyond the plan), or the grace period is running. */
export function seatBanner() {
  if (!R.cloud || R.sandbox || !R.home) return '';
  const seat = R.seat(), pl = R.planInfo();
  if (seat === 'readonly') return `<div class="vbanner del" role="alert">${I('lock')}<span><b>Your login is read-only.</b> This lab's plan (${esc(pl.label)}) includes ${pl.limits.staff} staff ${pl.limits.staff === 1 ? 'login' : 'logins'}. You can still see QC, charts and reports. Ask your lab admin.</span></div>`;
  if (seat === 'grace') return `<div class="vbanner" role="note">${I('clock')}<span>This lab's plan changed to ${esc(pl.label)} (${pl.limits.staff} staff ${pl.limits.staff === 1 ? 'login' : 'logins'}). Your login becomes read-only on <b>${esc(d(pl.graceEndsAt))}</b> unless the plan changes.</span></div>`;
  return '';
}

/* ---------- Settings → Plan & billing ---------- */
export function planPage(body, ctx) {
  const pl = R.planInfo(), u = R.usage(), admin = R.isAdmin() && R.cloud && !R.sandbox;
  const bar = kind => {
    const l = pl.limits[kind], n = u[kind] || 0, pct = l === Infinity ? 8 : Math.min(100, Math.round(100 * n / Math.max(1, l)));
    return `<div class="usage"><div class="us-h"><span>${esc({ machines: 'Machines', tests: 'Tests', staff: 'Staff logins' }[kind])}</span><b>${esc(P.usageText(kind, pl, u))}</b></div><div class="pbar ${n > l ? 'over' : ''}" role="img" aria-label="${esc(P.usageText(kind, pl, u))}"><i style="width:${pct}%"></i></div></div>`;
  };
  const statusChip = pl.isBeta ? chip('vioc', 'Beta', 'sm') : pl.isTrial ? chip('tealc', 'Trial', 'sm') : pl.status === 'past_due' ? chip('warn', 'Payment due', 'sm') : pl.status === 'cancelled' ? chip('neutral', 'Cancelled', 'sm') : chip('pass', 'Active', 'sm');
  let what = '';
  if (pl.demo) what = `<p class="help">${R.sampleOnly || R.sandbox ? 'The sample lab shows every feature.' : 'On this computer every feature is shown.'} Plans apply to labs in an account.</p>`;
  else if (pl.isBeta) what = `<div class="note vio">${I('spark')}<span><b>Beta – all features free until ${esc(d(pl.betaEndsAt))}</b> (${pl.daysLeft} days left). Every lab gets Lab Plus during the beta, and that promise stays. Paid plans are optional until then: a lab that reserves or chooses one early keeps the founding-lab price – <a class="linkbtn" href="/pricing/" target="_blank" rel="noopener">see pricing</a>. Your data stays yours on every plan.</span></div>`;
  else if (pl.isTrial) what = `<div class="note info">${I('clock')}<span><b>Lab Plus trial: ${pl.daysLeft} ${pl.daysLeft === 1 ? 'day' : 'days'} left</b> (until ${esc(d(pl.trialEndsAt))}). Afterwards the lab goes back to ${esc(P.TIERS[pl.stored === 'free' ? 'free' : pl.stored].label)}; nothing is deleted or locked.</span></div>`;
  else if (pl.isPaid) what = `<p class="help">${pl.status === 'cancelled' ? 'Cancelled – the plan stays until ' : 'Renews on '}${esc(d(pl.periodEnd))}.${pl.status === 'past_due' ? ' The last payment did not go through; please update the payment method.' : ''}</p>`;
  else what = `<p class="help">Free includes 1 machine, 15 tests and 1 staff login, with every QC rule, charts, fix steps, reports and backups.</p>`;
  const grace = !pl.demo && pl.graceEndsAt && pl.inGrace ? `<div class="note warn" style="margin-top:10px">${I('clock')}<span>The plan changed on ${esc(d(pl.downgradedAt))}. Staff logins beyond the plan become read-only on <b>${esc(d(pl.graceEndsAt))}</b> (14-day grace). Signed months stay signed and no data is removed.</span></div>` : '';
  const trialBtn = CONFIG.TRIAL_LIVE && admin && pl.canStartTrial && !pl.isBeta && !pl.isTrial ? `<button class="btn sec sm" id="trialGo">${I('clock', 'sm')}Start 14-day Lab Plus trial – no card</button>` : '';
  const portal = CONFIG.PAYMENTS_LIVE && admin && pl.isPaid ? `<button class="btn sec sm" id="portalGo">${I('file', 'sm')}Invoices and billing</button>` : '';
  const rows = [
    ['Machines', t => lim(P.TIERS[t].machines)],
    ['Tests', t => lim(P.TIERS[t].tests)],
    ['Staff logins (roles: admin, supervisor, technician)', t => String(P.TIERS[t].staff)],
    ['Operators picked on shared bench PCs (“Entered by”)', () => '✓'],
    ['All QC rules, charts, fix steps, CSV import, backups, history', () => '✓'],
    ['A different rule set per test', t => (P.TIERS[t].perTestRules ? '✓' : '–')],
    ['In-app monthly sign-off and month lock', t => (P.TIERS[t].signoff ? '✓' : 'Print and sign on paper')],
    ['Audit trail view', t => (P.TIERS[t].audit ? '✓' : '–')],
    ['Monthly PDF report', t => (P.TIERS[t].footer ? 'With “Lab QC Free” footer' : 'No footer')],
  ];
  const cur = pl.demo ? '' : pl.tier;
  const want = !pl.demo && !(R.lab && R.lab.foundingInterest) && pendingInterest();
  const wantCard = want ? `<div class="note info" id="wantNote" style="margin-bottom:12px">${I('lock')}<span>You chose <b>${esc(P.TIERS[want.tier].label)}</b> on the pricing page. ${R.canManage() ? 'Reserve its founding-lab price for this lab? Nothing is charged.' : 'Ask your lab admin to reserve it.'}</span>${R.canManage() ? `<button type="button" class="btn pri sm" data-reserve="${esc(want.tier)}">Reserve ${esc(P.TIERS[want.tier].label)}</button>` : ''}</div>` : '';
  body.innerHTML = `${wantCard}<div class="card set-card"><h2>Your plan ${statusChip}</h2>
      <div class="plan-now"><div class="pn-t">${esc(pl.label)}</div>${pl.isBeta || pl.isTrial ? `<span class="help">${pl.isBeta ? 'beta' : 'trial'} – stored plan: ${esc(P.TIERS[pl.stored].label)}</span>` : ''}</div>
      ${what}${grace}
      <div class="row" style="margin-top:12px">${trialBtn}${portal}</div></div>
    <div class="card set-card"><h2>Usage</h2>${bar('machines')}${bar('tests')}${R.cloud && !R.sandbox ? bar('staff') : ''}
      <p class="help" style="margin-top:8px">Limits only stop adding new machines, tests or staff logins. Daily QC, editing, charts, history and export always work – also when a lab is over a limit.</p></div>
    <div class="card set-card"><h2>Compare plans</h2><div class="tblwrap"><table class="plantbl"><caption class="sr">Lab QC plans</caption>
      <thead><tr><th scope="col">Feature</th>${P.TIER_ORDER.map(t => `<th scope="col" class="${t === cur ? 'cur' : ''}">${esc(P.TIERS[t].label)}${t === cur ? '<br><small>your plan</small>' : ''}<br><small class="pr">${esc(price(t))}</small></th>`).join('')}</tr></thead>
      <tbody>${rows.map(([n, f]) => `<tr><th scope="row">${esc(n)}</th>${P.TIER_ORDER.map(t => `<td class="${t === cur ? 'cur' : ''}">${esc(f(t))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      ${R.lab && R.lab.foundingInterest ? `<p class="help" style="margin-top:10px">${I('lock', 'xs')} ${esc(reservedText(R.lab.foundingInterest))}. We will tell you when paid plans open; choosing one stays optional until ${esc(d(CONFIG.BETA_ENDS_AT + 'T23:59:59Z'))}.</p>` : ''}
      <p class="help" style="margin-top:10px">Founding-lab prices are kept for as long as you stay subscribed. Coming later (not in any plan yet): two-step approval, audit export, sigma metrics, EQA log.</p>
      <div class="up-foot">${upgradeButtons(pl.tier === 'free' ? 'lab' : 'labplus', true)}</div>
      ${!admin && R.cloud && !R.sandbox ? '<p class="help" style="margin-top:8px">Only a lab admin can change the plan.</p>' : ''}</div>`;
  const tg = body.querySelector('#trialGo');
  if (tg) tg.onclick = async () => { tg.disabled = true; try { await apiCall('/trial/start', {}); toast('Trial started – all Lab Plus features for 14 days'); } catch (e) { toast(e.message, 'err', 6000); tg.disabled = false; } };
  const pg = body.querySelector('#portalGo');
  if (pg) pg.onclick = async () => { try { const r = await apiCall('/portal', {}); location.href = r.link; } catch (e) { toast(e.message, 'err', 6000); } };
}

/* ---------- reserve the founding price (no payment, no e-mail) ---------- */
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-reserve]');
  if (!b) return;
  e.preventDefault();
  b.disabled = true;
  let ok = false;
  try { ok = await reserveFounding(b.dataset.reserve); } catch (x) { toast(x.message, 'err', 6000); }
  b.disabled = false;
  if (!ok) return;
  if (location.hash === '#/settings/plan') window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = '#/settings/plan';
});

/* ---------- checkout (only when CONFIG.PAYMENTS_LIVE) ---------- */
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-checkout]');
  if (!b || !CONFIG.PAYMENTS_LIVE) return;
  e.preventDefault();
  b.disabled = true;
  try { const r = await apiCall('/checkout', { tier: b.dataset.checkout }); location.href = r.checkout_url; }
  catch (x) { toast(x.message, 'err', 6000); b.disabled = false; }
});
