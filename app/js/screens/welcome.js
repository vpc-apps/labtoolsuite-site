/* Lab QC – Welcome (first run): lab name, country (date format + units), lab type, and how to start. */
import { R } from '../repo.js';
import * as D from '../domain.js';
import { esc, $, $$, fmtDate, localDate } from '../util.js';
import { I, logo, toast, whyLink } from '../ui.js';
import { readV1 } from '../store.js';
import { offerCard, bringInFlow, progressBox, signOutFlow } from './cloud.js';
import { v1ToV2 } from '../repo.js';
import { joinLab } from '../firestore_store.js';
import { cleanCode, isCodeFormat, codeProblem } from '../members.js';

export function render(main, params, ctx) {
  if (R.lab && !R.sandbox) { ctx.go('today'); return; }
  const cloud = R.cloud;
  const v1 = cloud ? null : readV1();
  const offers = cloud ? R.localOffers() : [];
  const st = { name: '', country: 'IN', labType: 'clinical', start: 'wizard', dateFormat: null, units: null, join: false, code: '', jName: (R.user && R.user.name) || '', jIni: '' };
  const draw = () => {
    const c = D.COUNTRIES.find(x => x.id === st.country);
    const df = st.dateFormat || c.dateFormat, un = st.units || c.units;
    main.innerHTML = `<div class="wel"><div class="wel-top">${logo('Lab QC')}${cloud ? `<span class="help wel-acct">${I('user', 'xs')}<span class="wel-email">${esc(R.user ? R.user.email : '')}</span><span class="wel-dot">·</span><button class="linkbtn" id="welOut" style="min-height:24px">Sign out</button></span>` : '<span class="help">On this computer · no account needed yet</span>'}</div>
      <div class="wel-in ${st.join ? 'joining' : ''}"><div class="wel-h"><div class="wel-badge">${I(st.join ? 'users' : 'flask', 'xl')}</div><div>${st.join ? `<h1>Welcome! Join your lab.</h1><p>Your lab admin gives you a join code.</p>` : `<h1>Welcome! Let's set up your lab.</h1><p>Three quick questions, then your first test.</p>`}</div></div>
      ${cloud ? joinCard() : ''}
      ${offers.length ? offerCard(offers[0], 'welcome') : ''}
      ${v1 ? `<div class="card migrate" role="region" aria-label="Beta data found"><div class="ic">${I('database', 'lg')}</div><div><b style="font-size:16px">We found your Lab QC beta data</b><p class="muted" style="font-size:14px">${v1.tests.length} tests and ${(v1.results || []).length} results in this browser. Bring them in – nothing is lost; missing time, shift and operator show as “–”.</p></div><button class="btn pri" id="bringIn">${I('download', 'sm')}Bring my beta data in</button></div>` : ''}
      <div class="card wel-card">
        <div class="field full"><label for="labName">Lab name</label><input class="inp" id="labName" value="${esc(st.name)}" placeholder="e.g. Sunrise Diagnostics" autocomplete="organization"><span class="help">Shown on reports. You can change it later.</span></div>
        <div class="field"><label for="ctry">Country</label><select class="inp" id="ctry">${D.COUNTRIES.map(x => `<option value="${x.id}" ${x.id === st.country ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
          <div class="cfg"><span>Dates <b>${df === 'MDY' ? 'MM/DD/YYYY' : df === 'YMD' ? 'YYYY-MM-DD' : 'DD-MM-YYYY'}</b></span><span>Units <b>${un === 'SI' ? 'SI (mmol/L)' : 'mg/dL'}</b></span></div></div>
        <div class="field"><label for="dfmt">Date format</label><select class="inp" id="dfmt"><option value="DMY" ${df === 'DMY' ? 'selected' : ''}>DD-MM-YYYY (${fmtDate(localDate(), 'DMY')})</option><option value="MDY" ${df === 'MDY' ? 'selected' : ''}>MM/DD/YYYY (${fmtDate(localDate(), 'MDY')})</option><option value="YMD" ${df === 'YMD' ? 'selected' : ''}>YYYY-MM-DD</option></select><span class="help">Default units: <button class="linkbtn" id="unitsT" style="min-height:24px">${un === 'SI' ? 'SI – switch to conventional' : 'conventional – switch to SI'}</button></span></div>
        <div class="field full"><span class="lbl" id="ltLbl">What kind of lab?</span><div class="tchips" role="radiogroup" aria-labelledby="ltLbl">${D.LAB_TYPES.map(([id, n]) => `<button class="tchip ${st.labType === id ? 'on' : ''}" role="radio" aria-checked="${st.labType === id}" data-lt="${id}">${I({ clinical: 'flask', vet: 'heart', industrial: 'factory', other: 'more' }[id], 'sm')}${n}</button>`).join('')}</div><span class="help">Used only for presets such as common tests and units.</span></div>
      </div>
      <h2 class="starth">How would you like to start? ${whyLink('sample', 'About the sample lab')}</h2>
      <div class="choices" role="radiogroup" aria-label="How to start">
        <button class="choice ${st.start === 'wizard' ? 'on' : ''}" role="radio" aria-checked="${st.start === 'wizard'}" data-start="wizard"><span class="ci">${I('flask', 'lg')}</span><b>Set up my first test</b><span class="d">Machine, tests, control lot and targets – a few minutes.</span><span class="radio"></span></button>
        <button class="choice ${st.start === 'sample' ? 'on' : ''}" role="radio" aria-checked="${st.start === 'sample'}" data-start="sample"><span class="ci v">${I('spark', 'lg')}</span><b>Explore a sample lab first</b><span class="d">Practice data, clearly marked. Never mixed with yours.</span><span class="radio"></span></button>
        <button class="choice ${st.start === 'import' ? 'on' : ''}" role="radio" aria-checked="${st.start === 'import'}" data-start="import"><span class="ci g">${I('upload', 'lg')}</span><b>Import from Excel / CSV</b><span class="d">Set up your tests, then bring in old QC records.</span><span class="radio"></span></button>
      </div>
      <p class="help" style="margin-top:14px">${I('upload', 'xs')} Have a Lab QC backup file? <label class="linkbtn" for="restoreFile" style="cursor:pointer;display:inline-flex">Restore from a backup</label><input type="file" id="restoreFile" accept=".json,application/json" class="sr"></p>
      <div class="note grey" style="margin-top:14px">${I('shield')}<span>${cloud ? 'Your lab is saved in your account (Google Cloud, Mumbai) and keeps working offline on this device. No patient data is needed.' : 'Your QC data is saved in this browser on this computer. Nothing is uploaded and no patient data is needed. Login and cloud sync come next.'}</span></div>
      <div style="display:flex;justify-content:flex-end;margin-top:20px"><button class="btn pri lg" id="welGo">Continue ${I('arrow-r')}</button></div></div></div>`;
    bind();
  };
  const keep = () => { const n = $('#labName', main); if (n) st.name = n.value; const c = $('#jCode', main); if (c) { st.code = c.value; st.jName = $('#jName', main).value; st.jIni = $('#jIni', main).value; } };
  /* Join an existing lab with a code from its admin (DESIGN 12.2: invites by join code) */
  const joinCard = () => st.join
    ? `<div class="card joincard open" role="region" aria-labelledby="jH"><div class="ic">${I('users', 'lg')}</div><div class="jc-b"><h2 id="jH" class="jc-t">Join an existing lab</h2><p class="muted">Type the join code your lab admin gave you. Your role comes with the code.</p>
        <div class="jc-grid"><div class="field"><label for="jCode">Join code</label><input class="inp mono" id="jCode" value="${esc(st.code)}" placeholder="ABCDE-FGHJK" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="14" aria-describedby="jErr"></div>
          <div class="field"><label for="jName">Your name</label><input class="inp" id="jName" value="${esc(st.jName)}" autocomplete="name" placeholder="e.g. Ravi Kumar"></div>
          <div class="field"><label for="jIni">Your initials</label><input class="inp" id="jIni" value="${esc(st.jIni)}" maxlength="4" style="text-transform:uppercase" placeholder="RK"><span class="help">Stamped on the QC you enter.</span></div></div>
        <p class="help jc-err" id="jErr" role="alert"></p>
        <div class="row"><button class="btn pri" id="jGo">${I('arrow-r', 'sm')}Join the lab</button><button class="btn ghost" id="jCancel">Set up a new lab instead</button></div></div></div>`
    : `<div class="card joincard" role="region" aria-label="Join an existing lab"><div class="ic">${I('users', 'lg')}</div><div class="jc-b"><b class="jc-t">Has your lab already set up Lab QC?</b><p class="muted">Ask the lab admin for a join code, then join their lab instead of creating a new one.</p></div><button class="btn sec" id="jOpen">${I('users', 'sm')}Join an existing lab</button></div>`;
  const bind = () => {
    $('#ctry', main).onchange = e => { keep(); st.country = e.target.value; st.dateFormat = null; st.units = null; draw(); };
    $('#dfmt', main).onchange = e => { keep(); st.dateFormat = e.target.value; draw(); };
    $('#unitsT', main).onclick = () => { keep(); const c = D.COUNTRIES.find(x => x.id === st.country); st.units = (st.units || c.units) === 'SI' ? 'conv' : 'SI'; draw(); };
    $$('[data-lt]', main).forEach(b => b.onclick = () => { keep(); st.labType = b.dataset.lt; draw(); });
    $$('[data-start]', main).forEach(b => b.onclick = () => { keep(); st.start = b.dataset.start; draw(); });
    const bi = $('#bringIn', main);
    if (bi) bi.onclick = async () => {
      keep();
      try {
        const db = await R.migrateFromV1(st.name.trim() ? labInfo() : Object.assign(labInfo(), { name: '' }));
        toast(`Beta data brought in: ${db.tests.length} tests, ${db.checks.length} QC checks`);
        ctx.go('today');
      } catch (e) { toast(e.message, 'err', 6000); }
    };
    const out = $('#welOut', main); if (out) out.onclick = () => signOutFlow();
    const jo = $('#jOpen', main); if (jo) jo.onclick = () => { keep(); st.join = true; draw(); setTimeout(() => { const c = $('#jCode', main); if (c) c.focus(); }, 30); };
    const jc = $('#jCancel', main); if (jc) jc.onclick = () => { keep(); st.join = false; draw(); };
    ['#jCode', '#jName', '#jIni'].forEach(sel => { const x = $(sel, main); if (x) x.addEventListener('input', () => x.classList.remove('bad')); });
    const jg = $('#jGo', main);
    if (jg) jg.onclick = async () => {
      keep();
      const code = cleanCode(st.code), errEl = $('#jErr', main);
      const fail = (m, sel) => { errEl.textContent = m; const el = sel && $(sel, main); if (el) { el.classList.add('bad'); el.focus(); } };
      if (!isCodeFormat(code)) return fail('A join code has 10 letters and numbers, for example ABCDE-FGHJK.', '#jCode');
      if (!st.jName.trim()) return fail('Please enter your name.', '#jName');
      const initials = (st.jIni || st.jName.split(/\s+/).map(w => w[0]).join('')).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
      jg.disabled = true; errEl.textContent = 'Joining…';
      try {
        const r = await joinLab(R.fb.F, R.fb.db, R.fb.auth.currentUser, code, { name: st.jName.trim(), initials }, c => codeProblem(c));
        try { sessionStorage.setItem('labqc_joined', JSON.stringify({ name: st.jName.trim(), initials, role: r.role })); } catch (e) { /* ignore */ }
        location.hash = '#/today'; location.reload();
      } catch (e) {
        jg.disabled = false;
        fail(e.code === 'bad-code' ? e.message : e.code === 'permission-denied' ? 'This code could not be used (expired, used up or revoked). Ask your lab admin for a new one.' : e.code === 'offline' ? e.message : 'Could not join (' + (e.code || e.message) + '). Please try again.', '#jCode');
      }
    };
    $$('[data-bringin]', main).forEach(b => b.onclick = async e => {
      e.stopPropagation();
      keep();
      const src = offers.find(s => s.fp === b.dataset.bringin); if (!src) return;
      // the lab is created from the data on this computer (its name, country and settings), or from this form
      const createLab = async () => { if (R.lab) return; const local = src.kind === 'v2' ? ((await src.load()).lab || {}) : {}; await R.saveLab(D.makeLab(Object.assign({}, labInfo(), local, { id: undefined, name: (local.name || st.name || src.name || '').trim() || 'My lab' }))); };
      if (await bringInFlow(src, { createLab })) ctx.go('today');
    });
    $('#restoreFile', main).onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      let data; try { data = JSON.parse(await f.text()); } catch (x) { toast('This file is not a Lab QC backup', 'err'); return; }
      try {
        if (data && Array.isArray(data.tests) && data.schema !== 2) data = v1ToV2(data, labInfo());   // stable ids: restoring the same beta file twice adds nothing twice
        if (!data || data.schema !== 2) throw new Error('This file is not a Lab QC backup');
        if (cloud) {
          if (!navigator.onLine) throw new Error('Restoring needs an internet connection. Connect and try again.');
          keep();
          if (!R.lab) await R.saveLab(D.makeLab(Object.assign({}, labInfo(), data.lab || {}, { id: undefined, name: ((data.lab && data.lab.name) || st.name || 'My lab').trim() })));
          const prog = progressBox('Restoring your backup…', 'Please keep this page open.');
          try { await R.importAll(data, (d, t) => prog.set(d, t)); } finally { prog.close(); }
        } else await R.importAll(data);
        toast('Backup restored'); ctx.go('today');
      } catch (x) { toast(x.message, 'err', 6000); }
    };
    $('#welGo', main).onclick = async () => {
      keep();
      if (st.start === 'sample') { await ctx.enterSandbox(); return; }
      if (!st.name.trim()) { const n = $('#labName', main); n.classList.add('bad'); n.focus(); toast('Please enter your lab name', 'err'); return; }
      await R.saveLab(D.makeLab(labInfo()));
      ctx.go(st.start === 'import' ? 'wizard?then=import' : 'wizard');
    };
  };
  const labInfo = () => { const c = D.COUNTRIES.find(x => x.id === st.country); return { name: st.name.trim(), country: st.country, dateFormat: st.dateFormat || c.dateFormat, units: st.units || c.units, labType: st.labType }; };
  draw();
  setTimeout(() => { const n = $('#labName', main); if (n) n.focus(); }, 50);
}
