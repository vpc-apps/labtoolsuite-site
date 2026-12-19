/* Lab QC – domain model and rules glue (pure functions, no DOM; tested in tests/domain.test.js).
   Data model v2 (DESIGN.md sections 7 + 12). Collections:
   lab, staff, machines, tests, lots, targets, checks, fixes, closedDays, notRun, reviews, amendments (insert-only), auditLog (insert-only). */
import { QC } from './engine.js';
import { uid, localDate, localTime, nowStamp, monthOf, addDays, weekday, weekStart, monthDates, parseNum, parseDate, fmtNum, deepClone, clock, browserTimeZone } from './util.js';

export const SCHEMA = 2;
export const LEARN_RUNS = 20;          // runs before own targets can be locked in (default; Settings → Rules can change it)
export const LEARN_DAYS = 10;          // ... and on at least this many different days (Stage A #6; Westgard: 20 over ≥ 10 days)
export const LEARN_DAYS_GOOD = 20;     // fewer distinct days than this: a warning (CLSI C24: ideally 20 days)
export const PROVISIONAL_RUNS = 10;    // runs before a provisional mean is set from the old lot's CV
export const EXPIRY_WARN_DAYS = 30;

/* ============================== presets ============================== */
// [name, conventional unit, SI unit, group]
export const TEST_PRESETS = [
  ['Glucose', 'mg/dL', 'mmol/L', 'Chemistry'], ['Urea', 'mg/dL', 'mmol/L', 'Chemistry'], ['BUN', 'mg/dL', 'mmol/L', 'Chemistry'],
  ['Creatinine', 'mg/dL', 'µmol/L', 'Chemistry'], ['Uric acid', 'mg/dL', 'µmol/L', 'Chemistry'], ['Cholesterol', 'mg/dL', 'mmol/L', 'Chemistry'],
  ['HDL cholesterol', 'mg/dL', 'mmol/L', 'Chemistry'], ['LDL cholesterol', 'mg/dL', 'mmol/L', 'Chemistry'], ['Triglycerides', 'mg/dL', 'mmol/L', 'Chemistry'],
  ['Total bilirubin', 'mg/dL', 'µmol/L', 'Chemistry'], ['Direct bilirubin', 'mg/dL', 'µmol/L', 'Chemistry'], ['ALT (SGPT)', 'U/L', 'U/L', 'Chemistry'],
  ['AST (SGOT)', 'U/L', 'U/L', 'Chemistry'], ['Alkaline phosphatase', 'U/L', 'U/L', 'Chemistry'], ['GGT', 'U/L', 'U/L', 'Chemistry'],
  ['Total protein', 'g/dL', 'g/L', 'Chemistry'], ['Albumin', 'g/dL', 'g/L', 'Chemistry'], ['Calcium', 'mg/dL', 'mmol/L', 'Chemistry'],
  ['Phosphorus', 'mg/dL', 'mmol/L', 'Chemistry'], ['Sodium', 'mmol/L', 'mmol/L', 'Chemistry'], ['Potassium', 'mmol/L', 'mmol/L', 'Chemistry'],
  ['Chloride', 'mmol/L', 'mmol/L', 'Chemistry'], ['Amylase', 'U/L', 'U/L', 'Chemistry'], ['CRP', 'mg/L', 'mg/L', 'Chemistry'],
  ['HbA1c', '%', 'mmol/mol', 'Immunoassay'], ['TSH', 'µIU/mL', 'mIU/L', 'Immunoassay'], ['Free T4', 'ng/dL', 'pmol/L', 'Immunoassay'],
  ['Free T3', 'pg/mL', 'pmol/L', 'Immunoassay'], ['Vitamin D (25-OH)', 'ng/mL', 'nmol/L', 'Immunoassay'], ['Vitamin B12', 'pg/mL', 'pmol/L', 'Immunoassay'],
  ['Ferritin', 'ng/mL', 'µg/L', 'Immunoassay'],
  ['Haemoglobin', 'g/dL', 'g/L', 'Haematology'], ['WBC', '10³/µL', '10⁹/L', 'Haematology'], ['RBC', '10⁶/µL', '10¹²/L', 'Haematology'],
  ['Platelets', '10³/µL', '10⁹/L', 'Haematology'], ['Haematocrit', '%', '%', 'Haematology'], ['MCV', 'fL', 'fL', 'Haematology'],
  ['MCH', 'pg', 'pg', 'Haematology'], ['MCHC', 'g/dL', 'g/L', 'Haematology'], ['RDW', '%', '%', 'Haematology'],
  ['Neutrophils', '%', '%', 'Haematology'], ['Lymphocytes', '%', '%', 'Haematology'],
  ['PT', 'seconds', 'seconds', 'Coagulation'], ['INR', '', '', 'Coagulation'], ['APTT', 'seconds', 'seconds', 'Coagulation'], ['Fibrinogen', 'mg/dL', 'g/L', 'Coagulation'],
];
export const TOP_TESTS = ['Glucose', 'Urea', 'Creatinine', 'Cholesterol', 'Triglycerides', 'HDL cholesterol', 'ALT (SGPT)', 'AST (SGOT)', 'Alkaline phosphatase', 'Total bilirubin', 'Sodium', 'Potassium', 'Calcium', 'Uric acid', 'Total protein', 'Albumin', 'HbA1c', 'Haemoglobin', 'WBC', 'Platelets'];
export const HAEM_PANEL = ['Haemoglobin', 'WBC', 'RBC', 'Platelets', 'Haematocrit', 'MCV', 'MCH', 'MCHC'];
export function presetUnit(name, units) { const p = TEST_PRESETS.find(x => x[0].toLowerCase() === String(name).toLowerCase()); return p ? (units === 'SI' ? p[2] : p[1]) : ''; }

export const COUNTRIES = [
  { id: 'IN', name: 'India', dateFormat: 'DMY', units: 'conv' },
  { id: 'US', name: 'United States', dateFormat: 'MDY', units: 'conv' },
  { id: 'GB', name: 'United Kingdom', dateFormat: 'DMY', units: 'SI' },
  { id: 'AE', name: 'United Arab Emirates', dateFormat: 'DMY', units: 'conv' },
  { id: 'SA', name: 'Saudi Arabia', dateFormat: 'DMY', units: 'conv' },
  { id: 'NG', name: 'Nigeria', dateFormat: 'DMY', units: 'SI' },
  { id: 'KE', name: 'Kenya', dateFormat: 'DMY', units: 'SI' },
  { id: 'ZA', name: 'South Africa', dateFormat: 'YMD', units: 'SI' },
  { id: 'PH', name: 'Philippines', dateFormat: 'MDY', units: 'conv' },
  { id: 'AU', name: 'Australia', dateFormat: 'DMY', units: 'SI' },
  { id: 'CA', name: 'Canada', dateFormat: 'YMD', units: 'SI' },
  { id: 'BD', name: 'Bangladesh', dateFormat: 'DMY', units: 'conv' },
  { id: 'NP', name: 'Nepal', dateFormat: 'DMY', units: 'conv' },
  { id: 'LK', name: 'Sri Lanka', dateFormat: 'DMY', units: 'conv' },
  { id: 'XX', name: 'Other country', dateFormat: 'DMY', units: 'conv' },
];
export const LAB_TYPES = [['clinical', 'Clinical'], ['vet', 'Veterinary'], ['industrial', 'Industrial'], ['other', 'Other']];
export const MACHINE_MAKERS = ['Erba', 'Mindray', 'Roche Cobas', 'Beckman Coulter', 'Sysmex', 'Abbott', 'Siemens', 'IDEXX', 'Fujifilm', 'Horiba', 'Transasia', 'Other'];
export const CONTROL_BRANDS = ['Bio-Rad', 'Randox', 'Erba', 'Sysmex', 'Beckman', 'Streck', 'Other'];
export const LEVEL_PRESETS = [
  { id: 'na', label: '2 levels: Normal + Abnormal', names: ['Normal', 'Abnormal'] },
  { id: 'l12', label: 'Level 1 + Level 2', names: ['Level 1', 'Level 2'] },
  { id: 'lh', label: '2 levels: Low + High', names: ['Low', 'High'] },
  { id: 'l3', label: '3 levels: Low, Normal, High', names: ['Low', 'Normal', 'High'] },
];
export const QUICK_TAGS = ['New vial', 'After calibration', 'New reagent lot', 'After maintenance', 'Repeat'];
export const NOT_RUN_REASONS = ['No patient samples', 'Machine down', 'Reagent out', 'Lab closed', 'Other'];
export const EXPIRED_REASONS = ['Expiry date was entered wrong', 'Used in error – flag this result', 'Approved by supervisor', 'Other'];
export const EDIT_REASONS = ['Typo in the value', 'Wrong level', 'Wrong date or time', 'Wrong test', 'Entered twice'];
export const DEFAULT_SHIFTS = [{ id: 's1', name: 'Morning', start: '06:00' }, { id: 's2', name: 'Evening', start: '14:00' }, { id: 's3', name: 'Night', start: '22:00' }];

/* ============================== blank db ============================== */
export function blankDb() {
  return { schema: SCHEMA, lab: null, staff: [], machines: [], tests: [], lots: [], targets: [], checks: [], fixes: [], closedDays: [], notRun: [], reviews: [], amendments: [], auditLog: [], meta: { flags: {}, wizardDraft: null } };
}
export function makeLab(o) {
  const c = COUNTRIES.find(x => x.id === o.country) || COUNTRIES[COUNTRIES.length - 1];
  return {
    id: o.id || uid(), name: (o.name || '').trim() || 'My lab', country: c.id, dateFormat: o.dateFormat || c.dateFormat, units: o.units || c.units,
    labType: o.labType || 'clinical', shifts: deepClone(o.shifts || DEFAULT_SHIFTS), closedWeekdays: o.closedWeekdays || [], createdAt: o.createdAt || nowStamp(),
    timeZone: o.timeZone || browserTimeZone() || '',
  };
}

