// The browser rows that were still open after the family block and the numbers lab: the shell and
// navigation rows, the session pair, the twelve-hour clock, and the rows whose device proof typed into a
// field or read a painted word.
//   node scripts/pw-left-rows.mjs [baseUrl]
// Each row prints {row, ok, evidence}. A pass here is a pass in Chrome on the built web app.
import fs from 'node:fs';
import { chromium } from 'playwright';
const base = process.argv[2] ?? process.env.BASE_URL ?? 'http://127.0.0.1:4181';
const out = process.argv[3] ?? '/tmp/pw-left';
fs.mkdirSync(out, { recursive: true });
try { fs.writeFileSync(out + '/results.jsonl', ''); } catch {}
const cred = JSON.parse(fs.readFileSync('/tmp/ci-account.json', 'utf8'));
const results = [];
const add = (row, ok, evidence) => {
  const rec = { row, ok: !!ok, evidence: String(evidence).slice(0, 400) };
  results.push(rec);
  // written as each row lands, so a run cut short still leaves every row it proved
  try { fs.appendFileSync(out + '/results.jsonl', JSON.stringify(rec) + '\n'); } catch {}
};

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  locale: 'ar-EG',
  timezoneId: 'Africa/Cairo',
  isMobile: true,
  hasTouch: true,
  userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 160)));
