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

// ---- audit, Dec 9: every row must be able to fail -------------------------------------------------
// Three questions, asked of every row in emu-flow.sh (see the header there): can it pass while
// measuring nothing, does it own its starting state, and does what it looks for prove it is on the
// right screen? Two of the answers belong here, at the one place every page expression goes through.
//
// 1. The welcome carousel is cleared before the expression runs, because six runs in a row measured it
//    instead of their own screen. A row that needs the carousel (cdp-firstrun) sets CDP_KEEP_INTRO=1.
// 2. A result that carries ok:false now fails the run on its exit code, so a row cannot pass on a grep
//    that happens to match somewhere else in the artifact.
if (process.env.CDP_KEEP_INTRO !== '1') {
  await send(`(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const btns = () => Array.from(document.querySelectorAll('button'));
    const label = (b) => (b.textContent || '').trim();
    const card = () => btns().find((b) => /^(تخطي|Skip|التالي|Next)$/.test(label(b)));
    for (let i = 0; i < 10 && card(); i++) {
      const skip = btns().find((b) => /^(تخطي|Skip)$/.test(label(b)));
      (skip || card()).click();
      await wait(1100);
    }
    return !card();
  })()`);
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
if (typeof value === 'object' && value.ok === false) {
  // The artifact must hold the whole row, dumps included. Printing only the 400-character error line left
  // run 48239859942's session artifact 648 bytes long, so every page dump the row had recorded on its way
  // to failing never reached the artifact - the row failed, and the evidence for why was thrown away by
  // the printer rather than by the row.
  console.log(JSON.stringify(value));
  console.error('the row reported ok:false - ' + JSON.stringify(value).slice(0, 400));
  process.exit(6);
}
console.log(JSON.stringify(value));