/* ============================== lookups ============================== */
export const byId = (arr, id) => arr.find(x => x.id === id) || null;
/** QC checks of a test that count (not deleted; crossover results on a new lot are recorded next to them, not judged). */
export const liveChecks = (db, testId) => db.checks.filter(c => c.testId === testId && !c.deleted && !c.crossover);
/** Every result on one lot, crossover results included (statistics of a lot, own targets). */
export const lotChecks = (db, testId, lotId) => db.checks.filter(c => c.testId === testId && c.lotId === lotId && !c.deleted);
/** Crossover results (new lot run next to the deciding old lot, Stage A #2). */
export const crossoverChecks = (db, testId, lotId) => db.checks.filter(c => c.testId === testId && c.crossover && !c.deleted && (!lotId || c.lotId === lotId));
export function lotsForTest(db, testId) { return db.lots.filter(l => (l.testIds || []).includes(testId)).sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0)); }
/** The lot that was in use on a date (for back-dated entries); falls back to the current lot. */
export function lotOnDate(db, testId, date) {
  const ls = lotsForTest(db, testId);
  const cur = currentLot(db, testId);
  if (!date || !cur || !cur.openedAt || date >= cur.openedAt) return cur;
  const before = ls.filter(l => (l.openedAt || '0000') <= date);
  return before[before.length - 1] || cur;
}
/** The lot whose results decide (the newest lot in use). A lot in crossover is never current: the old lot decides. */
export function currentLot(db, testId) { const ls = lotsForTest(db, testId).filter(l => l.status !== 'retired' && l.status !== 'crossover'); return ls[ls.length - 1] || null; }
/** A new lot running next to the current one (crossover, Stage A #2), or null. */
export function crossoverLot(db, testId) { const ls = lotsForTest(db, testId).filter(l => l.status === 'crossover'); return ls[ls.length - 1] || null; }
export function previousLot(db, testId, lotId) { const ls = lotsForTest(db, testId); const i = ls.findIndex(l => l.id === lotId); return i > 0 ? ls[i - 1] : null; }
export function testsOfMachine(db, machineId) { return db.tests.filter(t => t.machineId === machineId && !t.archived).sort((a, b) => (a.order || 0) - (b.order || 0)); }
export function activeTests(db) { return db.tests.filter(t => !t.archived); }
/** Has this test any QC result (deleted ones count: they are part of the record)? Used to lock the unit (FIX_BATCH #3). */
export const testHasResults = (db, testId) => db.checks.some(c => c.testId === testId);

/** "Level 1 (Normal)" style label; keeps names that already say "Level n". */
export function levelLabel(level, idx) {
  const n = (level && level.name) || '';
  if (!n || /^(level|lvl|l)\s*\d+$/i.test(n.trim())) return n ? n.replace(/^l(?:vl)?\s*(\d+)$/i, 'Level $1') : 'Level ' + (idx + 1);
  return 'Level ' + (idx + 1) + ' (' + n + ')';
}

/* ============================== rules ============================== */
export const RULE_SENTENCES = {
  '1_2s': 'Warn if one result is outside 2 SD – a warning never stops the run on its own.',
  '1_3s': 'Stop if one result is beyond 3 SD.',
  '2_2s': 'Stop if two results in a row, or both levels in one run, are beyond 2 SD on the same side.',
  'R_4s': 'Stop if one level is above +2 SD and another is below −2 SD in the same run.',
  '4_1s': 'Stop if four results in a row are beyond 1 SD on the same side.',
  '10x': 'Stop if ten results in a row are on the same side of the target.',
  '2of3_2s': 'Stop if two of three results are beyond 2 SD on the same side.',
  '3_1s': 'Stop if three results in a row are beyond 1 SD on the same side.',
  '6x': 'Stop if six results in a row are on the same side of the target.',
  '9x': 'Stop if nine results in a row are on the same side of the target.',
};
export const REJECT_PRIORITY = ['1_3s', 'R_4s', '2_2s', '2of3_2s', '4_1s', '3_1s', '10x', '9x', '6x'];
export const RANDOM_RULES = ['1_3s', 'R_4s'];

export function rulesetFor(test, nLevels) {
  if (test.ruleset === 'custom' && Array.isArray(test.rules) && test.rules.length) return 'custom';
  if (test.ruleset === 'two' || test.ruleset === 'three') return test.ruleset;
  return nLevels >= 3 ? 'three' : 'two';
}
export function rulesFor(test, nLevels) {
  const rs = rulesetFor(test, nLevels);
  if (rs === 'custom') return test.rules.slice();
  return rs === 'three' ? QC.THREE_LEVEL_RULES.slice() : QC.DEFAULT_RULES.slice();
}
export const ruleLabel = r => (QC.RULES[r] ? QC.RULES[r].label : r);
/**
 * The rule set a run is judged with (Stage A #9). Stored on every new QC check as check.ruleSpec, so changing a test's
 * rules (or the app's defaults) never re-judges runs already entered. v1 = the rules before 19-12-2026 (3-level set with
 * 3-1s and 6x, also across levels); v2 = the current rules (3-level: 1-3s / 2of3-2s / R-4s / 9x within each level,
 * and 2-2s across the 2 levels present when a 3-level run has only 2).
 */
export const RULESPEC_V = 2;
// a browser may still hold an older cached engine (site/js/qc.js) for a while after an update: fall back to the literal list
const THREE_V1 = QC.THREE_LEVEL_RULES_V1 || ['1_2s', '1_3s', '2of3_2s', 'R_4s', '3_1s', '6x'];
export function ruleSpecOf(test, nLevels, v) {
  test = test || {};
  const rs = rulesetFor(test, nLevels);
  if (v === 1) return { v: 1, set: rs, rules: rs === 'custom' ? test.rules.slice() : rs === 'three' ? THREE_V1.slice() : QC.DEFAULT_RULES.slice(), across: true, pair2: false };
  const three = rs === 'three' || (rs === 'custom' && nLevels >= 3);
  return { v: 2, set: rs, rules: rulesFor(test, nLevels), across: !three, pair2: three };
}
/** Rule set for a run saved before rule sets were stored: the test's frozen old rules, else its rules with the v1 defaults. */
export function legacyRuleSpec(test, nLevels) { return (test && test.legacyRuleSpec) || ruleSpecOf(test, nLevels, 1); }
const sameRules = (a, b) => !!a && !!b && a.set === b.set && a.across === b.across && a.pair2 === b.pair2 && (a.rules || []).join() === (b.rules || []).join();
/** Rule-set periods of a test, oldest first: [{ from: 'YYYY-MM-DD', spec, n }] (for the test page and reports). */
export function ruleSetPeriods(db, testId) {
  const out = [];
  for (const c of liveChecks(db, testId).filter(hasValues).sort(cmpChecks)) {
    const sp = c.ruleSpec || legacyRuleSpec(byId(db.tests, testId), (byId(db.lots, c.lotId) || { levels: [] }).levels.length);
    const last = out[out.length - 1];
    if (last && sameRules(last.spec, sp)) { last.n++; last.to = c.runDate; } else out.push({ from: c.runDate, to: c.runDate, spec: sp, n: 1 });
  }
  return out;
}
export const ruleSpecText = sp => sp ? sp.rules.map(ruleLabel).join(', ') + (sp.v === 1 ? ' (rules before 19-12-2026)' : '') : '';
/** Expected false Stops on good (in-control) runs, from the Monte Carlo in tests/qc.test.js (Stage A #1). */
export const EXPECTED_FALSE_STOPS = { two: 'about 1.5%', three: 'about 2%', threeV1: 'about 11%' };

/* ============================== targets ============================== */
/**
 * Bottle-insert range -> SD. The insert range is ±k SD (k = 2 or 3), so SD = (high − low) / 2k.
 * Mean is optional (midpoint used). Uneven ranges (mean not midway) are allowed with a note.
 */
export function insertToTarget(meanIn, loIn, hiIn, k) {
  k = k === 3 ? 3 : 2;
  const lo = parseNum(loIn), hi = parseNum(hiIn);
  let mean = parseNum(meanIn);
  if (!isFinite(lo) || !isFinite(hi)) return { ok: false, err: 'Enter the low and high values from the insert.' };
  if (hi <= lo) return { ok: false, err: 'High must be more than low.' };
  const mid = (lo + hi) / 2, notes = [];
  if (!isFinite(mean)) { mean = mid; notes.push('No mean given – we use the midpoint of the range (' + fmtNum(mid, mid) + ').'); }
  if (mean < lo || mean > hi) return { ok: false, err: 'The mean should sit inside the low–high range. Check the insert.' };
  const sd = (hi - lo) / (2 * k);
  if (Math.abs(mean - mid) > 0.02 * (hi - lo)) notes.push('The mean (' + fmtNum(mean, mean) + ') is not midway between low and high (midway = ' + fmtNum(mid, mid) + '). That is normal for some inserts: we use the full range width for the SD and your mean as the centre line.');
  const cv = mean !== 0 ? sd / Math.abs(mean) * 100 : NaN;
  return { ok: true, mean, sd, cv, lo, hi, mid, k, notes };
}

