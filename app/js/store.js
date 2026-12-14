/* Lab QC – storage abstraction.
   P1: LocalStore keeps everything in this browser (localStorage key 'labqc_v2'; the sample lab uses its own key).
   P2: a FirestoreStore with the same async API replaces it. The layout already matches the planned Firestore design:
     labs/{lab}                         -> lab
     labs/{lab}/staff|machines|tests|lots|targets|fixes|closedDays|notRun|reviews|amendments/{id}
     labs/{lab}/checks/{testId}_{YYYY-MM}  -> one document per test per month ({testId, month, items:[...]})
     labs/{lab}/auditLog/{id}           -> insert-only
   Every method returns a Promise so callers already work with a network store. */

export const KEY_V2 = 'labqc_v2';
export const KEY_SANDBOX = 'labqc_sandbox';
export const KEY_V1 = 'labqc_v1';
export const KEY_DEVICE = 'labqc_device';

export const COLLECTIONS = ['staff', 'machines', 'tests', 'lots', 'targets', 'fixes', 'closedDays', 'notRun', 'reviews', 'amendments'];
/** Records that are never deleted (outside deleting the whole lab): corrections are new records or soft deletes. */
export const NEVER_DELETED = ['checks', 'fixes', 'auditLog', 'targets', 'amendments'];

export class StorageError extends Error {}

const monthKey = c => c.testId + '_' + String(c.runDate || '').slice(0, 7);
const clone = o => (o == null ? o : JSON.parse(JSON.stringify(o)));

function blankRaw() {
  const r = { schema: 2, lab: null, meta: { flags: {}, wizardDraft: null }, checkDocs: {}, auditLog: [] };
  for (const c of COLLECTIONS) r[c] = [];
  return r;
}

/** Minimal storage backend interface (localStorage in the browser, a Map in tests). */
export function memoryBackend() { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; }

export class LocalStore {
  constructor(key, backend) {
    this.key = key || KEY_V2;
    this.backend = backend || (typeof localStorage !== 'undefined' ? localStorage : memoryBackend());
    this.raw = null;
    this.listeners = new Set();
    this._index = null;
  }

  async open() {
    let raw = null;
    try { raw = JSON.parse(this.backend.getItem(this.key) || 'null'); } catch (e) { raw = null; }
    this.raw = raw && raw.schema === 2 ? Object.assign(blankRaw(), raw) : blankRaw();
    this._index = null; this._last = this.backend.getItem(this.key); this._dirty = [];
    if (typeof window !== 'undefined' && !this._bound) {
      this._bound = true;
      window.addEventListener('storage', e => {
        if (e.key !== this.key) return;
        try { const r = JSON.parse(e.newValue || 'null'); this.raw = r && r.schema === 2 ? Object.assign(blankRaw(), r) : blankRaw(); this._index = null; this._last = e.newValue; } catch (x) { return; }
        for (const fn of this.listeners) fn({ external: true });
      });
    }
    return this;
  }
  exists() { return !!this.backend.getItem(this.key); }
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  /** Before writing, merge what another tab may have saved meanwhile (only our own changes win). */
  _merge() {
    const cur = this.backend.getItem(this.key);
    if (this._full || cur == null || cur === this._last) { this._full = false; this._dirty = []; return; }
    let other; try { other = JSON.parse(cur); } catch (e) { this._dirty = []; return; }
    if (!other || other.schema !== 2) { this._dirty = []; return; }
    const mine = this.raw, m = Object.assign(blankRaw(), other);
    for (const d of this._dirty) {
      if (d.col === 'lab') m.lab = mine.lab;
      else if (d.col === 'meta') m.meta = mine.meta;
      else if (d.col === 'auditLog') { if (!m.auditLog.some(e => e.id === d.id)) m.auditLog.push(mine.auditLog.find(e => e.id === d.id)); }
      else if (d.col === 'checks') {
        for (const [k, doc] of Object.entries(m.checkDocs)) { doc.items = doc.items.filter(x => x.id !== d.id); if (!doc.items.length) delete m.checkDocs[k]; }
        const k = mine.checkDocs && Object.keys(mine.checkDocs).find(k2 => mine.checkDocs[k2].items.some(x => x.id === d.id));
        if (k) { const src = mine.checkDocs[k]; const doc = m.checkDocs[k] || (m.checkDocs[k] = { testId: src.testId, month: src.month, items: [] }); doc.items.push(src.items.find(x => x.id === d.id)); }
      } else {
        const it = mine[d.col].find(x => x.id === d.id);
        m[d.col] = m[d.col].filter(x => x.id !== d.id);
        if (it) m[d.col].push(it);
      }
    }
    this.raw = m; this._index = null; this._dirty = [];
  }
  _mark(col, id) { (this._dirty = this._dirty || []).push({ col, id }); }
  _persist() {
    this._merge();
    try { const s = JSON.stringify(this.raw); this.backend.setItem(this.key, s); this._last = s; }
    catch (e) { throw new StorageError('Could not save: browser storage is full or blocked. Download a backup (Settings → Backup) now.'); }
  }
  _checkIndex() {
    if (this._index) return this._index;
    const idx = {};
    for (const [k, d] of Object.entries(this.raw.checkDocs)) for (const it of d.items) idx[it.id] = k;
    return (this._index = idx);
  }

