// Switches the account on the emulator the way a person does: the More tab, the «حسابي» row, «خروج»,
// then the app's own sign-in form. The family rows need two people on one device, and this is the only
// way this harness moves between them - no stored session is written by hand.
// __USER__ and __PASS__ are replaced by the run from the throwaway accounts it created.
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const txt = () => document.body.innerText || '';
  const want = '__USER__';
  // The app's own Supabase client stores the session under 'yaqeen.auth', not under the default
  // sb-<ref>-auth-token. Run 48481025497: the sign-in worked - the next row's screenshot shows the
  // child's own recovery card - and this row still failed because it looked in the wrong key.
  const session = () => {
    const k = Object.keys(localStorage).find((x) => x === 'yaqeen.auth' || /^sb-.*-auth-token$/.test(x));
    if (!k) return null;
    try { const v = JSON.parse(localStorage.getItem(k)); return (v && (v.session || v)) || null; } catch { return null; }
  };
  const email = () => { const s = session(); return (s && s.user && s.user.email) || null; };
  const formUp = () => !!document.querySelector('#yq-user');
  const waitFor = async (fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = fn(); if (v) return v; await sleep(400); } return null; };
  const click = (re) => {
    const b = [...document.querySelectorAll('button, .tab, a')].find((e) => !e.disabled && re.test((e.textContent || '').trim()));
    if (!b) return false;
    b.scrollIntoView({ block: 'center' }); b.click(); return true;
  };
  const out = { ok: false, want, steps: {} };
  if ((email() || '').toLowerCase().startsWith(want.toLowerCase())) {
    out.steps.already_signed_in = { ok: true, email: email() };
    out.ok = true; return out;
  }

  // ---- sign out from the account screen ----
  // The More list rows carry their subtitle inside the same button, so the account row reads
  // «حسابيMy account» and an exact-text match never found it: run 48476342283 never left the guardian's
  // session and the child's rows measured the guardian's screen. Match the label prefix instead, wait
  // for the account screen itself, then press «خروج».
  const rowByPrefix = (label) => {
    const r = [...document.querySelectorAll('button, .tab, a')].find((e) => !e.disabled && (e.textContent || '').trim().startsWith(label));
    if (!r) return false;
    r.scrollIntoView({ block: 'center' }); r.click(); return true;
  };
  const accountScreen = () => /زامن الآن|حذف حسابي|Sync now/.test(txt());
  let outDone = false;
  for (let i = 0; i < 4 && !outDone; i++) {
    click(/^المزيد$/); await sleep(1500);
    rowByPrefix('حسابي'); await sleep(1500);
    await waitFor(() => (accountScreen() ? true : null), 15000);
    const hit = click(/^خروج$/);
    if (hit) { outDone = !!(await waitFor(() => (!email() && formUp()) ? 'the sign-in form is up with no session' : null, 40000)); }
    if (!outDone) { await sleep(1500); }
  }
  out.steps.signed_out = { ok: !!outDone, account_screen: accountScreen(), saw: (txt().match(/خروج|زامن الآن|تسجيل الدخول|اسم المستخدم/g) || []).join('|') };

  // ---- sign in as the next account through the app's own form ----
  const wallUp = await waitFor(() => (formUp() ? true : null), 30000);
  if (!wallUp) { rowByPrefix('حسابي'); await waitFor(() => (formUp() ? true : null), 20000); }
  const u = document.querySelector('#yq-user');
  const p = document.querySelector('#yq-pw');
  const fill = (el, v) => { if (!el) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); return true; };
  const f1 = fill(u, want);
  const f2 = fill(p, '__PASS__');
  await sleep(500);
  const pressed = click(/دخول|Sign in|Login/);
  // The app finishes a sign-in with two extra round trips (recovery code), and a cold emulator took
  // longer than 90 s on api30 before; the row waits for the stored session, not for the form to close.
  const okEmail = await waitFor(() => { const e = email(); return e && e.toLowerCase().startsWith(want.toLowerCase()) ? e : null; }, 240000);
  out.steps.signed_in = {
    ok: !!okEmail, filled_user: f1, filled_pw: f2, pressed, email: okEmail,
    form_closed: !formUp(), recovery_card: /حفظته/.test(txt()),
    saw: okEmail ? 'the session now belongs to the account that was typed' : (txt().match(/اسم المستخدم|كلمة المرور|الرئيسية|دخول/g) || []).join('|'),
  };
  out.ok = !!(okEmail && outDone);
  return out;
})()
