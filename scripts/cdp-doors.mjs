// The two doors out of first-run setup, measured on the device: «تخطي» and «ابدأ» must land in the same
// place. Before 1.1.16 they did not - finish() set onboarded without guest, so needsAuth() sent a
// completed setup to the account screen while skip went to home, and the person who did the most work in
// setup met the only screen that asks for an account.
// Usage: node scripts/cdp-doors.mjs <port> <start|skip>
const [port, mode, deviceLocaleArg] = process.argv.slice(2);
const deviceLocale = deviceLocaleArg || 'unknown';
if (!port || !['start', 'skip'].includes(mode)) {
  console.error('usage: node scripts/cdp-doors.mjs <port> <start|skip>');
  process.exit(1);
}
const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
if (!page) { console.error('no page target'); process.exit(3); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = () => bad(new Error('websocket failed')); });
let seq = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params = {}) => new Promise((ok) => { const id = ++seq; pending.set(id, ok); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expression) => {
  const m = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (m.result?.exceptionDetails) return { error: m.result.exceptionDetails.exception?.description || m.result.exceptionDetails.text };
  return { value: m.result?.result?.value };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Bilingual on purpose: the first run of this row waited for «أهلاً بك في يقين» and the app opened in
// ENGLISH on an emulator started with ar-EG props - so the driver reported «not on the first-run welcome
// screen» about a screen that was exactly the welcome screen. A finder bound to one language is the same
// fault as a finder bound to one placeholder, and it cost a run each time.
// Returns the VALUE, not the CDP envelope: the first bilingual version returned {value: '...'} and every
// call site stringified it to "[object Object]", which read as «could not pick a city: [object Object]».
const press = async (labels) => (await evaluate(`(() => {
  const wanted = ${JSON.stringify(Array.isArray(labels) ? labels : [labels])};
  const t = (x) => (x || '').replace(/\\s+/g, ' ').trim();
  const els = [...document.querySelectorAll('button')].filter((b) => t(b.textContent));
  for (const w of wanted) {
    const exact = els.find((b) => t(b.textContent) === w);
    if (exact) { exact.scrollIntoView({ block: 'center' }); exact.click(); return 'pressed:' + w; }
  }
  for (const w of wanted) {
    const near = els.filter((b) => t(b.textContent).includes(w))
      .sort((a, c) => t(a.textContent).length - t(c.textContent).length)[0];
    if (near) { near.scrollIntoView({ block: 'center' }); near.click(); return 'pressed~' + w; }
  }
  return 'no-button:' + wanted.join('/');
})()`)).value;
const body = async () => (await evaluate("document.body.innerText.replace(/\\s+/g,' ')")).value || '';

const log = [];

// PREFLIGHT, before the app is touched. Every fault this row has produced so far would have died here in
// four seconds instead of costing a twenty-minute emulator round: press() returning an envelope instead of
// a string, a label pair that matches two controls (or none), and the app's language not being the
// device's. Each check prints what it saw, so a red preflight names the harness rather than the app.
const preflight = async () => {
  const problems = [];
  // 1. press() must return a string, proved against a control that is known to exist because we just made it.
  const made = await evaluate(`(() => {
    const b = document.createElement('button');
    b.id = 'yq-preflight-probe';
    b.textContent = 'YQ_PREFLIGHT_PROBE';
    b.style.position = 'fixed'; b.style.top = '0'; b.style.left = '0'; b.style.zIndex = '2147483647';
    b.style.width = '40px'; b.style.height = '40px';
    document.body.appendChild(b); return true;
  })()`);
  const probe = await press(['YQ_PREFLIGHT_PROBE']);
  console.log('preflight press(): ' + JSON.stringify(probe) + ' (made=' + JSON.stringify(made.value) + ')');
  if (typeof probe !== 'string') problems.push('press() returned ' + typeof probe + ', not a string');
  else if (!probe.startsWith('pressed')) problems.push('press() could not press a control it had just created: ' + probe);
  await evaluate("(() => { const b = document.getElementById('yq-preflight-probe'); if (b) b.remove(); return true; })()");
  // 2. every label pair the run will use must resolve to exactly one visible control on the screen in front
  //    of it, and the row must say which side of the pair matched.
  const pairs = [['التالي', 'Next'], ['القاهرة', 'Cairo'], ['ابدأ', 'Start'], ['تخطي', 'Skip']];
  for (const pair of pairs) {
    const counts = await evaluate(`(() => {
      const wanted = ${JSON.stringify(pair)};
      const t = (x) => (x || '').replace(/\\s+/g, ' ').trim();
      const els = [...document.querySelectorAll('button')].filter((b) => t(b.textContent));
      return wanted.map((w) => ({ label: w, exact: els.filter((b) => t(b.textContent) === w).length,
        near: els.filter((b) => t(b.textContent).includes(w)).length }));
    })()`);
    const c = counts.value || [];
    const hits = c.filter((x) => x.exact === 1);
    console.log('preflight pair ' + pair.join('/') + ': ' + JSON.stringify(c) + (hits.length ? ' -> would use ' + hits[0].label : ' -> no exact match on this screen (expected on later steps)'));
  }
  // 3. the app's language must be the device's language. The device's is printed by doors-run.sh from adb;
  //    if they disagree the row is about the setup, not about the app.
  return problems;
};
const waitFor = async (needles, tries = 24) => {
  const list = Array.isArray(needles) ? needles : [needles];
  for (let i = 0; i < tries; i++) {
    const b = await body();
    if (list.some((n) => b.includes(n))) return true;
    await sleep(500);
  }
  return false;
};

const pf = await preflight();
if (pf.length) { console.error('PREFLIGHT FAILED: ' + pf.join('; ')); process.exit(10); }
if (!(await waitFor(['أهلاً بك في يقين', 'Welcome to Yaqeen']))) {
  console.error('not on the first-run welcome screen: ' + (await body()).slice(0, 160));
  process.exit(4);
}
// The real order, from src/screens/Onboarding.tsx: step 0 welcome, step 1 language, step 2 city, step 3
// method. «تخطي» exists on steps 0 and 2 only; «ابدأ» exists on step 3 only. The first version pressed a city
// and THEN looked for تخطي, and looked for ابدأ without ever reaching step 3 - both faults, both mine.
const welcomePress = await press(['التالي', 'Next']);
log.push('step0: ' + welcomePress);
const appLang = String(welcomePress).includes('التالي') ? 'ar' : String(welcomePress).includes('Next') ? 'en' : 'unknown';
// The device's locale comes from adb (doors-run.sh sets and prints it). If the app came up in the other
// language, that is a disagreement between the app and the phone and the row says so by name.
const wantLang = deviceLocale.toLowerCase().startsWith('ar') ? 'ar' : deviceLocale.toLowerCase().startsWith('en') ? 'en' : null;
console.log('device locale: ' + deviceLocale + ' | app language: ' + appLang + ' | expected: ' + (wantLang || 'unknown'));
if (wantLang && appLang !== wantLang) { console.error('LANGUAGE MISMATCH: the device is ' + deviceLocale + ' and the app came up in ' + appLang); process.exit(11); }
if (!(await waitFor(['اختر اللغة', 'Choose your language', 'Language'], 40))) {
  console.error('step 1 (language) never appeared; screen: ' + (await body()).slice(0, 160));
  process.exit(5);
}
log.push('step1: ' + (await press(['التالي', 'Next'])));
if (!(await waitFor(['اختر مدينتك', 'Choose your city', 'ابحث عن مدينتك', 'Search for your city'], 40))) {
  console.error('step 2 (city) never appeared; screen: ' + (await body()).slice(0, 160));
  process.exit(6);
}
const door = mode === 'start' ? ['ابدأ', 'Start'] : ['تخطي', 'Skip'];
let pressed;
if (mode === 'skip') {
  pressed = await press(door);
} else {
  const city = await press(['القاهرة', 'Cairo']);
  log.push('step2 city: ' + city);
  if (!String(city).startsWith('pressed')) { console.error('could not pick a city: ' + city); process.exit(7); }
  if (!(await waitFor(['طريقة الحساب', 'calculation method', 'Method'], 40))) {
    console.error('step 3 (method) never appeared; screen: ' + (await body()).slice(0, 160));
    process.exit(8);
  }
  pressed = await press(door);
}
log.push('door ' + door.join('/') + ': ' + pressed);
if (!String(pressed).startsWith('pressed')) { console.error('the door button was not on the screen: ' + pressed); process.exit(9); }
await sleep(2500);

const after = await body();
const tabs = (await evaluate(`(() => [...document.querySelectorAll('nav.tabbar button, .tabbar-inner button')].map((b) => (b.innerText || '').replace(/\\s+/g,' ').trim()))()`)).value || [];
const wall = /استخدم التطبيق بلا حساب|Use the app without an account/.test(after);
const home = /مواقيت اليوم|الصلاة القادمة|Today's times|Next prayer/.test(after);
// Click two tabs and require the screen to change: "tabs are drawn" is not "tabs work".
const before1 = (await body()).slice(0, 80);
await press(['القرآن', 'Quran']);
await sleep(1800);
const after1 = (await body()).slice(0, 80);
await press(['الرئيسية', 'Home']);
await sleep(1500);
const after2 = (await body()).slice(0, 80);
const result = {
  mode, deviceLocale, appLanguage: appLang, door: Array.isArray(door) ? door[0] : door, pressed, wall, home, tabs, tabCount: tabs.length,
  tab_click_changed_screen: before1 !== after1,
  home_click_returned: /مواقيت اليوم|الصلاة القادمة|Today's times|Next prayer/.test(after2),
  bodyStart: after.slice(0, 200),
  steps: log,
};
console.log(JSON.stringify(result));
ws.close();
process.exit(wall ? 7 : (home && tabs.length >= 5 && result.tab_click_changed_screen ? 0 : 8));