  /* ---- lab + meta ---- */
  async getLab() { return clone(this.raw.lab); }
  async setLab(lab) { this.raw.lab = clone(lab); this._mark('lab'); this._persist(); return clone(lab); }
  async getMeta() { return clone(this.raw.meta); }
  async setMeta(meta) { this.raw.meta = clone(meta); this._mark('meta'); this._persist(); }

  /* ---- generic collections ---- */
  async list(col) {
    if (col === 'checks') return Object.values(this.raw.checkDocs).flatMap(d => d.items).map(clone);
    if (col === 'auditLog') return clone(this.raw.auditLog);
    this._col(col);
    return clone(this.raw[col]);
  }
  async get(col, id) {
    if (col === 'checks') { const k = this._checkIndex()[id]; return k ? clone(this.raw.checkDocs[k].items.find(x => x.id === id)) : null; }
    this._col(col);
    return clone(this.raw[col].find(x => x.id === id) || null);
  }
  /** opts.serverTime: fields the cloud store sets to the server time (here: this computer's time). */
  async put(col, doc, opts) {
    if (!doc || !doc.id) throw new Error('Document needs an id');
    if (col === 'auditLog') throw new Error('The audit log is insert-only: use appendAudit');
    if (opts && opts.serverTime) { doc = Object.assign({}, doc); for (const f of opts.serverTime) doc[f] = new Date().toISOString(); }
    if (col === 'checks') { this._putCheck(doc); this._mark('checks', doc.id); this._persist(); return clone(doc); }
    this._col(col);
    const arr = this.raw[col], i = arr.findIndex(x => x.id === doc.id);
    if (i >= 0) arr[i] = clone(doc); else arr.push(clone(doc));
    this._mark(col, doc.id);
    this._persist();
    return clone(doc);
  }
  async putMany(col, docs) {
    for (const d of docs) {
      this._mark(col, d.id);
      if (col === 'checks') this._putCheck(d);
      else { this._col(col); const arr = this.raw[col], i = arr.findIndex(x => x.id === d.id); if (i >= 0) arr[i] = clone(d); else arr.push(clone(d)); }
    }
    this._persist();
  }
  /** Hard delete is allowed only for settings-type records; QC checks, fixes and the audit log are never removed. */
  async remove(col, id) {
    if (NEVER_DELETED.includes(col)) throw new Error('Records in ' + col + ' are never deleted (soft delete with a reason instead)');
    this._col(col);
    this.raw[col] = this.raw[col].filter(x => x.id !== id);
    this._mark(col, id);
    this._persist();
  }
  async appendAudit(entry) {
    if (!entry || !entry.id) throw new Error('Audit entry needs an id');
    if (this.raw.auditLog.some(e => e.id === entry.id)) throw new Error('Audit entries cannot be overwritten');
    this.raw.auditLog.push(clone(entry));
    this._mark('auditLog', entry.id);
    this._persist();
  }
  /** Checks for one test, optionally limited to months (reads only the needed month documents). */
  async listChecks(testId, fromMonth, toMonth) {
    const out = [];
    for (const d of Object.values(this.raw.checkDocs)) {
      if (d.testId !== testId) continue;
      if (fromMonth && d.month < fromMonth) continue;
      if (toMonth && d.month > toMonth) continue;
      out.push(...d.items);
    }
    return clone(out);
  }
  checkDocKeys() { return Object.keys(this.raw.checkDocs).sort(); }

