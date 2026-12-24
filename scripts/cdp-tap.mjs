// Tap inside the app's WebView at CSS coordinates, through the DevTools protocol.
//
// The device-pixel route needs the display size, the viewport size and the status-bar offset, and every one of
// them has been wrong at least once in this pass: an unscaled tap opened the surah picker, a devicePixelRatio
// tap went off the glass, and a wm-size tap used the physical display while the emulator ran an override.
// The protocol takes CSS pixels, which is the space getBoundingClientRect already speaks, so there is nothing
// to convert.
//
// Usage: node scripts/cdp-tap.mjs <port> <css-x> <css-y>
const [port, xs, ys] = process.argv.slice(2);
const x = Number(xs), y = Number(ys);
if (!port || !Number.isFinite(x) || !Number.isFinite(y)) {
  console.error('usage: cdp-tap.mjs <port> <css-x> <css-y>');
  process.exit(1);
}
const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
if (!page) {
  console.error('no page target');
  process.exit(2);
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = () => bad(new Error('websocket failed')); });
let seq = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
};
const send = (method, params) => new Promise((ok) => {
  const id = ++seq;
  pending.set(id, ok);
  ws.send(JSON.stringify({ id, method, params }));
});
const pt = [{ x, y, radiusX: 2, radiusY: 2, force: 1, id: 1 }];
const a = await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt });
await new Promise((r) => setTimeout(r, 80));
const b = await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
const ok = !a.error && !b.error;
console.log(JSON.stringify({ tapped: ok, x, y, error: a.error?.message || b.error?.message || null }));
ws.close();
process.exit(ok ? 0 : 3);
