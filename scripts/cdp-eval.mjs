// Evaluate JavaScript inside the app's WebView through the Chrome DevTools Protocol.
// Usage: node scripts/cdp-eval.mjs <port> <expression | @file>
// Prints the JSON value the expression resolves to; exits non-zero on a page exception.
const [port, src] = process.argv.slice(2);
if (!port || !src) {
  console.error('usage: node scripts/cdp-eval.mjs <port> <expr|@file>');
  process.exit(1);
}
const fs = await import('node:fs');
const expr = src.startsWith('@') ? fs.readFileSync(src.slice(1), 'utf8') : src;

const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
if (!page) {
  console.error('no page target; saw:', list.map((t) => `${t.type}:${t.url}`).join(' | '));
  process.exit(2);
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok, bad) => {
  ws.onopen = ok;
  ws.onerror = () => bad(new Error('websocket failed'));
});
let seq = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
};
const send = (expression) =>
  new Promise((ok) => {
    const id = ++seq;
    pending.set(id, ok);
    ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, userGesture: true } }));
  });

// Wait for the app to be mounted before running a check. Right after a restart the WebView serves the
// page before React has run, so scripts failed with "__yaqeenGo is not a function" and the checks that
// depended on them (settings seam, journal after restart, the five-tab audit) failed for no app reason.
const waitForSeam = async (tries) => {
  for (let i = 0; i < tries; i++) {
    const probe = await send('typeof window.__yaqeenTest');
    if (probe.result?.result?.value === 'object') return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
};
let ready = process.env.CDP_NO_SEAM === '1' ? true : await waitForSeam(12);
// The test seam is only installed when the page was opened with ?tour=1. The APK's WebView loads
// index.html without it, so every script that drives the app failed with
// "__yaqeenGo is not a function" (run 47645947868, three checks). Load the same page with the
// flag once and wait again; the signed-in session survives the reload in localStorage.
if (!ready) {
  await send(`(() => { const u = new URL(location.href); if (!u.searchParams.has('tour')) { u.searchParams.set('tour', '1'); location.replace(u.toString()); return 'reload'; } return 'already'; })()`);
  ready = await waitForSeam(60);
}
if (!ready) {
  console.error('test seam did not appear (page has no ?tour=1)');
  process.exit(4);
}

const m = await send(expr);
ws.close();
if (m.result?.exceptionDetails) {
  console.error('EXCEPTION:', m.result.exceptionDetails.exception?.description || m.result.exceptionDetails.text);
  process.exit(3);
}
const value = m.result?.result?.value;
// A row whose artifact can be the word null is a row that cannot fail: the harness prints what the
// expression resolves to, so a script that forgot to return (run 48195741539) wrote "null" into its
// artifact and four rows measured nothing. An empty or unresolved result now fails the run.
if (value === null || value === undefined) {
  console.error('the expression resolved to ' + String(value) + ' - nothing was measured');
  process.exit(5);
}
console.log(JSON.stringify(value));