/** Provisional SD from the old lot's CV: SD = CV% × new mean / 100 (Westgard interim limits). */
export function sdFromCv(cvPct, mean) { return (cvPct > 0 && isFinite(mean)) ? Math.abs(mean) * cvPct / 100 : NaN; }

/** The target that applies to a level at a moment ('YYYY-MM-DDTHH:MM' key; '9999' = now/latest). */
export function targetAt(db, testId, lotId, levelId, atKey) {
  const k = atKey || '9999';
  let c = db.targets.filter(t => t.testId === testId && t.lotId === lotId && t.levelId === levelId && !t.removed && (t.validFrom || '0000') <= k);
  if (!c.length) return null;
  // automatic provisional targets only fill a gap: they never win over targets a person set (insert, edit, own targets)
  const set = c.filter(t => !t.provisional);
  if (set.length) c = set;
  c.sort((a, b) => ((a.validFrom || '0000') < (b.validFrom || '0000') ? -1 : (a.validFrom || '0000') > (b.validFrom || '0000') ? 1 : (a.createdAt < b.createdAt ? -1 : 1)));
  return c[c.length - 1];
}
export function targetHistory(db, testId, lotId, levelId) {
  return db.targets.filter(t => t.testId === testId && t.lotId === lotId && t.levelId === levelId).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
}
export const validTarget = t => !!t && isFinite(t.mean) && t.sd > 0;
/** Snapshot of targets stored on every QC check (what the run was judged against). */
export function targetSnapshot(db, testId, lot, atKey) {
  const out = {};
  for (const lv of lot.levels) {
    const t = targetAt(db, testId, lot.id, lv.id, atKey);
    out[lv.id] = validTarget(t) ? { mean: t.mean, sd: t.sd, targetId: t.id, source: t.source, temporary: !!t.temporary } : null;
  }
  return out;
}
export function makeTarget(o) {
  return {
    id: o.id || uid(), testId: o.testId, lotId: o.lotId, levelId: o.levelId, mean: Number(o.mean), sd: Number(o.sd),
    source: o.source || 'manual', temporary: !!o.temporary, insert: o.insert || null, validFrom: o.validFrom || '0000',
    createdAt: o.createdAt || nowStamp(), by: o.by || '', reason: o.reason || '', provisional: !!o.provisional, ref: o.ref != null ? o.ref : null,
    ...(o.n != null ? { n: o.n } : {}), ...(o.days != null ? { days: o.days } : {}), ...(o.excluded ? { excluded: o.excluded } : {}),
  };
}

/* ============================== checks ============================== */
export function checkKey(c) {
  return (c.runDate || '0000-00-00') + 'T' + (c.runTime || '00:00') + '#' + String(c.seq || 0).padStart(3, '0') + '#' + (c.enteredAt || '');
}
export const cmpChecks = (a, b) => { const ka = checkKey(a), kb = checkKey(b); return ka < kb ? -1 : ka > kb ? 1 : 0; };
export const runStamp = c => (c.runDate || '') + 'T' + (c.runTime || '00:00');

export function shiftFor(lab, time) {
  const sh = (lab && lab.shifts && lab.shifts.length) ? lab.shifts : DEFAULT_SHIFTS;
  if (!time) return '';
  const sorted = sh.slice().sort((a, b) => (a.start < b.start ? -1 : 1));
  let cur = sorted[sorted.length - 1];                  // before the first start = last shift (crosses midnight)
  for (const s of sorted) if (s.start <= time) cur = s;
  return cur.name;
}

/** Build a new QC check (not yet saved). values: {levelId: number}. */
export function makeCheck(db, o) {
  const test = byId(db.tests, o.testId);
  const lot = o.lotId ? byId(db.lots, o.lotId) : currentLot(db, o.testId);
  if (!test || !lot) throw new Error('Test or control lot missing');
  const runDate = o.runDate || localDate(), runTime = o.runTime != null ? o.runTime : localTime();
  const values = {};
  for (const lv of lot.levels) { const v = parseNum(o.values ? o.values[lv.id] : NaN); if (isFinite(v)) values[lv.id] = v; }
  const c = {
    id: o.id || uid(), testId: test.id, lotId: lot.id, runDate, runTime, seq: o.seq || 0,
    shift: o.shift != null ? o.shift : shiftFor(db.lab, runTime), operator: o.operator || '', tags: (o.tags || []).slice(),
    values, note: o.note || '', enteredAt: o.enteredAt || nowStamp(), repeatOf: o.repeatOf || null,
    expiredReason: o.expiredReason || '', history: [], deleted: null,
  };
  c.targets = o.targets || targetSnapshot(db, test.id, lot, runStamp(c));
  c.ruleSpec = o.ruleSpec || ruleSpecOf(test, lot.levels.length, RULESPEC_V);   // the rules this run is judged with (Stage A #9)
  if (o.crossover || lot.status === 'crossover') { c.crossover = true; if (o.crossoverOf) c.crossoverOf = o.crossoverOf; }
  return c;
}
export const hasValues = c => Object.keys(c.values || {}).length > 0;
/** Was this run judged against limits? (at least one level with a value has a target) – Stage A #4 */
export const isEvaluated = c => !!c && !c.crossover && Object.keys(c.values || {}).some(k => validTarget(c.targets && c.targets[k]));

/** Edit a saved check: reason required, the old values stay in its history. Returns a new object. */
export function editCheck(check, changes, reason, by, at) {
  if (!String(reason || '').trim()) throw new Error('A reason is required to edit a saved result');
  const c = deepClone(check);
  const before = { values: deepClone(c.values), runDate: c.runDate, runTime: c.runTime, operator: c.operator, tags: c.tags.slice(), note: c.note, shift: c.shift };
  if (changes.values) { const nv = {}; for (const [k, v] of Object.entries(changes.values)) { const n = parseNum(v); if (isFinite(n)) nv[k] = n; } c.values = nv; }
  for (const f of ['runDate', 'runTime', 'operator', 'tags', 'note', 'shift', 'expiredReason']) if (changes[f] !== undefined) c[f] = changes[f];
  c.history = (c.history || []).concat([{ at: at || nowStamp(), by: by || '', reason: String(reason).trim(), before }]);
  c.editedAt = at || nowStamp();
  return c;
}
/** Soft delete: kept on record with the reason (never physically removed). */
export function deleteCheck(check, reason, by, at) {
  if (!String(reason || '').trim()) throw new Error('A reason is required to delete a result');
  const c = deepClone(check);
  c.deleted = { at: at || nowStamp(), by: by || '', reason: String(reason).trim() };
  return c;
}

/** Other checks for the same test on the same day; exact duplicates have identical values too. */
export function duplicateInfo(db, check) {
  const same = liveChecks(db, check.testId).filter(c => c.id !== check.id && c.runDate === check.runDate);
  const eq = same.find(c => c.lotId === check.lotId && Object.keys(check.values).length && Object.keys(check.values).length === Object.keys(c.values).length && Object.entries(check.values).every(([k, v]) => c.values[k] === v));
  return { sameDay: same.length, exact: eq ? eq.id : null };
}

/**
 * "Check value – decimal slip?" (FIX_BATCH #6). Values that are almost certainly typing errors: zero or below, more than
 * 4× the target mean, or less than a quarter of it. Without a target only zero/below is checked.
 * Stage 2 #16: a test set to "Can be zero or negative" (test.allowNonPositive) skips the "zero or below" check; the 4× /
 * ¼ checks still apply to a target above 0 for values above 0 (a slipped decimal point keeps the sign); with a target
 * at or below 0 a ratio means nothing, so they are skipped.
 * Returns [{ levelId, idx, value, why, target }] (empty when every value looks possible).
 */
export const IMPLAUSIBLE_FACTOR = 4;
export function implausibleValues(check, lot, test) {
  const allowNP = !!(test && test.allowNonPositive);
  const out = [];
  if (!check || !lot) return out;
  lot.levels.forEach((lv, i) => {
    const v = check.values ? check.values[lv.id] : undefined;
    if (typeof v !== 'number' || !isFinite(v)) return;
    const t = check.targets ? check.targets[lv.id] : null;
    let why = '';
    if (v <= 0 && !allowNP) why = 'zero or below';
    else if (validTarget(t) && t.mean > 0 && v > IMPLAUSIBLE_FACTOR * t.mean) why = 'more than ' + IMPLAUSIBLE_FACTOR + '× the target ' + fmtNum(t.mean, t.mean);
    else if (validTarget(t) && t.mean > 0 && v < t.mean / IMPLAUSIBLE_FACTOR && !(allowNP && v <= 0)) why = 'less than a quarter of the target ' + fmtNum(t.mean, t.mean);
    if (why) out.push({ levelId: lv.id, idx: i, value: v, why, target: t || null });
  });
  return out;
}
/** Run date before the control lot was started (FIX_BATCH #11): the lot's start day, or '' when fine. */
export function beforeLotStart(lot, runDate) {
  return lot && lot.openedAt && runDate && runDate < String(lot.openedAt).slice(0, 10) ? String(lot.openedAt).slice(0, 10) : '';
}
/** A control lot whose expiry date has passed on `today` ('YYYY-MM-DD'). */
export const lotExpiredOn = (expiry, today) => !!expiry && /^\d{4}-\d{2}-\d{2}$/.test(expiry) && expiry < today;

/* ============================== evaluation ============================== */
const STATUS_MAP = { ok: 'pass', warning: 'warn', reject: 'stop', invalid: 'learning' };

