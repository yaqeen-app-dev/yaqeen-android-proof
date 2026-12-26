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

const press = (label) => evaluate(`(() => {
  const t = (x) => (x || '').replace(/\\s+/g, ' ').trim();
  const els = [...document.querySelectorAll('button')].filter((b) => t(b.textContent));
  const exact = els.find((b) => t(b.textContent) === ${JSON.stringify(label)});
  const near = exact || els.filter((b) => t(b.textContent).includes(${JSON.stringify(label)}))
    .sort((a, c) => t(a.textContent).length - t(c.textContent).length)[0];
  if (!near) return 'no-button';
  near.scrollIntoView({ block: 'center' }); near.click(); return 'pressed';
})()`);
const body = async () => (await evaluate("document.body.innerText.replace(/\\s+/g,' ')")).value || '';

const log = [];
const waitFor = async (needle, tries = 24) => {
  for (let i = 0; i < tries; i++) { if ((await body()).includes(needle)) return true; await sleep(500); }
  return false;
};

if (!(await waitFor('أهلاً بك في يقين'))) {
  console.error('not on the first-run welcome screen: ' + (await body()).slice(0, 160));
  process.exit(4);
}
log.push('welcome: ' + (await press('التالي')));
await waitFor('اختر اللغة');
log.push('language: ' + (await press('التالي')));
await waitFor('اختر مدينتك');
const city = await press('القاهرة');
log.push('city: ' + city);
if (city !== 'pressed') { console.error('could not pick a city'); process.exit(5); }
await waitFor('طريقة الحساب');

// The fork. Everything above is identical in both runs; only this press differs.
const door = mode === 'start' ? 'ابدأ' : 'تخطي';
const pressed = await press(door);
log.push('door «' + door + '»: ' + pressed);
if (pressed !== 'pressed') { console.error('the door button was not on the screen'); process.exit(6); }
await sleep(2500);

const after = await body();
const tabs = (await evaluate(`(() => [...document.querySelectorAll('nav.tabbar button, .tabbar-inner button')].map((b) => (b.innerText || '').replace(/\\s+/g,' ').trim()))()`)).value || [];
const wall = after.includes('استخدم التطبيق بلا حساب');
const home = after.includes('مواقيت اليوم') || after.includes('الصلاة القادمة');
// Click two tabs and require the screen to change: "tabs are drawn" is not "tabs work".
const before1 = (await body()).slice(0, 80);
await press('القرآن');
await sleep(1800);
const after1 = (await body()).slice(0, 80);
await press('الرئيسية');
await sleep(1500);
const after2 = (await body()).slice(0, 80);
const result = {
  mode, door, pressed, wall, home, tabs, tabCount: tabs.length,
  tab_click_changed_screen: before1 !== after1,
  home_click_returned: after2.includes('مواقيت اليوم') || after2.includes('الصلاة القادمة'),
  bodyStart: after.slice(0, 200),
  steps: log,
};
console.log(JSON.stringify(result));
ws.close();
process.exit(wall ? 7 : (home && tabs.length >= 5 && result.tab_click_changed_screen ? 0 : 8));
