// Sign in on the emulator through the app's own form, over the DevTools protocol.
// The wall has no bypass on purpose, so the only way to reach the screens is to sign in like a
// person does. Credentials come from the same repository secrets the browser suite uses
// (YQ_E2E_USER / YQ_E2E_PASS): a test account marked is_test on the server, excluded from counts.
// Usage: node scripts/cdp-signin.mjs <port>
const [port] = process.argv.slice(2);
if (!port) {
  console.error('usage: node scripts/cdp-signin.mjs <port>');
  process.exit(1);
}
const user = process.env.YQ_E2E_USER;
const pass = process.env.YQ_E2E_PASS;
if (!user || !pass) {
  console.error('YQ_E2E_USER / YQ_E2E_PASS are not set');
  process.exit(2);
}

const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
if (!page) {
  console.error('no page target');
  process.exit(3);
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok, bad) => {
  ws.onopen = ok;
  ws.onerror = () => bad(new Error('websocket failed'));
});
let seq = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m);
    pending.delete(m.id);
  }
};
const send = (method, params = {}) =>
  new Promise((ok) => {
    const id = ++seq;
    pending.set(id, ok);
    ws.send(JSON.stringify({ id, method, params }));
  });
const evaluate = async (expression) => {
  const m = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (m.result?.exceptionDetails) return { error: m.result.exceptionDetails.exception?.description || m.result.exceptionDetails.text };
  return { value: m.result?.result?.value };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const setValue = (selector, value) =>
  `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`;

const filled = await evaluate(setValue('#yq-user', user));
const filled2 = await evaluate(setValue('#yq-pw', pass));
if (filled.value !== true || filled2.value !== true) {
  console.error('could not fill the sign-in form', JSON.stringify({ filled, filled2 }));
  process.exit(4);
}
await sleep(400);
const clicked = await evaluate(
  "(() => { const b = [...document.querySelectorAll('button')].find(x => !x.disabled && /دخول|تسجيل الدخول|Sign in|Login/.test(x.textContent)); if (!b) return false; b.click(); return true; })()",
);
if (clicked.value !== true) {
  console.error('no sign-in button found');
  process.exit(5);
}

// A brand-new account lands on the recovery-code card before the app opens, and that card is not
// the app: the first flow run (47644385450) stopped there and every later check failed on the card
// instead of on a screen. So signing in is only done once the shell is actually up.
const dismissRecovery = async () => {
  for (let i = 0; i < 4; i++) {
    const r = await evaluate(
      "(() => { const b = [...document.querySelectorAll('button')].find(x => !x.disabled && /حفظته|Saved it/.test(x.textContent)); if (!b) return false; b.click(); return true; })()",
    );
    if (r.value === true) return true;
    await sleep(1500);
  }
  return false;
};

let wallGone = false;
for (let i = 0; i < 20; i++) {
  await sleep(1500);
  const state = await evaluate("(() => ({ wall: !!document.querySelector('#yq-user'), text: (document.body.innerText || '').slice(0, 200) }))()");
  const v = state.value || {};
  if (!v.wall) { wallGone = true; break; }
}
if (!wallGone) {
  console.error('still on the wall after 30s');
  ws.close();
  process.exit(6);
}
if (await dismissRecovery()) console.log('dismissed the recovery-code card');
// The shell is up when the bottom bar is there: that is what every later check needs.
for (let i = 0; i < 12; i++) {
  const shell = await evaluate(
    "(() => { const t = document.body.innerText || ''; return !document.querySelector('#yq-user') && !/احفظه الآن/.test(t) && /الرئيسية|مواقيت|Quran|Home/.test(t); })()",
  );
  if (shell.value === true) {
    const txt = await evaluate("(document.body.innerText || '').slice(0, 120)");
    console.log(`SIGNED IN and the app shell is up: ${String(txt.value).replace(/\s+/g, ' ').slice(0, 80)}`);
    ws.close();
    process.exit(0);
  }
  await dismissRecovery();
  await sleep(1500);
}
const stuck = await evaluate("(document.body.innerText || '').slice(0, 200)");
console.error(`signed in but the app shell never came up: ${String(stuck.value).replace(/\s+/g, ' ').slice(0, 140)}`);
ws.close();
process.exit(7);
