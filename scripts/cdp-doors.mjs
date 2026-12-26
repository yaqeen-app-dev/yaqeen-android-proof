// The two doors out of first-run setup, measured on the device: «تخطي» and «ابدأ» must land in the same
// place. Before 1.1.16 they did not - finish() set onboarded without guest, so needsAuth() sent a
// completed setup to the account screen while skip went to home, and the person who did the most work in
// setup met the only screen that asks for an account.
// Usage: node scripts/cdp-doors.mjs <port> <start|skip>
const [port, mode] = process.argv.slice(2);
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
const waitFor = async (needles, tries = 24) => {
  const list = Array.isArray(needles) ? needles : [needles];
  for (let i = 0; i < tries; i++) {
    const b = await body();
    if (list.some((n) => b.includes(n))) return true;
    await sleep(500);
  }
  return false;
};

if (!(await waitFor(['أهلاً بك في يقين', 'Welcome to Yaqeen']))) {
  console.error('not on the first-run welcome screen: ' + (await body()).slice(0, 160));
  process.exit(4);
}
const welcomePress = await press(['التالي', 'Next']);
log.push('welcome: ' + welcomePress);
const appLang = String(welcomePress).includes('التالي') ? 'ar' : String(welcomePress).includes('Next') ? 'en' : 'unknown';
await waitFor(['اختر اللغة', 'Choose your language', 'Language']);
log.push('language: ' + (await press(['التالي', 'Next'])));
await waitFor(['اختر مدينتك', 'Choose your city', 'your city']);
const city = await press(['القاهرة', 'Cairo']);
log.push('city: ' + city);
if (!String(city).startsWith('pressed')) { console.error('could not pick a city: ' + city); process.exit(5); }
await waitFor(['طريقة الحساب', 'calculation method', 'Method']);

// The fork. Everything above is identical in both runs; only this press differs.
const door = mode === 'start' ? ['ابدأ', 'Start'] : ['تخطي', 'Skip'];
const pressed = await press(door);
log.push('door ' + door.join('/') + ': ' + pressed);
if (!String(pressed).startsWith('pressed')) { console.error('the door button was not on the screen: ' + pressed); process.exit(6); }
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
  mode, appLanguage: appLang, door: Array.isArray(door) ? door[0] : door, pressed, wall, home, tabs, tabCount: tabs.length,
  tab_click_changed_screen: before1 !== after1,
  home_click_returned: /مواقيت اليوم|الصلاة القادمة|Today's times|Next prayer/.test(after2),
  bodyStart: after.slice(0, 200),
  steps: log,
};
console.log(JSON.stringify(result));
ws.close();
process.exit(wall ? 7 : (home && tabs.length >= 5 && result.tab_click_changed_screen ? 0 : 8));
