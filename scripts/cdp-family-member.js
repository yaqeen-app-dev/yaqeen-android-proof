// The child's half of the family account, driven through the app's own buttons: the «المزيد» tab, the
// «حساب العائلة» row, the «أنا الابن أو البنت» role button, «أنشئ رمزاً», reading the guardian's name and
// three numbers, reading the guardian's board line, checking there is nothing here to write with, and
// then «إيقاف المشاركة» with its confirmation.
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const txt = () => document.body.innerText || '';
  const buttons = () => [...document.querySelectorAll('button')].filter((b) => (b.textContent || '').trim());
  const btn = (re) => buttons().find((b) => re.test((b.textContent || '').trim())) || null;
  const click = (re) => { const b = btn(re); if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true; };
  const waitFor = async (fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = fn(); if (v) return v; await sleep(250); } return null; };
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

  // The app can land on its intro carousel after a fresh sign-in, and it covers the family screen. It is
  // dismissed here before anything is read (run 48487300276: the intro was up, so the family screen was
  // never opened and the four member rows measured the welcome screen instead of the app).
  const introUp = () => /أهلاً بك في يقين/.test(txt()) && !/الرئيسية/.test(txt());
  let intro = { ok: true, seen: false };
  if (introUp()) {
    intro.seen = true;
    let cleared = false;
    for (let i = 0; i < 8 && !cleared; i++) {
      if (!click(/^تخطي$/)) click(/^التالي$/) || click(/^ابدأ$/);
      await sleep(1200);
      cleared = !introUp();
    }
    intro.ok = cleared;
  }
  out.steps.intro_cleared = intro;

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

  // ---- the child's role button ----
  const chooserSeen = /ما دورك في العائلة/.test(txt());
  let pressed = false;
  if (chooserSeen) { pressed = click(/^أنا الابن أو البنت$/); await sleep(1500); }
  const childHalf = !!btn(/^أنشئ رمزاً$/);
  out.steps.role_choice_shows_the_child_half = { ok: childHalf, chooser_seen: chooserSeen, pressed, saw: (txt().match(/ما دورك في العائلة|أنا الابن أو البنت|أنشئ رمزاً/g) || []).join('|') };

  // ---- the child makes a code on the device ----
  const made = click(/^أنشئ رمزاً$/);
  const codeEl = await waitFor(() => document.querySelector('[aria-label="الرمز"]'), 20000);
  const code = codeEl ? (codeEl.innerText || '').trim() : null;
  out.steps.child_makes_a_code = { ok: !!made && !!code && code.replace(/-/g, '').length === 8, clicked: made, code_len: code ? code.replace(/-/g, '').length : 0, saw: code ? 'a code is on screen' : txt().slice(-200) };

  // ---- the guardian the child is linked to, and the three numbers ----
  // The parents list arrives on its own call, a moment after the half is drawn. Run 48481025497 read
  // the block before it was there (and matched the whole screen instead), so the row waits for the
  // label this block alone carries, and then reads the parent's own card under it.
  await waitFor(() => (/أولياء الأمر المرتبطون/.test(txt()) ? true : null), 25000);
  const label = [...document.querySelectorAll('.tiny')].find((d) => (d.innerText || '').trim() === 'أولياء الأمر المرتبطون') || null;
  const parentBlock = label ? label.parentElement : null;
  const pfigures = parentBlock ? [...parentBlock.querySelectorAll('div')].filter((d) => d.style.fontSize === '22px').map((d) => (d.innerText || '').trim()) : [];
  const plabels = parentBlock ? [...parentBlock.querySelectorAll('.tiny')].map((d) => (d.innerText || '').trim()).filter((t) => t === 'أيام مواظبة' || t === 'صلوات هذا الأسبوع' || t === 'الختمة') : [];
  const blockText = parentBlock ? (parentBlock.innerText || '').replace(/\s+/g, ' ') : '';
  const nameOnly = parentBlock ? ((parentBlock.querySelector('div') || {}).innerText || '').trim().slice(0, 40) : '';
  // The guardian's name must be the one typed into the app's own sign-up form, and the prayers figure a
  // number the guardian really recorded.
  const nameOk = blockText.includes('__GUARD_NAME__');
  const prayersOk = pfigures.some((f) => f.indexOf('/') > 0 && f.replace(/[^0-9\u0660-\u0669]/g, '').replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))[0] !== '0');
  out.steps.member_sees_the_guardian = {
    ok: !!parentBlock && plabels.length >= 3, figures: pfigures, labels: plabels,
    guardian_name: nameOnly, name_matches_the_typed_name: nameOk, prayers_are_not_zero: prayersOk,
    saw: blockText.slice(0, 400),
  };

  // ---- the guardian's board line is readable, and there is nothing here to write with ----
  const line = 'اللهم اجمعنا على طاعتك في هذه العائلة';
  // The board arrives on its own call, after the halves are drawn, so the row waits for the line before it
  // judges the screen. Without the wait the "nothing to write with" half is true of a screen that has not
  // drawn the board at all, which would pass while measuring nothing (run 48490133645).
  const reads = !!(await waitFor(() => (new RegExp(line).test(txt()) ? true : null), 25000));
  const hasTextarea = !!document.querySelector('textarea');
  const hasSave = !!btn(/^احفظ$/);
  out.steps.member_reads_board_and_cannot_write = {
    ok: reads && !hasTextarea && !hasSave, line_on_screen: reads, textarea: hasTextarea, save_button: hasSave,
    saw: (txt().match(/لوحة العائلة|اللهم اجمعنا على طاعتك في هذه العائلة|احفظ/g) || []).join('|') || txt().slice(-200),
  };

  // ---- the child stops sharing, through the confirmation ----
  const first = click(/^إيقاف المشاركة$/);
  const confirmText = await waitFor(() => (/يوقف الأرقام فوراً/.test(txt()) ? 'confirmation on screen' : null), 15000);
  const yes = confirmText ? click(/^نعم، أوقف المشاركة مع/) : false;
  const gone = await waitFor(() => (/أولياء الأمر المرتبطون/.test(txt()) ? null : 'the linked-parents block is gone'), 30000);
  out.steps.member_stops_sharing = {
    ok: !!first && !!confirmText && yes && !!gone, clicked: first, confirm_seen: !!confirmText, confirmed: yes, gone: gone || null,
    // Recorded as they happened: by the end the confirmation and the block are both off screen, so
    // reading the screen here would leave the row with nothing to show (run 48481025497).
    saw: [first ? 'إيقاف المشاركة' : '', confirmText ? 'يوقف الأرقام فوراً' : '', gone ? 'gone' : ''].filter(Boolean).join('|'),
  };

  out.ok = true;
  return out;
})()
