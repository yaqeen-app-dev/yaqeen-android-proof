// Scroll a row of the app's own list to a place where a tap can reach it.
// Usage: node scripts/scroll-into-view.mjs <port> <text>
// The More list is long and the bottom tab bar sits on top of its last rows. Run 47834662528 logged a
// tap that found «قرّاء العالم ›» at y=2186 on a 2400-tall screen, inside the bar, so the tap opened the
// prayer tab instead of the row. This scrolls the row above the bar and prints where it ended up.
const [port, text] = process.argv.slice(2);
if (!port || !text) {
  console.error('usage: node scripts/scroll-into-view.mjs <port> <text>');
  process.exit(1);
}
const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
if (!page) {
  console.error('no page target');
  process.exit(2);
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok, bad) => {
  ws.onopen = ok;
  ws.onerror = () => bad(new Error('websocket failed'));
});
const expr = `(() => {
  const t = ${JSON.stringify(text)};
  const els = [...document.querySelectorAll('button,a,div')].filter((e) => e.children.length < 3 && (e.textContent || '').includes(t));
  const el = els.pop();
  if (!el) return { ok: false, why: 'not found' };
  el.scrollIntoView({ block: 'center' });
  const limit = () => window.innerHeight - 170;
  let r = el.getBoundingClientRect();
  if (r.bottom > limit()) {
    let p = el.parentElement;
    while (p && p !== document.body && p.scrollHeight <= p.clientHeight + 4) p = p.parentElement;
    const sc = p && p !== document.body ? p : document.scrollingElement;
    sc.scrollBy(0, r.bottom - limit());
    r = el.getBoundingClientRect();
  }
  return { ok: r.bottom <= limit(), top: Math.round(r.top), bottom: Math.round(r.bottom), limit: Math.round(limit()), h: window.innerHeight };
})()`;
ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true } }));
const res = await new Promise((ok) => {
  ws.onmessage = (ev) => ok(JSON.parse(ev.data));
});
ws.close();
console.log(JSON.stringify(res.result?.result?.value ?? null));
