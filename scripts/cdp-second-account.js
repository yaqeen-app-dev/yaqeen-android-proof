(async () => {
  // QA pass 31/36: on one phone the second family member opened the first one's income and expenses, and
  // never saw the first-run intro. This drives the real sign-up flow twice on the same install: the first
  // account puts money in the budget, signs out, the second account signs up, and the row requires an
  // empty budget, the home screen reached, and no device-level key holding money-shaped data.
  //
  // Three questions this row answers about itself (main's audit rule):
  //  1. Can it pass while measuring nothing? No: it must see a code card with six digits, retype them,
  //     reach the home screen, put 5000 in account one's budget and find it absent in account two.
  //  2. Does it own its starting state? Yes: it signs out if it opens signed in, and it restores the
  //     harness's own session on every exit path.
  //  3. Does what it looks for prove it is on the right screen? Only with a dump: so the row now records
  //     the page text, the buttons and the inputs at EVERY phase, pass or fail. Main, 07:55: a row that
  //     records evidence only on failure can only tell you what went wrong once you already know where to
  //     look, and this row has cost a night.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  // `dumps` is attached by reference, so every early return carries everything recorded up to that point.
  const dumps = [];
  const out = { ok: false, phase: 'start', steps: [], dumps };
  // This row signs out to create accounts, so it must put the harness's session back before it ends.
  // Run 48224084070: it signed out and stopped at account1, and every row after it measured the account
  // wall - voice-pick reported seen:["دخول","حساب جديد"] with onPrayer:false.
  const snap = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i) || '';
    if (k.startsWith('yaqeen.')) snap[k] = localStorage.getItem(k);
  }
  const restore = () => {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('yaqeen.') && !(k in snap)) localStorage.removeItem(k);
    }
    for (const k of Object.keys(snap)) localStorage.setItem(k, snap[k]);
  };
  const log = (k, v) => out.steps.push(k + '=' + v);
  const txt = () => document.body.innerText || '';
  const go = (name, extra) => { try { window.__yaqeenGo({ name, ...(extra || {}) }); return true; } catch { return false; } };
  const byText = (re, sel) => Array.from(document.querySelectorAll(sel || 'button, .pill, .btn, a')).find((e) => re.test((e.textContent || '').trim()));
  const setInput = (el, v) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  // A field shows the script of the screen, so its value may read ٥٠٠٠ where the row typed 5000. Compare
  // what the number is, not how it is drawn.
  const latinDigits = (v) => String(v == null ? '' : v).replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/\u066B/g, '.');
  const fill = (id, v) => { const el = document.getElementById(id); if (!el) return false; setInput(el, v); return true; };
  const tap = async (re, sel) => { const el = byText(re, sel); if (!el) return false; el.click(); await wait(900); return true; };
  // The whole evidence: what the page says, what can be pressed, what can be typed into.
  const snapScreen = (at) => {
    const buttons = Array.from(document.querySelectorAll('button, .btn, .pill'))
      .map((b) => (b.textContent || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    const inputs = Array.from(document.querySelectorAll('input')).map((i) => i.id || i.placeholder || i.type || 'input');
    dumps.push({ at, screen: txt().replace(/\s+/g, ' ').slice(0, 800), buttons: buttons.slice(0, 30), inputs: inputs.slice(0, 12) });
  };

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

  // Two different cards can stand where the code should be, and until now both came back as the single
  // word "no-recovery-code". src/ui/recoveryGate.tsx:75 shows the code; :56 shows «لم نتمكن من إنشاء كود
  // الاسترجاع الآن» when the server refused to mint one. They are different defects and the row says which.
  const codeCardFailed = () => /لم نتمكن من إنشاء كود|recovery code could not be created/i.test(txt());

  // If the app could not mint a code, the row asks the server itself with the session the app is holding,
  // so the artifact carries a status and a message instead of the word "null": an expired token, a
  // network failure and a server refusal need three different fixes and used to look identical.
  const probeCode = async () => {
    let tok = null;
    try { tok = JSON.parse(localStorage.getItem('yaqeen.auth') || '{}').access_token || null; } catch { tok = null; }
    const diag = (typeof window.__yaqeenCodeDiag === 'object' ? window.__yaqeenCodeDiag : null);
    if (!tok) return { hasToken: false, diag };
    const code = String(Math.floor(Math.random() * 1000000)).padStart(6, '0');
    try {
      const r = await fetch('https://hyzpqafzqhnabddbpsuh.supabase.co/rest/v1/rpc/set_recovery_code', {
        method: 'POST',
        headers: {
          apikey: 'sb_publishable_xDPoBNzljXcavPzX6Cwxhg_klUiT3uy',
          Authorization: 'Bearer ' + tok,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ p_code: code }),
      });
      const body = await r.text();
      return { hasToken: true, status: r.status, body: body.slice(0, 300), diag };
    } catch (e) {
      return { hasToken: true, status: 'fetch-failed', body: String(e), diag };
    }
  };

  // Pressing a required chip by an EXACT label is how this row spent a night failing: the Muslim chip reads
  // «مسلم / مسلمة» (src/lib/profile.ts:13) and the row looked for «مسلم», so the chip was never pressed, the
  // submit refused for a missing required answer, no card appeared and the row blamed the app.
  const pressChip = async (re) => {
    const el = Array.from(document.querySelectorAll('button, .chip, .pill'))
      .find((c) => re.test((c.textContent || '').replace(/\s+/g, ' ').trim()));
    if (!el) return false;
    el.click();
    await wait(400);
    return true;
  };

  const signUp = async (user, pw, tag) => {
    if (!go('account')) return 'no-account-screen';
    await wait(1200);
    snapScreen(tag + ':account');
    // Run 48216015314: this row returned account1=no-signup-button on a device the harness had already
    // signed in. The account screen shows the signed-in profile, and AuthPanel only offers «حساب جديد»
    // while signed out. The row owns its starting state: if that button is missing, sign out and retry.
    if (!byText(/حساب جديد|Create account/)) {
      if (await tap(/خروج|Sign out|تسجيل الخروج/)) {
        await wait(1800);
        if (!go('account')) return 'no-account-screen';
        await wait(1200);
        snapScreen(tag + ':account-after-signout');
      }
    }
    if (!(await tap(/حساب جديد|Create account/))) return 'no-signup-button';
    await wait(600);
    fill('yq-first', 'ولد');
    fill('yq-family', 'تجربة');
    fill('yq-user', user);
    fill('yq-pw', pw);
    // The required chips: gender and muslim. src/lib/profile.ts owns the labels.
    const gotGender = await pressChip(/^(ذكر|Male)$/);
    const gotMuslim = await pressChip(/^مسلم \/ مسلمة$|^Muslim$/);
    log(tag + '_chips', 'gender=' + (gotGender ? 'yes' : 'no') + ',muslim=' + (gotMuslim ? 'yes' : 'no'));
    snapScreen(tag + ':form-filled');
    // A missing required chip means the submit will refuse and no card will ever appear; say that here
    // rather than reporting the absence of a card as if the app had failed to make one.
    if (!gotGender || !gotMuslim) return 'no-required-chip';
    if (!(await tap(/^إنشاء الحساب$|^Create account$/))) return 'no-submit';
    // The recovery code is printed in Arabic-Indic digits since 1.0.27, and the retype field takes it
    // in either script, so the row has to read both - it waited for [0-9]{6} and never saw the code.
    // 30s, because a refused mint answers at once but a slow one does not.
    for (let i = 0; i < 43 && !/[0-9٠-٩]{6}/.test(txt()) && !codeCardFailed(); i++) await wait(700);
    snapScreen(tag + ':after-submit');
    if (codeCardFailed()) { out.codeProbe = await probeCode(); return 'code-card-failed'; }
    const raw = (txt().match(/([0-9٠-٩]{6})/) || [])[1] || '';
    const toLatin = (s) => s.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
    const code = toLatin(raw);
    if (!code) return 'no-recovery-code';
    const retype = Array.from(document.querySelectorAll('input')).find((i) => /مرة أخرى|again/i.test(i.placeholder || ''));
    if (!retype) return 'no-retype-field';
    setInput(retype, code);
    await wait(400);
    // 1.0.28 cut this button back to «حفظته» alone, with the instruction on the card.
    if (!(await tap(/^حفظته$|حفظته، ابدأ|Saved it/))) return 'no-saved-button';
    // What proves a signed-in session is the HOME screen, not the welcome carousel. Run 48243422828 (api30)
    // showed why the earlier expectation was wrong: after the code is acknowledged the app puts up the
    // welcome carousel for the new account (onboarded is seeded false per account, on purpose) and home
    // only appears once that carousel is dismissed. The row therefore drives it - Skip or Next until home -
    // and is satisfied only by home.
    for (let i = 0; i < 20 && !/الصلاة القادمة|Next prayer|ورد اليوم|أهلاً بك في يقين|Welcome to Yaqeen/.test(txt()); i++) await wait(700);
    snapScreen(tag + ':after-ack');
    log(tag + '_welcome', /أهلاً بك في يقين|Welcome to Yaqeen/.test(txt()) ? 'shown' : 'not-shown');
    for (let i = 0; i < 8; i++) {
      if (/الصلاة القادمة|Next prayer|ورد اليوم/.test(txt())) break;
      const moved = (await tap(/^تخطي$|^Skip$/)) || (await tap(/^التالي$|^Next$/)) || (await tap(/^ابدأ$|^Start$/));
      if (!moved) await wait(900);
    }
    snapScreen(tag + ':started');
    return /الصلاة القادمة|Next prayer|ورد اليوم/.test(txt()) ? 'ok' : 'no-home';
  };

  // An input's value never appears in innerText, so an empty-budget check that reads only the page text
  // cannot see money sitting in the income field. This one reads the field itself as well as the expenses
  // line, and returns both so the artifact says which half failed.
  // The budget income field is a NumberField since 1.0.44: a text field that shows the screen's script.
  // Selecting it by input[type=number] found nothing and reported the budget as "no-field" (run
  // 48337842161), which reads like an app fault. Its label is what identifies it in both languages.
  const incomeEl = () => [...document.querySelectorAll('input')].find((i) => ['الدخل الشهري', 'Monthly income'].includes(i.getAttribute('aria-label') || ''));
  const budgetState = async () => {
    if (!go('budget')) return { screen: 'no-budget-screen' };
    await wait(1500);
    const inc = incomeEl();
    return { screen: 'ok', val: inc ? inc.value : 'no-field', emptyText: /لا مصاريف بعد|No expenses yet/.test(txt()) };
  };

  // ---- account one: create it, put money in the budget, sign out ----
  // A fresh name each run: a fixed one collides with the account a previous run created, and the signup
  // then fails for a reason that has nothing to do with the app.
  const stamp = Date.now().toString(36);
  out.phase = 'account1';
  snapScreen('start');
  const one = await signUp('qa.leak1' + stamp, 'Yaqeen-test-1', 'account1');
  log('account1', one);
  if (one !== 'ok') { restore(); return out; }
  go('budget');
  await wait(1300);
  if (incomeEl()) { setInput(incomeEl(), '5000'); await wait(700); }
  const typedBack = incomeEl() ? incomeEl().value : 'no-field';
  // Leave the screen and come back: the money has to be saved, not just typed, or account two's empty
  // budget proves nothing at all.
  go('home');
  await wait(1200);
  go('budget');
  await wait(1400);
  const afterReturn = incomeEl() ? incomeEl().value : 'no-field';
  log('account1_budget', latinDigits(typedBack) === '5000' && latinDigits(afterReturn) === '5000' ? 'set' : 'not-set(' + typedBack + '/' + afterReturn + ')');
  snapScreen('account1:budget');

  out.phase = 'signout';
  go('account');
  await wait(1200);
  const signedOut = await tap(/خروج|Sign out|تسجيل الخروج/);
  await wait(1500);
  snapScreen('signed-out');
  log('signout', signedOut ? 'pressed' : 'no-button');
  if (!signedOut) { restore(); return out; }

  // ---- account two: create it, and it must open clean ----
  out.phase = 'account2';
  const two = await signUp('qa.leak2' + stamp, 'Yaqeen-test-2', 'account2');
  log('account2', two);
  // The session has to survive the code acknowledgement and reach the home screen, which is what four
  // QA reproductions said it did not (the account existed, yaqeen.user.v1 was null).
  log('session_after_ack2', localStorage.getItem('yaqeen.user.v1') ? 'in' : 'null');
  log('screen_after_ack2', /الصلاة القادمة|Next prayer|ورد اليوم/.test(txt()) ? 'home' : 'not-home');
  snapScreen('account2:end');
  if (two !== 'ok') { restore(); return out; }

  out.phase = 'checks';
  const b2 = await budgetState();
  // The budget field prints the script of the screen, so an empty second account reads «٠» here, not 0.
  // Run 48352027789 (1.0.49) failed this row with budget2=has-data(٠) and emptyText=true: the account was
  // empty and the row called a formatted zero "data" because it compared against the Latin string '0'. Read
  // the value as a number, not as glyphs. A real leak still fails: ٥٠٠٠ reads as 5000, which is not zero.
  const b2raw = latinDigits(b2.val).trim();
  const b2zero = b2raw !== '' && b2raw !== 'no-field' && Number.isFinite(Number(b2raw)) && Number(b2raw) === 0;
  log('budget2', b2.screen !== 'ok' ? b2.screen
    : (b2.emptyText && (b2raw === '' || b2zero) ? 'empty' : 'has-data(' + b2.val + ')'));
  log('budget2_detail', JSON.stringify(b2));
  log('money_offenders', JSON.stringify(moneyOffenders()));
  const session = localStorage.getItem('yaqeen.user.v1');
  log('session', session ? 'in' : 'null');
  snapScreen('checks:budget2');
  out.ok =
    out.steps.includes('account2=ok') &&
    out.steps.includes('budget2=empty') &&
    out.steps.includes('money_offenders=[]') &&
    out.steps.includes('session=in') &&
    out.steps.includes('account1_budget=set');
  restore(); return out;
})();