const text = () => page.evaluate(() => (document.body.innerText || '').replace(/\s+/g, ' ').trim());
const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const snap = async (label) => { await page.screenshot({ path: `${out}/${label}.png` }); };
const has = async (re) => re.test(await text());
// A real press: find the control by its own visible words (the list items carry a trailing chevron),
// mark it, then click it with Playwright's own mouse press so the app sees a pointer event.
const press = async (re, waitMs = 1200) => {
  const found = await page.evaluate((src) => {
    const rx = new RegExp(src);
    const els = [...document.querySelectorAll('button, a, [role=button], .item, .pill, .tab, .nav-item')];
    const el = els.find((e) => rx.test((e.textContent || '').replace(/\s+/g, ' ').replace(/\u203a+/g, '').trim()));
    if (!el) return false;
    document.querySelectorAll('[data-yqrow]').forEach((x) => x.removeAttribute('data-yqrow'));
    el.setAttribute('data-yqrow', '1');
    el.scrollIntoView({ block: 'center' });
    return true;
  }, re.source);
  if (!found) return false;
  try { await page.locator('[data-yqrow="1"]').click({ timeout: 6000 }); } catch { return false; }
  await page.waitForTimeout(waitMs);
  return true;
};
// Back to home from wherever the last row left the app: the tab if it is there, else the screen's own
// back button, and only then the tour seam.
const goHome = async () => {
  for (let i = 0; i < 4; i++) {
    if (await press(/^الرئيسية$/, 700)) return 'tab';
    if (!(await press(/^رجوع$/, 700))) break;
  }
  await page.evaluate(() => { try { window.__yaqeenGo({ name: 'home' }); } catch {} });
  await page.waitForTimeout(1200);
  return 'seam';
};
const goto = async (path = '/?tour=1') => {
  await page.goto(base + path, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
};

// ---------------------------------------------------------------- fresh store: no seed at all
await goto('/?tour=1');
const first = await page.evaluate(() => ({
  lang: document.documentElement.lang || '',
  body: (document.body.innerText || '').replace(/\s+/g, ' ').trim(),
  textNodes: [...document.querySelectorAll('body *')].filter((e) => e.children.length === 0 && (e.textContent || '').trim()).length,
  buttons: [...document.querySelectorAll('button')].map((b) => (b.textContent || '').trim()).filter(Boolean).slice(0, 8),
}));
await snap('01-fresh');
add('app_opens_in_the_phones_language',
  (first.lang === 'ar' || /أهلاً بك في يقين|الرئيسية/.test(first.body)) && /[\u0600-\u06FF]/.test(first.body),
  `lang="${first.lang}" text "${first.body.slice(0, 140)}"`);
const firstText = { nodes: first.textNodes, chars: first.body.length, sample: first.body.slice(0, 80) };

// ---------------------------------------------------------------- the first-run wizard, by its own buttons
const walk = async () => {
  const prefs = [/^القاهرة$/, /^الهيئة المصرية العامة للمساحة$/, /^شافعي$/, /^الجمهور$/, /^لاحقاً$/, /^لاحقا$/, /^لا$/];
  for (let i = 0; i < 16; i++) {
    const st = await page.evaluate((src) => {
      if (document.querySelector('#yq-user')) return { k: 'auth' };
      const re = src.map((x) => new RegExp(x));
      const bs = [...document.querySelectorAll('button')].filter((x) => !x.disabled);
      const n = bs.find((x) => /^(التالي|ابدأ|تخطي|Skip|Next|Start|متابعة)$/.test((x.textContent || '').trim()));
      if (n) { n.click(); return { k: 'next' }; }
      for (const r of re) { const c = bs.find((x) => r.test((x.textContent || '').trim())); if (c) { c.click(); return { k: 'chip' }; } }
      return { k: 'stuck', t: bs.map((x) => (x.textContent || '').trim()).slice(0, 6).join('/') };
    }, prefs.map(String).map((s) => s.replace(/^\//, '').replace(/\/$/, '')));
    if (st.k === 'auth') return 'auth';
    if (st.k === 'stuck') return 'stuck:' + st.t;
    await page.waitForTimeout(1100);
  }
  return 'timeout';
};
const walked = await walk();
await snap('02-wizard');

// ---------------------------------------------------------------- sign_in, through the app's own form
let signIn = { ok: false, why: 'no form' };
if (await page.locator('#yq-user').count()) {
  await page.fill('#yq-user', cred.username);
  await page.fill('#yq-pw', cred.password);
  await snap('03-signin-form');
  const pressed = await press(/دخول|Sign in|Login/, 1500);
  for (let i = 0; i < 10; i++) {
    const card = page.locator('button').filter({ hasText: /حفظته|Saved it|احفظه/ });
    if (await card.count()) { try { await card.first().click({ timeout: 3000 }); } catch {} }
    await page.waitForTimeout(1000);
    const done = await page.evaluate(() => {
      const raw = localStorage.getItem('yaqeen.auth');
      let uid = null;
      try { const v = JSON.parse(raw || 'null'); const s = (v && (v.session || v)) || null; uid = s && s.user ? String(s.user.id).slice(0, 8) : null; } catch {}
      return { uid, body: (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 80) };
    });
    if (done.uid) { signIn = { ok: true, uid: done.uid, screen: done.body }; break; }
    signIn = { ok: false, why: `pressed=${pressed} uid=${done.uid} body=${done.body}` };
  }
}
await snap('04-after-signin');
add('sign_in', signIn.ok, signIn.ok ? `the app's own form signed in and stored the session: user ${signIn.uid}, screen "${signIn.screen}"` : `not signed in: ${signIn.why}`);

// ---------------------------------------------------------------- intro_dismissed_after_sign_in
const dismiss = async () => {
  // The card is dismissed when the tab bar is behind it, not when a skip button is momentarily absent:
  // between two cards the buttons can be gone for a frame, and stopping there left the card up and the
  // account's own onboarded flag unwritten, so it came back on the next load.
  const r = await page.evaluate(async () => {
    const wait = (ms) => new Promise((x) => setTimeout(x, ms));
    const btns = () => [...document.querySelectorAll('button')];
    const lab = (b) => (b.textContent || '').trim();
    const tabs = () => btns().filter((b) => /^(الرئيسية|القرآن|الصلاة|الأذكار|المزيد)$/.test(lab(b))).length;
    const skip = () => btns().find((b) => /^(تخطي|Skip)$/.test(lab(b)));
    const next = () => btns().find((b) => /^(التالي|Next)$/.test(lab(b)));
    const seen = [];
    for (let i = 0; i < 14; i++) {
      if (tabs() >= 3) break;
      const t = skip() || next();
      if (!t) { await wait(700); continue; }
      seen.push(lab(t));
      t.click();
      await wait(1100);
    }
    return { ok: tabs() >= 3, tries: seen.length, seen, tabs: tabs(), body: (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 120) };
  });
  await page.waitForTimeout(800);
  return r;
};
const d1 = await dismiss();
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3500);
const d2 = await page.evaluate(() => {
  const bs = [...document.querySelectorAll('button')].map((b) => (b.textContent || '').trim());
  return { carousel: bs.some((b) => /^(تخطي|Skip|التالي|Next)$/.test(b)), tabs: bs.filter((b) => /^(الرئيسية|القرآن|الصلاة|المزيد)$/.test(b)), body: (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 100) };
});
await snap('05-after-intro-reload');
add('intro_dismissed_after_sign_in', d1.ok && !d2.carousel && d2.tabs.length >= 3,
  `card gone after ${d1.tries} press(es) ${JSON.stringify(d1.seen)}; after a reload carousel=${d2.carousel}, tab bar ${JSON.stringify(d2.tabs)}`);

// ---------------------------------------------------------------- session pair, read the way cdp-session.js reads it
const readSession = () => page.evaluate(() => {
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && (k.startsWith('sb-') || k.startsWith('yaqeen.'))) keys.push(k); }
  const authKey = keys.find((k) => k === 'yaqeen.auth' || /^sb-.*-auth-token/.test(k)) || null;
  let authUser = null;
  if (authKey) { try { const v = JSON.parse(localStorage.getItem(authKey) || 'null'); const s = (v && (v.session || v)) || null; authUser = s && s.user ? String(s.user.id).slice(0, 8) : null; } catch { authUser = 'unreadable'; } }
  const body = document.body.innerText || '';
  return { authKey: !!authKey, authUser, onSignInForm: /كلمة المرور \(مطلوبة/.test(body), lang: localStorage.getItem('yaqeen.device.lang'), accountStores: keys.filter((k) => k.startsWith('yaqeen.settings.v1')) };
});
const before = await readSession();
add('session_before_the_language_step', before.authKey && before.authUser && !before.onSignInForm,
  `authKey=${before.authKey} user=${before.authUser} onSignInForm=${before.onSignInForm} stores=${before.accountStores.length}`);

// the language gate: write fr into both stores, reload, read what the app actually runs in
await page.evaluate(() => {
  const backup = { device: localStorage.getItem('yaqeen.device.lang'), accounts: {} };
  localStorage.setItem('yaqeen.device.lang', 'fr');
  for (const k of Object.keys(localStorage)) {
    if (!k.startsWith('yaqeen.settings.v1')) continue;
    try { const v = JSON.parse(localStorage.getItem(k) || '{}'); backup.accounts[k] = localStorage.getItem(k); v.lang = 'fr'; localStorage.setItem(k, JSON.stringify(v)); } catch {}
  }
  localStorage.setItem('qa20.langBackup', JSON.stringify(backup));
});
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(4000);
const langRead = await page.evaluate(() => {
  const lang = document.documentElement.lang || '';
  const body = document.body.innerText || '';
  return { lang, french: /Réglages|Paramètres|Prière|Coran|Famille|Enregistrer/.test(body), sample: body.replace(/\s+/g, ' ').slice(0, 120) };
});
add('lang_gate_refuses_a_stored_french (same gate the session pair straddles)', (langRead.lang === 'ar' || langRead.lang === 'en') && !langRead.french,
  `lang="${langRead.lang}" frenchVisible=${langRead.french} screen "${langRead.sample}"`);
const after = await readSession();
add('session_after_the_language_step', after.authKey && after.authUser && !after.onSignInForm && after.authUser === before.authUser,
  `authKey=${after.authKey} user=${after.authUser} (was ${before.authUser}) onSignInForm=${after.onSignInForm}`);
// put the language back so the Arabic taps below find the screens they expect
await page.evaluate(() => {
  const b = JSON.parse(localStorage.getItem('qa20.langBackup') || 'null');
  if (b) { if (b.device) localStorage.setItem('yaqeen.device.lang', b.device); else localStorage.removeItem('yaqeen.device.lang'); for (const [k, raw] of Object.entries(b.accounts || {})) localStorage.setItem(k, String(raw)); localStorage.removeItem('qa20.langBackup'); }
});
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3500);
await dismiss();

// ---------------------------------------------------------------- home_screen
const homeText = await text();
const homeNodes = await page.evaluate(() => ({
  nodes: [...document.querySelectorAll('body *')].filter((e) => e.children.length === 0 && (e.textContent || '').trim()).length,
  arabic: [...document.querySelectorAll('body *')].filter((e) => e.children.length === 0 && /[\u0600-\u06FF]/.test(e.textContent || '')).length,
}));
await snap('06-home');
add('home_screen', /الرئيسية/.test(homeText), `home reads "${homeText.slice(0, 140)}"`);
add('app_text_visible', homeNodes.arabic > 25 && homeText.length > 200,
  `the signed-in home draws ${homeNodes.arabic} separate Arabic text blocks (${homeNodes.nodes} leaf text nodes, ${homeText.length} chars); the first screen before sign-in drew ${firstText.nodes} in ${firstText.chars} chars, "${firstText.sample}"`);

// ---------------------------------------------------------------- the twelve-hour clock, off the home screen
// Wait for the times to be drawn before reading them. On api30 the reload above comes back in ~3.5s and the
// cold start took ~10s, so this probe read a home screen whose times were still being computed and reported
// "0 times with a meridiem" while the very next probe on the same run read a real time. The row measures the
// clock's format, not how fast the phone computes it, so it owns its starting state here.
// Go home first: the mood row above leaves the app on the wellbeing screen, and this probe then read that
// screen's text and found no times at all ("0 times with a meridiem"). A row that measures the home
// screen's clock has to be on the home screen.
await page.evaluate(() => window.__yaqeenGo({ name: 'home' }));
await page.waitForTimeout(600);
await page.waitForFunction(
  () => /([0-9\u0660-\u0669]{2}):([0-9\u0660-\u0669]{2})\s*(am|pm|AM|PM|\u0635|\u0645)/.test(document.body.innerText || ''),
  null, { timeout: 25000 },
).catch(() => {});
const clock = await page.evaluate(() => {
  const t = (document.body.innerText || '').replace(/\s+/g, ' ');
  const re = /([0-9\u0660-\u0669]{2}):([0-9\u0660-\u0669]{2})\s*(am|pm|AM|PM|ص|م)/g;
  const found = [...t.matchAll(re)].map((m) => m[1] + ':' + m[2] + ' ' + m[3]);
  return { found, zero: found.filter((x) => /^(00|٠٠):/.test(x)) };
});
add('prayer_times_use_a_real_twelve_hour_clock', clock.found.length >= 4 && clock.zero.length === 0,
  `${clock.found.length} times with a meridiem: ${clock.found.join(' ')}; zero-hour ${JSON.stringify(clock.zero)}`);

// ---------------------------------------------------------------- navigation rows, pressed by their own labels
const navRow = async (label, re, row, label2) => {
  await goHome();
  const pressed = await press(label);
  await page.waitForTimeout(1800);
  const t = await text();
  await snap(row);
  add(row, pressed && re.test(t), `pressed ${String(label)} → ${pressed}, screen "${t.slice(0, 150)}"`);
  return t;
};
await navRow(/^القرآن$/, /الفاتحة/, 'open_quran');
const moreText = await navRow(/^المزيد$/, /الاستماع للقرآن/, 'open_more');

// everything below hangs off the more list
const fromMore = async (item, re, row, extraWait = 2200) => {
  await press(/^المزيد$/, 1000);
  await page.waitForTimeout(1000);
  const okItem = await press(item);
  await page.waitForTimeout(extraWait);
  const t = await text();
  await snap(row);
  add(row, okItem && re.test(t), `more → ${String(item)} (pressed ${okItem}) → "${t.slice(0, 160)}"`);
  return t;
};
const listenText = await fromMore(/الاستماع للقرآن/, /الاستماع والتحميل/, 'open_listen');
// listen_has_mp3quran: the row is "scroll until the mp3quran line is on the screen"
let mp = false;
for (let i = 0; i < 8 && !mp; i++) {
  mp = /mp3quran/i.test(await text());
  if (!mp) { await page.mouse.wheel(0, 900); await page.waitForTimeout(700); }
}
await snap('listen_mp3quran');
add('listen_has_mp3quran', mp, `mp3quran line found by scrolling the listen screen (opened: "${listenText.slice(0, 90)}")`);

await fromMore(/قرّاء العالم/, /متاح في القارئ[\s\S]*الرخصة قيد الفحص|الرخصة قيد الفحص/, 'reciters_licence_words');
await fromMore(/مسجدي: مواعيد الجماعة/, /صامتاً وقت الجماعة/, 'open_my_mosque');
await fromMore(/متابعة الصلاة/, /وسوم صلوات اليوم/, 'prayer_tags_screen');
await fromMore(/ركن الصغار/, /اضغط الخطوات/, 'kids_wudu_seven_steps');

// zakat_negative_explained: type a negative amount and the screen must explain it
await press(/^المزيد$/, 1000);
const zOpen = await press(/حاسبة الزكاة/, 2200);
await page.waitForTimeout(2000);
let zakat = { ok: false, why: 'screen did not open' };
if (zOpen) {
  const field = page.locator('input').first();
  if (await field.count()) {
    await field.click();
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Backspace');
    // A phone commits the typed token as one insertion (that is what the device row does with
    // `input text`), so the field gets one change event carrying "-5000". Key by key the app clears the
    // field on the bare minus and the following digits are no longer negative, which is a different path.
    await page.keyboard.insertText('-5000');
    await page.waitForTimeout(1500);
    const t = await text();
    const shown = await field.inputValue();
    zakat = { ok: /سالب/.test(t), shown, t: t.slice(0, 160) };
  }
}
await snap('zakat-negative');
add('zakat_negative_explained', zakat.ok, zakat.ok ? `typed -5000 (field shows "${zakat.shown}"), screen "${zakat.t}"` : `typed -5000, no explanation found: ${JSON.stringify(zakat)}`);

// tasbeeh_counts: the counter is the ring itself; a real mouse press at its box is what a finger does
await goHome();
await press(/^المزيد$/, 1000);
const tasOpen = await press(/^المسبحة$/, 1800);
let tas = { ok: false, why: 'no tasbih' };
if (tasOpen) {
  const num = (t) => Number(String(t).replace(/[\u0660-\u0669]/g, (d) => String('\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669'.indexOf(d))).trim());
  const readCount = () => page.evaluate(() => ({
    core: document.querySelector('.tasbih-core')?.textContent ?? '',
    line: [...document.querySelectorAll('.tiny')].map((e) => e.textContent).find((t) => t && t.includes('/')) ?? '',
  }));
  const box = await page.locator('.tasbih-stage').boundingBox();
  const before = await readCount();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(600);
  const after1 = await readCount();
  await snap('tasbih-after-one');
  const arabicIndic = /^[\u0660-\u0669]+$/;
  tas = { ok: num(after1.core) === num(before.core) + 1 && num(after1.core) === num((after1.line.split('/')[0] || '').trim()) && arabicIndic.test(after1.core.trim()), before, after1 };
}
add('tasbeeh_counts', tas.ok, tas.ok
  ? `one press on the ring took the count ${tas.before.core.trim()} → ${tas.after1.core.trim()}, and the line beside it reads "${tas.after1.line.trim()}"`
  : JSON.stringify(tas).slice(0, 300));

// budget_amount_accepts_a_fraction_typed_on_the_device: real keystrokes into the amount field
let bud = { ok: false, why: 'no amount field' };
await press(/^المزيد$/, 1000);
let budOpen = await press(/ميزانية الشهر/, 2000);
if (!budOpen) { await goHome(); await press(/^المزيد$/, 1000); budOpen = await press(/ميزانية الشهر/, 2000); }
if (!budOpen) { await page.evaluate(() => window.__yaqeenGo({ name: 'budget' })); await page.waitForTimeout(1800); budOpen = 'seam'; }
{
  const field = page.locator('input[aria-label="المبلغ"]').first();
  if (await field.count()) {
    await field.click();
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('12.5', { delay: 120 });
    await page.waitForTimeout(1200);
    const shown = await field.inputValue();
    const inputmode = await field.getAttribute('inputmode');
    await snap('budget-fraction');
    bud = { ok: shown === '١٢٫٥' || shown === '12.5' || shown === '١٢.٥', shown, inputmode, opened: budOpen };
  }
}
add('budget_amount_accepts_a_fraction_typed_on_the_device', bud.ok,
  bud.ok ? `typed 12.5 with real keys, the field draws "${bud.shown}" (inputmode ${bud.inputmode})` : JSON.stringify(bud).slice(0, 300));

// app_survives_background: a second tab takes the foreground, then this one comes back
const from = await goHome();
const other = await ctx.newPage();
await other.goto('about:blank');
await other.bringToFront();
await page.waitForTimeout(3000);
await page.bringToFront();
await page.waitForTimeout(1500);
const backText = await text();
const backTabs = await page.evaluate(() => [...document.querySelectorAll('button')].map((b) => (b.textContent || '').trim()).filter((t) => /^(الرئيسية|القرآن|الصلاة|الأذكار|المزيد)$/.test(t)));
const backState = await page.evaluate(() => ({ hidden: document.hidden, uid: (() => { try { const v = JSON.parse(localStorage.getItem('yaqeen.auth') || 'null'); const s = (v && (v.session || v)) || null; return s && s.user ? String(s.user.id).slice(0, 8) : null; } catch { return null; } })() }));
await snap('07-after-background');
await other.close();
add('app_survives_background', backTabs.length >= 3 && !!backState.uid && backState.hidden === false,
  `left home by ${from}, backgrounded the tab for 4s behind another tab, brought it back: tab bar ${JSON.stringify(backTabs)}, session user ${backState.uid}, hidden=${backState.hidden}, screen "${backText.slice(0, 80)}"`);

// word_highlight_moves_during_playback: press the app's own control and read the painted word twice
await page.evaluate(() => window.__yaqeenGo({ name: 'audio', surah: 1 }));
await page.waitForTimeout(2500);
const hl = await page.evaluate(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const painted = () => [...document.querySelectorAll('span')].filter((s) => /212,\s*175,\s*55/.test(s.getAttribute('style') || '')).map((s) => (s.innerText || '').trim()).filter(Boolean);
  const btn = [...document.querySelectorAll('button')].find((b) => /تشغيل مع تظليل الكلمة|Play with word highlight/.test(b.innerText || ''));
  if (!btn) return { ok: false, why: 'no highlight control', body: (document.body.innerText || '').slice(0, 200) };
  btn.click();
  let first = null;
  for (let i = 0; i < 20; i++) { await wait(1000); const p = painted(); if (p.length) { first = p.join(' '); break; } }
  const body = document.body.innerText || '';
  await wait(4000);
  const later = painted().join(' ');
  return { ok: !!first && !!later && first !== later, first: (first || '').slice(0, 60), later: (later || '').slice(0, 60), running: /إيقاف التظليل|Stop highlight/.test(body), offline: /تعذر تحميل التوقيت|Could not load the timing/.test(body) };
});
await snap('08-highlight');
add('word_highlight_moves_during_playback', hl.ok, hl.ok ? `painted word moved "${hl.first}" → "${hl.later}"` : JSON.stringify(hl).slice(0, 300));