/**
 * Evaluate a test's whole history (plus an optional draft run) with the shared engine.
 * Runs are ordered by run date/time (not entry time), so back-dated entries are checked in the right place.
 * Levels are matched by position across lots (Level 1 of the old lot continues as Level 1 of the new lot).
 * Points without targets are not checked (Learning).
 */
export function evaluateTest(db, testId, opts) {
  opts = opts || {};
  const test = byId(db.tests, testId);
  let checks = db.checks.filter(c => c.testId === testId && !c.deleted);    // crossover results too (separated below)
  if (opts.draft) checks = checks.filter(c => c.id !== opts.draft.id).concat([opts.draft]);
  checks = checks.slice().sort(cmpChecks);
  const points = [];
  let maxLevels = 0;
  const lotCache = {};
  // crossover results (a new lot next to the deciding lot) are recorded without a verdict: the old lot decides (Stage A #2)
  const xs = checks.filter(c => c.crossover);
  checks = checks.filter(c => !c.crossover);
  const cur = currentLot(db, testId);
  for (const c of checks) {
    const lot = lotCache[c.lotId] || (lotCache[c.lotId] = byId(db.lots, c.lotId) || (opts.draftLot && opts.draftLot.id === c.lotId ? opts.draftLot : null));
    if (!lot) continue;
    maxLevels = Math.max(maxLevels, lot.levels.length);
    // each run is judged with the rules stored with it (Stage A #9); older runs with the rules of their time (v1)
    const sp = c.ruleSpec || legacyRuleSpec(test, cur ? cur.levels.length : lot.levels.length);
    lot.levels.forEach((lv, i) => {
      const v = c.values[lv.id];
      if (typeof v !== 'number' || !isFinite(v)) return;
      const t = c.targets ? c.targets[lv.id] : null;
      if (!validTarget(t)) return;
      points.push({ run: checkKey(c), level: 'L' + (i + 1), levelKey: 'L' + i, value: v, mean: t.mean, sd: t.sd, checkId: c.id, levelId: lv.id, idx: i, ruleSet: sp.rules, across: sp.across, pair2: sp.pair2 });
    });
  }
  const nl = cur ? cur.levels.length : (maxLevels || 2);
  const rules = rulesFor(test || {}, nl);
  const stopIds = new Set(db.fixes.filter(f => f.testId === testId && f.stopCheckId).map(f => f.stopCheckId));
  const resetRuns = checks.filter(c => stopIds.has(c.id)).map(checkKey);
  const res = QC.evaluate(points, { rules, resetRuns });
  const byCheck = {};
  for (const c of checks) byCheck[c.id] = { status: hasValues(c) ? 'learning' : 'empty', flags: [], z: {}, rules: [] };
  for (const c of xs) { const z = {}; for (const [k, v] of Object.entries(c.values || {})) { const t = c.targets && c.targets[k]; if (validTarget(t)) z[k] = QC.z(v, t.mean, t.sd); } byCheck[c.id] = { status: 'crossover', flags: [], z, rules: [] }; }
  for (const p of res.points) {
    const b = byCheck[p.checkId];
    b.z[p.levelId] = p.z;
    for (const f of p.flags) {
      if (f.rule === 'no_target') continue;
      let e = b.flags.find(x => x.rule === f.rule);
      if (!e) { e = { rule: f.rule, kind: f.kind, levelIds: [], scopes: [] }; b.flags.push(e); }
      if (!e.levelIds.includes(p.levelId)) e.levelIds.push(p.levelId);
      if (!e.scopes.includes(f.scope)) e.scopes.push(f.scope);
    }
  }
  for (const r of res.runs) {
    const id = (points.find(p => p.run === r.run) || {}).checkId;
    if (id && byCheck[id]) byCheck[id].status = STATUS_MAP[r.status] || 'learning';
  }
  for (const b of Object.values(byCheck)) {
    b.flags.sort((a, b2) => { const ia = REJECT_PRIORITY.indexOf(a.rule), ib = REJECT_PRIORITY.indexOf(b2.rule); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib); });
    b.rules = b.flags.map(f => f.rule);
  }
  return { checks, byCheck, points: res.points, rules, crossover: xs };
}

/** Readable sentence for one rule hit, e.g. "both levels beyond 2 SD on the same side". */
export function describeRule(flag, levelNameOf, nLevelsInRun) {
  const names = flag.levelIds.map(levelNameOf);
  const list = names.length <= 1 ? (names[0] || 'One level') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
  const across = (flag.scopes || []).some(s => /across levels in run|within run/.test(s));
  switch (flag.rule) {
    case '1_3s': return list + ' beyond 3 SD';
    case '1_2s': return list + ' outside 2 SD';
    case '2_2s':
      if (across) return (flag.levelIds.length >= 2 && flag.levelIds.length === nLevelsInRun ? (nLevelsInRun === 2 ? 'both levels' : 'all levels') : list) + ' beyond 2 SD on the same side';
      return list + ' beyond 2 SD on the same side in two runs in a row';
    case 'R_4s': return 'one level above +2 SD and another below −2 SD in the same run';
    case '2of3_2s': return 'two of three results beyond 2 SD on the same side';
    case '4_1s': return 'four results in a row beyond 1 SD on the same side';
    case '3_1s': return 'three results in a row beyond 1 SD on the same side';
    case '10x': return 'ten results in a row on the same side of the target';
    case '9x': return 'nine results in a row on the same side of the target';
    case '6x': return 'six results in a row on the same side of the target';
    default: return ruleLabel(flag.rule);
  }
}
export function errorType(rules) {
  const rej = (rules || []).filter(r => REJECT_PRIORITY.includes(r));
  if (!rej.length) return null;
  return RANDOM_RULES.includes(rej[0]) ? 'random' : 'systematic';
}

/**
 * Wording for a verdict (DESIGN.md 12.1 #10 – no clinical-release wording).
 * Returns { word, say, why, detail, primaryRule }.
 */
export function verdictText(status, ctx) {
  const T = ctx.testName, M = ctx.machineName;
  const flags = ctx.flags || [];
  const lname = ctx.levelNameOf || (x => x);
  const rej = flags.filter(f => f.kind === 'reject');
  if (status === 'stop' && rej.length) {
    const f = rej[0];
    const extra = rej.slice(1).map(x => ruleLabel(x.rule));
    return {
      word: 'Stop', primaryRule: f.rule,
      say: 'QC rejected (' + ruleLabel(f.rule) + ': ' + describeRule(f, lname, ctx.nLevels) + (extra.length ? '; also ' + extra.join(', ') : '') + '). Per your SOP, hold patient results until QC is resolved.',
      why: errorType([f.rule]) === 'random' ? 'Usually a one-off error such as a bubble, a bad vial or pipetting.' : 'Usually a drift or shift, such as calibration, a reagent lot or a control that is going off.',
      headline: T + ' on ' + M,
    };
  }
  if (status === 'warn') {
    const f = flags.find(x => x.rule === '1_2s');
    return { word: 'Warning', primaryRule: '1_2s', say: 'Outside 2 SD (1-2s). No rejection rule broken – QC accepted; watch the next run.', why: f ? describeRule(f, lname) + '.' : '', headline: T + ' on ' + M };
  }
  if (status === 'pass') return { word: 'Pass', say: 'QC accepted for ' + T + ' (' + M + '). Continue per your lab\'s SOP.', why: '', headline: T };
  if (status === 'learning') return { word: 'Not evaluated', say: 'Recorded – not evaluated. ' + T + ' has no QC limits for this lot, so this run cannot be accepted. Use your SOP\'s interim limits (bottle insert, or the old lot) before reporting patients.', why: ctx.learning ? 'Runs on this lot: ' + ctx.learning.n + '. Add the bottle insert range to start checking now.' : '', headline: T };
  if (status === 'crossover') return { word: 'Recorded', say: 'Crossover result recorded for the new lot – not judged. The current lot\'s result decides.', why: '', headline: T };
  return { word: '', say: '', why: '' };
}

/** One-line live preview above Save ("Preview: Stop – both levels beyond 2 SD on the same side (2-2s)"). */
export function previewText(status, flags, levelNameOf, nLevels, learning) {
  if (status === 'stop') { const f = flags.filter(x => x.kind === 'reject')[0]; return 'Stop – ' + describeRule(f, levelNameOf, nLevels) + ' (' + ruleLabel(f.rule) + ')'; }
  if (status === 'warn') { const f = flags.find(x => x.rule === '1_2s'); return 'Warning – ' + describeRule(f, levelNameOf, nLevels) + ' (1-2s); no rejection rule broken'; }
  if (status === 'pass') return 'Pass – no rule broken';
  if (status === 'learning') return 'Not evaluated – no QC limits for this lot, this run cannot be accepted' + (learning ? ' (' + learning.n + ' runs on this lot)' : '');
  if (status === 'crossover') return 'Crossover – recorded for the new lot, not judged';
  return '';
}

/** Levels that have a value but no target in a check (recorded, not checked). */
export function uncheckedLevels(check, lot) {
  return lot.levels.map((lv, i) => ({ lv, i })).filter(({ lv }) => typeof check.values[lv.id] === 'number' && !validTarget(check.targets && check.targets[lv.id])).map(({ lv, i }) => levelLabel(lv, i));
}

/** Zone of one value: within 2 SD / 2–3 SD / beyond 3 SD (never "OK"). */
export function zoneOf(z) {
  if (!isFinite(z)) return { k: 'zn', text: 'not checked' };
  const a = Math.abs(z);
  if (a > 3) return { k: 'z2', text: 'beyond 3 SD' };
  if (a > 2) return { k: 'z1', text: '2–3 SD' };
  return { k: 'z0', text: 'within 2 SD' };
}