  _col(col) { if (!COLLECTIONS.includes(col)) throw new Error('Unknown collection ' + col); }
  _putCheck(doc) {
    const idx = this._checkIndex();
    const k = monthKey(doc);
    const old = idx[doc.id];
    if (old && old !== k) { const d = this.raw.checkDocs[old]; d.items = d.items.filter(x => x.id !== doc.id); if (!d.items.length) delete this.raw.checkDocs[old]; }
    const d = this.raw.checkDocs[k] || (this.raw.checkDocs[k] = { testId: doc.testId, month: String(doc.runDate || '').slice(0, 7), items: [] });
    const i = d.items.findIndex(x => x.id === doc.id);
    if (i >= 0) d.items[i] = clone(doc); else d.items.push(clone(doc));
    idx[doc.id] = k;
  }

  /* ---- whole data set (backup / restore / migration) ---- */
  async exportAll() {
    const out = { schema: 2, app: 'Lab QC', exportedAt: new Date().toISOString(), lab: clone(this.raw.lab), meta: clone(this.raw.meta) };
    for (const c of COLLECTIONS) out[c] = clone(this.raw[c]);
    out.checks = await this.list('checks');
    out.auditLog = clone(this.raw.auditLog);
    return out;
  }
  async importAll(data) {
    if (!data || data.schema !== 2) throw new Error('Not a Lab QC v2 data set');
    const r = blankRaw();
    r.lab = clone(data.lab);
    r.meta = Object.assign(r.meta, clone(data.meta || {}));
    for (const c of COLLECTIONS) r[c] = clone(Array.isArray(data[c]) ? data[c] : []);
    // the audit log is insert-only: entries made since the backup are kept next to the restored ones
    const ids = new Set((data.auditLog || []).map(e => e.id));
    r.auditLog = clone(Array.isArray(data.auditLog) ? data.auditLog : []).concat(clone(this.raw.auditLog.filter(e => !ids.has(e.id))))
      .sort((a, b) => ((a.at || '') < (b.at || '') ? -1 : 1));
    this.raw = r; this._index = null; this._full = true;
    for (const ch of (data.checks || [])) this._putCheck(ch);
    this._persist();
  }
  async wipe() { this.raw = blankRaw(); this._index = null; this._dirty = []; this._last = null; this.backend.removeItem(this.key); }
}

/* Device-only preferences (last operator, tour done, entry mode); never part of lab data. */
export const device = {
  get(k, d) { try { const o = JSON.parse(localStorage.getItem(KEY_DEVICE) || '{}'); return k in o ? o[k] : d; } catch (e) { return d; } },
  set(k, v) { try { const o = JSON.parse(localStorage.getItem(KEY_DEVICE) || '{}'); o[k] = v; localStorage.setItem(KEY_DEVICE, JSON.stringify(o)); } catch (e) { /* ignore */ } },
};

export function readV1(backend) {
  const b = backend || (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!b) return null;
  try { const s = JSON.parse(b.getItem(KEY_V1) || 'null'); return s && Array.isArray(s.tests) && (s.tests.length || (s.results || []).length) ? s : null; } catch (e) { return null; }
}
