/* Lab QC – sample lab (sandbox). Practice data relative to today; stored under its own key, never mixed with the real lab. */
import * as D from './domain.js';
import { uid, localDate, addDays, weekday, seeded, gaussFrom } from './util.js';

export function buildSample() {
  const today = localDate();
  const rnd = seeded(20261214), g = gaussFrom(rnd);
  const db = D.blankDb();
  db.lab = D.makeLab({ name: 'Sample Diagnostics', country: 'IN', labType: 'clinical', closedWeekdays: [0] });
  db.staff = ['RK', 'SM', 'AT'].map((i, k) => ({ id: uid(), initials: i, name: ['R. Kumar', 'S. Mehta', 'A. Thomas'][k], active: true }));
  const chem = { id: uid(), name: 'Erba XL-200', maker: 'Erba', model: 'XL-200', order: 0 };
  const haem = { id: uid(), name: 'Sysmex XN-350', maker: 'Sysmex', model: 'XN-350', order: 1 };
  db.machines.push(chem, haem);
  const DAYS = 74;                                  // about two and a half months, so the monthly review can compare with the month before
  const start = addDays(today, -DAYS);
  const chemTests = [['Glucose', 'mg/dL', [100, 3], [250, 6]], ['Urea', 'mg/dL', [40, 1.5], [120, 4]], ['Creatinine', 'mg/dL', [1.0, 0.05], [4.0, 0.15]], ['Cholesterol', 'mg/dL', [180, 6], [260, 8]], ['Triglycerides', 'mg/dL', [150, 6], [300, 10]]]
    .map(([n, u, a, b], i) => ({ t: { id: uid(), machineId: chem.id, name: n, unit: u, ruleset: 'auto', schedule: { type: 'daily' }, order: i, createdDate: start }, tg: [a, b] }));
  const haemTests = [['Haemoglobin', 'g/dL', 7.5, .15, 12.5, .2, 16.5, .25], ['WBC', '10³/µL', 3.5, .15, 7.5, .25, 18, .5], ['RBC', '10⁶/µL', 2.5, .05, 4.5, .08, 5.6, .1], ['Platelets', '10³/µL', 70, 5, 230, 9, 480, 15], ['Haematocrit', '%', 22, .6, 38, .8, 48, 1], ['MCV', 'fL', 76, 1, 89, 1.1, 97, 1.2], ['MCH', 'pg', 27, .4, 29.5, .4, 31, .5], ['MCHC', 'g/dL', 32, .4, 33.2, .4, 34, .5]]
    .map(([n, u, ...v], i) => ({ t: { id: uid(), machineId: haem.id, name: n, unit: u, ruleset: 'auto', schedule: { type: 'daily' }, order: i, createdDate: addDays(start, n === 'Platelets' ? DAYS - 3 : DAYS - 14) }, tg: [[v[0], v[1]], [v[2], v[3]], [v[4], v[5]]] }));
  for (const x of chemTests.concat(haemTests)) db.tests.push(x.t);
  const lotChange = addDays(today, -19);
  const oldLot = { id: uid(), machineId: chem.id, brand: 'Erba', product: 'Norm/Path', lotNo: '4388', expiry: addDays(today, -2), levels: [{ id: uid(), name: 'Normal' }, { id: uid(), name: 'Abnormal' }], testIds: chemTests.map(x => x.t.id), status: 'retired', openedAt: start, createdAt: start + 'T00:00:00.000Z' };
  const newLot = { id: uid(), machineId: chem.id, brand: 'Erba', product: 'Norm/Path', lotNo: '4521', expiry: addDays(today, 88), levels: [{ id: uid(), name: 'Normal' }, { id: uid(), name: 'Abnormal' }], testIds: chemTests.map(x => x.t.id), status: 'active', openedAt: lotChange, createdAt: lotChange + 'T00:00:00.000Z' };
  const hLot = { id: uid(), machineId: haem.id, brand: 'Sysmex', product: 'XN Check', lotNo: '2611', expiry: addDays(today, 12), levels: [{ id: uid(), name: 'Low' }, { id: uid(), name: 'Normal' }, { id: uid(), name: 'High' }], testIds: haemTests.map(x => x.t.id), status: 'active', openedAt: start, createdAt: start + 'T00:00:00.000Z' };
  db.lots.push(oldLot, newLot, hLot);
  for (const x of chemTests) {
    const own = x.t.name !== 'Glucose';
    oldLot.levels.forEach((lv, i) => db.targets.push(D.makeTarget({ testId: x.t.id, lotId: oldLot.id, levelId: lv.id, mean: x.tg[i][0] * 0.99, sd: x.tg[i][1], source: 'learned', n: 20, temporary: false, validFrom: '0000', createdAt: start + 'T00:00:00.000Z', by: 'SM', reason: 'Own targets locked in from 20 accepted runs' })));
    // new lot: Glucose from the bottle insert, the others copied from the old lot until 20 runs are in
    newLot.levels.forEach((lv, i) => db.targets.push(D.makeTarget(own
      ? { testId: x.t.id, lotId: newLot.id, levelId: lv.id, mean: x.tg[i][0] * 0.99, sd: x.tg[i][1], source: 'copied', temporary: true, validFrom: '0000', createdAt: lotChange + 'T08:00:00.000Z', by: 'SM', reason: 'Copied from lot 4388' }
      : { testId: x.t.id, lotId: newLot.id, levelId: lv.id, mean: x.tg[i][0], sd: x.tg[i][1], source: 'insert', temporary: true, insert: { lo: x.tg[i][0] - 2 * x.tg[i][1], hi: x.tg[i][0] + 2 * x.tg[i][1], k: 2 }, validFrom: '0000', createdAt: lotChange + 'T08:00:00.000Z', by: 'SM', reason: 'New lot from insert' })));
  }
  for (const x of haemTests) {
    if (x.t.name === 'Platelets') continue;      // learning: no targets yet
    hLot.levels.forEach((lv, i) => db.targets.push(D.makeTarget({ testId: x.t.id, lotId: hLot.id, levelId: lv.id, mean: x.tg[i][0], sd: x.tg[i][1], source: 'insert', temporary: true, insert: { lo: x.tg[i][0] - 2 * x.tg[i][1], hi: x.tg[i][0] + 2 * x.tg[i][1], k: 2 }, validFrom: '0000', createdAt: addDays(start, DAYS - 14) + 'T08:00:00.000Z', by: 'AT', reason: 'Set up from the bottle insert' })));
  }
  const ops = ['RK', 'SM', 'AT'];
  const mk = (t, lot, date, time, zs, extra) => {
    const values = {};
    lot.levels.forEach((lv, i) => {
      if (zs[i] == null) return;
      const tg = db.targets.find(q => q.testId === t.id && q.lotId === lot.id && q.levelId === lv.id);
      const base = tg || { mean: (t.name === 'Platelets' ? [70, 230, 480][i] : 100), sd: (t.name === 'Platelets' ? [5, 9, 15][i] : 3) };
      const dp = base.mean >= 100 ? 0 : base.mean >= 10 ? 1 : 2;
      values[lv.id] = Number((base.mean + zs[i] * base.sd).toFixed(dp));
    });
    const c = D.makeCheck(db, Object.assign({ testId: t.id, lotId: lot.id, runDate: date, runTime: time, values, operator: ops[Math.floor(rnd() * 3)], enteredAt: date + 'T' + time + ':30.000Z' }, extra || {}));
    db.checks.push(c); return c;
  };
  // random history must not create accidental Stops (e.g. 6x / 10x runs): re-draw such points closer to the target
  const calm = (t, lot, date, time, zs, intended) => {
    let c = mk(t, lot, date, time, zs);
    for (let k = 0; !intended && k < 12; k++) {
      const st = D.evaluateTest(db, t.id).byCheck[c.id].status;
      if (st !== 'stop' && !(st === 'warn' && k < 3 && rnd() < .7)) break;
      db.checks = db.checks.filter(x => x.id !== c.id);
      c = mk(t, lot, date, time, zs.map(() => (rnd() - .5) * 1.2));
    }
    return c;
  };
  // history (lab closed on Sundays)
  for (let d = 0; d < DAYS; d++) {
    const date = addDays(start, d);
    if (weekday(date) === 0) continue;
    const lot = date < lotChange ? oldLot : newLot;
    chemTests.forEach((x, k) => {
      // Cholesterol Normal is noisier for about a month (so the monthly review flags "CV up")
      const noisy = x.t.name === 'Cholesterol' && d >= DAYS - 45 && d < DAYS - 13;
      let zs = [g() * (noisy ? 1.35 : 0.8), g() * 0.8];
      if (x.t.name === 'Glucose' && d === DAYS - 13) zs = [2.4, 2.3];          // 2-2s across levels (resolved)
      if (x.t.name === 'Urea' && d === DAYS - 32) zs = [2.3, 0.4];             // a warning
      calm(x.t, lot, date, '08:' + String(10 + k * 2).padStart(2, '0'), zs, x.t.name === 'Glucose' && d === DAYS - 13);
    });
    if (d >= DAYS - 14) haemTests.forEach((x, k) => {
      if (x.t.name === 'Platelets' && d < DAYS - 3) return;
      calm(x.t, hLot, date, '08:' + String(30 + k).padStart(2, '0'), [g() * .7, g() * .7, g() * .7], false);
    });
  }
  // today: Cholesterol Stop (open), Urea warning, Triglycerides Stop resolved with an accepted repeat, Haemoglobin pass; the rest due
  const T = n => chemTests.concat(haemTests).find(x => x.t.name === n).t;
  if (weekday(today) !== 0) db.checks = db.checks.filter(c => c.runDate !== today);
  mk(T('Cholesterol'), newLot, today, '08:16', [3.5, 0.4]);
  mk(T('Urea'), newLot, today, '08:14', [2.4, 0.6]);
  const tgStop = mk(T('Triglycerides'), newLot, today, '08:20', [-3.3, -0.2]);
  const rep = mk(T('Triglycerides'), newLot, today, '08:40', [-0.4, 0.3], { repeatOf: tgStop.id, tags: ['Repeat', 'New vial'] });
  mk(T('Haemoglobin'), hLot, today, '08:30', [0.3, -0.4, 0.2]);
  db.fixes.push(Object.assign(D.makeFix({ testId: T('Triglycerides').id, stopCheckId: tgStop.id }), { status: 'resolved', checklist: { cup: true, vial: true }, repeatCheckIds: [rep.id], patients: { answer: 'no', retested: false, corrected: false, count: '' }, closedAt: today + 'T08:45:00.000Z', closedBy: 'RK', reviewedBy: 'SM' }));
  const gStop = db.checks.find(c => c.testId === T('Glucose').id && c.runDate === addDays(start, DAYS - 13));
  if (gStop) {
    const gr = mk(T('Glucose'), newLot, gStop.runDate, '09:05', [0.5, 0.2], { repeatOf: gStop.id, tags: ['Repeat', 'After calibration'] });
    db.fixes.push(Object.assign(D.makeFix({ testId: T('Glucose').id, stopCheckId: gStop.id }), { status: 'resolved', checklist: { calib: true, reagent: true }, repeatCheckIds: [gr.id], patients: { answer: 'no' }, closedAt: gStop.runDate + 'T09:10:00.000Z', closedBy: 'SM' }));
  }
  for (const t of db.tests) { const ev = D.evaluateTest(db, t.id); for (const c of db.checks.filter(x => x.testId === t.id)) c.verdictAtSave = (ev.byCheck[c.id] || {}).status; }
  db.auditLog.push(D.auditEntry('create', 'lab', db.lab.id, null, null, 'Lab QC', 'Sample lab created (practice data)'));
  db.meta = { flags: { sample: true }, wizardDraft: null };
  const out = { schema: 2, lab: db.lab, meta: db.meta, checks: db.checks, auditLog: db.auditLog };
  for (const c of ['staff', 'machines', 'tests', 'lots', 'targets', 'fixes', 'closedDays', 'notRun', 'reviews', 'amendments']) out[c] = db[c] || [];
  return out;
}