/* ============================== learning + own targets ============================== */
/** How many runs on how many different days own targets need (lab setting, Stage A #6). */
export function ownTargetNeed(db) {
  const o = (db && db.lab && db.lab.ownTargets) || {};
  const runs = Math.round(Number(o.runs)), days = Math.round(Number(o.days));
  return { runs: runs >= 10 && runs <= 100 ? runs : LEARN_RUNS, days: days >= 1 && days <= 100 ? days : LEARN_DAYS };
}
const distinctDays = checks => new Set(checks.map(c => c.runDate)).size;
/**
 * Learning state of a test on its current lot.
 * - 'learning': no target for any level → results recorded but NOT evaluated.
 * - 'temporary': targets from the insert / old lot CV / crossover / provisional; counts accepted runs toward own targets.
 * - 'own': own targets locked in.
 * Own targets need N runs (default 20) on at least M different days (default 10) – Stage A #6.
 */
export function learningInfo(db, testId, ev) {
  const lot = currentLot(db, testId);
  const need = ownTargetNeed(db);
  if (!lot) return { state: 'nolot', n: 0, need: need.runs, days: 0, needDays: need.days };
  const tg = lot.levels.map(l => targetAt(db, testId, lot.id, l.id, '9999'));
  const onLot = lotChecks(db, testId, lot.id).filter(hasValues);
  if (tg.every(t => !validTarget(t))) { const d = distinctDays(onLot); return { state: 'learning', n: onLot.length, need: need.runs, days: d, needDays: need.days, ready: onLot.length >= need.runs && d >= need.days, lot }; }
  ev = ev || evaluateTest(db, testId);
  const accepted = onLot.filter(c => { const b = ev.byCheck[c.id]; return b && b.status !== 'stop'; });
  const d = distinctDays(accepted);
  const partial = tg.some(t => !validTarget(t));
  if (!partial && tg.every(t => !t.temporary)) return { state: 'own', n: accepted.length, need: need.runs, days: d, needDays: need.days, lot };
  return { state: 'temporary', n: accepted.length, need: need.runs, days: d, needDays: need.days, ready: accepted.length >= need.runs && d >= need.days, partial, lot };
}

/**
 * Proposed own targets from accepted runs on the current lot (rejected runs left out; crossover runs on this lot count).
 * Each level lists the values beyond ±3 SD of the proposed mean (outliers): the person locking in decides keep or leave
 * out, with a reason (Stage A #6). exclude: check ids to leave out.
 */
export function proposeOwnTargets(db, testId, ev, exclude) {
  const lot = currentLot(db, testId);
  if (!lot) return null;
  ev = ev || evaluateTest(db, testId);
  const need = ownTargetNeed(db);
  const ex = new Set(exclude || []);
  const onLot = lotChecks(db, testId, lot.id).filter(c => (ev.byCheck[c.id] || {}).status !== 'stop');
  const out = {};
  for (const lv of lot.levels) {
    const withV = onLot.filter(c => typeof c.values[lv.id] === 'number' && isFinite(c.values[lv.id]));
    const all = QC.stats(withV.map(c => c.values[lv.id]));
    const outliers = all.sd > 0 ? withV.filter(c => Math.abs(c.values[lv.id] - all.mean) > 3 * all.sd).map(c => ({ checkId: c.id, value: c.values[lv.id], runDate: c.runDate, runTime: c.runTime || '', z: (c.values[lv.id] - all.mean) / all.sd })) : [];
    const kept = withV.filter(c => !ex.has(c.id));
    const st = QC.stats(kept.map(c => c.values[lv.id]));
    const days = distinctDays(kept);
    out[lv.id] = { n: st.n, days, mean: st.mean, sd: st.sd, cv: st.cv, outliers, excluded: withV.length - kept.length, ready: st.n >= need.runs && days >= need.days && st.sd > 0, fewDays: days < LEARN_DAYS_GOOD };
  }
  return { lot, levels: out, need };
}

/** Proposed targets for a lot in crossover, from its crossover runs (mean, SD, CV next to the old lot's CV). */
export function crossoverProposal(db, testId, xlot) {
  const old = currentLot(db, testId);
  const xs = crossoverChecks(db, testId, xlot.id).filter(hasValues);
  const out = {};
  xlot.levels.forEach((lv, i) => {
    const vals = xs.map(c => c.values[lv.id]).filter(v => typeof v === 'number' && isFinite(v));
    const st = QC.stats(vals);
    const olv = old && old.levels[i];
    const ot = olv ? targetAt(db, testId, old.id, olv.id, '9999') : null;
    const cur = targetAt(db, testId, xlot.id, lv.id, '9999');
    out[lv.id] = { n: st.n, mean: st.mean, sd: st.sd, cv: st.cv, oldCv: validTarget(ot) ? ot.sd / Math.abs(ot.mean) * 100 : NaN, current: validTarget(cur) ? cur : null };
  });
  return { lot: xlot, old, runs: xs.length, days: distinctDays(xs), levels: out };
}
export const CROSSOVER_MIN_RUNS = 10;

/** Provisional target from the old lot's CV once 10 runs are in (no target yet for that level). */
export function provisionalTargets(db, testId) {
  const lot = currentLot(db, testId);
  const cvMap = lot && lot.learnCv ? lot.learnCv[testId] : null;      // { levelId: CV% } from the previous lot, per test
  if (!cvMap) return [];
  const out = [];
  const onLot = liveChecks(db, testId).filter(c => c.lotId === lot.id).sort(cmpChecks);
  lot.levels.forEach((lv, i) => {
    const cv = cvMap[lv.id] != null ? cvMap[lv.id] : cvMap[i];
    if (!(cv > 0)) return;
    if (validTarget(targetAt(db, testId, lot.id, lv.id, '9999'))) return;
    const withV = onLot.filter(c => typeof c.values[lv.id] === 'number');
    if (withV.length < PROVISIONAL_RUNS) return;
    const first = withV.slice(0, PROVISIONAL_RUNS);
    const mean = QC.stats(first.map(c => c.values[lv.id])).mean;
    out.push({ levelId: lv.id, mean, sd: sdFromCv(cv, mean), cv, after: runStamp(first[first.length - 1]) + ':59' });
  });
  return out;
}

/* ============================== schedules, closed days, Today ============================== */
export function isLabClosed(db, date) {
  const lab = db.lab || {};
  if ((lab.closedWeekdays || []).includes(weekday(date))) return { reason: 'Lab closed (weekly day off)' };
  const d = db.closedDays.find(x => x.date === date);
  return d ? { reason: d.reason || 'Lab closed' } : null;
}
export const scheduleOf = t => t.schedule || { type: 'daily' };
export function slotsFor(db, test) { return scheduleOf(test).type === 'shift' ? Math.max(1, ((db.lab && db.lab.shifts) || DEFAULT_SHIFTS).length) : 1; }
/** Is QC expected for this test on this date? (weekly: any day of the week counts) */
export function isScheduled(db, test, date) {
  if (isLabClosed(db, date)) return false;
  if (test.createdDate && date < test.createdDate) return false;
  const s = scheduleOf(test);
  if (s.type === 'custom') return (s.days || []).includes(weekday(date));
  return true;
}
export function scheduleText(test, lab) {
  const s = scheduleOf(test);
  if (s.type === 'shift') return 'Every shift (' + ((lab && lab.shifts) || DEFAULT_SHIFTS).length + ' a day)';
  if (s.type === 'weekly') return 'Weekly';
  if (s.type === 'custom') return 'On ' + (s.days || []).slice().sort().map(d => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]).join(', ');
  return 'Daily';
}
/** What is expected and what is done for one test on one date. */
export function dayState(db, test, date) {
  const closed = isLabClosed(db, date);
  const s = scheduleOf(test);
  const checks = liveChecks(db, test.id).filter(c => c.runDate === date && hasValues(c));
  // runs without QC limits are recorded but NOT evaluated: they never count as "QC done" (Stage A #4)
  const judged = checks.filter(isEvaluated), unevaluated = checks.length - judged.length;
  const notRun = db.notRun.find(n => n.testId === test.id && n.date === date) || null;
  if (s.type === 'weekly') {
    const ws = weekStart(date), we = addDays(ws, 6);
    const wk = liveChecks(db, test.id).filter(c => c.runDate >= ws && c.runDate <= we && hasValues(c));
    const wkJ = wk.filter(isEvaluated);
    const wkNr = db.notRun.find(n => n.testId === test.id && n.date >= ws && n.date <= we);
    return { weekly: true, closed, scheduled: !closed && !(test.createdDate && date < test.createdDate), checks, notRun: notRun || null, slots: 1, done: wkJ.length > 0 || !!wkNr, doneCount: Math.min(1, wkJ.length + (wkNr ? 1 : 0)), weekChecks: wk, unevaluated: wk.length - wkJ.length };
  }
  const scheduled = isScheduled(db, test, date);
  const slots = slotsFor(db, test);
  const nChecks = slots > 1 ? new Set(judged.map((c, i) => c.shift || ('#' + i))).size : judged.length;
  const doneCount = Math.min(slots, nChecks + (notRun ? slots : 0));
  return { closed, scheduled, checks, notRun, slots, done: !scheduled || doneCount >= slots, doneCount, unevaluated };
}

