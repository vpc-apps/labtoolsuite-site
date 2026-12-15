/* "Which Westgard rule fired?" practice quiz (labtoolsuite.com/westgard-rules-quiz/).
   Each question is two control levels in run order (z-scores, mean 0, SD 1). The correct answer is NOT typed in:
   it is computed by the Lab QC engine (js/qc.js) for the last run, so the quiz always agrees with the app.
   tests/tools.test.js checks that the engine's answer equals the intended one for every question. */
(function (root) {
  'use strict';
  const QUESTIONS = [
    { l1: [0.3, -0.4, 0.6, -0.2, 3.3], l2: [0.1, 0.5, -0.3, 0.4, 0.2], intended: '1_3s',
      why: 'Level 1 is beyond +3 SD in the last run. One result outside 3 SD is enough for a Stop: think random error (sample, vial, instrument).' },
    { l1: [0.2, -0.5, 0.4, 0.1, 2.3], l2: [-0.3, 0.2, 0.5, -0.1, 0.4], intended: '1_2s',
      why: 'Level 1 is between +2 and +3 SD, but no Stop rule is broken: Level 2 is fine and Level 1 was fine in the run before. It is a warning only – look, but the run is not rejected under the usual multirule.' },
    { l1: [0.1, -0.4, 0.3, 2.2, 2.5], l2: [0.2, 0.3, -0.2, 0.4, 0.1], intended: '2_2s',
      why: 'Level 1 is beyond +2 SD in two runs in a row. Two consecutive results beyond the same 2 SD limit point to systematic error: check calibration, reagent and lot changes.' },
    { l1: [0.2, -0.3, 0.5, 0.1, 2.4], l2: [-0.1, 0.4, -0.2, 0.3, 2.3], intended: '2_2s',
      why: 'Both levels are beyond +2 SD in the same run, on the same side. That is 2-2s across levels: the whole method has moved up (systematic error).' },
    { l1: [0.2, -0.3, 0.5, 0.1, 2.4], l2: [-0.1, 0.4, -0.2, 0.3, -2.3], intended: 'R_4s',
      why: 'In the same run one level is above +2 SD and the other below −2 SD, so they are more than 4 SD apart. R-4s means random error; it is only applied within one run.' },
    { l1: [0.2, -0.3, 1.2, 1.4, 1.1, 1.3], l2: [0.1, 0.3, -0.2, 0.4, -0.3, 0.2], intended: '4_1s',
      why: 'Level 1 has four results in a row beyond +1 SD. No single point looks bad, but together they show a shift (systematic error).' },
    { l1: [0.3, -0.2, 0.4, 1.3, 1.2], l2: [-0.1, 0.2, -0.3, 1.1, 1.4], intended: '4_1s',
      why: 'Read across both levels in run order: L1 1.3, L2 1.1, L1 1.2, L2 1.4 – four results in a row beyond +1 SD. 4-1s across levels: the method has shifted up.' },
    { l1: [0.4, 0.6, 0.3, 0.8, 0.5, 0.2, 0.7, 0.4, 0.6, 0.3], l2: [0.2, -0.4, 0.1, -0.2, 0.3, -0.1, 0.2, -0.3, 0.1, -0.2], intended: '10x',
      why: 'Level 1 has ten results in a row above the mean, all within 1 SD. 10x: a small but real systematic difference – or a target that was set badly.' },
    { l1: [0.3, -0.6, 0.9, -0.2, 1.4], l2: [-0.4, 0.7, -1.1, 0.5, -0.8], intended: 'none',
      why: 'Every result is within 2 SD and no pattern rule is broken. The run passes – no action needed.' },
    { l1: [0.2, 0.4, -0.3, 0.5, -3.2], l2: [0.3, -0.2, 0.1, -0.4, -0.6], intended: '1_3s',
      why: 'Level 1 is beyond −3 SD. Low or high makes no difference: one result outside 3 SD is a Stop.' },
  ];
  const CHOICES = [['none', 'No rule – Pass'], ['1_2s', '1-2s (warning only)'], ['1_3s', '1-3s'], ['2_2s', '2-2s'], ['R_4s', 'R-4s'], ['4_1s', '4-1s'], ['10x', '10x']];

  /** The engine's answer for the last run of a question: a reject rule, '1_2s' (warning only) or 'none'. */
  function answer(QC, q) {
    const pts = [];
    q.l1.forEach((z, i) => pts.push({ run: 'R' + String(i).padStart(3, '0'), level: 'L1', value: z, mean: 0, sd: 1 }));
    q.l2.forEach((z, i) => pts.push({ run: 'R' + String(i).padStart(3, '0'), level: 'L2', value: z, mean: 0, sd: 1 }));
    const ev = QC.evaluate(pts);
    const lastRun = 'R' + String(Math.max(q.l1.length, q.l2.length) - 1).padStart(3, '0');
    const last = ev.points.filter(p => p.run === lastRun);
    const rej = [...new Set(last.flatMap(p => p.flags.filter(f => f.kind === 'reject').map(f => f.rule)))];
    const prevRej = ev.points.filter(p => p.run !== lastRun && p.status === 'reject');
    return { rules: rej.length ? rej : last.some(p => p.status === 'warning') ? ['1_2s'] : ['none'], points: ev.points, cleanBefore: prevRej.length === 0 };
  }

  const api = { QUESTIONS, CHOICES, answer };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.RuleQuiz = api;
  if (typeof document === 'undefined') return;

  /* ---------------- page wiring ---------------- */
  const $ = s => document.querySelector(s);
  const QC = root.QC, LJ = root.LJChart;
  const label = id => (CHOICES.find(c => c[0] === id) || [id, id])[1];
  let i = 0, score = 0, answered = false;
  const order = QUESTIONS.map((_, k) => k);

  function chart(zs, lvl, pts, reveal) {
    const mine = pts.filter(p => p.level === lvl);
    const data = zs.map((z, k) => {
      const p = mine[k];
      return { label: String(k + 1), value: z, z, status: reveal ? p.status : 'ok', rules: reveal ? p.flags.map(f => QC.RULES[f.rule].label) : [] };
    });
    return LJ.render(data, { mean: 0, sd: 1, title: lvl === 'L1' ? 'Level 1' : 'Level 2', width: 620, height: 230, unit: 'SD units' });
  }
  function draw() {
    const q = QUESTIONS[order[i]], a = answer(QC, q);
    $('#qz').innerHTML = `<div class="qz-top"><span>Question ${i + 1} of ${QUESTIONS.length}</span><span>Score ${score}</span></div>
      <h2>Look at the <b>last run</b> on both charts. Which rule does it break?</h2>
      <div class="qz-charts"><div class="chartbox">${chart(q.l1, 'L1', a.points, answered)}</div><div class="chartbox">${chart(q.l2, 'L2', a.points, answered)}</div></div>
      <div class="qz-choices" role="group" aria-label="Answers">${CHOICES.map(c => `<button type="button" class="btn sec qz-c" data-c="${c[0]}"${answered ? ' disabled' : ''}>${c[1]}</button>`).join('')}</div>
      <div id="qzFeed" aria-live="polite"></div>`;
    document.querySelectorAll('.qz-c').forEach(b => b.onclick = () => pick(b.dataset.c, a, q));
  }
  function pick(c, a, q) {
    answered = true;
    const ok = a.rules.includes(c);
    if (ok) score++;
    draw();
    document.querySelectorAll('.qz-c').forEach(b => { if (a.rules.includes(b.dataset.c)) b.classList.add('qz-right'); else if (b.dataset.c === c) b.classList.add('qz-wrong'); });
    $('#qzFeed').innerHTML = `<div class="qz-feed ${ok ? 'ok' : 'no'}"><b>${ok ? 'Correct' : 'Not quite'} – ${a.rules.map(label).join(' / ')}.</b><p>${q.why}</p>
      <button class="btn pri" type="button" id="qzNext">${i < QUESTIONS.length - 1 ? 'Next question' : 'See my score'}</button></div>`;
    $('#qzNext').onclick = () => { if (i < QUESTIONS.length - 1) { i++; answered = false; draw(); $('#qz').scrollIntoView({ behavior: 'smooth', block: 'start' }); } else done(); };
  }
  function done() {
    $('#qz').innerHTML = `<div class="qz-done"><h2>You scored ${score} out of ${QUESTIONS.length}</h2>
      <p>${score >= 9 ? 'Excellent – you read L-J charts like a QC lead.' : score >= 6 ? 'Good. Re-read the rules you missed in the guide, then try again.' : 'Worth a second look at the rules – the guide has a picture for each one.'}</p>
      <div class="acts"><button class="btn pri" type="button" id="qzAgain">Try again</button><a class="btn sec" href="../guides/westgard-rules-explained/">Westgard rules explained</a><a class="btn sec" href="../guides/westgard-rules-explained/sheet/">One-page sheet (PDF)</a></div></div>`;
    $('#qzAgain').onclick = () => { i = 0; score = 0; answered = false; draw(); };
  }
  draw();
})(typeof window !== 'undefined' ? window : globalThis);