// urdu_english_text_keeps_its_punctuation: the same measurement the device probe makes, on the built app
await page.evaluate(() => { localStorage.setItem('yaqeen.device.lang', 'ur'); });
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(4000);
const urdu = await page.evaluate(() => {
  const host = document.createElement('div');
  host.dir = 'rtl';
  host.style.cssText = 'position:fixed;left:-2000px;top:0;font-size:24px;white-space:nowrap';
  const ul = document.createElement('ul'); const li = document.createElement('li');
  const text = 'Notification control centre.';
  li.textContent = text; ul.appendChild(li); host.appendChild(ul); document.body.appendChild(host);
  const node = li.firstChild; const range = document.createRange();
  const box = (i) => { range.setStart(node, i); range.setEnd(node, i + 1); const b = range.getBoundingClientRect(); return { left: b.left, right: b.right }; };
  const firstLetter = box(0); const fullStop = box(text.length - 1);
  const unicodeBidi = getComputedStyle(li).unicodeBidi;
  host.remove();
  return { ok: unicodeBidi === 'plaintext' && fullStop.left > firstLetter.left, unicodeBidi, firstLetterLeft: Math.round(firstLetter.left), fullStopLeft: Math.round(fullStop.left), docLang: document.documentElement.lang };
});
await page.evaluate(() => { localStorage.setItem('yaqeen.device.lang', 'ar'); });
add('urdu_english_text_keeps_its_punctuation', urdu.ok,
  `on the Urdu screen (doc lang "${urdu.docLang}") the English sentence keeps its order: unicode-bidi ${urdu.unicodeBidi}, first letter at ${urdu.firstLetterLeft}px, full stop at ${urdu.fullStopLeft}px`);

console.log(JSON.stringify({ results, errors: errors.slice(0, 4) }, null, 1));
await browser.close();
