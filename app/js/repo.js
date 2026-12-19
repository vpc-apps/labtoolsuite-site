/* Lab QC – app state. Loads the data set from the store into memory, exposes read helpers and
   all mutations (each one written through the async store and recorded in the insert-only audit log). */
import { LocalStore, KEY_V2, KEY_SANDBOX, device, readV1, COLLECTIONS, StorageError } from './store.js';
import * as D from './domain.js';
import * as RV from './review.js';
import * as P from './plans.js';
import { uid, localDate, localTime, nowStamp, deepClone, fmtDate, labTimeZone, initialsOf } from './util.js';
import { diffPaths, stable } from './firestore_store.js';

const MODE_KEY = 'labqc_mode';

export const R = {
  store: null,
  home: null,        // the lab's own store (cloud or this computer) – the sample lab swaps in and out of it
  db: D.blankDb(),
  sandbox: false,
  sampleOnly: false, // opened with /app/?sample=1 (no account)
  user: null,        // signed-in user { uid, email, emailVerified, providers }
  evCache: {},
  _gen: 0,           // counts changes made in memory (see reload)
  listeners: new Set(),

  /** Local modes (P1): the lab on this computer, or the sample lab. */
  async open(sandbox) {
    this.sandbox = !!sandbox;
    try { sessionStorage.setItem(MODE_KEY, this.sandbox ? 'sandbox' : 'real'); } catch (e) { /* ignore */ }
    await this._useStore(this.sandbox ? KEY_SANDBOX : KEY_V2);
    if (!this.sandbox) this.home = this.store;
    await this.reload();
    return this;
  },
  /** Cloud mode (P2): the user's lab in Firestore (a FirestoreStore that is already open). */
  async openStore(store) {
    this.sandbox = false;
    try { sessionStorage.setItem(MODE_KEY, 'real'); } catch (e) { /* ignore */ }
    this.home = store;
    this._attach(store);
    await this.reload();
    this._markTestsWithResults();   // older labs: lock the unit of every test that already has results (Stage A #16)
    return this;
  },
  get cloud() { return !!(this.home && this.home.cloud); },
  _attach(store) {
    if (this._unsub) this._unsub();
    this.store = store;
    this._unsub = store.onChange(async info => { await this.reload(); this.emit(Object.assign({ external: true }, info || {})); });
  },
  async _useStore(key) {
    this._attach(await new LocalStore(key).open());
    return this.store;
  },
  wantsSandbox() { try { return sessionStorage.getItem(MODE_KEY) === 'sandbox'; } catch (e) { return false; } },
  async reload() {
    // a save made while this reload was reading the store would be missing from the new copy (the screen would then
    // show a result that the evaluation does not know): read again until no save happened in between
    let db;
    for (let i = 0; i < 4; i++) {
      const gen = this._gen;
      db = D.blankDb();
      db.lab = await this.store.getLab();
      db.meta = Object.assign(db.meta, await this.store.getMeta());
      for (const c of COLLECTIONS) db[c] = await this.store.list(c);
      db.checks = await this.store.list('checks');
      db.auditLog = await this.store.list('auditLog');
      db.checkDocs = this.store.checkDocMeta ? this.store.checkDocMeta() : [];   // server times per QC month document (Stage A #12)
      if (gen === this._gen) break;
    }
    this.db = db; this.evCache = {};
    labTimeZone.set(db.lab && db.lab.timeZone);   // today and stored moments are shown in the lab's own zone (FIX_BATCH #7)
  },
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },
  emit(info) { this.evCache = {}; for (const fn of this.listeners) fn(info || {}); },

  /* ---------- reads ---------- */
  get lab() { return this.db.lab; },
  fmt() { return (this.db.lab && this.db.lab.dateFormat) || 'DMY'; },
  ev(testId) { return this.evCache[testId] || (this.evCache[testId] = D.evaluateTest(this.db, testId)); },
  evs() { for (const t of this.db.tests) this.ev(t.id); return this.evCache; },
  test(id) { return D.byId(this.db.tests, id); },
  machine(id) { return D.byId(this.db.machines, id); },
  lot(id) { return D.byId(this.db.lots, id); },
  check(id) { return D.byId(this.db.checks, id); },
  fix(id) { return D.byId(this.db.fixes, id); },
  fixForStop(checkId) { return this.db.fixes.find(f => f.stopCheckId === checkId) || null; },
  today() { return localDate(); },
  hasV1() { return !this.sandbox && !this.cloud && !!readV1() && !(this.db.meta.flags || {}).migratedFromV1; },
  /** Anonymous usage milestone (cloud labs only; never QC values). */
  milestone(name, extra) {
    if (this.sandbox || !this.store || !this.store.setMilestone) return false;
    try { return this.store.setMilestone(name, localDate(), extra); } catch (e) { return false; }
  },
  /** Full audit log (the cloud store reads it on demand; the local store has it in memory). */
  async auditLog() { return this.store && this.store.fullAudit ? this.store.fullAudit() : this.db.auditLog; },
  /**
   * Effective plan tier of the lab for the PDF footer: 'free' | 'lab' | 'labplus', or 'unknown' for the sample lab and the
   * on-this-computer mode (they print the "Made with Lab QC Free" footer). See plans.js.
   */
  plan() { return this.sandbox || !this.cloud ? 'unknown' : this.planInfo().tier; },
  /**
   * The resolved plan (beta / trial / paid, limits, grace). The sample lab and the on-this-computer mode show every
   * feature (demo: true) – there is no account to limit.
   */
  planInfo(now) {
    if (this.sandbox || !this.cloud) return Object.assign(P.resolvePlan({ tier: 'labplus', status: 'active', source: 'admin' }, now || Date.now()), { demo: true });
    return P.resolvePlan(this.home && this.home.planRaw, now || Date.now());
  },
  /** Paid feature unlocked? (perTestRules | signoff | audit) – always during the beta and a trial. */
  can(feature) { return P.hasFeature(this.planInfo(), feature); },
  /** Staff logins of the cloud lab (uid → member), or null on this computer / in the sample lab. */
  members() { return this.cloud && !this.sandbox && this.home ? this.home.members : null; },
  usage() { return P.usageOf(this.db, this.members()); },
  /** May the lab add n more machines | tests | staff? (never used for QC entry) */
  canAdd(kind, n = 1) { const pl = this.planInfo(); return pl.demo ? { ok: true } : P.canAdd(kind, pl, this.usage(), n); },
  /** My seat: 'active', 'grace' or 'readonly' (staff logins beyond the plan after a downgrade's 14-day grace). */
  seat() {
    if (!this.cloud || this.sandbox || !this.home) return 'active';
    // the plan-check server lists the read-only logins (the security rules refuse their writes – FIX_BATCH #5)
    const ro = (this.home.planRaw && Array.isArray(this.home.planRaw.readOnlyUids)) ? this.home.planRaw.readOnlyUids : [];
    if (ro.includes(this.home.uid)) return 'readonly';
    return P.seatStates(this.home.members, this.planInfo(), this.home.ownerUid)[this.home.uid] || 'active';
  },
  readOnly() { return this.seat() === 'readonly'; },
  /** My login was removed from the cloud lab while it was open (Stage A #14): nothing can be saved any more. */
  get removed() { return !!(this.cloud && !this.sandbox && this.home && this.home.removed); },
  _guard() {
    if (this.removed) { const e = new Error('You were removed from this lab, so this was not saved. Download what was not sent and give it to your lab admin.'); e.code = 'removed'; throw e; }
    if (this.readOnly()) { const e = new Error('Your login is read-only: this lab\'s plan has fewer staff logins than members. Ask your lab admin.'); e.code = 'read-only'; throw e; } },
  /** Role of the signed-in user in the cloud lab ('admin' | 'supervisor' | 'technician'); on this computer everyone manages. */
  role() { return this.cloud && !this.sandbox ? ((this.home && this.home.role) || null) : 'admin'; },
  canManage() { return ['admin', 'supervisor'].includes(this.role()); },
  isAdmin() { return this.role() === 'admin'; },
  review(month) { return RV.reviewOf(this.db, month); },
  lockOf(month) { return RV.lockOf(this.db, month); },
  /** Signed (locked) months among these dates or months. */
  lockedMonths(dates) { return RV.lockedMonths(this.db, dates); },
  /**
   * "Entered by" initials on this device (FIX_BATCH #9). Signed in: kept per login, and by default the signed-in
   * person's own initials (membership initials, else from their name or email). No login (this computer, sample lab
   * without an account): the initials picked on the device, or '' – then every QC write asks for them first.
   */
  _opKey() { return this.user && this.user.uid ? 'operator:' + this.user.uid : 'operator'; },
  operator() { return device.get(this._opKey(), '') || this.defaultOperator(); },
  defaultOperator() {
    if (!this.user) return '';
    const ini = this.memberInitials() || initialsOf(this.memberName() || String(this.user.email || '').split('@')[0]);
    return String(ini || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  },
  setOperator(i) { device.set(this._opKey(), i); },
  by() { return this.operator() || ''; },
  /** Stage A #17: a QC run date after the lab's today is refused in every entry path (grid, drawer, repeat, correction, import). */
  _noFuture(runDate) {
    if (runDate && String(runDate).slice(0, 10) > this.today()) { const e = new Error('Run date cannot be in the future (' + fmtDate(String(runDate).slice(0, 10), this.fmt()) + '). Today is ' + fmtDate(this.today(), this.fmt()) + '.'); e.code = 'future-date'; throw e; }
  },
  /** QC records (results, fixes, repeats, not-run) always name the person: refuse when nobody is picked. */
  _needBy() { if (!this.by()) { const e = new Error('Pick who is entering first ("Entered by"), so the record shows who did it.'); e.code = 'no-operator'; throw e; } },

  /* ---------- write helpers ---------- */
  async _audit(action, entity, entityId, before, after, summary) {
    this._gen++;
    const e = D.auditEntry(action, entity, entityId, before, after, this.by(), summary);
    await this.store.appendAudit(e);
    this.db.auditLog.push(e);
  },
  async _put(col, doc) {
    this._guard();
    this._gen++;
    await this.store.put(col, doc);
    const arr = this.db[col]; const i = arr.findIndex(x => x.id === doc.id);
    if (i >= 0) arr[i] = deepClone(doc); else arr.push(deepClone(doc));
    this.evCache = {};
    return doc;
  },
  /**
   * Record changes into signed months as amendments (insert-only; never rejected – DESIGN 12.1 #8).
   * months: months touched; the ones that are signed get one amendment record each (+ an audit entry).
   */
  async _amend(months, o) {
    for (const m of [...new Set((months || []).filter(Boolean).map(x => String(x).slice(0, 7)))]) {
      const lock = RV.lockOf(this.db, m);
      if (!lock) continue;
      const a = RV.makeAmendment(Object.assign({ id: uid(), month: m, at: nowStamp(), by: this.by() || this.signerName(), signedAt: lock.signedAt }, o, { reason: String(o.reason || '').trim() || 'No reason given' }));
      await this._put('amendments', a);
      await this._audit('amend', 'review', m, null, a, 'Amended after sign-off (' + m + '): ' + a.summary + ' – ' + a.reason);
    }
  },
  /** Name used for sign-off and unlock: the signed-in account (cloud) or the operator on this computer. */
  signerName() { return this.cloud && this.user ? (this.memberName() || this.user.email) : (this.operator() || ''); },
  memberName() { const m = this.home && this.home.c && this.home.c.members ? this.home.c.members[this.home.uid] : null; return (m && m.name) || (this.user && this.user.name) || ''; },
  memberInitials() { const m = this.home && this.home.c && this.home.c.members ? this.home.c.members[this.home.uid] : null; return (m && m.initials) || ''; },
  async setMeta(patch) { this.db.meta = Object.assign({}, this.db.meta, patch); await this.store.setMeta(this.db.meta); },
  async setFlag(k, v) { if (this.readOnly()) return; const flags = Object.assign({}, this.db.meta.flags || {}, { [k]: v }); await this.setMeta({ flags }); },
  flag(k) { return (this.db.meta.flags || {})[k]; },

  /* ---------- lab + staff ---------- */
  async saveLab(lab) {
    if (this.db.lab) this._guard();
    const before = this.db.lab;
    await this.store.setLab(lab); this.db.lab = deepClone(lab);
    await this._audit(before ? 'update' : 'create', 'lab', lab.id, before, lab, before ? 'Lab settings changed' : 'Lab created: ' + lab.name);
    this.emit();
  },
  async addStaff(initials, name) {
    initials = String(initials || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (!initials) throw new Error('Initials are needed');
    const ex = this.db.staff.find(s => s.initials === initials);
    if (ex) { if (ex.active === false) { const n = Object.assign({}, ex, { active: true }); await this._put('staff', n); await this._audit('update', 'staff', n.id, ex, n, 'Staff made active again: ' + initials); this.emit(); return n; } return ex; }
    const s = { id: uid(), initials, name: String(name || '').trim(), active: true, createdAt: nowStamp() };
    await this._put('staff', s);
    await this._audit('create', 'staff', s.id, null, s, 'Staff added: ' + initials);
    this.emit();
    return s;
  },
  async saveStaff(s) { const b = D.byId(this.db.staff, s.id); await this._put('staff', s); await this._audit('update', 'staff', s.id, b, s, 'Staff changed: ' + s.initials); this.emit(); },

  /* ---------- machines, tests, lots, targets ---------- */
  async saveMachine(m) { const b = this.machine(m.id); if (!m.createdAt) m.createdAt = nowStamp(); if (m.order == null) m.order = this.db.machines.length; await this._put('machines', m); await this._audit(b ? 'update' : 'create', 'machine', m.id, b, m, (b ? 'Machine changed: ' : 'Machine added: ') + m.name); this.emit(); return m; },
  async saveTest(t, quiet) {
    const b = this.test(t.id);
    // the unit is part of every stored result: once a test has results it cannot change (FIX_BATCH #3)
    if (b && String(b.unit || '') !== String(t.unit || '') && (D.testHasResults(this.db, t.id) || b.hasResults)) { const e = new Error('The unit of ' + b.name + ' cannot change because it already has results. Archive this test and add a new one with the new unit (the history is kept).'); e.code = 'unit-locked'; throw e; }
    // Stage A #9: runs saved before rule sets were stored keep the rules of their time when the rule set changes
    if (b && !b.legacyRuleSpec && (String(b.ruleset || '') !== String(t.ruleset || '') || (b.rules || []).join() !== (t.rules || []).join())) {
      const lot = D.currentLot(this.db, b.id);
      t.legacyRuleSpec = D.ruleSpecOf(b, lot ? lot.levels.length : 2, 1);
    }
    return this._saveTest(t, quiet, b);
  },
  /** Before a lot with a different number of levels becomes current, freeze the old rules of each test (Stage A #9). */
  async _freezeRulesForLot(l) {
    for (const id of l.testIds || []) {
      const t = this.test(id), cur = D.currentLot(this.db, id);
      if (!t || t.legacyRuleSpec || !cur || cur.id === l.id || cur.levels.length === l.levels.length) continue;
      await this._saveTest(Object.assign({}, t, { legacyRuleSpec: D.ruleSpecOf(t, cur.levels.length, 1) }), true, t);
    }
  },
  async _saveTest(t, quiet, b) { if (!t.createdAt) t.createdAt = nowStamp(); if (!t.createdDate) t.createdDate = localDate(); await this._put('tests', t); await this._audit(b ? 'update' : 'create', 'test', t.id, b, t, (b ? 'Test changed: ' : 'Test added: ') + t.name); if (!quiet) this.emit(); return t; },
  async saveLot(l, quiet) {
    const b = this.lot(l.id);
    // a NEW control lot that has already expired is refused unless the reason is recorded (FIX_BATCH #11)
    if (!b && D.lotExpiredOn(l.expiry, localDate()) && !(l.expiredOverride && String(l.expiredOverride.reason || '').trim())) { const e = new Error('This control lot expired on ' + fmtDate(l.expiry, this.fmt()) + '. Use a lot that is in date, or give the reason for using it.'); e.code = 'lot-expired'; throw e; }
    if (!b && l.expiredOverride && !l.expiredOverride.at) l.expiredOverride = Object.assign({ at: nowStamp(), by: this.by() }, l.expiredOverride);
    if (l.status !== 'retired') await this._freezeRulesForLot(l);
    return this._saveLot(l, quiet, b);
  },
  async _saveLot(l, quiet, b) { if (!l.createdAt) l.createdAt = nowStamp(); await this._put('lots', l); await this._audit(b ? 'update' : 'create', 'lot', l.id, b, l, (b ? 'Control lot changed: ' : 'Control lot added: ') + (l.lotNo || '')); if (!quiet) this.emit(); return l; },
  async addTarget(t, quiet) { await this._put('targets', t); await this._audit('create', 'target', t.id, null, t, 'Target set (' + t.source + (t.temporary ? ', temporary' : '') + ')' + (t.reason ? ': ' + t.reason : '')); if (!quiet) this.emit(); return t; },

  /**
   * Edit targets (reason required). New target records apply from now; old ones stay in the history.
   * applyToExisting: also re-snapshot QC checks already entered on this lot (audit logged per check).
   */
  async editTargets(testId, lotId, levels, reason, applyToExisting) {
    if (!String(reason || '').trim()) throw new Error('A reason is required');
    const vf = localDate() + 'T' + localTime() + ':00';
    for (const [levelId, v] of Object.entries(levels)) {
      const prev = D.targetAt(this.db, testId, lotId, levelId, '9999');
      if (prev && prev.mean === v.mean && prev.sd === v.sd && !!prev.temporary === !!v.temporary) continue;
      // a correction replaces the target it corrects from the same start; otherwise it applies from now
      await this.addTarget(D.makeTarget({ testId, lotId, levelId, mean: v.mean, sd: v.sd, source: v.source || 'manual', temporary: !!v.temporary, insert: v.insert || null, validFrom: applyToExisting ? (prev ? prev.validFrom || '0000' : '0000') : vf, by: this.by(), reason }), true);
    }
    if (applyToExisting) {
      const lot = this.lot(lotId);
      const touched = this.db.checks.filter(x => x.testId === testId && x.lotId === lotId).map(x => x.runDate);
      for (const m of RV.lockedMonths(this.db, touched)) {
        const n = touched.filter(d => d.slice(0, 7) === m).length;
        await this._amend([m], { entity: 'targets', entityId: null, testId, action: 'retarget', reason, summary: (this.test(testId) || {}).name + ': targets corrected, ' + n + ' result' + (n === 1 ? '' : 's') + ' of this month re-checked' });
      }
      for (const c of this.db.checks.filter(x => x.testId === testId && x.lotId === lotId)) {
        const before = deepClone(c);
        c.targets = D.targetSnapshot(this.db, testId, lot, D.runStamp(c));
        c.history = (c.history || []).concat([{ at: nowStamp(), by: this.by(), reason: 'Targets corrected: ' + reason, before: { targets: before.targets } }]);
        await this._put('checks', c);
        await this._audit('retarget', 'check', c.id, { targets: before.targets }, { targets: c.targets }, 'Result re-checked against corrected targets');
      }
    }
    this.emit();
  },
  /**
   * Lock in own targets (Stage A #6). decisions: { checkId: { exclude: bool, reason } } for the values beyond 3 SD that
   * the app listed – every listed value needs a decision with a reason; the ones left out are stored on the target.
   */
  async lockOwnTargets(testId, proposal, decisions) {
    decisions = decisions || {};
    const outl = Object.values(proposal.levels).flatMap(p => p.outliers || []);
    for (const o of outl) { const d = decisions[o.checkId]; if (!d || !String(d.reason || '').trim()) { const e = new Error('Decide for every value beyond 3 SD: keep it or leave it out, with a reason.'); e.code = 'outlier-decision'; throw e; } }
    const excl = outl.filter(o => decisions[o.checkId].exclude).map(o => o.checkId);
    const p2 = excl.length ? D.proposeOwnTargets(this.db, testId, this.ev(testId), excl) : proposal;
    const vf = localDate() + 'T' + localTime() + ':00';
    for (const [levelId, p] of Object.entries(p2.levels)) {
      if (!p.ready) continue;
      const lvOut = (proposal.levels[levelId].outliers || []).map(o => ({ checkId: o.checkId, value: o.value, runDate: o.runDate, kept: !decisions[o.checkId].exclude, reason: String(decisions[o.checkId].reason).trim() }));
      await this.addTarget(D.makeTarget({ testId, lotId: proposal.lot.id, levelId, mean: +p.mean.toPrecision(5), sd: +p.sd.toPrecision(4), source: 'learned', temporary: false, validFrom: vf, by: this.by(), n: p.n, days: p.days, excluded: lvOut.length ? lvOut : null, reason: 'Own targets locked in from ' + p.n + ' accepted runs on ' + p.days + ' days' + (lvOut.filter(x => !x.kept).length ? ' (' + lvOut.filter(x => !x.kept).length + ' outlier left out)' : '') }), true);
    }
    this.emit();
  },
  /**
   * Crossover (Stage A #2): switch from the old lot to the new lot that ran next to it. choice per test:
   * { levels: { levelId: { mean, sd, source: 'crossover'|'keep' } } }. The old lot is retired once none of its tests uses it.
   */
  async switchCrossover(xlotId, perTest, reason) {
    const xlot = this.lot(xlotId);
    if (!xlot || xlot.status !== 'crossover') throw new Error('This lot is not in crossover.');
    const vf = localDate() + 'T' + localTime() + ':00';
    const old = xlot.crossoverOf ? this.lot(xlot.crossoverOf) : null;
    await this._freezeRulesForLot(xlot);
    for (const [testId, x] of Object.entries(perTest || {})) for (const [levelId, v] of Object.entries(x.levels || {})) {
      if (v.source !== 'crossover' || !(v.sd > 0) || !isFinite(v.mean)) continue;
      await this.addTarget(D.makeTarget({ testId, lotId: xlot.id, levelId, mean: +Number(v.mean).toPrecision(5), sd: +Number(v.sd).toPrecision(4), source: 'crossover', temporary: true, validFrom: vf, by: this.by(), n: v.n, reason: 'From ' + v.n + ' crossover runs next to lot ' + (old ? old.lotNo : '') + (reason ? ' – ' + reason : '') }), true);
    }
    await this._saveLot(Object.assign({}, xlot, { status: 'active', crossoverFrom: xlot.openedAt, openedAt: localDate(), switchedAt: nowStamp(), switchedBy: this.by() }), true, xlot);
    if (old && old.status !== 'retired' && (old.testIds || []).every(id => (xlot.testIds || []).includes(id))) await this._saveLot(Object.assign({}, old, { status: 'retired', retiredAt: localDate() }), true, old);
    await this._audit('crossover', 'lot', xlot.id, null, { from: old ? old.id : null, tests: Object.keys(perTest || {}) }, 'Switched to lot ' + (xlot.lotNo || '') + ' after the crossover' + (old ? ' (lot ' + (old.lotNo || '') + ' retired)' : ''));
    this.emit();
  },

  /* ---------- QC checks ---------- */
  /** opts.amendReason: the reason given when the run date is in a signed month (recorded as an amendment). */
  async saveCheck(c, quiet, opts) {
    this._guard();
    this._noFuture(c.runDate);
    if (!c.operator) c.operator = this.operator();
    if (!c.operator) this._needBy();
    // "Check value – decimal slip?": impossible-looking values need a fix or an explicit "Value is correct" (FIX_BATCH #6)
    const lot0 = this.lot(c.lotId);
    const odd = D.implausibleValues(c, lot0, this.test(c.testId));
    if (odd.length && !(opts && opts.valuesConfirmed)) { const e = new Error('Check the value' + (odd.length > 1 ? 's' : '') + ': ' + odd.map(o => o.value + ' is ' + o.why).join('; ') + '. Fix it, or confirm that it is correct.'); e.code = 'check-value'; e.odd = odd; throw e; }
    if (odd.length) c.valueConfirmed = { at: nowStamp(), by: c.operator, levels: odd.map(o => o.levelId) };
    const ev = D.evaluateTest(this.db, c.testId, { draft: c });
    c.verdictAtSave = (ev.byCheck[c.id] || {}).status || 'learning';
    c.rulesAtSave = (ev.byCheck[c.id] || {}).rules || [];
    const dup = D.duplicateInfo(this.db, c);
    if (dup.exact) c.possibleDuplicateOf = dup.exact;
    await this._put('checks', c);
    const t0 = this.test(c.testId);
    if (t0) {
      const patch = {};
      if (t0.createdDate && c.runDate < t0.createdDate) patch.createdDate = c.runDate;   // back-dated results extend the test's schedule start
      if (!t0.hasResults) patch.hasResults = true;   // from now on the unit is locked, also by the server (Stage A #16)
      if (Object.keys(patch).length) await this._put('tests', Object.assign({}, t0, patch));
    }
    await this._audit('create', 'check', c.id, null, c, 'QC entered: ' + (this.test(c.testId) || {}).name + ' ' + c.runDate + ' ' + (c.runTime || '') + ' → ' + c.verdictAtSave);
    if (c.valueConfirmed) await this._audit('confirm', 'check', c.id, null, { values: odd.map(o => ({ levelId: o.levelId, value: o.value, why: o.why })) }, 'Value confirmed as correct after the decimal-slip check: ' + (this.test(c.testId) || {}).name + ' ' + odd.map(o => o.value + ' (' + o.why + ')').join(', '));
    if (c.beforeLotStart) await this._audit('confirm', 'check', c.id, null, { lotStart: c.beforeLotStart }, 'Run date before the control lot was started (' + c.beforeLotStart + ') – confirmed: ' + (this.test(c.testId) || {}).name + ' ' + c.runDate);
    await this._amend([c.runDate], { entity: 'check', entityId: c.id, testId: c.testId, action: 'add', reason: opts && opts.amendReason, summary: (this.test(c.testId) || {}).name + ' ' + fmtDate(c.runDate, this.fmt()) + ' ' + (c.runTime || '') + ': result added (' + c.verdictAtSave + ')' });
    const curLot = D.currentLot(this.db, c.testId);
    for (const p of D.provisionalTargets(this.db, c.testId)) {
      await this.addTarget(D.makeTarget({ testId: c.testId, lotId: curLot.id, levelId: p.levelId, mean: +p.mean.toPrecision(5), sd: +p.sd.toPrecision(4), source: 'learned', temporary: true, provisional: true, validFrom: p.after, by: 'Lab QC', reason: 'Provisional target: mean of the first 10 runs, SD from the previous lot CV ' + p.cv.toFixed(2) + '%' }), true);
    }
    this.milestone('first_qc');
    if (!quiet) this.emit();
    return c;
  },
  async saveChecks(list, opts) { for (const c of list) await this.saveCheck(c, true, opts); this.emit(); },
  /**
   * CSV import after the preview (FIX_BATCH #12): every result gets the import's id, so the whole import can be undone.
   * @returns {{id, n}}
   */
  async importChecks(list, opts) {
    this._needBy();
    const id = 'imp_' + uid(8);
    for (const c of list) { c.importId = id; await this.saveCheck(c, true, opts); }
    await this._audit('import', 'check', id, null, { n: list.length }, 'CSV import: ' + list.length + ' QC check' + (list.length === 1 ? '' : 's'));
    await this.setFlag('lastImport', { id, at: nowStamp(), n: list.length, by: this.by() });
    this.emit();
    return { id, n: list.length };
  },
  /** Undo the last CSV import: its results are deleted with a reason (kept on record, like any delete). */
  async undoImport(importId) {
    this._needBy();
    const list = this.db.checks.filter(c => c.importId === importId && !c.deleted);
    for (const c of list) {
      const n = D.deleteCheck(c, 'CSV import undone', this.by());
      await this._put('checks', n);
      await this._amend([c.runDate], { entity: 'check', entityId: c.id, testId: c.testId, action: 'delete', reason: 'CSV import undone', summary: (this.test(c.testId) || {}).name + ' ' + fmtDate(c.runDate, this.fmt()) + ': imported result removed (import undone)' });
    }
    await this._audit('delete', 'check', importId, null, { n: list.length }, 'CSV import undone: ' + list.length + ' QC check' + (list.length === 1 ? '' : 's') + ' removed');
    const li = this.flag('lastImport'); if (li && li.id === importId) await this.setFlag('lastImport', Object.assign({}, li, { undoneAt: nowStamp() }));
    this.emit();
    return list.length;
  },
  async editCheck(id, changes, reason) {
    this._needBy();
    const c = this.check(id);
    if (changes.runDate) this._noFuture(changes.runDate);
    const n = D.editCheck(c, changes, reason, this.by());
    if (changes.runDate || changes.runTime) {
      n.shift = D.shiftFor(this.db.lab, n.runTime);
      n.targets = D.targetSnapshot(this.db, n.testId, this.lot(n.lotId), D.runStamp(n));
    }
    const odd = changes.values ? D.implausibleValues(n, this.lot(n.lotId), this.test(n.testId)) : [];
    if (odd.length && !changes.valuesConfirmed) { const e = new Error('Check the value' + (odd.length > 1 ? 's' : '') + ': ' + odd.map(o => o.value + ' is ' + o.why).join('; ') + '.'); e.code = 'check-value'; e.odd = odd; throw e; }
    if (odd.length) n.valueConfirmed = { at: nowStamp(), by: this.by(), levels: odd.map(o => o.levelId) };
    const evn = D.evaluateTest(this.db, n.testId, { draft: n });
    n.verdictAtSave = (evn.byCheck[n.id] || {}).status || n.verdictAtSave;
    await this._put('checks', n);
    await this._audit('edit', 'check', id, c, n, 'Result edited: ' + reason);
    if (odd.length) await this._audit('confirm', 'check', id, null, { values: odd.map(o => ({ levelId: o.levelId, value: o.value, why: o.why })) }, 'Value confirmed as correct after the decimal-slip check: ' + odd.map(o => o.value + ' (' + o.why + ')').join(', '));
    await this._amend([c.runDate, n.runDate], { entity: 'check', entityId: id, testId: n.testId, action: 'edit', reason, summary: (this.test(n.testId) || {}).name + ' ' + fmtDate(c.runDate, this.fmt()) + ' ' + (c.runTime || '') + ': result changed' + (n.runDate !== c.runDate ? ' (run date → ' + fmtDate(n.runDate, this.fmt()) + ')' : '') });
    this.emit();
    return n;
  },
  async deleteCheck(id, reason) {
    this._needBy();
    const c = this.check(id);
    const n = D.deleteCheck(c, reason, this.by());
    await this._put('checks', n);
    await this._audit('delete', 'check', id, c, n, 'Result deleted: ' + reason);
    await this._amend([c.runDate], { entity: 'check', entityId: id, testId: c.testId, action: 'delete', reason, summary: (this.test(c.testId) || {}).name + ' ' + fmtDate(c.runDate, this.fmt()) + ' ' + (c.runTime || '') + ': result deleted' });
    this.emit();
  },

  /* ---------- not run, closed days ---------- */
  async setNotRun(testId, date, reason, amendReason) {
    this._needBy();
    const nr = { id: uid(), testId, date, reason, by: this.by(), at: nowStamp() };
    await this._put('notRun', nr);
    await this._audit('create', 'notRun', nr.id, null, nr, 'Not run: ' + (this.test(testId) || {}).name + ' ' + date + ' – ' + reason);
    await this._amend([date], { entity: 'notRun', entityId: nr.id, testId, action: 'add', reason: amendReason || reason, summary: (this.test(testId) || {}).name + ' ' + fmtDate(date, this.fmt()) + ': marked as not run (' + reason + ')' });
    this.emit();
  },
  async undoNotRun(testId, date, fromDate) {
    for (const nr of this.db.notRun.filter(n => n.testId === testId && (fromDate ? n.date >= fromDate && n.date <= date : n.date === date))) {
      this._gen++; await this.store.remove('notRun', nr.id); this.db.notRun = this.db.notRun.filter(x => x.id !== nr.id);
      await this._audit('delete', 'notRun', nr.id, nr, null, 'Not-run undone');
      await this._amend([nr.date], { entity: 'notRun', entityId: nr.id, testId, action: 'delete', reason: '"Not run" undone', summary: (this.test(testId) || {}).name + ' ' + fmtDate(nr.date, this.fmt()) + ': "not run" undone' });
    }
    this.emit();
  },
  async addClosedDay(date, reason, amendReason) {
    const d = { id: uid(), date, reason: reason || 'Lab closed' };
    await this._put('closedDays', d); await this._audit('create', 'closedDay', d.id, null, d, 'Lab closed on ' + date);
    await this._amend([date], { entity: 'closedDay', entityId: d.id, action: 'add', reason: amendReason, summary: fmtDate(date, this.fmt()) + ': lab closed day added (' + d.reason + ')' });
    this.emit();
  },
  async removeClosedDay(id, amendReason) {
    const d = D.byId(this.db.closedDays, id);
    this._gen++; await this.store.remove('closedDays', id); this.db.closedDays = this.db.closedDays.filter(x => x.id !== id);
    await this._audit('delete', 'closedDay', id, d, null, 'Closed day removed');
    if (d) await this._amend([d.date], { entity: 'closedDay', entityId: id, action: 'delete', reason: amendReason, summary: fmtDate(d.date, this.fmt()) + ': lab closed day removed' });
    this.emit();
  },

  /* ---------- fixes ---------- */
  async startFix(stopCheckId) {
    const ex = this.fixForStop(stopCheckId) || D.fixCovering(this.db, stopCheckId); if (ex) return ex;
    // a later Stop of the same ongoing problem joins the first Stop's fix (Stage A #8)
    const head = D.episodeHead(this.db, stopCheckId, this.evs()); if (head !== stopCheckId) return this.startFix(head);
    this._needBy();
    const c = this.check(stopCheckId);
    const f = D.makeFix({ testId: c.testId, stopCheckId });
    f.openedBy = this.by();
    await this._put('fixes', f); await this._audit('create', 'fix', f.id, null, f, 'Fix started');
    this.emit();
    return f;
  },
  /**
   * Save a fix record. base: the copy the screen started from (Stage A #13). Only the fields changed since base are
   * applied on top of the current record, so a change someone else saved meanwhile is kept; when they changed the SAME
   * field, nothing is saved and the error says so ("someone else changed this").
   */
  async saveFix(f, summary, base) {
    this._needBy();
    const before0 = this.fix(f.id);
    if (before0 && before0.status === 'resolved') {
      if (stable(D.normFix(deepClone(before0))) === stable(D.normFix(deepClone(f)))) return before0;
      const e = new Error('This fix is already closed, so it cannot change any more. Record anything new on the next Stop or as a note on the test.'); e.code = 'fix-closed'; throw e;
    }
    if (base && before0) f = this._mergeOnto(D.normFix(deepClone(before0)), base, f, 'fix');
    if (f.status === 'resolved' && !(before0 && before0.status === 'resolved')) {
      // Stage A #5: a fix closes only with the full record; Stage A #8: the episode's later Stops close with it
      const miss = D.fixCloseProblems(this.db, f, this.ev(f.testId));
      if (miss.length) { const e = new Error('Before closing, add: ' + miss.join('; ') + '.'); e.code = 'fix-incomplete'; throw e; }
      if (this.cloud && !this.sandbox && !this.canManage()) { const e = new Error('Only a supervisor or admin can authorise testing to resume and close the fix.'); e.code = 'fix-authorise'; throw e; }
      const it = D.openStops(this.db, this.evs()).find(s => s.check.id === f.stopCheckId);
      f.episodeCheckIds = it ? it.also.map(c => c.id) : (f.episodeCheckIds || []);
    }
    if (f.status === 'resolved' && !f.closedBy) f.closedBy = this.by();
    const b = this.fix(f.id); await this._put('fixes', f); await this._audit('update', 'fix', f.id, b, f, summary || 'Fix updated'); if (f.status === 'resolved') this.milestone('first_fix'); this.emit(); return f; },

  /** Apply what changed from base to mine onto cur; refuse when someone else changed the same field (Stage A #13). */
  _mergeOnto(cur, base, mine, what) {
    const val = (o, p) => p.reduce((x, k) => (x == null ? undefined : x[k]), o);
    const ch = diffPaths(deepClone(base), deepClone(mine));
    const clash = ch.filter(c => !c.add && stable(val(cur, c.p)) !== stable(val(base, c.p)) && stable(val(cur, c.p)) !== stable(c.del ? undefined : c.v));
    if (clash.length) {
      const e = new Error('Someone else changed this ' + what + ' (' + [...new Set(clash.map(c => c.p[0]))].join(', ') + ') while you were working on it, so your change was not saved. The page now shows their change – check it and make yours again.');
      e.code = 'conflict'; e.fields = clash.map(c => c.p.join('.')); throw e;
    }
    const out = deepClone(cur);
    for (const c of ch) {
      let o = out; for (let i = 0; i < c.p.length - 1; i++) { if (!o[c.p[i]] || typeof o[c.p[i]] !== 'object' || Array.isArray(o[c.p[i]])) o[c.p[i]] = {}; o = o[c.p[i]]; }
      const k = c.p[c.p.length - 1];
      if (c.del) delete o[k];
      else if (c.add) { const have = Array.isArray(o[k]) ? o[k] : []; o[k] = have.concat(c.add.filter(x => !have.some(y => stable(y) === stable(x)))); }
      else o[k] = deepClone(c.v);
    }
    return out;
  },
  /** Every test with results carries hasResults (the server then locks its unit). Older labs are marked once on opening. */
  async _markTestsWithResults() {
    if (!this.cloud || this.sandbox || this.removed) return;
    try { if (this.readOnly()) return; } catch (e) { return; }
    const ids = new Set(this.db.checks.map(c => c.testId));
    for (const t of this.db.tests) if (ids.has(t.id) && !t.hasResults) { try { await this._put('tests', Object.assign({}, t, { hasResults: true })); } catch (e) { /* not allowed now: the next opening tries again */ } }
  },

  /* ---------- monthly review, sign-off, lock ---------- */
  /** Autosave of the review in progress (no audit entry per keystroke; starting, signing and unlocking are audited). */
  async saveReviewDraft(rv) {
    const before = this.review(rv.month);
    if (RV.isSigned(before)) throw new Error('This month is signed. An admin must unlock it first.');
    const n = Object.assign({}, rv, { id: rv.month, status: before && before.status === 'unlocked' ? 'unlocked' : 'draft', updatedAt: nowStamp() });
    if (before && before.periods) n.periods = before.periods;
    if (before && before.lastUnlock) n.lastUnlock = before.lastUnlock;
    await this._put('reviews', n);
    if (!before) await this._audit('create', 'review', n.id, null, null, 'Monthly review started: ' + n.month);
    return n;
  },
  /**
   * Sign and lock a month. by: { name, initials, role, uid }. In the cloud the server time is stored as signedServerAt
   * and the rules require the signer's uid and a recent log-in (re-authentication just before).
   */
  async signReview(month, by, comment, ctx) {
    this._guard();
    // the signer is the signed-in account, never a name picked from a list (FIX_BATCH #10)
    if (this.user) {
      const role = this.cloud && !this.sandbox ? ({ admin: 'Admin', supervisor: 'Supervisor', technician: 'Technician' }[this.role()] || '') : (by && by.role) || '';
      by = Object.assign({}, by, { name: this.memberName() || this.user.email, initials: (by && by.initials) || this.defaultOperator(), role, uid: this.cloud && !this.sandbox ? this.user.uid : '', email: this.user.email || '' });
    }
    if (!by || !(by.name || by.initials)) throw new Error('Who is signing? Pick the person first.');
    if (!this.can('signoff')) throw new Error('In-app sign-off is part of the Lab and Lab Plus plans. On Free, print the monthly report and sign it on paper.');
    const before = this.review(month);
    if (RV.isSigned(before)) throw new Error('This month is already signed');
    const ov = RV.monthOverview(this.db, month, this.today(), this.evs());
    const cards = RV.testReviews(this.db, month, this.evs(), RV.reviewFlags(this.db.lab));
    const n = RV.signedReview(this.db, before, month, { at: nowStamp(), by, comment, overview: ov, tests: cards });
    n.updatedAt = n.signedAt;
    // cloud: wait until the server has accepted the signature before the audit entry and the success message
    this._gen++;
    await this.store.put('reviews', n, this.cloud && !this.sandbox ? { serverTime: ['signedServerAt'], await: true } : undefined);
    const i = this.db.reviews.findIndex(x => x.id === n.id); if (i >= 0) this.db.reviews[i] = deepClone(n); else this.db.reviews.push(deepClone(n));
    this.evCache = {};
    await this._audit('sign', 'review', month, before ? { status: before.status } : null, { status: 'signed', signedBy: by, comment: n.comment, openItems: n.openItems.length, signerIsMainOperator: n.signerIsMainOperator }, 'Month signed and locked: ' + month + ' by ' + (by.name || by.initials) + (n.openItems.length ? ' (' + n.openItems.length + ' open item' + (n.openItems.length === 1 ? '' : 's') + ' carried forward)' : ''));
    this.emit();
    return n;
  },
  /** Unlock a signed month (admin only, reason required, audit logged). The signature stays in the review's history. */
  async unlockReview(month, reason) {
    this._guard();
    const before = this.review(month);
    if (!this.isAdmin()) throw new Error('Only an admin can unlock a signed month');
    const n = RV.unlockedReview(before, { at: nowStamp(), by: this.signerName() || this.by(), uid: this.cloud && this.user ? this.user.uid : '', reason });
    n.updatedAt = n.lastUnlock.at;
    this._gen++;
    await this.store.put('reviews', n, { await: true });
    const i = this.db.reviews.findIndex(x => x.id === n.id); if (i >= 0) this.db.reviews[i] = deepClone(n); else this.db.reviews.push(deepClone(n));
    this.evCache = {};
    await this._audit('unlock', 'review', month, { status: 'signed', signedAt: before.signedAt, signedBy: before.signedBy }, { status: 'unlocked', reason: n.lastUnlock.reason }, 'Month unlocked: ' + month + ' – ' + n.lastUnlock.reason);
    this.emit();
    return n;
  },

  /* ---------- ownership and deleting a lab (cloud) ---------- */
  /** Other staff logins of the cloud lab (not me). */
  otherMembers() { const m = this.members() || {}; return Object.values(m).filter(x => x && x.uid && x.uid !== (this.home && this.home.uid)); },
  isOwner() { return !!(this.cloud && !this.sandbox && this.home && this.home.uid && this.home.ownerUid === this.home.uid); },
  /** Hand the lab to another ADMIN (FIX_BATCH #8). Only the owner; the rules check the same. */
  async transferOwnership(toUid) {
    this._guard();
    if (!this.isOwner()) throw new Error('Only the person who owns the lab can hand it over.');
    const m = (this.members() || {})[toUid];
    if (!m || toUid === this.home.uid) throw new Error('Choose another person in this lab.');
    if (m.role !== 'admin') throw new Error('Make ' + (m.name || m.email || 'them') + ' an admin first: only an admin can own the lab.');
    await this.home.transferOwnership(toUid);
    await this._audit('owner', 'lab', (this.db.lab || {}).id, { ownerUid: this.home.uid }, { ownerUid: toUid }, 'Lab ownership handed over to ' + (m.name || m.email || toUid));
    this.emit();
  },
  /**
   * Why the owner cannot delete the lab (or their account with it) right now, or ''. Other staff logins would lose the
   * lab without warning, so they are removed (or the lab handed over) first (FIX_BATCH #8, #13).
   */
  deleteLabProblem() {
    if (!this.cloud || this.sandbox) return '';
    if (!this.isOwner()) return 'Only the person who owns the lab can delete it.';
    const o = this.otherMembers();
    return o.length ? (o.length === 1 ? '1 other person uses' : o.length + ' other people use') + ' this lab (' + o.map(x => x.name || x.email || '').filter(Boolean).join(', ') + '). Hand the lab over to another admin in Settings → People, or remove them there first.' : '';
  },
  /** Does this lab have a running paid subscription that must be cancelled before the lab is deleted (H2)? */
  planNeedsCancel() {
    const p = (this.home && this.home.planRaw) || (this.lab && this.lab.plan) || {};   // the server-written plan map
    return !!(this.cloud && !this.sandbox && p.subscriptionId && p.tier && p.tier !== 'free' && ['active', 'past_due', 'trialing'].includes(p.status));
  },
  /**
   * H2: a deleted lab must never be charged again. Before deleting, the lab's subscription is cancelled through the
   * plan-check server; if that fails, NOTHING is deleted (code 'plan-cancel').
   */
  async cancelPlanForDeletion() {
    if (!this.planNeedsCancel()) return false;
    const { apiCall } = await import('./api.js');
    try { await apiCall('/subscription/cancel', { reason: 'delete-lab' }, { always: true }); }
    catch (e) {
      throw Object.assign(new Error('Your paid plan could not be cancelled first (' + e.message + '), so nothing was deleted. If it asks you to sign in again: sign out, sign in and delete within 10 minutes. Or cancel the plan in Plan & billing → Invoices and billing.'), { code: 'plan-cancel', plain: true });
    }
    return true;
  },
  /** Delete this lab and everything in it; the account stays (FIX_BATCH #13). */
  async deleteThisLab(onProgress) {
    const why = this.deleteLabProblem(); if (why) throw new Error(why);
    await this.cancelPlanForDeletion();
    await this.home.deleteLab(onProgress);
  },

  /* ---------- whole data set ---------- */
  async exportAll() { return this.store.exportAll(); },
  /** Restore a backup. This computer: replaces the data. Cloud: adds the backup's records (nothing in the account is deleted). */
  async importAll(data, onProgress) {
    if (this.store.cloud) {
      const plan = planMerge(this.db, data);
      await this.store.importAll(plan.data, { useLab: plan.useLab, onProgress });
    } else await this.store.importAll(data);
    await this.reload(); await this._audit('restore', 'lab', (this.db.lab || {}).id, null, null, 'Backup restored');
    await this._markTestsWithResults(); this.emit();
  },
  /**
   * Cloud: bring data from this computer (P1 lab or beta data) into the account lab. One click, safe to repeat:
   * records already in the account are skipped, nothing in the account is overwritten or deleted.
   * The local copy is NOT removed here (the user confirms that separately).
   */
  async bringIn(src, onProgress) {
    if (!this.store.cloud) throw new Error('Sign in first');
    const data = await src.load(this.db.lab);
    const plan = planMerge(this.db, data);
    const r = await this.store.importAll(plan.data, { useLab: plan.useLab, onProgress });
    await this.reload();
    const imports = Object.assign({}, this.flag('imports') || {}, { [src.fp]: { at: nowStamp(), kind: src.kind, tests: plan.counts.tests, checks: plan.counts.checks } });
    await this.setFlag('imports', imports);
    await this._markTestsWithResults();
    await this._audit('import', 'lab', (this.db.lab || {}).id, null, null, (src.kind === 'v1' ? 'Beta data' : 'Data from this computer') + ' brought into the account: ' + plan.counts.tests + ' tests, ' + plan.counts.checks + ' QC checks' + (plan.renamed.length ? ' (renamed: ' + plan.renamed.join(', ') + ')' : ''));
    this.emit();
    return Object.assign({}, r, plan.counts, { renamed: plan.renamed });
  },
  /** Local data sources on this computer that are not yet in the account. */
  localOffers(includeDismissed) {
    if (!this.cloud || this.sandbox) return [];
    const done = Object.assign({}, this.flag('imports') || {});
    const dismissed = includeDismissed ? [] : (device.get('importDismissed', []) || []);
    return localSources().filter(s => !done[s.fp] && !dismissed.includes(s.fp));
  },
  /** Sources already copied into the account whose local copy is still on this computer. */
  localCopiesKept() {
    if (!this.cloud) return [];
    const done = this.flag('imports') || {};
    return localSources().filter(s => done[s.fp]);
  },
  async migrateFromV1(labInfo) {
    const v1 = readV1();
    if (!v1) throw new Error('No beta data found in this browser');
    const db = D.migrateV1(v1, labInfo);
    const data = { schema: 2, lab: db.lab, meta: db.meta, checks: db.checks, auditLog: db.auditLog };
    for (const c of COLLECTIONS) data[c] = db[c];
    // never overwrite anything already set up in the new app
    if (this.db.tests.length || this.db.checks.length || this.db.machines.length || this.db.lots.length || this.db.staff.length || this.db.closedDays.length) throw new Error('This lab already has data. Bring beta data into an empty lab (download a backup first).');
    await this.store.importAll(data);
    await this.reload();
    this.emit();
    return db;
  },
  async wipe() { await this.store.wipe(); await this.reload(); this.emit(); },
  async enterSandbox(buildSample) {
    await this._useStore(KEY_SANDBOX);
    await this.store.wipe();
    const data = buildSample();
    await this.store.importAll(data);
    this.sandbox = true;
    try { sessionStorage.setItem(MODE_KEY, 'sandbox'); } catch (e) { /* ignore */ }
    await this.reload();
    this.emit();
  },
  /** /app/?sample=1 without an account: open (or create) the sample lab; nothing is uploaded. */
  async openSample(buildSample) {
    await this._useStore(KEY_SANDBOX);
    // a sample lab kept in this browser from an older version is rebuilt, so visitors see the current practice data
    let stale = false;
    if (this.store.exists() && buildSample.version) { const m = await this.store.getMeta(); stale = ((m && m.flags) || {}).sampleV !== buildSample.version; }
    if (stale) await this.store.wipe();
    if (stale || !this.store.exists()) await this.store.importAll(buildSample());
    this.sandbox = true; this.sampleOnly = true;
    await this.reload();
    return this;
  },
  async exitSandbox() {
    if (this.store) await this.store.wipe();
    this.sandbox = false;
    try { sessionStorage.setItem(MODE_KEY, 'real'); } catch (e) { /* ignore */ }
    if (this.home) this._attach(this.home); else await this._useStore(KEY_V2);
    await this.reload();
    this.emit();
  },
};

/* ---------- data on this computer → account ---------- */
const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
/**
 * Beta data → v2 data set with ids that depend only on the beta data (not random), so bringing the same beta data
 * (or the same beta backup file) in twice, or again after an interruption, finds the same ids and writes nothing twice.
 */
export function v1ToV2(v1, labInfo, seed) {
  const db = D.migrateV1(v1, labInfo || {});
  const data = { schema: 2, lab: db.lab, meta: db.meta, checks: db.checks, auditLog: db.auditLog };
  for (const c of COLLECTIONS) data[c] = db[c];
  return deterministicIds(data, seed || hash(JSON.stringify(v1)));
}
function deterministicIds(data, seed) {
  const map = new Map();
  const add = (oldId, path) => { if (typeof oldId === 'string' && oldId && !map.has(oldId)) map.set(oldId, 'b' + hash(seed + '|' + path) + hash(path + '|' + seed)); };
  for (const col of COLLECTIONS.concat(['checks', 'auditLog'])) (data[col] || []).forEach((r, i) => {
    if (!r) return;
    add(r.id, col + ':' + i);
    if (Array.isArray(r.levels)) r.levels.forEach((lv, j) => lv && add(lv.id, col + ':' + i + ':lv:' + j));
  });
  const walk = v => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[map.get(k) || k] = walk(x); return o; }
    return typeof v === 'string' && map.has(v) ? map.get(v) : v;
  };
  const out = walk(data);
  out.lab = data.lab; out.meta = data.meta;
  return out;
}
/** What lab data is in this browser: the P1 lab (labqc_v2) and/or the old beta (labqc_v1). */
export function localSources(backend) {
  const b = backend || (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!b) return [];
  const out = [];
  let v2 = null;
  try { v2 = JSON.parse(b.getItem(KEY_V2) || 'null'); } catch (e) { v2 = null; }
  if (v2 && v2.schema === 2 && (v2.lab || (v2.tests || []).length)) {
    const checks = Object.values(v2.checkDocs || {}).reduce((n, d) => n + (d.items || []).filter(x => !x.deleted).length, 0);
    out.push({ kind: 'v2', key: KEY_V2, fp: 'v2_' + ((v2.lab && v2.lab.id) || hash(JSON.stringify(v2.tests || []))), name: (v2.lab && v2.lab.name) || '', tests: (v2.tests || []).length, checks,
      load: async () => (await new LocalStore(KEY_V2, b).open()).exportAll() });
  }
  const v1 = readV1(b);
  if (v1 && !(v2 && v2.meta && v2.meta.flags && v2.meta.flags.migratedFromV1)) {
    const raw = b.getItem('labqc_v1') || '';
    out.push({ kind: 'v1', key: 'labqc_v1', fp: 'v1_' + hash(raw), name: (v1.settings && v1.settings.lab) || '', tests: v1.tests.length, checks: (v1.results || []).length, results: true,
      load: async lab => v1ToV2(v1, { name: (lab && lab.name) || (v1.settings && v1.settings.lab) || '', country: (lab && lab.country) || 'IN' }, raw) });
  }
  return out;
}
export function removeLocalCopy(src, backend) {
  const b = backend || localStorage;
  b.removeItem(src.key);
}

