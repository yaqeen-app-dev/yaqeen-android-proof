// Browser rows that need more than one step: tap, wait, reload, read.
// Each row names the step in the proof repo's emu-flow.sh it is evidence for, does what a person does,
// and prints what it read. A pass here is a pass in Chrome on the desktop build, not device proof.
//   node scripts/pw-step-rows.mjs [baseUrl]
import { chromium } from 'playwright';
const U = 'https://hyzpqafzqhnabddbpsuh.supabase.co';
const K = 'sb_publishable_xDPoBNzljXcavPzX6Cwxhg_klUiT3uy';
const base = process.argv[2] ?? process.env.BASE_URL ?? 'http://127.0.0.1:4180/yaqeen-android-proof';
const r = await fetch(`${U}/auth/v1/token?grant_type=password`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', apikey: K },
  body: JSON.stringify({ email: process.env.YQ_E2E_USER, password: process.env.YQ_E2E_PASS }),
});
const s = await r.json();
const session = JSON.stringify({ ...s, expires_at: Math.floor(Date.now() / 1000) + s.expires_in });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 430, height: 932 }, locale: 'ar-EG' });
await ctx.addInitScript((sess) => {
  const uid = JSON.parse(sess).user?.id ?? '';
  const st = JSON.stringify({
    onboarded: true, lang: 'ar',
    coords: { lat: 28.0919, lon: 30.7554, city: 'المنيا', country: 'EG' },
    cityPick: { lat: 28.0919, lon: 30.7554, ar: 'المنيا', en: 'Minya' },
    notifications: false,
  });
  for (const k of ['yaqeen.settings.v1', uid ? `yaqeen.settings.v1:${uid}` : '']) {
    if (k && !localStorage.getItem(k)) localStorage.setItem(k, st);
  }
  localStorage.setItem('yaqeen.device.onboarded', '1');
  if (!localStorage.getItem('yaqeen.auth')) localStorage.setItem('yaqeen.auth', sess);
}, session);
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 160)));
const open = async (view) => {
  await page.goto(`${base}/?tour=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(window.__yaqeenGo), null, { timeout: 45_000 });
  await page.evaluate((v) => window.__yaqeenGo(v), view);
  await page.waitForTimeout(1200);
};
const results = [];

// 1. tasbih_counts: three real taps on the ring must add exactly three to the count, and the count must
// be drawn in Arabic-Indic digits with the goal it is counting against. The counter persists across runs,
// so the row reads where it starts and requires the delta rather than assuming a zero. Playwright's
// element click on the ring did not register (the bead ring is rotated in 3D and the number remounts on
// every tap), so the taps are real mouse clicks at the ring's own box, which is what a finger does.
{
  await open({ name: 'tasbih' });
  const num = (t) => Number(String(t).replace(/[\u0660-\u0669]/g, (d) => String('\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669'.indexOf(d))).trim());
  const box = await page.locator('.tasbih-stage').boundingBox();
  const readCount = () => page.evaluate(() => ({
    core: document.querySelector('.tasbih-core')?.textContent ?? '',
    line: [...document.querySelectorAll('.tiny')].map((e) => e.textContent).find((t) => t && t.includes('/')) ?? '',
  }));
  const before = await readCount();
  for (let i = 0; i < 3; i++) {
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(250);
  }
  const after = await readCount();
  const goal = (after.line.split('/')[1] || '').trim();
  const delta = num(after.core) - num(before.core);
  const arabicIndic = /^[\u0660-\u0669]+$/;
  results.push({
    row: 'tasbih_counts',
    ok: delta === 3 && num(after.core) === num(after.line.split('/')[0]) && arabicIndic.test(after.core.trim()) && arabicIndic.test(goal),
    evidence: `core ${before.core.trim()} -> ${after.core.trim()} (delta ${delta}), line ${after.line}`,
  });
}

// 2. tasbih_goal_survives_a_reload: pick the 99 goal, reload the document, the goal is still 99 and the
// counter it was counting against is the one on screen. This is the row the Android flow splits into a
// write step and a read step because a WebView reload is what used to lose it.
{
  await open({ name: 'tasbih' });
  const chip = await page.evaluate(() => {
    const b = [...document.querySelectorAll('button.pill')].find((x) => (x.textContent || '').trim() === '٩٩');
    if (!b) return false;
    b.click();
    return true;
  });
  await page.waitForTimeout(600);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(window.__yaqeenGo), null, { timeout: 45_000 });
  await page.evaluate(() => window.__yaqeenGo({ name: 'tasbih' }));
  await page.waitForTimeout(1200);
  const after = await page.evaluate(() => {
    const active = [...document.querySelectorAll('button.pill.active')].map((x) => (x.textContent || '').trim());
    const line = [...document.querySelectorAll('.tiny')].map((e) => e.textContent).find((t) => t && t.includes('/')) ?? '';
    return { active, line, stored: localStorage.getItem('yaqeen.settings.v1') || '' };
  });
  results.push({
    row: 'tasbih_goal_survives_a_reload',
    ok: chip && after.active.includes('٩٩') && /\/\s*٩٩/.test(after.line),
    evidence: `chip clicked ${chip}, active after reload ${JSON.stringify(after.active)}, line ${after.line}`,
  });
}

// 3. journal_survives_restart: write an entry, save it, reload the document, and the entry is still there.
{
  await open({ name: 'journal' });
  const typed = 'اختبار الحفظ بعد إعادة التحميل';
  await page.fill('textarea', typed);
  await page.getByRole('button', { name: 'حفظ' }).first().click();
  await page.waitForTimeout(900);
  const saved = await page.evaluate(() => document.body.innerText.includes('اختبار الحفظ'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(window.__yaqeenGo), null, { timeout: 45_000 });
  await page.evaluate(() => window.__yaqeenGo({ name: 'journal' }));
  await page.waitForTimeout(1400);
  const after = await page.evaluate(() => ({
    present: document.body.innerText.includes('اختبار الحفظ'),
    empty: document.body.innerText.includes('لا إدخالات بعد'),
  }));
  results.push({
    row: 'journal_survives_restart',
    ok: saved && after.present && !after.empty,
    evidence: `saved ${saved}, present after reload ${after.present}, empty state shown ${after.empty}`,
  });
}

// 4. Night reading mode is a real theme change, not a chip that lights up: flip the theme off and back,
// read the real --bg variable each time, and require the night one to differ and to be warm (red above
// blue, the low-blue theme). This is the check emu-rows.mjs makes on the emulator, run here in the browser.
{
  await open({ name: 'reader', surah: 1 });
  const read = await page.evaluate(async () => {
    const root = document.documentElement;
    const prev = root.dataset.theme;
    const bg = () => getComputedStyle(root).getPropertyValue('--bg').trim();
    window.__yaqeenTest.update({ theme: 'dark-gold' });
    await new Promise((r) => setTimeout(r, 600));
    const day = bg();
    window.__yaqeenTest.update({ theme: 'night-read' });
    await new Promise((r) => setTimeout(r, 600));
    const night = bg();
    const applied = root.dataset.theme;
    window.__yaqeenTest.update({ theme: prev || 'night-read' });
    return { day, night, applied };
  });
  const hex = (read.night || '').replace('#', '');
  const warm = hex.length === 6 && parseInt(hex.slice(0, 2), 16) > parseInt(hex.slice(4, 6), 16);
  results.push({
    row: 'row 28: night reading mode changes the real theme',
    ok: read.day !== read.night && warm && read.applied === 'night-read',
    evidence: `day ${read.day}, night ${read.night}, warm ${warm}, applied ${read.applied}`,
  });
}

// 5. settings_shows_app_version: the Settings screen must name the version of the build under test. The
// expected version comes from the build itself (package.json of the app that produced dist), never typed
// into the row, so the two can never drift apart.
{
  const pkg = JSON.parse((await import('node:fs')).readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  await open({ name: 'settings' });
  const text = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  results.push({
    row: 'settings_shows_app_version',
    ok: text.includes(pkg.version),
    evidence: `build version ${pkg.version} present on the settings screen: ${text.includes(pkg.version)}`,
  });
}

// 6 and 7. The prayer screen must list the five prayers by name, and must name the clock they belong to
// (the city the times are computed for) rather than just printing numbers.
{
  await open({ name: 'prayer' });
  // Wait for the screen to carry the prayer names and its clock line before reading it: the same api30 cold
  // start that starved the twelve-hour row left this one reading a half-drawn screen.
  await page.waitForFunction(
    () => {
      const b = document.body.innerText || '';
      return b.includes('\u0627\u0644\u0641\u062c\u0631') && /\u062a\u0648\u0642\u064a\u062a\s+\S+/.test(b);
    },
    null, { timeout: 25000 },
  ).catch(() => {});
  const text = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  const names = ['الفجر', 'الظهر', 'العصر', 'المغرب', 'العشاء'];
  const missing = names.filter((n) => !text.includes(n));
  results.push({
    row: 'prayer_times_listed',
    ok: missing.length === 0,
    evidence: missing.length ? `missing ${missing.join(',')}` : 'all five prayer names on the screen',
  });
  const clock = /توقيت\s+\S+/.exec(text);
  results.push({
    row: 'prayer_times_name_their_clock',
    ok: Boolean(clock),
    evidence: clock ? `clock line: ${clock[0]}` : 'no clock line naming the city',
  });
}

// 8. no_js_errors: walking the main screens must not raise a page error. A screen that throws still paints
// something, so this is separate from the render sweep.
{
  await open({ name: 'home' });
  const walk = ['quran', 'reader', 'prayer', 'adhkar', 'daily', 'more', 'settings', 'account', 'zakat', 'budget'];
  for (const name of walk) {
    await page.evaluate((n) => window.__yaqeenGo({ name: n }), name);
    await page.waitForTimeout(400);
  }
  results.push({
    row: 'no_js_errors',
    ok: errors.length === 0,
    evidence: `${walk.length} screens walked, ${errors.length} page errors${errors.length ? ': ' + errors[0] : ''}`,
  });
}

for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.row} | ${r.evidence}`);
console.log(`ROWS ${results.length} run, ${results.filter((x) => x.ok).length} passed, ${results.filter((x) => !x.ok).length} failed`);
if (errors.length) console.log(`JSERR ${errors.slice(0, 2).join(' | ')}`);
await browser.close();
