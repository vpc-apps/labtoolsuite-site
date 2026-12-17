/* Lab QC – plans, limits and entitlements (pure logic: no DOM, no Firebase; shared by the app, the Worker and tests).

   The lab's plan lives in labs/{labId}.plan and is written ONLY by the server (plan-check Worker / admin tooling):
     plan = { tier: 'free'|'lab'|'labplus', status: 'active'|'trialing'|'beta'|'past_due'|'cancelled',
              trialEndsAt, trialUsed, betaEndsAt, periodEnd, downgradedAt, source: 'beta'|'trial'|'dodo'|'admin'|'cron',
              subscriptionId, customerId, eventAt, updatedAt }
   A lab without a plan field is a Free lab. The client RESOLVES the effective entitlement:
     * during the beta (today <= betaEndsAt) every lab gets Lab Plus features, status 'beta';
     * an opt-in trial gives Lab Plus until trialEndsAt (once per lab);
     * a paid plan counts while active / past_due, and when cancelled until the end of the paid period;
     * the best of these wins.
   Plan rules (DESIGN 12.1 #7): limits only stop adding NEW machines, tests or staff; over-limit items keep accepting QC;
   after a downgrade, staff logins beyond the plan become read-only after a 14-day grace; signed months stay signed. */
import { CONFIG } from './config.js';

export const TIER_ORDER = ['free', 'lab', 'labplus'];
export const TIERS = Object.freeze({
  free: { id: 'free', label: 'Free', machines: 1, tests: 15, staff: 1, perTestRules: false, signoff: false, audit: false, footer: true },
  lab: { id: 'lab', label: 'Lab', machines: 3, tests: Infinity, staff: 3, perTestRules: true, signoff: true, audit: true, footer: false },
  labplus: { id: 'labplus', label: 'Lab Plus', machines: Infinity, tests: Infinity, staff: 10, perTestRules: true, signoff: true, audit: true, footer: false },
});
export const FEATURES = Object.freeze({
  perTestRules: { name: 'A different rule set per test', min: 'lab' },
  signoff: { name: 'In-app monthly sign-off and month lock', min: 'lab' },
  audit: { name: 'Audit trail view (who changed what)', min: 'lab' },
});
export const STATUS_LABEL = { active: 'Active', trialing: 'Trial', beta: 'Beta', past_due: 'Payment due', cancelled: 'Cancelled' };
const DAY = 864e5;

/** Milliseconds for an ISO date/time. A date-only value ('2027-06-30') means the END of that day (UTC). */
export function toMs(v) {
  if (v == null || v === '') return NaN;
  if (typeof v === 'number') return v;
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'object' && typeof v.toMillis === 'function') return v.toMillis();
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return Date.parse(s + 'T23:59:59.999Z');
  return Date.parse(s);
}
const better = (a, b) => (TIER_ORDER.indexOf(a) >= TIER_ORDER.indexOf(b) ? a : b);
const isTier = t => TIER_ORDER.includes(t);

/** Normalise the stored plan (a map; older test data may hold a plain string such as 'free'). */
export function normalizePlan(raw) {
  if (!raw) return {};
  if (typeof raw === 'string') return { tier: raw === 'plus' ? 'labplus' : raw };
  return Object.assign({}, raw, { tier: raw.tier === 'plus' ? 'labplus' : raw.tier });
}

/**
 * Effective plan of a lab at `now`.
 * @returns {{ tier, stored, status, label, isBeta, isTrial, isPaid, betaEndsAt, trialEndsAt, periodEnd, daysLeft,
 *            canStartTrial, downgradedAt, graceEndsAt, inGrace, limits, source }}
 */
export function resolvePlan(raw, now = Date.now(), config = CONFIG) {
  const p = normalizePlan(raw);
  now = toMs(now);
  const stored = isTier(p.tier) ? p.tier : 'free';
  const betaEndsAt = p.betaEndsAt || config.BETA_ENDS_AT || null;
  const isBeta = !!betaEndsAt && now <= toMs(betaEndsAt);
  const trialEnd = toMs(p.trialEndsAt);
  const isTrial = p.status === 'trialing' && trialEnd >= now;
  const periodEnd = toMs(p.periodEnd);
  let paid = 'free';
  if (stored !== 'free') {
    if (p.status === 'active' || p.status === 'past_due') paid = stored;
    else if (p.status === 'cancelled' && periodEnd >= now) paid = stored;
    else if (!p.status && p.source === 'admin') paid = stored;
  }
  let tier = paid;
  if (isTrial) tier = better(tier, 'labplus');
  if (isBeta) tier = better(tier, 'labplus');
  let status;
  if (paid !== 'free' && paid === tier) status = p.status || 'active';
  else if (isTrial && tier === 'labplus') status = 'trialing';
  else if (isBeta) status = 'beta';
  else status = p.status === 'cancelled' ? 'cancelled' : 'active';
  // when did the lab last lose an entitlement? (the server writes downgradedAt; otherwise worked out here)
  const ended = [];
  if (!isBeta && betaEndsAt) ended.push(toMs(betaEndsAt));
  if (!isTrial && trialEnd < now) ended.push(trialEnd);
  if (stored !== 'free' && paid === 'free' && periodEnd < now) ended.push(periodEnd);
  let downgradedAt = toMs(p.downgradedAt);
  if (!(downgradedAt <= now)) downgradedAt = ended.length ? Math.max(...ended) : NaN;
  if (tier === 'labplus') downgradedAt = NaN;   // nothing lost
  const graceEndsAt = isNaN(downgradedAt) ? NaN : downgradedAt + (config.GRACE_DAYS || 14) * DAY;
  const until = status === 'beta' ? toMs(betaEndsAt) : status === 'trialing' ? trialEnd : paid !== 'free' ? periodEnd : NaN;
  return {
    tier, stored, status, label: TIERS[tier].label,
    isBeta: status === 'beta', isTrial: status === 'trialing', isPaid: paid !== 'free' && paid === tier,
    betaEndsAt: isNaN(toMs(betaEndsAt)) ? null : new Date(toMs(betaEndsAt)).toISOString(),
    trialEndsAt: isNaN(trialEnd) ? null : new Date(trialEnd).toISOString(),
    periodEnd: isNaN(periodEnd) ? null : new Date(periodEnd).toISOString(),
    daysLeft: isNaN(until) ? null : Math.max(0, Math.ceil((until - now) / DAY)),
    canStartTrial: !p.trialUsed && !p.trialEndsAt && paid !== 'labplus',
    downgradedAt: isNaN(downgradedAt) ? null : new Date(downgradedAt).toISOString(),
    graceEndsAt: isNaN(graceEndsAt) ? null : new Date(graceEndsAt).toISOString(),
    inGrace: !isNaN(graceEndsAt) && now < graceEndsAt,
    limits: TIERS[tier], source: p.source || (isBeta ? 'beta' : 'free'),
  };
}

