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

  const step = window.__naiveStep || 'none';
  const USER = window.__naiveUser || 'zz_naive_111';
  const PASS = window.__naivePass || 'NaivePass12345';
  const out = { step, ok: true, screens: [] };
  const seen = (tag) => out.screens.push(snap(tag));

  // ---------------------------------------------------------------- 1 blind taps
  // ---------------------------------------------------------------- 0 guest choice
  // Until the guest choice is made the app renders AuthGate for EVERY route (App.tsx:647,
  // needsAuth = !guest && session.status !== 'in'). A pass that never chooses it measures the account
  // wall for every remaining step and calls it ten steps - run 51528819089 did exactly that.
  if (step === 'guest') {
    out.before = body().slice(0, 160);
    out.taps = [];
    for (let i = 0; i < 3; i++) {
      const t = click('التالي', 'Next');
      if (!t) break;
      out.taps.push(t);
      await W(1200);
    }
    const sk = click('تخطي', 'Skip');
    if (sk) { out.taps.push(sk); await W(1200); }
    out.guest = click('استخدم التطبيق بلا حساب', 'Use the app without an account');
    await W(2500);
    seen('after-guest');
    out.onWallAfter = /سكينة القلب في كل وقت/.test(body());
    out.result = out.guest ? 'chose-guest' : (out.onWallAfter ? 'STILL-ON-WALL' : 'already-past-wall');
  }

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

  // ---------------------------------------------------------------- 4 deny notifications
  if (step === 'notify') {
    // The permission dialog comes from scheduling an alert, not from a settings screen: ensurePermission()
    // is called by the prayer screen's «تشغيل التنبيهات» button (PrayerScreen.tsx:310, i18n
    // enableNotifications). Settings has no notification toggle by design, so the old route measured a
    // control the app does not have. Alerts are requested at the moment of use.
    out.route = go({ name: 'prayer' });
    await W(2000); seen('prayer');
    out.permissionBefore = window.Notification ? Notification.permission : 'no-Notification';
    out.tapToggle = click('تشغيل التنبيهات', 'تنبيهات الصلاة', 'التنبيهات');
    // the Android dialog is handled from the shell between this eval and the next
    await W(2500); seen('after-toggle');
    out.permissionAfter = window.Notification ? Notification.permission : 'no-Notification';
  }
  if (step === 'notify-after') {
    seen('settings-after-deny');
    out.settingsText = body();
    out.blockedCopy = (body().match(/[^.]{0,80}رفض التنبيهات[^.]{0,60}/) || [''])[0];
    out.toggleState = (() => { const f = find('تشغيل التنبيهات', 'التنبيهات مفعّلة', 'تنبيهات الصلاة'); return f ? label(f.el) : null; })();
  }

  // ---------------------------------------------------------------- 5 sign up in a hurry
  if (step === 'signup') {
    out.route = go({ name: 'account' });
    await W(2500); seen('account');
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
    out.submitFull = click('إنشاء الحساب', 'إنشاء', 'متابعة');
    await W(5000); seen('after-submit');
    out.codeModal = /كود الاسترجاع/.test(body());
    out.codeShown = (body().match(/\b\d{6}\b/) || [''])[0];
    out.signedIn = /حسابي|خروج/.test(body());
  }

  // ---------------------------------------------------------------- 5b try to leave the code modal
  if (step === 'codedismiss') {
    seen('code-modal-before');
    out.modalPresent = /كود الاسترجاع/.test(body());
    // a stray tap outside the card
    const card = document.querySelector('[role="dialog"] .card');
    if (card) {
      const r = card.getBoundingClientRect();
      const ev = (x, y) => document.elementFromPoint(x, y);
      const target = ev(Math.max(2, r.left - 10), Math.max(2, r.top - 10));
      if (target) target.click();
    }
    await W(1200); seen('after-outside-tap');
    out.modalAfterTap = /كود الاسترجاع/.test(body());
    out.saveButtonDisabled = (() => { const b = find('حفظته'); return b ? b.el.disabled : null; })();
  }
  if (step === 'codedismiss-after-back') {
    seen('after-back');
    out.modalAfterBack = /كود الاسترجاع/.test(body());
    out.stillSignedIn = /حسابي|خروج/.test(body());
  }

  // ---------------------------------------------------------------- where am I
  if (step === 'where') {
    seen('where');
    out.text = body().slice(0, 600);
    out.onOnboard = /أهلاً بك في يقين|اختر اللغة|حدد موقعك|طريقة حساب/.test(body());
    out.stepGuess = (body().match(/(أهلاً بك في يقين|اختر اللغة|حدد موقعك|طريقة حساب المواقيت)/) || [''])[0];
    out.signedIn = /حسابي|خروج/.test(body());
  }

  // ---------------------------------------------------------------- 7 sign out, typo
  if (step === 'signout') {
    out.route = go({ name: 'account' });
    await W(2500); seen('account');
    out.tapSignOut = click('خروج');
    await W(2500); seen('after-signout');
    out.signedOut = !/خروج/.test(body());
  }
  if (step === 'typo') {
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
    out.signedIn = /خروج|حسابي/.test(body());
  }

  // ---------------------------------------------------------------- 8 recovery with no code
  if (step === 'recovery') {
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
