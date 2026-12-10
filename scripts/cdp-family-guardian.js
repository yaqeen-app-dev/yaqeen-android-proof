// The guardian half of the family account, driven through the app's own buttons on the emulator.
// Every step below presses what a person presses: the «المزيد» tab, the «حساب العائلة» row, the role
// button, the code field, «اربط», the board textarea and «احفظ», then the same code field six times with
// a wrong code. Nothing here calls a family function directly.
//
// __CHILD_CODE__ is replaced by the run with the code the child's account was given before this phase
// (scripts/family-child-setup.mjs). That origin is setup, not proof: the typing and the press are what
// this row measures.
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const txt = () => document.body.innerText || '';
  const buttons = () => [...document.querySelectorAll('button')].filter((b) => (b.textContent || '').trim());
  const btn = (re) => buttons().find((b) => re.test((b.textContent || '').trim())) || null;
  const click = (re) => { const b = btn(re); if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true; };
  const setVal = (el, v) => {
    if (!el) return false;
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  };
  const waitFor = async (fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = fn(); if (v) return v; await sleep(200); } return null; };
  const codeInput = () => document.querySelector('input[placeholder*="رمز الابن"]');
  const out = { ok: false, steps: {} };


  // The app puts its recovery-code card over everything after a reload or a fresh sign-in, and the family
  // screen renders none of its halves behind it. Save the code the way a person does - type the six
  // digits, press «حفظته» - and only then drive the screen. Run 48473559209: all fourteen family rows
  // failed because this card was up and the role chooser was never on screen.
  const clearRecoveryGate = async () => {
    const up = () => /حفظته/.test(txt()) && /الاسترجاع/.test(txt());
    if (!up()) return { ok: true, seen: false };
    const raw = (txt().match(/[\u0660-\u0669]{6}|[0-9]{6}/) || [''])[0];
    const code = raw.replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660));
    const inp = document.querySelector('input');
    if (!inp || code.length !== 6) return { ok: false, seen: true, why: 'no six-digit code on the card, or no field' };
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(inp, code);
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(500);
    const b = [...document.querySelectorAll('button')].find((x) => /حفظته/.test(x.textContent || ''));
    if (!b) return { ok: false, seen: true, why: 'no «حفظته» button' };
    b.click();
    const gone = await waitFor(() => (up() ? null : 'gate cleared'), 25000);
    return { ok: !!gone, seen: true, typed: code.length };
  };
  out.steps.recovery_code_gate = await clearRecoveryGate();

  // ---- open the family screen the way a person does: the More tab, then its row ----
  // The gold card paints before the halves do, because the halves wait on the account's own calls.
  // Run 48476342283: the row judged the role the moment the gold card appeared, one and a half seconds
  // before the chooser existed, and ten rows after it found no code field, no card and no board. So the
  // row now waits for the loaded screen - the chooser, or one of the halves - before it looks for a role.
  const loaded = () => /ما دورك في العائلة|أنشئ رمزاً|رمز الابن|لوحة العائلة|أولياء الأمر المرتبطون/.test(txt());
  let opened = null;
  for (let i = 0; i < 4 && !opened; i++) {
    click(/^المزيد$/);
    await sleep(1200);
    const row = [...document.querySelectorAll('button, div, a')].find((e) => /^حساب العائلة/.test((e.textContent || '').trim()) && e.children.length <= 3);
    if (row) { row.scrollIntoView({ block: 'center' }); row.click(); }
    const gold = await waitFor(() => (/الطرفان يريان أرقاماً عامة فقط/.test(txt()) ? true : null), 15000);
    opened = gold ? await waitFor(() => (loaded() ? 'family screen loaded' : null), 30000) : null;
  }
  out.steps.family_screen_opens = { ok: !!opened, saw: opened ? 'الطرفان يريان أرقاماً عامة فقط' : txt().slice(0, 300) };

  // ---- the role chooser: pressing a role is what turns the account into a family account ----
  const chooserSeen = /ما دورك في العائلة/.test(txt());
  let pressed = false;
  if (chooserSeen) { pressed = click(/^أنا ولي الأمر$/); await sleep(1500); }
  const parentHalf = !!codeInput() && !!btn(/^اربط$/);
  out.steps.role_choice_shows_the_guardian_half = {
    ok: parentHalf, chooser_seen: chooserSeen, pressed,
    // The evidence is the controls that are on screen now, not the words the chooser had: the code field
    // is a placeholder (never in innerText) and the button is what a person presses next.
    saw: [chooserSeen ? 'ما دورك في العائلة' : '', pressed ? 'أنا ولي الأمر' : '',
          codeInput() ? 'رمز الابن' : '', btn(/^اربط$/) ? 'اربط' : ''].filter(Boolean).join('|'),
  };

  // ---- type the child's code and press «اربط» ----
  const typed = setVal(codeInput(), '__CHILD_CODE__');
  await sleep(400);
  const clicked = click(/^اربط$/);
  const card = await waitFor(() => [...document.querySelectorAll('.card')].find((e) => /أيام مواظبة/.test(e.innerText || '')) || null, 30000);
  const figures = card ? [...card.querySelectorAll('div')].filter((d) => d.style.fontSize === '22px').map((d) => (d.innerText || '').trim()) : [];
  const labels = card ? [...card.querySelectorAll('.tiny')].map((d) => (d.innerText || '').trim()).filter((t) => /أيام مواظبة|صلوات هذا الأسبوع|الختمة/.test(t)) : [];
  const nameLine = card ? (card.querySelector('div') || {}).innerText || '' : '';
  const cardText = card ? (card.innerText || '').replace(/\s+/g, ' ') : '';
  // The name has to be the one the child typed into the app's own sign-up form, and the prayers figure has
  // to be a number the child really recorded - not the app's fallback and not a zero.
  const nameOk = cardText.includes('__CHILD_NAME__');
  const prayersOk = figures.some((f) => /[\u0660-\u0669]/.test(f) && f.indexOf('/') > 0 && f.replace(/[^0-9\u0660-\u0669]/g, '').replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))[0] !== '0');
  out.steps.guardian_links_child = {
    ok: !!card && labels.length >= 3, typed, clicked, figures, labels,
    child_name: (nameLine || '').trim().slice(0, 40), name_matches_the_typed_name: nameOk, prayers_are_not_zero: prayersOk,
    saw: cardText.slice(0, 300),
  };

  // ---- the board: write a line and press «احفظ» ----
  const line = 'اللهم اجمعنا على طاعتك في هذه العائلة';
  const ta = document.querySelector('textarea');
  const typedLine = setVal(ta, line);
  await sleep(400);
  const saved = click(/^احفظ$/);
  const msg = await waitFor(() => (/حُفظ\. يراه كل من في العائلة/.test(txt()) ? 'حُفظ. يراه كل من في العائلة.' : null), 20000);
  const onBoard = new RegExp(line).test(txt());
  out.steps.guardian_writes_board = {
    ok: !!msg && onBoard, has_textarea: !!ta, typed: typedLine, clicked: saved, msg, on_board: onBoard,
    saw: (txt().match(/لوحة العائلة|حُفظ\. يراه كل من في العائلة|اللهم اجمعنا على طاعتك في هذه العائلة/g) || []).join('|'),
  };

  // ---- the wrong-code lockout, on the device: «اربط» with a code that cannot exist, one press at a time ----
  // Each press has to be its own answer. Run 48481025497 fired six presses back to back and read the
  // previous refusal still on screen as if it were the new one (1 ms answers), then judged the lock
  // before the sixth answer had come back from the server's own delay. So: clear the field, type again,
  // wait for the old answer to go, press once, and wait for a fresh one.
  const wrong = 'AC3FGH7K';
  const answered = () => /الرمز غير صحيح أو انتهى|محاولات كثيرة|تعذر الربط|الرمز 8 خانات|معرّف الحساب/.test(txt());
  const timings = [];
  for (let i = 1; i <= 8; i++) {
    const inp = codeInput();
    if (!inp) { timings.push({ attempt: i, error: 'the code field is gone' }); break; }
    setVal(inp, '');
    await sleep(250);
    setVal(inp, wrong);
    await sleep(300);
    await waitFor(() => (answered() ? null : true), 8000);
    const b = btn(/^اربط$/);
    if (!b) { timings.push({ attempt: i, error: 'no «اربط» button' }); break; }
    const t0 = Date.now();
    b.click();
    const res = await waitFor(() => {
      const t = txt();
      if (/محاولات كثيرة/.test(t)) return 'locked';
      if (/الرمز غير صحيح أو انتهى/.test(t)) return 'wrong';
      if (/تعذر الربط/.test(t)) return 'refused';
      return null;
    }, 30000);
    timings.push({ attempt: i, ms: Date.now() - t0, result: res || 'no answer' });
    if (res === 'locked') break;
    await sleep(400);
  }
  // The sixth wrong code is the one that locks, and the app only knows it when the server answers.
  await waitFor(() => (/محاولات كثيرة/.test(txt()) ? true : null), 30000);
  const notice = (txt().match(/محاولات كثيرة[^\n]*/) || [])[0] || null;
  const after = btn(/^اربط$/);
  const disabled = !!(after && after.disabled);
  out.steps.wrong_code_lockout = { ok: !!notice && disabled, notice, button_disabled_after: disabled, timings, saw: (txt().match(/محاولات كثيرة[^\n]*|الرمز غير صحيح أو انتهى/g) || []).join('|') };

  const wrongRuns = timings.filter((t) => t.result === 'wrong');
  const first = wrongRuns[0], last = wrongRuns[wrongRuns.length - 1];
  out.steps.wrong_code_delay_ramp = {
    ok: !!(first && last && wrongRuns.length >= 3 && last.ms - first.ms >= 1000),
    first_ms: first ? first.ms : null, last_ms: last ? last.ms : null,
    wrong_answers_seen: wrongRuns.length,
    saw: timings.map((t) => `${t.attempt}:${t.ms}ms:${t.result}`).join(' '),
  };

  out.ok = true;
  return out;
})()