/** "QC done on N of M lab days" this month (no streaks). Today counts only once it is done. */
export function monthDaysStats(db, month, today) {
  const tests = activeTests(db).filter(t => currentLot(db, t.id));
  const daily = tests.filter(t => scheduleOf(t).type !== 'weekly');
  const weekly = tests.filter(t => scheduleOf(t).type === 'weekly');
  let labDays = 0, doneDays = 0, unevalDays = 0;
  for (const d of monthDates(month)) {
    if (d > today) break;
    const sched = daily.filter(t => isScheduled(db, t, d));
    if (!sched.length) continue;
    const sts = sched.map(t => dayState(db, t, d));
    const allDone = sts.every(x => x.done);
    if (sts.some(x => x.unevaluated)) unevalDays++;
    if (d === today && !allDone) continue;
    labDays++; if (allDone) doneDays++;
  }
  let weeks = 0, doneWeeks = 0;
  if (weekly.length) {
    const seen = new Set();
    for (const d of monthDates(month)) {
      if (d > today) break;
      const ws = weekStart(d); if (seen.has(ws)) continue; seen.add(ws);
      const sched = weekly.filter(t => !t.createdDate || t.createdDate <= addDays(ws, 6));
      if (!sched.length) continue;
      const allDone = sched.every(t => dayState(db, t, d).done);
      if (ws === weekStart(today) && !allDone) continue;
      weeks++; if (allDone) doneWeeks++;
    }
  }
  return { labDays, doneDays, weeks, doneWeeks, hasDaily: daily.length > 0, hasWeekly: weekly.length > 0, unevalDays };
}

export function lotExpiry(lot, date) {
  if (!lot || !lot.expiry) return { known: false, expired: false, daysLeft: Infinity };
  const [y, m, d] = lot.expiry.split('-').map(Number), [y2, m2, d2] = date.split('-').map(Number);
  const days = Math.round((new Date(y, m - 1, d) - new Date(y2, m2 - 1, d2)) / 86400000);
  return { known: true, expired: days < 0, daysLeft: days, soon: days >= 0 && days <= EXPIRY_WARN_DAYS };
}

/** The fix record that covers a Stop: its own, or the fix of the episode it belongs to (Stage A #8). */
export function fixCovering(db, checkId) {
  return db.fixes.find(f => f.stopCheckId === checkId) || db.fixes.find(f => (f.episodeCheckIds || []).includes(checkId)) || null;
}
/**
 * Open Stops: rejected checks (as evaluated now) without a resolved fix.
 * One ongoing problem = one Stop (Stage A #8): a Stop that follows another open Stop of the same test, with no accepted
 * run in between and no fix of its own, joins that Stop's episode (item.also) instead of opening a new Stop. When the
 * fix is closed, the episode's Stops are stored on it (fix.episodeCheckIds) and count as resolved with it.
 */
export function openStops(db, evs) {
  const out = [];
  for (const t of db.tests) {
    const ev = (evs && evs[t.id]) || evaluateTest(db, t.id);
    let episode = null;
    for (const c of ev.checks) {
      const st = ev.byCheck[c.id].status;
      if (st === 'pass' || st === 'warn') { if (!(c.repeatOf && episode && episode.check.id === c.repeatOf)) episode = null; continue; }
      if (st !== 'stop') continue;
      // a rejected repeat belongs to the original Stop's fix record (shown there, not as a new Stop)
      if (c.repeatOf && db.fixes.some(f => f.stopCheckId === c.repeatOf)) continue;
      if (db.fixes.some(f => (f.episodeCheckIds || []).includes(c.id))) continue;
      const fix = db.fixes.find(f => f.stopCheckId === c.id) || null;
      if (fix && fix.status === 'resolved') { episode = null; continue; }
      if (episode && !fix) { episode.also.push(c); continue; }
      const item = { check: c, test: t, fix, ev: ev.byCheck[c.id], also: [] };
      out.push(item); episode = item;
    }
  }
  return out.sort((a, b) => cmpChecks(b.check, a.check));
}
/** The first Stop of the open episode a Stop belongs to (or the Stop itself). */
export function episodeHead(db, checkId, evs) {
  const c = byId(db.checks, checkId); if (!c) return checkId;
  const it = openStops(db, evs).find(s => s.test.id === c.testId && (s.check.id === checkId || s.also.some(x => x.id === checkId)));
  return it ? it.check.id : checkId;
}

const ORDER = { stop: 0, due: 1, warn: 2, res: 3, learning: 4, pass: 5, notrun: 6, notdue: 7 };
/** Everything the Today screen shows, computed from the data (pure). */
export function todayModel(db, today, evs) {
  evs = evs || {};
  const ev = id => evs[id] || (evs[id] = evaluateTest(db, id));
  const stops = openStops(db, Object.fromEntries(db.tests.map(t => [t.id, ev(t.id)])));
  const closed = isLabClosed(db, today);
  const groups = [];
  let total = 0, done = 0, unevaluated = 0;
  const machines = db.machines.slice().sort((a, b) => (a.order || 0) - (b.order || 0));
  for (const m of machines) {
    const tests = testsOfMachine(db, m.id);
    if (!tests.length) continue;
    const cards = tests.map(t => testCard(db, t, today, ev(t.id), stops));
    for (const c of cards) { if (c.counts) { total += c.slots; done += c.doneCount; } if (c.status === 'learning' && c.lastToday) unevaluated++; }
    cards.sort((a, b) => ORDER[a.status] - ORDER[b.status] || (a.test.order || 0) - (b.test.order || 0));
    groups.push({ machine: m, cards, panel: tests.length > 6 });
  }
  const lots = [];
  for (const l of db.lots.filter(x => x.status !== 'retired')) {
    const e = lotExpiry(l, today);
    if (e.known && (e.expired || e.soon) && (l.testIds || []).some(id => { const t = byId(db.tests, id); return t && !t.archived && currentLot(db, id) === l; })) lots.push({ lot: l, ...e });
  }
  const ready = activeTests(db).filter(t => { const li = learningInfo(db, t.id, ev(t.id)); return (li.state === 'temporary' && li.ready && !li.partial) || (li.state === 'learning' && li.ready); });
  return { groups, progress: { done, total, unevaluated }, stops, closed, month: monthDaysStats(db, monthOf(today), today), lotAlerts: lots.sort((a, b) => a.daysLeft - b.daysLeft), ready };
}

function lastZ(ev, c, lot) {
  const lv = lot && lot.levels[0];
  const z = lv ? ev.byCheck[c.id].z[lv.id] : undefined;
  if (isFinite(z)) return z;
  const zs = Object.values(ev.byCheck[c.id].z).filter(isFinite);
  return zs.length ? zs[0] : null;
}

export function testCard(db, t, today, ev, stops) {
  const lot = currentLot(db, t.id);
  const ds = dayState(db, t, today);
  const li = learningInfo(db, t.id, ev);
  const stop = stops.find(s => s.test.id === t.id) || null;
  const todays = ds.checks.slice().sort(cmpChecks);
  const lastToday = todays[todays.length - 1] || null;
  const all = ev.checks.filter(c => hasValues(c));
  const spark = all.slice(-10).map(c => ({ z: lastZ(ev, c, byId(db.lots, c.lotId)), s: ev.byCheck[c.id].status }));
  const lastAny = all[all.length - 1] || null;
  const exp = lotExpiry(lot, today);
  let status;
  const resolvedToday = todays.some(c => ev.byCheck[c.id].status === 'stop' && (fixCovering(db, c.id) || {}).status === 'resolved');
  const xlot = crossoverLot(db, t.id);
  if (stop) status = 'stop';
  else if (ds.notRun && !todays.length) status = 'notrun';
  else if (todays.length && !todays.some(isEvaluated)) status = 'learning';       // recorded today, not evaluated (Stage A #4)
  else if (ds.scheduled && !ds.done && !ds.closed) status = 'due';
  else if (lastToday || (ds.weekly && ds.weekChecks && ds.weekChecks.length)) {
    const ref = lastToday || ds.weekChecks.slice().sort(cmpChecks).slice(-1)[0];
    const st = ev.byCheck[ref.id].status;
    status = resolvedToday ? 'res' : st === 'stop' ? 'res' : st;
  } else status = 'notdue';
  if (status === 'notdue' && ds.weekly && ds.done) status = 'notrun';
  return {
    test: t, lot, status, learning: li, dayState: ds, stopCheck: stop ? stop.check : null, stopFix: stop ? stop.fix : null,
    lastToday, lastAny, lastStatus: lastAny ? ev.byCheck[lastAny.id].status : null, spark, expiry: exp,
    slots: ds.slots, doneCount: Math.min(ds.doneCount, ds.slots), counts: ds.scheduled && !ds.closed,
    crossover: xlot ? { lot: xlot, n: crossoverChecks(db, t.id, xlot.id).filter(hasValues).length, today: crossoverChecks(db, t.id, xlot.id).some(c => c.runDate === today) } : null,
  };
}

/** The next test still due today (for "Next: Urea ▸"). */
export function nextDue(db, today, afterTestId, evs) {
  const m = todayModel(db, today, evs);
  for (const g of m.groups) for (const c of g.cards) if (c.status === 'due' && c.test.id !== afterTestId) return c.test;
  return null;
}