/** Is a paid feature unlocked? (beta and trial unlock everything) */
export function hasFeature(plan, feature) { return !!(plan && plan.limits && plan.limits[feature]); }

/** What counts against the limits. Archived tests do not count; machines and staff logins do. */
export function usageOf(db, members) {
  return {
    machines: (db.machines || []).filter(m => !m.archived).length,
    tests: (db.tests || []).filter(t => !t.archived).length,
    staff: members ? Object.keys(members).length : 1,
  };
}
const KIND = { machines: ['machine', 'machines'], tests: ['test', 'tests'], staff: ['staff login', 'staff logins'] };
const lim = n => (n === Infinity ? 'unlimited' : String(n));
/** The smallest plan that allows `need` of this kind. */
export function tierFor(kind, need) { return TIER_ORDER.find(t => TIERS[t][kind] >= need) || 'labplus'; }

/**
 * May the lab add `n` more of a kind? Never used for QC entry, editing, history or export – only for NEW machines,
 * tests and staff. Returns { ok, used, limit, left, upgradeTo, title, text }.
 */
export function canAdd(kind, plan, usage, n = 1) {
  const limit = plan.limits[kind], used = usage[kind] || 0;
  const ok = used + n <= limit;
  const left = limit === Infinity ? Infinity : Math.max(0, limit - used);
  if (ok) return { ok, used, limit, left };
  const to = tierFor(kind, used + n);
  const [one, many] = KIND[kind];
  return {
    ok, used, limit, left, upgradeTo: to,
    title: `${plan.label} includes ${limit} ${limit === 1 ? one : many}`,
    text: `You have ${used} of ${lim(limit)} ${many}. ${TIERS[to].label} includes ${lim(TIERS[to][kind])} ${many}. Everything you already have keeps working – daily QC, editing, charts, history and export are never limited.`,
  };
}
/** Usage line, e.g. "7 of 15 tests" / "2 machines (unlimited)". */
export function usageText(kind, plan, usage) {
  const [one, many] = KIND[kind]; const u = usage[kind] || 0, l = plan.limits[kind];
  return l === Infinity ? `${u} ${u === 1 ? one : many} (unlimited)` : `${u} of ${l} ${l === 1 ? one : many}`;
}

/**
 * Staff logins beyond the plan after a downgrade: read-only after the grace period (DESIGN 12.1 #7).
 * Seats go to the owner first, then admins, supervisors, technicians, each by join date.
 * @returns {Object<string,'active'|'grace'|'readonly'>} uid → seat state
 */
export function seatStates(members, plan, ownerUid) {
  const rank = { admin: 0, supervisor: 1, technician: 2 };
  const list = Object.values(members || {}).filter(m => m && m.uid).sort((a, b) =>
    (b.uid === ownerUid) - (a.uid === ownerUid) || (rank[a.role] ?? 3) - (rank[b.role] ?? 3) || String(a.joinedAt || '').localeCompare(String(b.joinedAt || '')) || a.uid.localeCompare(b.uid));
  const out = {};
  list.forEach((m, i) => { out[m.uid] = i < plan.limits.staff ? 'active' : plan.inGrace ? 'grace' : 'readonly'; });
  return out;
}

/**
 * The logins that are read-only now (seat 'readonly'), sorted – written by the plan-check server into
 * labs/{labId}.plan.readOnlyUids so the security rules refuse their writes too (FIX_BATCH #5).
 */
export function readOnlyUids(members, plan, ownerUid) {
  const st = seatStates(members, plan, ownerUid);
  return Object.keys(st).filter(u => st[u] === 'readonly').sort();
}

/** Banner text for the plan (beta / trial / grace), or '' when nothing needs saying. */
export function planNote(plan, fmtDate) {
  // plan dates (beta end, period end, grace end) are calendar days stored as UTC end-of-day: keep the stored day
  const d = iso => (iso ? (fmtDate ? fmtDate(iso.slice(0, 10)) : iso.slice(0, 10)) : '');
  if (plan.isBeta) return `Beta – all features free until ${d(plan.betaEndsAt)}`;
  if (plan.isTrial) return `Lab Plus trial – ${plan.daysLeft} ${plan.daysLeft === 1 ? 'day' : 'days'} left (until ${d(plan.trialEndsAt)})`;
  return '';
}
