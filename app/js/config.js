/* Lab QC – product switches in ONE place (the app and the plan-check Worker both import this file).

   BETA_ENDS_AT   During the beta every lab gets all Lab Plus features (status "beta"). Announced end date, shown in the
                  app and on /pricing/. A lab's own plan.betaEndsAt (written by the server) overrides it for that lab.
   PAYMENTS_LIVE  false = the Upgrade buttons say "Payments open soon" and no request goes to the Worker.
                  true only after Dodo Payments is approved AND the Worker is deployed (BUILD_LOG.md, GO-LIVE CHECKLIST).
   TRIAL_LIVE     false = no "Start 14-day trial" button (the beta already gives Lab Plus). Needs the Worker.
   API_BASE       Where the Worker answers (same site via a Cloudflare route, or https://api.labtoolsuite.com/api). */
export const CONFIG = Object.freeze({
  BETA_ENDS_AT: '2027-06-30',
  PAYMENTS_LIVE: false,
  TRIAL_LIVE: false,
  API_BASE: '/api',
  SUPPORT: 'support@vpcapps.net',
  TRIAL_DAYS: 14,
  GRACE_DAYS: 14,
  JOIN_CODE_DAYS: 7,
  PRICES: {
    lab: { usd: 99, inr: 3999 },
    labplus: { usd: 199, inr: 7999 },
  },
});
