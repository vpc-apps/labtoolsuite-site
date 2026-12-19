/* Lab QC – FirestoreStore: the same async API as LocalStore (store.js), backed by Cloud Firestore.

   Layout (see firebase/firestore.rules for who may write what):
     users/{uid}                              { labId }
     labs/{labId}                             lab settings + ownerUid (+ plan fields written by the server only)
     labs/{labId}/members/{uid}               { uid, role, name, initials, email }
     labs/{labId}/meta/main                   { flags, wizardDraft }
     labs/{labId}/{collection}/{id}           staff, machines, tests, lots, targets, fixes, closedDays, notRun, reviews, amendments
     labs/{labId}/checks/{testId}_{YYYY-MM}   { testId, month, items: { checkId: check } }   one document per test per month
     labs/{labId}/auditLog/{id}               insert-only, + uid + serverAt (server time)
     labs/{labId}/usage/milestones            anonymous milestone dates

   How it works
   * Every collection has a snapshot listener. The listeners fill an in-memory copy, so reads are synchronous
     look-ups and cost no extra Firestore reads after the first snapshot (read budget: BUILD_LOG.md, P2).
   * Writes update the in-memory copy at once and are sent to Firestore WITHOUT waiting for the server:
     with offline persistence they are queued and sync later. `pending` counts writes not yet confirmed.
   * QC checks of one month are a map keyed by check id, so two devices adding checks to the same month
     never overwrite each other (each write replaces only its own `items.<id>` field).
   * Changes made elsewhere (another device or tab) reach the in-memory copy through the listeners and
     are reported to onChange listeners as { external: true }.
   * Snapshots of documents that still carry OUR OWN unconfirmed writes are skipped: the in-memory copy already
     holds our latest version, and an older local echo (two quick writes to the same document, e.g. a review
     draft saved and then signed) would otherwise flash back and be reported as a change from elsewhere.
     The last skipped snapshot is applied once the server has confirmed our writes, so a change another device made
     to the same document meanwhile (for example a second QC result in the same month) is never lost.
   * The Firebase SDK functions are passed in (`fs`), so the same class runs in the browser (gstatic ES modules)
     and in Node tests (npm `firebase`). */

import { COLLECTIONS, NEVER_DELETED } from './store.js';

export const SERVER_FIELDS = ['plan', 'planStatus', 'planUntil', 'trialEndsAt', 'trialUsed', 'entitlement', 'seats', 'billing', 'betaPlusUntil'];
const LAB_PRIVATE = ['ownerUid', 'deletionRequestedAt', 'updatedAt', ...SERVER_FIELDS];
export const MILESTONES = ['setup_done', 'first_qc', 'returned_next_day', 'first_fix', 'first_report'];
/** Fields set to the server time on write (FirestoreStore.put opts.serverTime). Our own echo of them is not a remote change. */
export const SERVER_TIME_FIELDS = ['signedServerAt'];
const ORDER = '_o';                       // insertion order (Firestore returns documents by id; the app expects insertion order)
const BATCH = 400;                         // below Firestore's 500 writes per batch
const DELETE_PARALLEL = 4;                  // delete batches in flight at once (lab deletion)

const clone = o => (o == null ? o : JSON.parse(JSON.stringify(o)));
const monthOf = c => String(c.runDate || '').slice(0, 7);
const checkKey = c => c.testId + '_' + monthOf(c);

