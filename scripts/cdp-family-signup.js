// Creates an account the way a person does: the app's own sign-up form, with a first name typed into it
// during onboarding. The family rows need names that came from the app, because an account made over the
// API has an empty profile name and every card then shows the app's fallback («ابن/ابنة», «ولي أمر»).
// __FIRST__, __FAMILY__, __USER__, __PASS__ and __AGE__ ('minor' or 'adult') are replaced by the run.
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const txt = () => document.body.innerText || '';
  const btn = (re) => [...document.querySelectorAll('button')].find((b) => !b.disabled && re.test((b.textContent || '').trim())) || null;
  const click = (re) => { const b = btn(re); if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true; };
  const chip = (re) => {
    const c = [...document.querySelectorAll('button, .chip')].find((e) => re.test((e.textContent || '').trim()));
    if (!c) return false;
    c.scrollIntoView({ block: 'center' }); c.click(); return true;
  };
  const setVal = (sel, v) => {
    const el = document.querySelector(sel);
    if (!el) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  };
  const waitFor = async (fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = fn(); if (v) return v; await sleep(300); } return null; };
  const formUp = () => !!document.querySelector('#yq-user');
  const session = () => {
    const k = Object.keys(localStorage).find((x) => x === 'yaqeen.auth' || /^sb-.*-auth-token$/.test(x));
    if (!k) return null;
    try { const v = JSON.parse(localStorage.getItem(k)); return (v && (v.session || v)) || null; } catch { return null; }
  };
  const email = () => { const s = session(); return (s && s.user && s.user.email) || null; };
  const rowByPrefix = (label) => {
    const r = [...document.querySelectorAll('button, .tab, a')].find((e) => !e.disabled && (e.textContent || '').trim().startsWith(label));
    if (!r) return false;
    r.scrollIntoView({ block: 'center' }); r.click(); return true;
  };
  const out = { ok: false, want: '__USER__', steps: {} };

  // ---- leave whatever account the app is on ----
  let left = !email();
  for (let i = 0; i < 4 && !left; i++) {
    click(/^المزيد$/); await sleep(1200);
    rowByPrefix('حسابي'); await sleep(1500);
    if (click(/^خروج$/)) left = !!(await waitFor(() => (!email() && formUp()) ? true : null, 40000));
    if (!left) await sleep(1200);
  }
  out.steps.signed_out = { ok: !!left, saw: left ? 'the sign-in form is up with no session' : txt().slice(0, 200) };

  // ---- the app's own sign-up form ----
  if (!formUp()) { rowByPrefix('حسابي'); await waitFor(() => (formUp() ? true : null), 20000); }
  if (!document.querySelector('#yq-first')) { click(/^حساب جديد$/); await waitFor(() => (document.querySelector('#yq-first') ? true : null), 15000); }
  const firstOk = setVal('#yq-first', '__FIRST__');
  const ageOk = '__AGE__' === 'minor' ? chip(/^أقل من ١٨$/) : chip(/^٣٥.٤٤$/);
  let familyOk = true, genderOk = true, muslimOk = true;
  if ('__AGE__' !== 'minor') {
    familyOk = setVal('#yq-family', '__FAMILY__');
    genderOk = chip(/^ذكر$/);
    muslimOk = chip(/^مسلم \/ مسلمة$/);
  }
  const userOk = setVal('#yq-user', '__USER__');
  const passOk = setVal('#yq-pw', '__PASS__');
  await sleep(500);
  const pressed = click(/^إنشاء الحساب$/);
  out.steps.form_filled = {
    ok: !!firstOk && !!ageOk && !!userOk && !!passOk && !!pressed && familyOk && genderOk && muslimOk,
    first: firstOk, age: ageOk, family: familyOk, gender: genderOk, muslim: muslimOk, username: userOk, password: passOk, pressed,
    saw: 'first name typed into the app sign-up form, age chip pressed, form submitted',
  };

  // ---- the account exists when the app holds its session ----
  const okEmail = await waitFor(() => { const e = email(); return e && e.toLowerCase().startsWith('__USER__'.toLowerCase()) ? e : null; }, 240000);
  out.steps.account_created = { ok: !!okEmail, email: okEmail, saw: okEmail ? 'the session belongs to the account that was just typed' : txt().slice(0, 300) };

  // ---- the recovery code the app shows once, saved the way a person saves it ----
  // The card sits on top of the sign-up form and the account is not usable until it is answered, so the
  // run's own screen is the only place the code exists: it is read off the card and typed back.
  // The digits on the card are Arabic-Indic, and the code line is the first run of six of them; the first
  // version of this step matched with an escaped class that never matched them, so nothing was typed, the
  // card stayed up and every family row after it ran against a signed-out app (run 48485483145).
  // The card's own two lines, not just «حفظته»: run 48487300276 passed the card, the app went to its home
  // screen, and the step still judged the card up because the loose match found its words elsewhere.
  const gateUp = () => /كود الاسترجاع/.test(txt()) && /حفظته/.test(txt());
  const latin = (v) => (v || '').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660));
  const codeInput = () => {
    const ins = [...document.querySelectorAll('input')];
    return ins.find((i) => /الرقم/.test(i.placeholder || ''))
      || ins.find((i) => !i.id && i.type !== 'password' && i.type !== 'hidden')
      || null;
  };
  let gate = { ok: false, seen: false };
  const cardUp = await waitFor(() => (gateUp() ? true : null), 90000);
  if (cardUp) {
    gate.seen = true;
    const raw = (txt().match(/[٠-٩]{6}|[0-9]{6}/) || [''])[0];
    const code = latin(raw);
    const inp = codeInput();
    gate.found = { code: code, length: code.length, input: !!inp, placeholder: inp ? (inp.placeholder || '') : null };
    if (inp && code.length === 6) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(inp, code);
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(600);
      const b = [...document.querySelectorAll('button')].find((x) => /حفظته/.test(x.textContent || ''));
      if (b) {
        b.click();
        // gone is not enough: the app has to leave the sign-up screen for this account
        const done = await waitFor(() => (!gateUp() && email() ? true : null), 60000);
        gate = { ...gate, ok: !!done, typed: 6, diag: { card_up: gateUp(), session: !!email() } };
      }
    }
  }
  out.steps.recovery_saved = { ok: !!gate.ok, seen: !!gate.seen, typed: gate.typed || 0, found: gate.found || null, saw: gate.ok ? 'the recovery card is gone and the app holds this account session' : txt().slice(0, 300) };

  out.ok = !!(left && okEmail && gate.ok);
  return out;
})()