/**
 * How a data set joins the account lab.
 * Empty account lab → everything as it is, lab settings included.
 * Lab with data → records are added next to it: machines with the same name are shared, staff with the same initials
 * and closed days with the same date are not added twice, and a test with the same name on the same machine gets
 * "(from this computer)" so the two can be told apart. Lab settings stay as they are.
 */
export function planMerge(cloudDb, data) {
  const live = (data.checks || []).filter(c => !c.deleted);
  const counts = { tests: (data.tests || []).length, checks: live.length, machines: (data.machines || []).length };
  const empty = !cloudDb.tests.length && !cloudDb.machines.length && !cloudDb.checks.length && !cloudDb.lots.length;
  if (empty) return { data, useLab: true, counts, renamed: [] };
  const norm = s => String(s || '').trim().toLowerCase();
  const out = Object.assign({}, data);
  const has = (col, id) => cloudDb[col].some(x => x.id === id);
  const mMap = {};
  out.machines = [];
  for (const m of data.machines || []) {
    if (has('machines', m.id)) { out.machines.push(m); continue; }
    const same = cloudDb.machines.find(x => norm(x.name) === norm(m.name));
    if (same) mMap[m.id] = same.id; else out.machines.push(m);
  }
  const mid = id => mMap[id] || id;
  const renamed = [];
  out.tests = (data.tests || []).map(t => {
    const n = Object.assign({}, t, { machineId: mid(t.machineId) });
    if (!has('tests', t.id) && cloudDb.tests.some(x => x.machineId === n.machineId && norm(x.name) === norm(t.name))) { n.name = t.name + ' (from this computer)'; renamed.push(t.name); }
    return n;
  });
  out.lots = (data.lots || []).map(l => Object.assign({}, l, { machineId: mid(l.machineId) }));
  out.staff = (data.staff || []).filter(s => has('staff', s.id) || !cloudDb.staff.some(x => norm(x.initials) === norm(s.initials)));
  out.closedDays = (data.closedDays || []).filter(d => has('closedDays', d.id) || !cloudDb.closedDays.some(x => x.date === d.date));
  out.lab = null; out.meta = null;
  return { data: out, useLab: false, counts, renamed };
}

export { StorageError };