/** Firestore cannot store arrays inside arrays or `undefined`: wrap inner arrays, drop undefined (same as JSON). */
export function enc(v) {
  if (Array.isArray(v)) return v.map(x => (Array.isArray(x) ? { _a_: enc(x) } : x === undefined ? null : enc(x)));
  if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) if (x !== undefined && typeof x !== 'function') o[k] = enc(x); return o; }
  if (typeof v === 'number' && !isFinite(v)) return null;
  return v;
}
export function dec(v) {
  if (Array.isArray(v)) return v.map(x => (x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length === 1 && Array.isArray(x._a_) ? dec(x._a_) : dec(x)));
  if (v && typeof v === 'object') {
    if (typeof v.toDate === 'function' && 'seconds' in v) return v.toDate().toISOString();   // Firestore Timestamp
    const o = {}; for (const [k, x] of Object.entries(v)) o[k] = dec(x); return o;
  }
  return v;
}
/** Order-independent JSON, used to tell a real remote change from the echo of our own write. */
export function stable(v) {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}
const noServerTime = r => { if (!r || typeof r !== 'object') return r; const o = Object.assign({}, r); for (const f of SERVER_TIME_FIELDS) delete o[f]; return o; };
const strip = r => { if (!r) return r; const o = clone(r); delete o[ORDER]; return o; };
const byOrder = (a, b) => ((a[ORDER] || 0) - (b[ORDER] || 0)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

let seq = 0;
const nextOrder = () => Date.now() * 1000 + (seq++ % 1000);

export class FirestoreStore {
  /**
   * @param {object} o
   * @param {object} o.fs     Firebase Firestore module namespace (doc, collection, setDoc, onSnapshot, …)
   * @param {object} o.db     Firestore instance
   * @param {string} o.uid    signed-in user id
   * @param {string} [o.labId] the user's lab (null for a new user: the lab is created by the first setLab)
   * @param {object} [o.member] { name, initials, email } for the creator's member record
   */
  constructor(o) {
    this.fs = o.fs; this.db = o.db; this.uid = o.uid; this.labId = o.labId || null; this.member = o.member || {};
    this.cloud = true;
    this.listeners = new Set(); this.syncListeners = new Set(); this.errorListeners = new Set();
    this.pending = 0; this.unsubs = []; this.ready = false; this.synced = false;
    this._own = new Map();   // 'col/docId' → number of our writes to it not yet confirmed by the server
    this._skipped = new Map(); // 'col/docId' → the last snapshot skipped as our own echo (applied after confirmation)
    this.waitMs = o.waitMs || 8000;
    this._reset();
  }
  _reset() {
    this.c = { lab: null, labRaw: null, meta: { flags: {}, wizardDraft: null }, milestones: {}, cols: {}, checks: {}, audit: [], members: {} };
    for (const col of COLLECTIONS) this.c.cols[col] = new Map();
  }

  /* ---------- paths ---------- */
  _lab() { return this.fs.doc(this.db, 'labs', this.labId); }
  _sub(...p) { return this.fs.doc(this.db, 'labs', this.labId, ...p); }
  _col(name) { return this.fs.collection(this.db, 'labs', this.labId, name); }

  /* ---------- open / listen ---------- */
  async open() {
    if (this.labId) await this._listen();
    else this.ready = true;
    this._trackPendingFromLastSession();
    return this;
  }
  /** Writes queued in an earlier session (closed while offline) are re-sent by the SDK; count them as pending until done. */
  _trackPendingFromLastSession() {
    if (!this.fs.waitForPendingWrites) return;
    this._track(this.fs.waitForPendingWrites(this.db), null, true);
  }

  _listen() {
    if (this._listening) return this._listening;
    const fs = this.fs;
    const targets = [
      { key: 'lab', ref: this._lab(), doc: true },
      { key: 'meta', ref: this._sub('meta', 'main'), doc: true },
      { key: 'usage', ref: this._sub('usage', 'milestones'), doc: true },
      { key: 'members', ref: this._col('members') },
      ...COLLECTIONS.map(col => ({ key: col, ref: this._col(col) })),
      { key: 'checks', ref: this._col('checks') },
    ];
    this._listening = new Promise((resolve, reject) => {
      let left = targets.length, done = false;
      const firstDone = t => { if (t.first) return; t.first = true; if (--left === 0 && !done) { done = true; this.ready = true; clearTimeout(hard); resolve(this); } };
      let waited = false;   // after waitMs, a cached snapshot is good enough (slow or blocked connection)
      const timer = setTimeout(() => { waited = true; for (const t of targets) if (t.gotCache) firstDone(t); }, this.waitMs);
      const hard = setTimeout(() => { if (!done) { done = true; const e = new Error('Opening the lab timed out'); e.code = 'open-timeout'; reject(e); } }, this.waitMs * 3);
      for (const t of targets) {
        const onErr = err => {
          this._emitError(err, 'listen ' + t.key);
          if (!done) { done = true; clearTimeout(timer); clearTimeout(hard); reject(err); }
        };
        const handle = snap => {
          const fromCache = snap.metadata.fromCache;
          let ext = false;
          try { ext = t.doc ? this._applyDoc(t.key, snap) : this._applyCol(t.key, snap); } catch (e) { this._emitError(e, 'apply ' + t.key); }
          if (!fromCache) t.server = true;
          // first snapshot: wait for the server while online, so a new device does not flash an empty lab
          if (!t.first) {
            if (!fromCache || !isOnline() || waited) firstDone(t); else t.gotCache = true;
            if (left === 0) { clearTimeout(timer); clearTimeout(hard); }
          } else if (ext) this._notify({ external: true, initial: !targets.every(x => x.server) });
        };
        const un = t.doc ? fs.onSnapshot(t.ref, { includeMetadataChanges: false }, handle, onErr) : fs.onSnapshot(t.ref, { includeMetadataChanges: false }, handle, onErr);
        this.unsubs.push(un);
      }
      // going offline while waiting: use what the cache has
      if (typeof window !== 'undefined') window.addEventListener('offline', () => { for (const t of targets) if (t.gotCache) firstDone(t); }, { once: true });
    });
    return this._listening;
  }
  _applyDoc(key, snap, late) {
    if (!late && (key === 'lab' || key === 'meta') && this._isOwnEcho(key, snap)) { this._skipped.set(key, { doc: true, snap }); return false; }
    const data = snap.exists() ? dec(snap.data()) : null;
    if (key === 'lab') {
      if (stable(data) === stable(this.c.labRaw)) return false;
      this.c.labRaw = data; this.c.lab = data ? labOnly(data) : null; return true;
    }
    if (key === 'meta') {
      const m = data ? { flags: data.flags || {}, wizardDraft: data.wizardDraft == null ? null : data.wizardDraft } : { flags: {}, wizardDraft: null };
      if (stable(m) === stable(this.c.meta)) return false;
      this.c.meta = m; return true;
    }
    if (key === 'usage') { this.c.milestones = data || {}; return false; }   // never re-renders the app
    return false;
  }
  _applyCol(key, snap, late) {
    let ext = false;
    for (const ch of snap.docChanges()) {
      const id = ch.doc.id;
      if (!late && ch.type !== 'removed' && this._isOwnEcho(key + '/' + id, ch.doc)) { this._skipped.set(key + '/' + id, { col: key, ch }); continue; }
      this._skipped.delete(key + '/' + id);
      if (key === 'checks') {
        if (ch.type === 'removed') { if (this.c.checks[id]) { delete this.c.checks[id]; ext = true; } continue; }
        const d = dec(ch.doc.data());
        const doc = { testId: d.testId, month: d.month, items: d.items || {} };
        if (stable(doc) !== stable(this.c.checks[id])) { this.c.checks[id] = doc; ext = true; }
        continue;
      }
      const map = key === 'members' ? null : this.c.cols[key];
      if (key === 'members') {   // role changes, people joining or leaving: re-render (staff list, what my role allows)
        if (ch.type === 'removed') { if (this.c.members[id]) { delete this.c.members[id]; ext = true; } continue; }
        const v = dec(ch.doc.data());
        if (stable(v) !== stable(this.c.members[id])) { this.c.members[id] = v; ext = true; }
        continue;
      }
      if (ch.type === 'removed') { if (map.has(id)) { map.delete(id); ext = true; } continue; }
      const v = dec(ch.doc.data());
      if (stable(noServerTime(v)) !== stable(noServerTime(map.get(id)))) ext = true;
      map.set(id, v);
    }
    return ext;
  }
  close() { for (const u of this.unsubs) try { u(); } catch (e) { /* ignore */ } this.unsubs = []; this._listening = null; }

  /* ---------- events ---------- */
  exists() { return !!this.c.lab; }
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  onSync(fn) { this.syncListeners.add(fn); return () => this.syncListeners.delete(fn); }
  onError(fn) { this.errorListeners.add(fn); return () => this.errorListeners.delete(fn); }
  _notify(info) { for (const fn of this.listeners) try { fn(info); } catch (e) { /* ignore */ } }
  _emitSync() { for (const fn of this.syncListeners) try { fn({ pending: this.pending }); } catch (e) { /* ignore */ } }
  _emitError(err, what) { for (const fn of this.errorListeners) try { fn(err, what); } catch (e) { /* ignore */ } }
  /** Count a write until the server confirms it; report a rejection (for example permission denied). */
  _track(p, what, quiet) {
    this.pending++; this._emitSync();
    const done = () => { this.pending = Math.max(0, this.pending - 1); this._emitSync(); };
    return p.then(() => { done(); return true; }, err => { done(); if (!quiet) this._emitError(err, what); return false; });
  }
  /** Count our own unconfirmed writes per document until the server answers (see the header). */
  _mine(keys, p) {
    for (const k of keys) this._own.set(k, (this._own.get(k) || 0) + 1);
    const done = failed => {
      let ext = false;
      for (const k of keys) {
        const n = (this._own.get(k) || 1) - 1;
        if (n > 0) { this._own.set(k, n); continue; }
        this._own.delete(k);
        const s = this._skipped.get(k);
        if (!s) continue;
        this._skipped.delete(k);
        if (failed) continue;        // rejected: the server's copy arrives as a normal snapshot; never re-apply our echo
        try { ext = (s.doc ? this._applyDoc(k, s.snap, true) : this._applyCol(s.col, { docChanges: () => [s.ch] }, true)) || ext; } catch (e) { this._emitError(e, 'apply ' + k); }
      }
      if (ext) this._notify({ external: true });
    };
    p.then(() => done(false), () => done(true));
    return p;
  }
  _isOwnEcho(key, snapDoc) { return !!(snapDoc && snapDoc.metadata && snapDoc.metadata.hasPendingWrites && this._own.get(key) > 0); }
  /** Resolves when every write so far has reached the server (never resolves while offline). */
  whenSynced() { return this.fs.waitForPendingWrites(this.db); }

  /* ---------- lab + meta ---------- */
  async getLab() { return clone(this.c.lab); }
  get role() { const m = this.c.members[this.uid]; return m ? m.role : null; }
  get plan() { const r = this.c.labRaw || {}; const o = {}; for (const k of SERVER_FIELDS) if (r[k] != null) o[k] = r[k]; return o; }
  /** The lab's server-written plan map (labs/{labId}.plan) – see plans.js. */
  get planRaw() { return (this.c.labRaw && this.c.labRaw.plan) || null; }
  get ownerUid() { return (this.c.labRaw && this.c.labRaw.ownerUid) || null; }
  get members() { return clone(this.c.members); }
  get milestones() { return clone(this.c.milestones || {}); }
  /** True when an account deletion was started and not finished (the lab is frozen by the rules). */
  get deleting() { return !!(this.c.labRaw && this.c.labRaw.deletionRequestedAt); }

  async setLab(lab) {
    const fs = this.fs;
    const data = enc(labOnly(lab));
    if (!this.labId || !this.c.labRaw) {
      // first save: create the lab, its first admin and the user's pointer in ONE batch (the rules check all three)
      if (!this.labId) this.labId = lab.id;
      data.id = this.labId;
      const now = new Date().toISOString();
      const b = fs.writeBatch(this.db);
      b.set(this._lab(), Object.assign({}, data, { ownerUid: this.uid }));
      b.set(this._sub('members', this.uid), enc({ uid: this.uid, role: 'admin', name: this.member.name || '', initials: this.member.initials || '', email: this.member.email || '', joinedAt: now }));
      b.set(fs.doc(this.db, 'users', this.uid), { labId: this.labId, createdAt: now });
      this.c.labRaw = Object.assign({}, dec(data), { ownerUid: this.uid }); this.c.lab = labOnly(this.c.labRaw);
      this.c.members[this.uid] = { uid: this.uid, role: 'admin' };
      // listeners start once the lab exists on the server (the rules need the membership first)
      this._created = this._track(b.commit(), 'create lab').then(ok => (ok ? this._listen() : null)).catch(e => this._emitError(e, 'listen'));
      return clone(lab);
    }
    // update: replace our fields, keep server-only fields, delete fields the app removed
    const removed = Object.keys(this.c.lab || {}).filter(k => !(k in data) && !LAB_PRIVATE.includes(k));
    const patch = Object.assign({}, data);
    for (const k of removed) patch[k] = fs.deleteField();
    delete patch.id;
    this.c.labRaw = Object.assign({}, this.c.labRaw, dec(data)); for (const k of removed) delete this.c.labRaw[k];
    this.c.lab = labOnly(this.c.labRaw);
    this._track(this._mine(['lab'], fs.setDoc(this._lab(), patch, { merge: true })), 'save lab settings');
    return clone(lab);
  }
  async getMeta() { return clone(this.c.meta); }
  async setMeta(meta) {
    const m = { flags: clone((meta && meta.flags) || {}), wizardDraft: meta && meta.wizardDraft != null ? clone(meta.wizardDraft) : null };
    this.c.meta = m;
    this._track(this._mine(['meta'], this.fs.setDoc(this._sub('meta', 'main'), enc(m))), 'save app state');
  }

  /* ---------- generic collections ---------- */
  async list(col) {
    if (col === 'checks') return this._allChecks().map(strip);
    if (col === 'auditLog') return clone(this.c.audit);
    this._colOk(col);
    return [...this.c.cols[col].values()].sort(byOrder).map(strip);
  }
  async get(col, id) {
    if (col === 'checks') { for (const d of Object.values(this.c.checks)) if (d.items[id]) return strip(d.items[id]); return null; }
    this._colOk(col);
    return strip(this.c.cols[col].get(id) || null);
  }
  _allChecks() { return Object.values(this.c.checks).flatMap(d => Object.values(d.items)).sort(byOrder); }
  /** opts.serverTime: top-level fields set to the server time (request.time in the rules), e.g. signedServerAt. */
  async put(col, doc, opts) {
    if (!doc || !doc.id) throw new Error('Document needs an id');
    if (col === 'auditLog') throw new Error('The audit log is insert-only: use appendAudit');
    const b = this.fs.writeBatch(this.db);
    const keys = this._stage(b, col, doc, opts);
    const p = this._track(this._mine(keys, b.commit()), 'save ' + col);
    // opts.await: wait for the server (signing, unlocking) – throws when the rules reject the write
    if (opts && opts.await && !(await p)) { const e = new Error('The server did not accept this change'); e.code = 'rejected'; throw e; }
    return clone(doc);
  }
  async putMany(col, docs) {
    for (let i = 0; i < docs.length; i += BATCH) {
      const b = this.fs.writeBatch(this.db);
      const keys = [];
      for (const d of docs.slice(i, i + BATCH)) keys.push(...this._stage(b, col, d));
      this._track(this._mine(keys, b.commit()), 'save ' + col);
    }
  }
  /** Stage one record in a batch and in the in-memory copy. */
  _stage(b, col, doc, opts) {
    const fs = this.fs;
    if (col === 'checks') {
      const k = checkKey(doc);
      let prevKey = null, prev = null;
      for (const [key, d] of Object.entries(this.c.checks)) if (d.items[doc.id]) { prevKey = key; prev = d.items[doc.id]; }
      const rec = Object.assign(clone(doc), { [ORDER]: (prev && prev[ORDER]) || nextOrder() });
      if (prevKey && prevKey !== k) {   // the run date moved to another month: move the record
        delete this.c.checks[prevKey].items[doc.id];
        b.update(this._sub('checks', prevKey), new fs.FieldPath('items', doc.id), fs.deleteField());
      }
      const d = this.c.checks[k] || (this.c.checks[k] = { testId: doc.testId, month: monthOf(doc), items: {} });
      d.items[doc.id] = rec;
      b.set(this._sub('checks', k), { testId: doc.testId, month: monthOf(doc), items: { [doc.id]: enc(rec) } },
        { mergeFields: ['testId', 'month', new fs.FieldPath('items', doc.id)] });
      return prevKey && prevKey !== k ? ['checks/' + k, 'checks/' + prevKey] : ['checks/' + k];
    }
    this._colOk(col);
    const prev = this.c.cols[col].get(doc.id);
    const rec = Object.assign(clone(doc), { [ORDER]: (prev && prev[ORDER]) || nextOrder() });
    const data = enc(rec);
    const st = (opts && opts.serverTime) || [];
    for (const f of st) { data[f] = fs.serverTimestamp(); rec[f] = new Date().toISOString(); }
    // a server time already on the record is never written back (our copy is a rounded ISO string, which the rules
    // would see as a change): leave it untouched on the server and replace only the fields we send
    const keep = SERVER_TIME_FIELDS.filter(f => (f in data || (prev && prev[f] != null)) && !st.includes(f));
    for (const f of keep) { delete data[f]; if (rec[f] == null && prev && prev[f] != null) rec[f] = prev[f]; }
    this.c.cols[col].set(doc.id, rec);
    if (keep.length) b.set(this._sub(col, doc.id), data, { mergeFields: Object.keys(data) });
    else b.set(this._sub(col, doc.id), data);
    return [col + '/' + doc.id];
  }
  /** Hard delete only for settings-type records; QC checks, fixes, targets and the audit log are never removed. */
  async remove(col, id) {
    if (NEVER_DELETED.includes(col)) throw new Error('Records in ' + col + ' are never deleted (soft delete with a reason instead)');
    this._colOk(col);
    this.c.cols[col].delete(id);
    this._track(this.fs.deleteDoc(this._sub(col, id)), 'delete from ' + col);
  }
  async appendAudit(entry) {
    if (!entry || !entry.id) throw new Error('Audit entry needs an id');
    if (this.c.audit.some(e => e.id === entry.id)) throw new Error('Audit entries cannot be overwritten');
    this.c.audit.push(clone(entry));
    this._track(this.fs.setDoc(this._sub('auditLog', entry.id), this._auditDoc(entry)), 'audit log');
  }
  _auditDoc(entry) { return Object.assign(enc(clone(entry)), { uid: this.uid, serverAt: this.fs.serverTimestamp() }); }
  /** The whole audit log (read on demand for exports – it is not kept in memory). */
  async fullAudit() {
    if (!this.labId) return clone(this.c.audit);
    if (this._created) await this._created;
    const snap = await this.fs.getDocs(this._col('auditLog'));
    const out = snap.docs.map(d => { const v = dec(d.data()); delete v.uid; delete v.serverAt; return v; });
    const ids = new Set(out.map(e => e.id));
    for (const e of this.c.audit) if (!ids.has(e.id)) out.push(clone(e));
    return out.sort((a, b) => ((a.at || '') < (b.at || '') ? -1 : (a.at || '') > (b.at || '') ? 1 : 0));
  }
  async listChecks(testId, fromMonth, toMonth) {
    const out = [];
    for (const d of Object.values(this.c.checks)) {
      if (d.testId !== testId) continue;
      if (fromMonth && d.month < fromMonth) continue;
      if (toMonth && d.month > toMonth) continue;
      out.push(...Object.values(d.items));
    }
    return out.sort(byOrder).map(strip);
  }
  checkDocKeys() { return Object.keys(this.c.checks).filter(k => Object.keys(this.c.checks[k].items).length).sort(); }
  _colOk(col) { if (!COLLECTIONS.includes(col)) throw new Error('Unknown collection ' + col); }

  /* ---------- staff logins: join codes, roles, leaving (need a connection; they wait for the server) ---------- */
  _needOnline() { if (!isOnline()) { const e = new Error('This needs an internet connection. Connect and try again.'); e.code = 'offline'; throw e; } }
  /**
   * Create a join code (admin). o: { role, multi, maxUses }. Valid for 7 days (an hour less, so a device clock that is a
   * little fast still passes the rule "at most 7 days"). Returns the code record.
   */
  async createJoinCode(o) {
    this._needOnline();
    const fs = this.fs;
    const code = o.code;
    const multi = !!o.multi;
    const rec = { code, role: o.role, multi, maxUses: multi ? Math.max(1, Math.min(10, o.maxUses | 0)) : 1, uses: 0, usedBy: [], revoked: false, createdBy: this.uid };
    const exp = fs.Timestamp.fromMillis(Date.now() + (o.days || 7) * 864e5 - 3600e3);
    const b = fs.writeBatch(this.db);
    b.set(this._sub('joinCodes', code), Object.assign({}, rec, { expiresAt: exp, createdAt: fs.serverTimestamp() }));
    b.set(fs.doc(this.db, 'joinCodes', code), { labId: this.labId });
    await b.commit();
    return Object.assign({}, rec, { expiresAt: exp.toDate().toISOString(), createdAt: new Date().toISOString() });
  }
  /** Join codes of this lab (admins only; read on demand). */
  async listJoinCodes() {
    this._needOnline();
    const snap = await (this.fs.getDocsFromServer || this.fs.getDocs)(this._col('joinCodes'));
    return snap.docs.map(d => dec(d.data())).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  }
  async revokeJoinCode(code) {
    this._needOnline();
    await this.fs.updateDoc(this._sub('joinCodes', code), { revoked: true });
    try { await this.fs.deleteDoc(this.fs.doc(this.db, 'joinCodes', code)); } catch (e) { /* the index may already be gone */ }
  }
  async setRole(uid, role) {
    this._needOnline();
    await this.fs.updateDoc(this._sub('members', uid), { role });
    if (this.c.members[uid]) this.c.members[uid] = Object.assign({}, this.c.members[uid], { role });
  }
  async removeMember(uid) {
    this._needOnline();
    await this.fs.deleteDoc(this._sub('members', uid));
    delete this.c.members[uid];
  }
  /** Hand the lab to another admin (the owner only; the rules check that the new owner is an admin of this lab). */
  async transferOwnership(toUid) {
    this._needOnline();
    await this.fs.updateDoc(this._lab(), { ownerUid: toUid });
    this.c.labRaw = Object.assign({}, this.c.labRaw, { ownerUid: toUid });
  }
  /** My own name and initials on my membership (shown in the staff list and used when I sign a month). */
  async updateMyProfile(p) {
    const patch = {}; if (p.name != null) patch.name = String(p.name).slice(0, 80); if (p.initials != null) patch.initials = String(p.initials).slice(0, 4);
    this.c.members[this.uid] = Object.assign({}, this.c.members[this.uid], patch);
    await this._track(this.fs.updateDoc(this._sub('members', this.uid), patch), 'save my name');
  }
  /** Leave the lab (not the owner): my membership first, then my pointer, so a refused leave never loses the pointer. */
  async leaveLab() {
    this._needOnline();
    const fs = this.fs;
    if (!this.ownerUid || this.ownerUid === this.uid) throw new Error('The person who created the lab cannot leave it');
    this.close();
    await fs.deleteDoc(this._sub('members', this.uid));
    await fs.deleteDoc(fs.doc(this.db, 'users', this.uid));
    this._reset(); this.labId = null;
  }

  /* ---------- milestones (anonymous usage) ---------- */
  hasMilestone(name) { return !!(this.c.milestones || {})[name]; }
  setMilestone(name, value, extra) {
    if (!MILESTONES.includes(name) || this.hasMilestone(name) || !this.labId) return false;
    const patch = Object.assign({ v: 1, [name]: value }, extra || {});
    this.c.milestones = Object.assign({}, this.c.milestones, patch);
    this._track(this.fs.setDoc(this._sub('usage', 'milestones'), patch, { merge: true }), 'milestone', true);
    return true;
  }

  /* ---------- whole data set ---------- */
  async exportAll() {
    const out = { schema: 2, app: 'Lab QC', exportedAt: new Date().toISOString(), lab: clone(this.c.lab), meta: clone(this.c.meta) };
    for (const c of COLLECTIONS) out[c] = await this.list(c);
    out.checks = await this.list('checks');
    out.auditLog = await this.fullAudit();
    return out;
  }
  /**
   * Bring a data set into this lab (backup restore, data from this computer, beta data). Needs a connection.
   * Nothing in the account is overwritten or deleted: records whose id already exists are skipped, so running it
   * again after an interruption is safe (idempotent). Lab settings are taken from the data only when `useLab`.
   * @returns {{written:number, skipped:number}}
   */
  async importAll(data, opts = {}) {
    if (!data || data.schema !== 2) throw new Error('Not a Lab QC v2 data set');
    if (!this.labId) throw new Error('Create the lab first');
    if (this._created) await this._created;   // a lab created a moment ago must exist on the server before we read from it
    const fs = this.fs, onProgress = opts.onProgress || (() => {});
    const ops = [];   // [stageFn]
    const late = [];  // reviews go in their own last batch: a refused review can never take results down with it (RW-1)
    let skipped = 0;
    if (opts.useLab && data.lab) ops.push(b => { const lab = Object.assign({}, this.c.lab || {}, labOnly(data.lab), { id: this.labId }); this.c.labRaw = Object.assign({}, this.c.labRaw, enc(lab)); this.c.lab = labOnly(this.c.labRaw); const p = enc(lab); delete p.id; b.set(this._lab(), p, { merge: true }); });
    if (data.meta && opts.useMeta) ops.push(b => { const m = { flags: Object.assign({}, data.meta.flags || {}, this.c.meta.flags || {}), wizardDraft: this.c.meta.wizardDraft || null }; this.c.meta = m; b.set(this._sub('meta', 'main'), enc(m)); });
    for (const col of COLLECTIONS) for (const d of (Array.isArray(data[col]) ? data[col] : [])) {
      if (!d || !d.id) continue;
      if (this.c.cols[col].has(d.id)) { skipped++; continue; }
      if (col === 'reviews') { late.push(b => this._stage(b, col, importedReview(d))); continue; }
      ops.push(b => this._stage(b, col, d));
    }
    const have = new Set(this._allChecks().map(c => c.id));
    for (const c of (data.checks || [])) { if (!c || !c.id) continue; if (have.has(c.id)) { skipped++; continue; } ops.push(b => this._stage(b, 'checks', c)); }
    // the audit log is insert-only: entries already in the account are skipped
    const auditIds = new Set((await this._serverAuditIds()).concat(this.c.audit.map(e => e.id)));
    for (const e of (data.auditLog || [])) {
      if (!e || !e.id) continue;
      if (auditIds.has(e.id)) { skipped++; continue; }
      ops.push(b => { this.c.audit.push(clone(e)); b.set(this._sub('auditLog', e.id), this._auditDoc(e)); });
    }
    ops.push(...late);
    let written = 0;
    onProgress(0, ops.length);
    const parts = [];
    const main = ops.length - late.length;
    for (let i = 0; i < main; i += BATCH) parts.push(ops.slice(i, Math.min(main, i + BATCH)));
    for (let i = main; i < ops.length; i += BATCH) parts.push(ops.slice(i, i + BATCH));
    for (const part of parts) {
      const b = fs.writeBatch(this.db);
      for (const f of part) f(b);
      this.pending++; this._emitSync();
      try { await b.commit(); } finally { this.pending = Math.max(0, this.pending - 1); this._emitSync(); }
      written += part.length;
      onProgress(written, ops.length);
    }
    return { written, skipped };
  }
  async _serverAuditIds() {
    const snap = await (this.fs.getDocsFromServer || this.fs.getDocs)(this._col('auditLog'));
    return snap.docs.map(d => d.id);
  }

  /**
   * Delete the lab and everything in it (account deletion). Needs a connection.
   * Order matters for the rules: mark the lab as being deleted, delete every sub-collection document,
   * then our membership, then the lab document, then users/{uid}.
   */
  async deleteLab(onProgress) {
    const fs = this.fs, p = onProgress || (() => {});
    const getS = this.fs.getDocsFromServer || this.fs.getDocs;
    if (this._created) await this._created;
    if (this.labId) {
      // other staff are never deleted with the lab: they are removed (or the lab handed over) first (FIX_BATCH #8).
      // Checked before anything changes, so a refused deletion leaves the lab working.
      let others = [];
      try { others = (await getS(this._col('members'))).docs.filter(d => d.id !== this.uid); } catch (e) { if (e && e.code !== 'permission-denied') throw e; }
      if (others.length) { const e = new Error('Other people still use this lab. Hand it over to another admin or remove them first.'); e.code = 'others'; throw e; }
    }
    this.close();
    if (this.labId) {
      const lab = await (fs.getDocFromServer || fs.getDoc)(this._lab());
      if (lab.exists()) {
        if (!lab.data().deletionRequestedAt) await fs.updateDoc(this._lab(), { deletionRequestedAt: fs.serverTimestamp() });
        const cols = ['checks', ...COLLECTIONS, 'auditLog', 'meta', 'usage', 'joinCodes'];
        // speed (owner feedback 12-18: ~30 s): the collections are read at the same time, and the delete batches
        // (≤ 400 writes each) run a few at a time instead of one after the other. Order for the rules is unchanged:
        // marker first, every sub-collection batch finished, then the last batch below.
        const snaps = await Promise.all(cols.map(c => getS(this._col(c))));
        const refs = [];
        cols.forEach((c, k) => { for (const d of snaps[k].docs) { refs.push(d.ref); if (c === 'joinCodes' && !d.data().revoked) refs.push(fs.doc(this.db, 'joinCodes', d.id)); } });
        let done = 0; p(0, refs.length + 2);
        const chunks = [];
        for (let i = 0; i < refs.length; i += BATCH) chunks.push(refs.slice(i, i + BATCH));
        let next = 0;
        const worker = async () => {
          while (next < chunks.length) {
            const part = chunks[next++], b = fs.writeBatch(this.db);
            for (const r of part) b.delete(r);
            await b.commit(); done += part.length; p(done, refs.length + 2);
          }
        };
        await Promise.all(Array.from({ length: Math.min(DELETE_PARALLEL, chunks.length) }, worker));
        // my membership and the lab document together (rules: !existsAfter), so a stopped deletion can always resume
        const last = fs.writeBatch(this.db);
        last.delete(this._sub('members', this.uid)); last.delete(this._lab());
        await last.commit(); done += 2; p(done, refs.length + 2);
      }
    }
    await fs.deleteDoc(fs.doc(this.db, 'users', this.uid));
    this._reset(); this.labId = null;
  }
  /** LocalStore compatibility: the cloud lab is never wiped by the generic "delete all data" path. */
  async wipe() { throw new Error('Use “Delete account and lab data” in Settings → Account'); }
}

/**
 * A review brought in from a backup or from this computer: kept, but shown as imported – it was not signed in this
 * account, so the signer's login, the server time and the earlier sign-off periods of the old lab are not carried over
 * as if they were (FIX_BATCH #1; the rules allow imported reviews only without a signer uid).
 */
export function importedReview(d) {
  const r = clone(d);
  r.imported = true;
  delete r.signedServerAt;
  r.signedByUid = '';
  if (r.signedBy && typeof r.signedBy === 'object') r.signedBy = Object.assign({}, r.signedBy, { uid: '' });
  if (r.lastUnlock && typeof r.lastUnlock === 'object') r.lastUnlock = Object.assign({}, r.lastUnlock, { uid: '' });
  r.importedFrom = r.importedFrom || 'backup';
  return r;
}

/** The lab settings the app works with (no owner, plan or deletion fields). */
export function labOnly(raw) {
  if (!raw) return null;
  const o = {};
  for (const [k, v] of Object.entries(raw)) if (!LAB_PRIVATE.includes(k)) o[k] = v;
  return o;
}
function isOnline() { return typeof navigator === 'undefined' || navigator.onLine !== false; }

/**
 * Join a lab with a code (the person is signed in and has no lab yet). One transaction: read the code, then write my
 * membership with the code's role, count the use and point users/{uid} at the lab. The rules check the same things,
 * so a made-up role, an expired, revoked or used-up code is refused by the server too.
 * @returns {{labId, role}}
 */
export async function joinLab(fs, db, user, code, profile, problemOf) {
  if (!isOnline()) { const e = new Error('Joining a lab needs an internet connection.'); e.code = 'offline'; throw e; }
  const bad = msg => { const e = new Error(msg); e.code = 'bad-code'; return e; };
  const idx = await fs.getDoc(fs.doc(db, 'joinCodes', code)).catch(() => null);
  if (!idx || !idx.exists()) throw bad('This code is not valid. Check it, or ask your lab admin for a new one.');
  const labId = idx.data().labId;
  const ref = fs.doc(db, 'labs', labId, 'joinCodes', code);
  let role = null;
  await fs.runTransaction(db, async tx => {
    const s = await tx.get(ref);
    if (!s.exists()) throw bad('This code is not valid. Check it, or ask your lab admin for a new one.');
    const c = dec(s.data());
    const why = problemOf ? problemOf(c) : '';
    if (why) throw bad(why);
    role = c.role;
    const now = new Date().toISOString();
    tx.set(fs.doc(db, 'labs', labId, 'members', user.uid), { uid: user.uid, role, name: String(profile.name || '').slice(0, 80), initials: String(profile.initials || '').slice(0, 4), email: user.email || '', joinedAt: fs.serverTimestamp(), joinCode: code });
    tx.update(ref, { uses: (c.uses || 0) + 1, usedBy: (c.usedBy || []).concat([user.uid]) });
    tx.set(fs.doc(db, 'users', user.uid), { labId, createdAt: now });
  });
  return { labId, role };
}

/** Look up the user's lab id (users/{uid}); works offline from the cache when this device has opened it before. */
export async function findLabId(fs, db, uid) {
  const ref = fs.doc(db, 'users', uid);
  try { const s = await fs.getDoc(ref); return s.exists() ? (s.data().labId || null) : null; }
  catch (e) {
    try { const s = await fs.getDocFromCache(ref); return s.exists() ? (s.data().labId || null) : null; }
    catch (e2) { const err = new Error('offline-first-open'); err.code = 'offline-first-open'; throw err; }
  }
}
