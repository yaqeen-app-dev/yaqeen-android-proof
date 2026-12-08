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

// A run can start on a device that is already signed in: a reused snapshot, or a session that
// outlived the previous run. There is no form then, and failing the step for it reported the app as
// broken when the harness was only looking for a wall that was not there (run 48040026349).
const pre = await evaluate("(() => ({ wall: !!document.querySelector('#yq-user'), text: (document.body.innerText || '').length }))()");
if (pre.value && pre.value.wall === false && pre.value.text > 40) {
  console.log('already signed in, no wall on screen');
  ws.close();
  process.exit(0);
}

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

for (let i = 0; i < 20; i++) {
  await sleep(1500);
  const state = await evaluate("(() => ({ wall: !!document.querySelector('#yq-user'), text: (document.body.innerText || '').slice(0, 200) }))()");
  const v = state.value || {};
  if (!v.wall) {
    console.log(`SIGNED IN after ${i + 1} checks: ${String(v.text).replace(/\s+/g, ' ').slice(0, 80)}`);
    ws.close();
    process.exit(0);
  }
}
console.error('still on the wall after 30s');
ws.close();
process.exit(6);