/* ============================== fixes ============================== */
export const FIX_ITEMS = {
  cup: 'Right control and level in the right cup',
  vial: 'Fresh vial / reconstituted again',
  sample: 'No bubbles, clots or short sample',
  reagent: 'Reagent lot, expiry and on-board stability',
  calib: 'Recalibrated',
  maint: 'Maintenance (probe, lamp, temperature)',
  supervisor: 'Informed supervisor',
  service: 'Service call',
  other: 'Other',
};
export function checklistOrder(type) {
  return type === 'systematic' ? ['calib', 'reagent', 'vial', 'maint', 'cup', 'supervisor', 'service', 'other'] : ['cup', 'vial', 'sample', 'reagent', 'calib', 'maint', 'supervisor', 'service', 'other'];
}
export function makeFix(o) {
  return {
    id: o.id || uid(), testId: o.testId, stopCheckId: o.stopCheckId, openedAt: o.openedAt || nowStamp(), status: 'open',
    checklist: {}, other: '', repeatCheckIds: [], patients: blankPatients(),
    closedAt: null, closedBy: '', reviewedBy: '', note: '', closedWithoutRepeat: '',
    cause: '', causeNotFound: false, ruledOut: '', action: '', preventive: '', followUp: false, resume: null, episodeCheckIds: [],
  };
}
/** Patient-impact record of a fix (Stage A #5): yes/no, look-back window, re-tests, changed results, corrected reports, who was told. */
export function blankPatients() { return { answer: '', retested: false, corrected: false, count: '', from: '', to: '', changed: '', reportRef: '', notifiedWho: '', notifiedAt: '' }; }
/** Fill fields missing on fix records made before Stage A (lazy migration; resolved records are never changed). */
export function normFix(f) {
  if (!f) return f;
  const n = Object.assign({ cause: '', causeNotFound: false, ruledOut: '', action: '', preventive: '', followUp: false, resume: null, episodeCheckIds: [] }, f);
  n.patients = Object.assign(blankPatients(), f.patients || {});
  return n;
}
export const tickedCount = fix => Object.values(fix.checklist || {}).filter(Boolean).length;
/** Should we warn "Repeating again without fixing anything rarely helps"? */
export function blindRepeatWarning(fix) { return tickedCount(fix) === 0 && !String(fix.action || '').trim(); }
export function fixRepeatState(db, fix, ev) {
  ev = ev || evaluateTest(db, fix.testId);
  const reps = fix.repeatCheckIds.map(id => byId(db.checks, id)).filter(c => c && !c.deleted);
  const sts = reps.map(c => (ev.byCheck[c.id] || {}).status);
  const accepted = reps.find((c, i) => sts[i] === 'pass' || sts[i] === 'warn') || null;
  return { repeats: reps, statuses: sts, accepted, lastStatus: sts[sts.length - 1] || null };
}
/**
 * Look-back window for the patient-impact question: from the last accepted QC run before the Stop to the Stop itself
 * ('YYYY-MM-DDTHH:MM'). ISO 15189 7.3.7.2 g) / CLIA 493.1282(b)(2): patient results since the last acceptable run.
 */
export function lookBackWindow(db, fix, ev) {
  ev = ev || evaluateTest(db, fix.testId);
  const stop = byId(db.checks, fix.stopCheckId);
  if (!stop) return { from: '', to: '' };
  const lastOk = ev.checks.filter(c => cmpChecks(c, stop) < 0 && ['pass', 'warn'].includes((ev.byCheck[c.id] || {}).status)).slice(-1)[0];
  return { from: lastOk ? runStamp(lastOk) : '', to: runStamp(stop), lastOk: lastOk || null };
}
/**
 * What is still missing before a fix can be closed (Stage A #5) – [] when it can be closed:
 * an accepted repeat (or a reason to close without one), the cause (or "not found" + what was ruled out), the action
 * taken, the patient-impact answer with its look-back window (and, if patients were affected, how many were re-tested
 * and who was told), and the person who authorised testing to resume.
 */
export function fixCloseProblems(db, fix, ev) {
  const f = normFix(fix), p = f.patients, out = [];
  if (!fixRepeatState(db, f, ev).accepted && !String(f.closedWithoutRepeat || '').trim()) out.push('an accepted repeat (or the reason to close without one)');
  if (!(String(f.cause).trim() || (f.causeNotFound && String(f.ruledOut).trim()))) out.push('the cause found (or "cause not found" and what was ruled out)');
  if (!String(f.action).trim()) out.push('the action taken');
  if (!p.answer) out.push('the patient-impact answer');
  else {
    if (!p.to) out.push('the look-back window');
    if (p.answer === 'yes' && !String(p.count).trim()) out.push('how many patient results were re-tested');
    if (p.answer === 'yes' && !String(p.notifiedWho).trim()) out.push('who was told (doctor or ward)');
  }
  if (!(f.resume && String(f.resume.by || '').trim())) out.push('who authorised testing to resume');
  return out;
}
export function canCloseFix(db, fix, ev) { return fixCloseProblems(db, fix, ev).length === 0; }
/** "Old record" may only close an imported / migrated Stop without a repeat (Stage A #5, M3). */
export function closeWithoutRepeatReasons(stopCheck) {
  const base = ['Test not run again today', 'Machine under service', 'Test stopped – patients sent to another lab'];
  return stopCheck && (stopCheck.migrated || stopCheck.importId || (stopCheck.tags || []).includes('Imported')) ? base.concat(['Old record']) : base;
}

/* ============================== audit ============================== */
export function auditEntry(action, entity, entityId, before, after, by, summary) {
  return { id: uid(), at: nowStamp(), by: by || '', action, entity, entityId, summary: summary || '', before: before == null ? null : deepClone(before), after: after == null ? null : deepClone(after) };
}

