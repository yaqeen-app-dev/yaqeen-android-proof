// Capture what the page says while it boots. The blank screens after an update and on api30 leave an
// empty #root with the bundle named in the page, which cannot tell a bundle that never ran from one
// that ran and threw. This listens for exceptions, console lines, HTTP errors and failed requests,
// reloads the page once, and prints what came back.
// Usage: node scripts/cdp-errors.mjs <port> [waitSeconds]
const [port, waitArg] = process.argv.slice(2);
if (!port) {
  console.error('usage: node scripts/cdp-errors.mjs <port> [waitSeconds]');
  process.exit(1);
}
const waitMs = (Number(waitArg) || 15) * 1000;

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
const events = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m);
    pending.delete(m.id);
  } else if (m.method) {
    events.push(m);
  }
};
const send = (method, params = {}) =>
  new Promise((ok) => {
    const id = ++seq;
    pending.set(id, ok);
    ws.send(JSON.stringify({ id, method, params }));
  });

await send('Runtime.enable');
await send('Log.enable');
await send('Network.enable');
await send('Page.enable');
// The WebView version is the fact that decides whether a runtime API the bundle expects is even
// there, and it is not in any other artifact.
const evaluate = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
  return r.result?.result?.value;
};
const env = await evaluate(
  'JSON.stringify({ ua: navigator.userAgent, brands: (navigator.userAgentData && navigator.userAgentData.brands) || null, root: (document.getElementById("root") || {children:[]}).children.length, hasAt: typeof [].at === "function", hasRandomUUID: typeof crypto.randomUUID === "function" })'
);
await send('Page.reload', { ignoreCache: false });
await new Promise((r) => setTimeout(r, waitMs));

const seen = new Set();
const out = [];
const push = (o) => {
  const k = JSON.stringify(o);
  if (seen.has(k)) return;
  seen.add(k);
  out.push(o);
};
for (const e of events) {
  if (e.method === 'Runtime.exceptionThrown') {
    const d = e.params.exceptionDetails || {};
    const ex = d.exception || {};
    push({ kind: 'exception', text: String(ex.description || ex.value || d.text || '').slice(0, 400) });
  } else if (e.method === 'Runtime.consoleAPICalled') {
    const text = (e.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
    push({ kind: 'console', type: e.params.type, text: String(text).slice(0, 300) });
  } else if (e.method === 'Log.entryAdded') {
    const d = e.params.entry || {};
    push({ kind: 'log', level: d.level, text: String(d.text || '').slice(0, 300), url: String(d.url || '').slice(-70) });
  } else if (e.method === 'Network.loadingFailed') {
    push({ kind: 'netfail', error: e.params.errorText, type: e.params.type });
  } else if (e.method === 'Network.responseReceived') {
    const r = e.params.response || {};
    if (r.status >= 400) push({ kind: 'http', status: r.status, url: String(r.url || '').slice(-90) });
  }
}
const after = await evaluate(
  'JSON.stringify({ root: (document.getElementById("root") || {children:[]}).children.length, bodyLen: document.body ? document.body.innerHTML.length : -1 })'
);
console.log(JSON.stringify({ env: env ? JSON.parse(env) : null, afterReload: after ? JSON.parse(after) : null, collected: out.slice(0, 40) }, null, 1));
ws.close();
