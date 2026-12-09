// Focus the budget amount field, or read back what it shows. Used by emu-flow.sh to type a fraction
// through the phone's own input path (adb shell input text) rather than through the DOM, because the
// question is what the device does with a decimal, not what a script can assign.
// Usage: node scripts/cdp-amount-step.mjs <port> focus|read
const [port, mode] = process.argv.slice(2);
if (!port || !mode) {
  console.error('usage: node scripts/cdp-amount-step.mjs <port> focus|read');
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
const body =
  mode === 'focus'
    ? `(() => {
        const el = [...document.querySelectorAll('input')].find((i) => i.getAttribute('aria-label') === 'المبلغ');
        if (!el) return { ok: false, why: 'no amount field' };
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '');
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.focus();
        return { ok: true, focused: document.activeElement === el, type: el.type, inputmode: el.getAttribute('inputmode'), shown: el.value };
      })()`
    : `(() => {
        const el = [...document.querySelectorAll('input')].find((i) => i.getAttribute('aria-label') === 'المبلغ');
        if (!el) return { ok: false, why: 'no amount field' };
        return { ok: true, shown: el.value, type: el.type };
      })()`;
ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: body, returnByValue: true, awaitPromise: true, userGesture: true } }));
const res = await new Promise((ok) => {
  ws.onmessage = (ev) => ok(JSON.parse(ev.data));
});
ws.close();
console.log(JSON.stringify(res.result?.result?.value ?? null));
