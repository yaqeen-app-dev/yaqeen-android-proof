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
  // Whether the app arrived with a session at all: a full run leaves it on the settings screen and, in
  // two runs now, with no session, which the row has to survive instead of assuming it signed one out.
  out.steps.session_before = {
    had_session: !!email(),
    saw: email() ? 'the app held a session when the family rows started' : 'the app held no session when the family rows started',
  };

  // ---- the app's own sign-up form ----
  // Reaching the form is a step of its own, and it is not one click. Run 48505987145: this row signed the
  // run's account out, the panel came back with «حساب جديد» still disabled while the sign-out settled, the
  // single click did nothing, and the row then typed into fields that were not on the screen and waited four
  // minutes for an account it had never submitted. So the switch is retried until #yq-first is really there,
  // every field is read back after it is typed, and a form that never appears fails with the buttons that
  // were on the screen instead of a silent 240 s wait.
  const signupUp = () => !!document.querySelector('#yq-first');
  const buttonsOnScreen = () => [...document.querySelectorAll('button')].map((b) => (b.textContent || '').trim()).filter(Boolean).slice(0, 25);
  let reached = signupUp();
  for (let i = 0; i < 6 && !reached; i++) {
    if (!document.querySelector('#yq-user')) {
      // The account screen is reached from the More list: «حسابي» is a row there, not on the settings
      // screen the flow leaves the app on. Run 48524440245 clicked «حسابي» on the settings screen, found
      // nothing, and then spent five rounds clicking a «حساب جديد» that was not there either.
      if (!rowByPrefix('حسابي')) {
        click(/^المزيد$/);
        await sleep(1500);
        rowByPrefix('حسابي');
      }
      await waitFor(() => (document.querySelector('#yq-user') ? true : null), 10000);
    }
    if (document.querySelector('#yq-user') && !signupUp()) {
      click(/^حساب جديد$/);
      await waitFor(() => (signupUp() ? true : null), 6000);
    }
    reached = signupUp();
    if (!reached) await sleep(1500);
  }
  out.steps.signup_form = { ok: reached, seen: reached, buttons: reached ? [] : buttonsOnScreen() };
  if (!reached) {
    out.steps.form_filled = { ok: false, first: false, age: false, family: false, gender: false, muslim: false, username: false, password: false, pressed: false, saw: 'the sign-up form never appeared; buttons on screen: ' + buttonsOnScreen().join(' | ') };
    out.steps.account_created = { ok: false, email: null, saw: 'nothing was submitted, so no account can exist' };
    out.steps.recovery_saved = { ok: false, seen: false, typed: 0, tries: 0, codes: [], button_enabled: false, saw: 'nothing was submitted, so no recovery card can appear' };
    return out;
  }
  const setChecked = (sel, v) => {
    const ok = setVal(sel, v);
    const el = document.querySelector(sel);
    return !!(ok && el && el.value === v);
  };
  // A chip is a press on the app's own control, and the app reports the result itself: Chip renders
  // aria-pressed, so "pressed" means the control now says it is on, not that a click returned true.
  const chipOn = async (re) => {
    if (!chip(re)) return false;
    await sleep(400);
    const c = [...document.querySelectorAll('button')].find((b) => re.test((b.textContent || '').trim()));
    return !!(c && c.getAttribute('aria-pressed') === 'true');
  };
  const firstOk = setChecked('#yq-first', '__FIRST__');
  const ageOk = '__AGE__' === 'minor' ? await chipOn(/^أقل من ١٨$/) : await chipOn(/^٣٥.٤٤$/);
  let familyOk = true, genderOk = true, muslimOk = true;
  if ('__AGE__' !== 'minor') {
    familyOk = setChecked('#yq-family', '__FAMILY__');
    genderOk = await chipOn(/^ذكر$/);
    muslimOk = await chipOn(/^مسلم \/ مسلمة$/);
  }
  const userOk = setChecked('#yq-user', '__USER__');
  const passOk = setChecked('#yq-pw', '__PASS__');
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
  // The card sits on top of the sign-up form and the account is not usable until it is answered. The app
  // only enables «حفظته» when the typed digits match the card exactly, so a successful press is the app's
  // own proof that the code was read and typed right. The code is read off the card's own element rather
  // than the first six digits on the page, and re-read if the card re-issues one while the panel is up.
  const latin = (v) => (v || '').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660));
  const gateUp = () => /كود الاسترجاع/.test(txt()) && /حفظته/.test(txt());
  const cardCode = () => {
    const d = [...document.querySelectorAll('div')].find((e) => e.children.length === 0 && /^[٠-٩0-9]{6}$/.test((e.innerText || '').trim()));
    return d ? latin((d.innerText || '').trim()) : '';
  };
  const savedBtn = () => [...document.querySelectorAll('button')].find((x) => /حفظته/.test(x.textContent || '')) || null;
  const codeInput = () => {
    const ins = [...document.querySelectorAll('input')];
    return ins.find((i) => /الرقم/.test(i.placeholder || '')) || ins.find((i) => !i.id && i.type !== 'password' && i.type !== 'hidden') || null;
  };
  // The session the app itself keeps for the person (src/lib/sync.ts writes yaqeen.user.v1 when the card
  // is answered). The auth token can arrive a moment later, so this is what the step checks.
  const holdsThisAccount = () => {
    try {
      const u = JSON.parse(localStorage.getItem('yaqeen.user.v1') || 'null');
      return !!(u && JSON.stringify(u).toLowerCase().includes('__USER__'.toLowerCase()));
    } catch { return false; }
  };
  let gate = { ok: false, seen: false, tries: 0, codes: [] };
  if (await waitFor(() => (gateUp() ? true : null), 90000)) {
    gate.seen = true;
    for (let i = 0; i < 4 && !gate.ok; i++) {
      const code = cardCode();
      const inp = codeInput();
      gate.codes.push(code);
      if (code.length === 6 && inp) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(inp, code);
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        await sleep(700);
      }
      const b = savedBtn();
      gate.button_enabled = !!(b && !b.disabled);
      if (b && !b.disabled) {
        b.click();
        gate.tries += 1;
        gate.ok = !!(await waitFor(() => (!gateUp() && holdsThisAccount() ? true : null), 40000));
      } else {
        await sleep(1500);
      }
    }
  }
  out.steps.recovery_saved = {
    ok: !!gate.ok, seen: !!gate.seen, typed: gate.ok ? 6 : 0, tries: gate.tries,
    codes: gate.codes, button_enabled: !!gate.button_enabled,
    saw: gate.ok ? 'the recovery card is gone and the app holds this account session' : txt().slice(0, 300),
  };

  out.ok = !!(left && okEmail && gate.ok);
  return out;
})()
