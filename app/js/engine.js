/* Bridge to the shared statistics + rule engine (site/js/qc.js, covered by tests/qc.test.js).
   In the browser the classic script attaches window.QC; in Node the test sets globalThis.QC first. */
import '../../js/qc.js';

export const QC = globalThis.QC;
if (!QC) throw new Error('QC engine not loaded');