/* ============================== migration v1 -> v2 ============================== */
const normRunV1 = s => { const m = String(s || '').trim().match(/^(\d{4}-\d{2}-\d{2})(?:\s*#\s*(\d+))?$/); return m ? m[1] + '#' + String(parseInt(m[2] || '1', 10)).padStart(2, '0') : String(s || '').trim(); };

/**
 * Map beta data (localStorage 'labqc_v1') into the v2 model. Nothing is lost:
 * results → QC checks grouped by test + date + run (missing time/shift/operator shown as '–'),
 * each result's target snapshot is kept, corrective actions → resolved fix records.
 */
export function migrateV1(v1, labInfo) {
  if (!v1 || !Array.isArray(v1.tests)) throw new Error('Not a Lab QC beta data set');
  const db = blankDb();
  const now = nowStamp();
  db.lab = makeLab(Object.assign({ name: (v1.settings && v1.settings.lab) || 'My lab', country: 'IN' }, labInfo || {}));
  if (!(labInfo && labInfo.name) && v1.settings && v1.settings.lab) db.lab.name = v1.settings.lab;
  const num = v => parseNum(v);
  const labRules = (v1.settings && Array.isArray(v1.settings.rules)) ? v1.settings.rules : QC.DEFAULT_RULES;
  const machineByName = {};
  const results = (v1.results || []).filter(r => r && r.testId && r.levelId && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && isFinite(parseNum(r.value)));
  v1.tests.forEach((t, ti) => {
    const mname = String(t.instrument || '').trim() || 'Analyser 1';
    if (!machineByName[mname.toLowerCase()]) { const m = { id: uid(), name: mname, model: '', maker: '', nickname: '', order: Object.keys(machineByName).length, createdAt: now }; machineByName[mname.toLowerCase()] = m; db.machines.push(m); }
    const machine = machineByName[mname.toLowerCase()];
    const rs = results.filter(r => r.testId === t.id);
    const firstDate = rs.map(r => r.date).sort()[0] || localDate();
    let ruleset = t.ruleset === 'two' || t.ruleset === 'three' || t.ruleset === 'custom' ? t.ruleset : 'auto';
    let rules;
    if (ruleset === 'custom') rules = (t.rules || []).slice();
    else if (ruleset === 'auto' && (t.levels || []).length < 3 && labRules.slice().sort().join() !== QC.DEFAULT_RULES.slice().sort().join()) { ruleset = 'custom'; rules = labRules.slice(); }
    const test = { id: t.id, machineId: machine.id, name: t.name || 'Test', unit: t.unit || '', tea: t.tea || '', ruleset, rules, schedule: { type: 'daily' }, createdDate: firstDate, order: ti, createdAt: now, migrated: true };
    db.tests.push(test);
    const levels = (t.levels || []).map(l => ({ id: l.id, name: l.name || 'Level' }));
    const lotNos = [...new Set((t.levels || []).map(l => String(l.lot || '').trim()).filter(Boolean))];
    const lot = { id: uid(), machineId: machine.id, brand: '', product: '', lotNo: lotNos[0] || '', expiry: '', levels, testIds: [t.id], status: 'active', openedAt: firstDate, createdAt: now, migrated: true, note: lotNos.length > 1 ? 'Beta data had different lots per level: ' + (t.levels || []).map(l => (l.name || '') + ' ' + (l.lot || '–')).join(', ') : '' };
    db.lots.push(lot);
    for (const l of (t.levels || [])) {
      const m = num(l.mean), s = num(l.sd);
      if (isFinite(m) && s > 0) db.targets.push(makeTarget({ testId: t.id, lotId: lot.id, levelId: l.id, mean: m, sd: s, source: 'migrated', temporary: false, validFrom: '0000', createdAt: now, ref: isFinite(num(l.ref)) ? num(l.ref) : null }));
    }
    const groups = {};
    for (const r of rs) { const run = Math.max(1, parseInt(r.run, 10) || 1); const k = r.date + '#' + run; (groups[k] = groups[k] || []).push(Object.assign({}, r, { run })); }
    for (const k of Object.keys(groups).sort()) {
      const g = groups[k];
      const values = {}, targets = {};
      for (const l of levels) targets[l.id] = null;
      for (const r of g) {
        values[r.levelId] = parseNum(r.value);
        const lv = (t.levels || []).find(x => x.id === r.levelId) || {};
        const m = r.tMean != null && r.tMean !== '' ? num(r.tMean) : num(lv.mean), s = r.tSd != null && r.tSd !== '' ? num(r.tSd) : num(lv.sd);
        targets[r.levelId] = (isFinite(m) && s > 0) ? { mean: m, sd: s, source: 'migrated', temporary: false } : null;
      }
      const notes = [...new Set(g.map(r => String(r.comment || '').trim()).filter(Boolean))];
      db.checks.push({ id: uid(), testId: t.id, lotId: lot.id, runDate: g[0].date, runTime: '', seq: g[0].run, shift: '', operator: '', tags: [], values, targets, note: notes.join('; '), enteredAt: g[0].date + 'T00:00:00.000Z', repeatOf: null, expiredReason: '', history: [], deleted: null, migrated: true, v1Run: g[0].run });
    }
  });
  const staff = new Set();
  for (const a of (v1.actions || [])) {
    const by = String(a.by || '').trim();
    if (/^Result removed/i.test(a.problem || '')) { db.auditLog.push(Object.assign(auditEntry('beta-note', 'check', null, null, null, by, (a.problem || '') + ': ' + (a.action || '')), { at: (a.date || '') + 'T00:00:00.000Z' })); continue; }
    const [d, r] = normRunV1(a.run).split('#');
    const chk = db.checks.find(c => c.testId === a.testId && c.runDate === d && c.seq === parseInt(r || '1', 10));
    if (by) staff.add(by.toUpperCase());
    const f = makeFix({ testId: a.testId, stopCheckId: chk ? chk.id : null, openedAt: (a.date || d) + 'T00:00:00.000Z' });
    Object.assign(f, { status: 'resolved', closedAt: (a.date || d) + 'T00:00:00.000Z', closedBy: by, note: [a.problem, a.action].filter(Boolean).join(' — '), migrated: true, closedWithoutRepeat: 'Recorded in the beta app' });
    db.fixes.push(f);
  }
  db.staff = [...staff].map(i => ({ id: uid(), initials: i.slice(0, 4), name: '', active: true }));
  for (const t of db.tests) {
    const ev = evaluateTest(db, t.id);
    for (const c of db.checks.filter(x => x.testId === t.id)) c.verdictAtSave = (ev.byCheck[c.id] || {}).status || 'learning';
  }
  db.auditLog.push(auditEntry('migrate', 'lab', db.lab.id, null, null, '', 'Beta data brought in: ' + db.tests.length + ' tests, ' + db.checks.length + ' QC checks, ' + db.fixes.length + ' corrective actions'));
  db.meta.flags = { migratedFromV1: now };
  return db;
}

/* ============================== CSV import / export ============================== */
/**
 * Turn CSV rows (from QC.parseCSV) into new checks. Columns: date, test, level, value, and optional
 * time, run, operator, comment, machine, lot. Rows of the same test + date + time + run form one QC check.
 */
export function importRows(db, rows, fmt) {
  const errors = [], groups = {};
  const today = localDate();
  rows.forEach((r, i) => {
    const line = i + 2;
    const tname = (r.test || r.analyte || r.parameter || '').trim().toLowerCase();
    const mname = (r.machine || r.instrument || r.analyser || r.analyzer || '').trim().toLowerCase();
    let cands = db.tests.filter(t => !t.archived && t.name.toLowerCase() === tname);
    if (mname && cands.length > 1) cands = cands.filter(t => (byId(db.machines, t.machineId) || {}).name.toLowerCase() === mname);
    const test = cands[0];
    if (!test) { errors.push('Row ' + line + ': unknown test "' + (r.test || r.analyte || '') + '"'); return; }
    let lot = currentLot(db, test.id);
    if (r.lot) { const l2 = lotsForTest(db, test.id).find(l => l.lotNo === String(r.lot).trim()); if (l2) lot = l2; }
    if (!lot) { errors.push('Row ' + line + ': ' + test.name + ' has no control lot'); return; }
    const lvTxt = String(r.level || '').trim().toLowerCase();
    let li = lot.levels.findIndex(l => l.name.toLowerCase() === lvTxt);
    if (li < 0) { const m = lvTxt.match(/^(?:level|lvl|l)?\s*(\d)$/); if (m) li = parseInt(m[1], 10) - 1; }
    const lv = lot.levels[li];
    if (!lv) { errors.push('Row ' + line + ': unknown level "' + (r.level || '') + '" for ' + test.name); return; }
    const d = parseDate(r.date, fmt);
    if (!d) { errors.push('Row ' + line + ': date not recognised (use DD-MM-YYYY, DD/MM/YYYY or YYYY-MM-DD)'); return; }
    if (d > today) { errors.push('Row ' + line + ': date is in the future'); return; }
    const v = parseNum(r.value);
    if (!isFinite(v)) { errors.push('Row ' + line + ': value is not a number'); return; }
    const time = /^\d{1,2}:\d{2}$/.test(String(r.time || '').trim()) ? String(r.time).trim().padStart(5, '0') : '';
    const run = Math.max(1, parseInt(r.run || '1', 10) || 1);
    const dupe = liveChecks(db, test.id).some(c => c.runDate === d && (c.runTime || '') === time && (c.seq || 1) === run && c.values[lv.id] === v);
    if (dupe) { errors.push('Row ' + line + ': already in Lab QC (skipped)'); return; }
    const k = test.id + '|' + lot.id + '|' + d + '|' + time + '|' + run;
    const g = groups[k] || (groups[k] = { test, lot, d, time, run, values: {}, notes: [], operator: '', lines: {} });
    if (g.values[lv.id] != null) { errors.push('Row ' + line + ': second value for the same level and run (skipped)'); return; }
    g.values[lv.id] = v; g.lines[lv.id] = line;
    if (r.comment) g.notes.push(String(r.comment).trim());
    if (r.operator || r.by) g.operator = String(r.operator || r.by).trim().toUpperCase().slice(0, 4);
  });
  const checks = [], rows2 = [];
  for (const g of Object.values(groups)) {
    const c = makeCheck(db, { testId: g.test.id, lotId: g.lot.id, runDate: g.d, runTime: g.time, seq: g.run, values: g.values, note: [...new Set(g.notes)].join('; '), operator: g.operator, tags: ['Imported'] });
    // "decimal slip?" values are not imported: they are listed so the sheet can be checked (FIX_BATCH #6)
    const bad = implausibleValues(c, g.lot, g.test);
    if (bad.length) { for (const b of bad) errors.push('Row ' + g.lines[b.levelId] + ': ' + g.test.name + ' value ' + b.value + ' looks like a typing error (' + b.why + ') – check it (skipped)'); continue; }
    checks.push(c);
    rows2.push({ checkId: c.id, test: g.test.name, machine: (byId(db.machines, g.test.machineId) || {}).name || '', lot: g.lot.lotNo || '', date: g.d, time: g.time, run: g.run, values: g.lot.levels.map((lv, i) => ({ level: levelLabel(lv, i), value: g.values[lv.id] })).filter(x => x.value != null), operator: g.operator });
  }
  return { checks, errors, preview: rows2 };
}

export function checksToCSV(db) {
  const head = ['date', 'time', 'shift', 'machine', 'test', 'unit', 'lot', 'level', 'value', 'target_mean', 'target_sd', 'z', 'status', 'rules', 'operator', 'tags', 'note', 'entered_at', 'edited', 'deleted_reason'];
  const q = v => { const s = String(v == null ? '' : v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const lines = [head.join(',')];
  for (const t of db.tests) {
    const ev = evaluateTest(db, t.id);
    const m = byId(db.machines, t.machineId) || {};
    const all = db.checks.filter(c => c.testId === t.id).sort(cmpChecks);
    for (const c of all) {
      const lot = byId(db.lots, c.lotId) || { levels: [] };
      const b = ev.byCheck[c.id] || { z: {}, status: c.deleted ? 'deleted' : '', rules: [] };
      lot.levels.forEach((lv, i) => {
        if (c.values[lv.id] == null) return;
        const tg = c.targets && c.targets[lv.id];
        const z = b.z[lv.id];
        lines.push([c.runDate, c.runTime, c.shift, m.name, t.name, t.unit, lot.lotNo, levelLabel(lv, i), c.values[lv.id], tg ? tg.mean : '', tg ? tg.sd : '', isFinite(z) ? z.toFixed(2) : '', c.deleted ? 'deleted' : b.status, (b.rules || []).map(ruleLabel).join(' '), c.operator, (c.tags || []).join('; '), c.note, c.enteredAt, (c.history || []).length ? 'yes' : '', c.deleted ? c.deleted.reason : ''].map(q).join(','));
      });
    }
  }
  return lines.join('\r\n');
}

/* ============================== statistics for charts/report ============================== */
/** Statistics of a level over checks (rejected runs left out, as recommended). */
export function levelStats(db, testId, levelIdx, checks, ev) {
  ev = ev || evaluateTest(db, testId);
  const vals = [];
  let excluded = 0;
  for (const c of checks) {
    const lot = byId(db.lots, c.lotId); const lv = lot && lot.levels[levelIdx];
    if (!lv || typeof c.values[lv.id] !== 'number') continue;
    if ((ev.byCheck[c.id] || {}).status === 'stop') { excluded++; continue; }
    vals.push(c.values[lv.id]);
  }
  return Object.assign(QC.stats(vals), { excluded });
}

export { clock };
