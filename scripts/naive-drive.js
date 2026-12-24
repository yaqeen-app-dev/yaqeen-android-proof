// Naive-user pass driver. Runs inside the app's WebView through scripts/cdp-eval.mjs.
// The step name comes from window.__naiveStep, set by scripts/naive.sh in the eval immediately before
// this file is evaluated. Everything this file learns goes back in one object: the screen text and the
// buttons that were on screen before and after each action, so a run whose selector is wrong still
// comes back with the evidence needed to fix it instead of a bare ok:false.
//
// The pass this implements is written down in passes/naive-script-1.1.11.md. It is a scripted naive
// pass, not an observed person; it can find dead ends and wrong copy, not confusion.
(async () => {
  const W = (ms) => new Promise((r) => setTimeout(r, ms));
  const body = () => (document.body.innerText || '').replace(/\s+/g, ' ').trim();
  const btns = () => [...document.querySelectorAll('button')];
  const label = (b) => (b.textContent || '').replace(/\s+/g, ' ').trim();
  const snap = (tag) => ({
    tag,
    body: body().slice(0, 900),
    buttons: btns().map(label).filter(Boolean).slice(0, 30),
    inputs: [...document.querySelectorAll('input')].map((i) => `${i.id || i.type}:${i.placeholder || i.getAttribute('aria-label') || ''}`).slice(0, 12),
  });
  const find = (...want) => {
    for (const w of want) {
      const exact = btns().find((b) => label(b) === w);
      if (exact) return { el: exact, how: 'exact:' + w };
      const near = btns().filter((b) => label(b).includes(w)).sort((a, c) => label(a).length - label(c).length)[0];
      if (near) return { el: near, how: 'substring:' + w };
    }
    return null;
  };
  const click = (...want) => { const f = find(...want); if (!f) return null; f.el.click(); return f.how; };
  const go = (route) => { try { window.__yaqeenGo(route); return 'ok'; } catch (e) { return String(e).slice(0, 80); } };
  const waitFor = async (needle, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (body().includes(needle)) return true; await W(300); } return false; };
  const setVal = (el, v) => {
    if (!el) return false;
    const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  };
  const byId = (id) => document.getElementById(id);
  const primary = () => btns().find((b) => /primary/.test(b.className) && label(b));

  // Every route is gated behind AuthGate until the user signs in or taps «استخدم التطبيق بلا حساب»
  // (App.tsx, needsAuth). __yaqeenGo sets the view state and returns without error even when the gate
  // will render instead, so a step must check for the gate and get past it the way a person would, or it
  // measures the gate and calls it a screen. Run 1 did exactly that for steps 4 to 10.
  // A fresh install between steps puts the app back at the welcome screen, so a step that needs a screen
  // must first get through onboarding the way a person would. Run 51534157198's steps 7 to 10 measured the
  // welcome screen because they assumed the app was still past it: the measurement looked real and was not.
  const onOnboarding = () => /أهلاً بك في يقين/.test(body());
  const onboard = async () => {
    if (!onOnboarding()) return 'already-past';
    const taps = [];
    for (let i = 0; i < 4; i++) {
      const b = click('التالي');
      if (!b) break;
      taps.push(b);
      await W(900);
      if (!onOnboarding()) break;
      // the city step offers no «التالي»: its only way past is «تخطي», which also ends setup
      const sk = click('تخطي');
      if (sk) { taps.push(sk); await W(1200); break; }
    }
    if (onOnboarding()) { const sk = click('تخطي'); if (sk) taps.push(sk); await W(1200); }
    return taps.length ? taps.join('>') : 'no-taps-found';
  };

  const onWall = () => /حساب واحد لكل شيء|استخدم التطبيق بلا حساب/.test(body());
  const pastWall = async () => {
    if (!onWall()) return 'not-on-wall';
    const hit = click('استخدم التطبيق بلا حساب', 'بلا حساب');
    await W(1800);
    return hit || 'wall-with-no-guest-exit';
  };

  // Mount, then language. A WebView that has not mounted serves the static shell, whose body is the
  // manifest description in English; every selector misses and every step still "succeeds". And an app
  // rendering in English makes every Arabic selector miss even when it did mount. Both are recorded before
  // any step acts, so a run that measured nothing says so in its own output.
  const mounted = (() => {
    const t = (document.body && document.body.innerText || '').trim();
    return { ready: document.readyState, go: typeof window.__yaqeenGo, bodyLen: t.length, arabic: /[\u0600-\u06FF]/.test(t) };
  })();
  const step = window.__naiveStep || 'none';
  const USER = window.__naiveUser || 'zz_naive_111';
  const PASS = window.__naivePass || 'NaivePass12345';
  const out = { step, ok: true, mounted: mounted.go === 'function' && mounted.bodyLen > 0, shellBody: mounted.bodyLen < 200 && !mounted.arabic, arabic: mounted.arabic, screens: [] };
  const seen = (tag) => out.screens.push(snap(tag));

  // ---------------------------------------------------------------- 1 blind taps
  if (step === 'blind') {
    out.welcomeShown = await waitFor('أهلاً بك في يقين', 15000);
    seen('welcome');
    out.tapNext1 = click('التالي');
    await W(1400); seen('after-next-1');
    out.tapNext2 = click('التالي');
    await W(1600); seen('after-next-2-city');
    out.nextExistsOnCityStep = !!find('التالي');
    out.tapSkipOnCity = click('تخطي');
    await W(2200); seen('after-skip-city');
    out.landed = body().slice(0, 400);
  }

  // ---------------------------------------------------------------- 2 skip the city
  if (step === 'cityskip') {
    await waitFor('أهلاً بك في يقين', 15000);
    click('التالي'); await W(1200);
    click('التالي'); await W(1600);
    seen('city-step');
    out.cityStepText = body();
    out.offersNext = !!find('التالي');
    out.offersSkip = !!find('تخطي');
    out.tapSkip = click('تخطي');
    await W(2500); seen('after-skip');
    out.homeText = body().slice(0, 700);
    // what a stranger's first prayer time looks like: any time strings at all, and any city name
    out.timesOnScreen = (body().match(/\d{1,2}:\d{2}/g) || []).slice(0, 8);
    out.cityOnScreen = (body().match(/(القاهرة|مكة|المدينة|الرياض|مدينة|موقعي|My location)/g) || []).slice(0, 5);
  }

  // ---------------------------------------------------------------- 3 default method
  if (step === 'method') {
    await waitFor('أهلاً بك في يقين', 15000);
    click('التالي'); await W(1200);
    click('التالي'); await W(1600);
    seen('city-step');
    const pills = btns().filter((b) => label(b) && !/التالي|تخطي|استخدم|رجوع|ابدأ/.test(label(b)));
    out.cityPicked = pills[0] ? label(pills[0]) : null;
    if (pills[0]) { pills[0].click(); await W(2000); }
    seen('method-step');
    const active = btns().find((b) => b.getAttribute('aria-pressed') === 'true');
    out.defaultMethod = active ? label(active) : null;
    out.recommendation = (body().match(/اخترنا طريقة[^.]{0,120}/) || [''])[0];
    out.methodsOffered = btns().map(label).filter(Boolean).slice(0, 20);
    out.tapStart = click('ابدأ');
    await W(2500); seen('after-start');
    out.homeText = body().slice(0, 500);
  }

  // ---------------------------------------------------------------- 4 the account wall
  if (step === 'wall') {
    out.onboarded = await onboard();
    out.route = go({ name: 'settings' });
    await W(2000); seen('after-go-settings');
    out.wallShown = onWall();
    out.wallText = body().slice(0, 700);
    out.wallButtons = btns().map(label).filter(Boolean).slice(0, 20);
    out.guestExit = await pastWall();
    seen('after-guest-exit');
    out.reachedSettings = /تنبيهات|طريقة الحساب|المظهر/.test(body());
  }

  // ---------------------------------------------------------------- 4b deny notifications where they fire
  // POST_NOTIFICATIONS is requested by ensurePermission() when an alert is actually scheduled, not by a
  // toggle in Settings (there is no such toggle). So the naive move is: sign up for an alert on the prayer
  // screen, meet the Android dialog, deny it, and see what the app says.
  if (step === 'notify') {
    out.onboarded = await onboard();
    out.guest = await pastWall();
    out.route = go({ name: 'prayer' });
    await W(2500); seen('prayer');
    // No window.Notification in an Android WebView, so the permission is never read from the page: the
    // shell reads it from dumpsys before and after. The page is only asked whether a control was there.
    out.tapped = click('تنبيه', 'تذكير', 'إشعار', 'تشغيل');
    await W(3000); seen('after-alert-tap');
    out.alertControls = btns().map(label).filter((t) => /تنبيه|تذكير|إشعار/.test(t)).slice(0, 8);
    out.copy = body().slice(0, 800);
  }
  if (step === 'notify-after') {
    // The system dialog belongs to Android: the bridge cannot tap it, so a step that expects to is expecting
    // the wrong thing. The permission is set with pm grant/pm revoke by the shell, and this step asserts what
    // the app says once the answer is known. The shell reads the real state from dumpsys and decides.
    seen('settings-after-deny');
    out.text = body().slice(0, 900);
    out.blamesBrowser = /المتصفح رفض التنبيهات|Browser blocked/.test(body());
    out.offersSystemSettings = /إعدادات النظام|إعدادات الجهاز|settings/.test(body());
    out.claimsOn = /التنبيهات مفعّلة|Notifications on/.test(body());
    out.alertControlPresent = !!(find('تشغيل التنبيهات', 'تنبيهات الصلاة', 'التنبيهات'));
    // The verdict belongs to the shell: only it can read the permission state from dumpsys. This step
    // reports what the app says, and the shell checks it against what the permission actually is.
  }

  // ---------------------------------------------------------------- 5 sign up in a hurry
  if (step === 'signup') {
    out.onboarded = await onboard();
    // the wall IS where signup starts: a guest meets it on the first route he opens
    out.route = go({ name: 'account' });
    await W(2500); seen('account');
    out.wallShown = onWall();
    out.registerTab = click('إنشاء حساب', 'حساب جديد', 'تسجيل حساب');  // the ghost switch on the sign-in card
    await W(1500); seen('register-form');
    setVal(byId('yq-user'), USER);
    setVal(byId('yq-pw'), PASS);
    await W(300);
    out.submitIncomplete = click('إنشاء الحساب', 'إنشاء', 'متابعة');
    await W(2500); seen('after-incomplete-submit');
    out.incompleteMessage = (body().match(/أكمل[^.]{0,140}/) || [''])[0];
    // now fill the profile the way a person eventually would
    setVal(byId('yq-first'), 'زين');
    setVal(byId('yq-family'), 'تجربة');
    const gender = find('ذكر', 'male');
    if (gender) { gender.el.click(); await W(400); }
    const muslim = find('مسلم جديد', 'new Muslim', 'مسلم');
    if (muslim) { muslim.el.click(); await W(400); }
    seen('register-filled');
    // Record what the fields actually hold before the second submit. A field that looks filled and a field
    // React believes is filled are different things, and run 51583278523 could not tell them apart.
    out.filledValues = {
      first: (byId('yq-first') || {}).value || '',
      family: (byId('yq-family') || {}).value || '',
      user: (byId('yq-user') || {}).value || '',
      genderChipActive: [...document.querySelectorAll('.chips button, .chips [role="button"]')].filter((b) => /active|selected/.test(b.className || '') || b.getAttribute('aria-pressed') === 'true').map((b) => (b.textContent || '').trim()).slice(0, 4),
    };
    out.submitFull = click('إنشاء الحساب', 'إنشاء', 'متابعة');
    await W(5000); seen('after-submit');
    // And record what the app said after the second submit. Without this the pass could only infer why no
    // account appeared: run 51583278523 left "codeModal false" and nothing that named the reason, and the
    // reason was that the username it used was already taken by a run that had been cancelled mid-flight.
    out.messageAfterFull = (body().match(/أكمل[^.\n]{0,140}|مستخدم[^.\n]{0,80}|موجود[^.\n]{0,60}|تعذر[^.\n]{0,80}|خطأ[^.\n]{0,80}/) || [''])[0];
    out.codeModal = /كود الاسترجاع/.test(body());
    out.codeShown = (body().match(/\b\d{6}\b/) || [''])[0];
    // The session is the stored token, not the screen. A screen is not a session: "رجوع حسابي" is a
    // back-to-account button and it satisfies /حسابي/ without anyone being signed in, which is how two
    // of us concluded "signing out re-onboards" from a label. Record the screen reading separately.
    out.signedIn = (() => { try { const a = JSON.parse(localStorage.getItem('yaqeen.auth') || '{}'); return !!(a && (a.access_token || a.token)); } catch { return false; } })();
    out.signedInScreen = /حسابي|خروج/;
  }

  // ---------------------------------------------------------------- 5b try to leave the code modal
  if (step === 'codedismiss') {
    // The recovery-code card is a deliberate gate: its own copy says «اكتب الرقم مرة أخرى للتأكيد أنك حفظته.
    // لن تستطيع رؤيته بعد الآن». A tap outside it leaving it in place is the app being right, so this step
    // asserts the gate holds and the confirm field is there, rather than expecting the card to close.
    seen('code-modal-before');
    const card = document.querySelector('[role="dialog"] .card');
    const confirmField = [...document.querySelectorAll('input')].find((i) => /الرقم مرة أخرى|أعد كتابة كود الاسترجاع/.test((i.placeholder || '') + ' ' + (i.getAttribute('aria-label') || '')));
    out.cardPresent = /كود الاسترجاع/.test(body());
    out.confirmFieldPresent = !!confirmField;
    out.saveButtonDisabled = (() => { const b = find('حفظته'); return b ? b.el.disabled : null; })();
    if (card) {
      const r = card.getBoundingClientRect();
      const target = document.elementFromPoint(Math.max(2, r.left - 10), Math.max(2, r.top - 10));
      if (target) target.click();
    }
    await W(1200); seen('after-outside-tap');
    out.stillPresentAfterTap = /كود الاسترجاع/.test(body());
    out.ok = out.cardPresent === true && out.confirmFieldPresent === true && out.stillPresentAfterTap === true;
  }
  if (step === 'codedismiss-after-back') {
    seen('after-back');
    const confirmField = [...document.querySelectorAll('input')].find((i) => /الرقم مرة أخرى|أعد كتابة كود الاسترجاع/.test((i.placeholder || '') + ' ' + (i.getAttribute('aria-label') || '')));
    out.cardPresentAfterBack = /كود الاسترجاع/.test(body());
    out.confirmFieldAfterBack = !!confirmField;
    out.ok = out.cardPresentAfterBack === true && out.confirmFieldAfterBack === true;
  }

  // ---------------------------------------------------------------- where am I
  if (step === 'where') {
    seen('where');
    out.text = body().slice(0, 600);
    out.onOnboard = /أهلاً بك في يقين|اختر اللغة|حدد موقعك|طريقة حساب/.test(body());
    out.stepGuess = (body().match(/(أهلاً بك في يقين|اختر اللغة|حدد موقعك|طريقة حساب المواقيت)/) || [''])[0];
    // The session is the stored token, not the screen. A screen is not a session: "رجوع حسابي" is a
    // back-to-account button and it satisfies /حسابي/ without anyone being signed in, which is how two
    // of us concluded "signing out re-onboards" from a label. Record the screen reading separately.
    out.signedIn = (() => { try { const a = JSON.parse(localStorage.getItem('yaqeen.auth') || '{}'); return !!(a && (a.access_token || a.token)); } catch { return false; } })();
    out.signedInScreen = /حسابي|خروج/;
  }

  // ---------------------------------------------------------------- 7 sign out, typo
  if (step === 'signout') {
    out.onboarded = await onboard();
    out.wall = await pastWall();
    out.route = go({ name: 'account' });
    await W(2500); seen('account');
    out.tapSignOut = click('خروج');
    await W(2500); seen('after-signout');
    out.signedOut = !/خروج/.test(body());
  }
  if (step === 'typo') {
    out.onboarded = await onboard();
    seen('signin-screen');
    out.formPresent = !!(byId('yq-user') && byId('yq-pw'));
    setVal(byId('yq-user'), USER);
    setVal(byId('yq-pw'), PASS.slice(0, -1) + (PASS.slice(-1) === 'x' ? 'y' : 'x'));
    await W(300);
    out.submitTypo = click('دخول', 'تسجيل الدخول', 'متابعة') || (primary() ? 'primary' : null);
    if (out.submitTypo === 'primary') primary().click();
    await W(4000); seen('after-typo');
    out.typoMessage = body().slice(0, 400);
    setVal(byId('yq-pw'), PASS);
    await W(300);
    out.submitGood = click('دخول', 'تسجيل الدخول', 'متابعة') || (primary() ? 'primary' : null);
    if (out.submitGood === 'primary') primary().click();
    await W(5000); seen('after-good');
    // The session is the stored token, not the screen. A screen is not a session: "رجوع حسابي" is a
    // back-to-account button and it satisfies /حسابي/ without anyone being signed in, which is how two
    // of us concluded "signing out re-onboards" from a label. Record the screen reading separately.
    out.signedIn = (() => { try { const a = JSON.parse(localStorage.getItem('yaqeen.auth') || '{}'); return !!(a && (a.access_token || a.token)); } catch { return false; } })();
    out.signedInScreen = /خروج|حسابي/;
  }

  // ---------------------------------------------------------------- 8 recovery with no code
  if (step === 'recovery') {
    out.onboarded = await onboard();
    seen('before');
    out.tapLink = click('نسيت كلمة المرور');
    await W(1500); seen('recovery-card');
    out.cardText = body().slice(0, 900);
    out.saysWhatIfNoCode = /لا تملك|بلا كود|لم تحفظ|لم يكن لديك|no code|without a code/.test(body());
    setVal(byId('yq-user'), USER);
    const codeInput = [...document.querySelectorAll('input')].find((i) => (i.getAttribute('inputmode') === 'numeric' && i.maxLength === 6) || i.placeholder === '123456');
    out.codeFieldFound = !!codeInput;
    setVal(codeInput, '111222');
    const pw = [...document.querySelectorAll('input')].filter((i) => i.type === 'password' || i.id === 'yq-pw');
    if (pw.length) setVal(pw[pw.length - 1], 'NaivePass54321');
    await W(300);
    out.submit = click('استعادة', 'استعد', 'غيّر كلمة المرور', 'تغيير', 'حفظ') || (primary() ? 'primary' : null);
    if (out.submit === 'primary') primary().click();
    await W(5000); seen('after-wrong-code');
    out.reply = body().slice(0, 500);
  }

  // ---------------------------------------------------------------- 9 offline cold start
  if (step === 'offline') {
    seen('offline');
    out.text = body().slice(0, 700);
    out.hasShell = btns().length > 0;
    out.spinnerOnly = body().length < 40;
  }

  // ---------------------------------------------------------------- cleanup: delete the account
  if (step === 'cleanup') {
    out.onboarded = await onboard();
    out.wall = await pastWall();
    out.route = go({ name: 'account' });
    await W(2500); seen('account');
    out.tapDeleteEntry = click('حذف الحساب', 'احذف حسابي', 'حذف نهائي');
    await W(1500); seen('delete-section');
    const confirmInput = [...document.querySelectorAll('input')].find((i) => /DELETE/.test(i.placeholder || i.getAttribute('aria-label') || ''));
    out.confirmFieldFound = !!confirmInput;
    setVal(confirmInput, 'DELETE');
    await W(500);
    out.tapDelete = click('احذف نهائياً');
    await W(5000); seen('after-delete');
    out.deletedCopy = (body().match(/تم حذف حسابك|تعذر الحذف[^.]{0,40}/) || [''])[0];
  }

  return out;
})()
