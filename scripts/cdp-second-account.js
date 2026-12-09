(async () => {
  // QA pass 31/36: on one phone the second family member opened the first one's income and expenses, and
  // never saw the first-run intro. This drives the real sign-up flow twice on the same install: the first
  // account puts money in the budget, signs out, the second account signs up, and the row requires an
  // empty budget, the intro shown again, and no device-level key holding money-shaped data.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = { ok: false, phase: 'start', steps: [] };
  const log = (k, v) => out.steps.push(k + '=' + v);
  const txt = () => document.body.innerText || '';
  const go = (name, extra) => { try { window.__yaqeenGo({ name, ...(extra || {}) }); return true; } catch { return false; } };
  const byText = (re, sel) => Array.from(document.querySelectorAll(sel || 'button, .pill, .btn, a')).find((e) => re.test((e.textContent || '').trim()));
  const setInput = (el, v) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const fill = (id, v) => { const el = document.getElementById(id); if (!el) return false; setInput(el, v); return true; };
  const tap = async (re, sel) => { const el = byText(re, sel); if (!el) return false; el.click(); await wait(900); return true; };

  // The device-level keys that may hold money are none: anything outside the per-account store and the
  // named device keys that looks like a budget is a leak, whichever key it is.
  const moneyOffenders = () => {
    const bad = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || '';
      if (k.startsWith('yaqeen.settings.v1:')) continue;
      if (k.startsWith('yaqeen.device.')) continue;
      const v = localStorage.getItem(k) || '';
      if (/"income"|"saveGoal"|"lines"\s*:/.test(v)) bad.push(k);
    }
    return bad;
  };

  const signUp = async (user, pw) => {
    if (!go('account')) return 'no-account-screen';
    await wait(1200);
    // Run 48216015314: this row returned account1=no-signup-button on a device the harness had already
    // signed in. The account screen shows the signed-in profile, and AuthPanel only offers «حساب جديد»
    // while signed out. The row owns its starting state: if that button is missing, sign out and retry.
    if (!byText(/حساب جديد|Create account/)) {
      if (await tap(/خروج|Sign out|تسجيل الخروج/)) {
        await wait(1800);
        if (!go('account')) return 'no-account-screen';
        await wait(1200);
      }
    }
    if (!(await tap(/حساب جديد|Create account/))) return 'no-signup-button';
    await wait(600);
    fill('yq-first', 'ولد');
    fill('yq-family', 'تجربة');
    fill('yq-user', user);
    fill('yq-pw', pw);
    // The required chips: gender and muslim. Press the first of each group.
    const chips = Array.from(document.querySelectorAll('.pill, .chip, button'));
    const male = chips.find((c) => /^(ذكر|Male)$/.test((c.textContent || '').trim()));
    if (male) { male.click(); await wait(300); }
    const muslim = chips.find((c) => /^(مسلم|Muslim)$/.test((c.textContent || '').trim()));
    if (muslim) { muslim.click(); await wait(300); }
    if (!(await tap(/^إنشاء الحساب$|^Create account$/))) return 'no-submit';
    for (let i = 0; i < 20 && !/[0-9]{6}/.test(txt()); i++) await wait(700);
    const code = (txt().match(/\b([0-9]{6})\b/) || [])[1];
    if (!code) return 'no-recovery-code';
    const retype = Array.from(document.querySelectorAll('input')).find((i) => /مرة أخرى|again/i.test(i.placeholder || ''));
    if (!retype) return 'no-retype-field';
    setInput(retype, code);
    await wait(400);
    if (!(await tap(/حفظته، ابدأ|Saved it, start/))) return 'no-saved-button';
    for (let i = 0; i < 16 && !/ابدأ|Start/.test(txt()); i++) await wait(700);
    const intro = /اختر اللغة|Choose your language|حدد موقعك|Set your location/.test(txt());
    await tap(/^ابدأ$|^Start$/);
    await wait(1500);
    return intro ? 'ok' : 'no-intro';
  };

  const budgetEmpty = async () => {
    if (!go('budget')) return 'no-budget-screen';
    await wait(1500);
    const t = txt();
    return /لا مصاريف بعد|No expenses yet/.test(t) && /٥٬٠٠٠|5000/.test(t) === false ? 'empty' : 'has-data';
  };

  // ---- account one: create it, put money in the budget, sign out ----
  out.phase = 'account1';
  const one = await signUp('qa.leak1', 'Yaqeen-test-1');
  log('account1', one);
  if (one !== 'ok') { return out; return; }
  go('budget');
  await wait(1200);
  const income = document.querySelector('input[type="number"]');
  if (income) { setInput(income, '5000'); await wait(600); }
  log('account1_budget', /٥٬٠٠٠|5000/.test(txt()) ? 'set' : 'not-set');

  out.phase = 'signout';
  go('account');
  await wait(1200);
  const signedOut = await tap(/خروج|Sign out|تسجيل الخروج/);
  await wait(1500);
  log('signout', signedOut ? 'pressed' : 'no-button');
  if (!signedOut) { return out; return; }

  // ---- account two: create it, and it must open clean ----
  out.phase = 'account2';
  const two = await signUp('qa.leak2', 'Yaqeen-test-2');
  log('account2', two);
  // The session has to survive the code acknowledgement and reach the home screen, which is what four
  // QA reproductions said it did not (the account existed, yaqeen.user.v1 was null).
  log('session_after_ack2', localStorage.getItem('yaqeen.user.v1') ? 'in' : 'null');
  log('screen_after_ack2', /الصلاة القادمة|Next prayer|ورد اليوم/.test(txt()) ? 'home' : 'not-home');
  if (two !== 'ok') { return out; return; }

  out.phase = 'checks';
  log('budget2', await budgetEmpty());
  log('money_offenders', JSON.stringify(moneyOffenders()));
  const session = localStorage.getItem('yaqeen.user.v1');
  log('session', session ? 'in' : 'null');
  out.ok =
    out.steps.includes('account2=ok') &&
    out.steps.includes('budget2=empty') &&
    out.steps.includes('money_offenders=[]') &&
    out.steps.includes('session=in') &&
    out.steps.includes('account1_budget=set');
  return out;
})();
