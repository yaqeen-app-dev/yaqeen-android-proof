// Put the synthetic rug camera in front of the app BEFORE the app opens the camera.
//
// Run 48493693016: the two alarm-photo rows failed with
//   attached {"ok":false,"why":"no video element on the screen"}   (wrong)
//   attached {"ok":false,"why":"no frames from the canvas","w":2,"h":2,"tracks":["ended"]}   (match)
// because the photo screen was already open with camOn true from the row before it. The app had asked
// for a stream while no override was installed, so the WebView handed it the emulator's own 2x2 px
// camera, and a stream cannot be swapped into a <video> that is already playing one. The fresh row
// passed in the same run because there the app pressed «افتح الكاميرا» after the override was in place
// and got the canvas: 320x240, tracks live, matched, alarm stopped.
//
// So install the override with Page.addScriptToEvaluateOnNewDocument - it survives the reload - and
// reload. After this the app's own getUserMedia returns the canvas, the app attaches it itself, and
// every capture is the real code path with a real frame.
//
// Usage: node scripts/cdp-rug-cam.mjs <port> <A|B>
// Prints one JSON object; exits 0 when the override is in place in a freshly loaded page.
const [port, pattern] = process.argv.slice(2);
if (!port || !/^[AB]$/.test(pattern || '')) {
  console.error('usage: node scripts/cdp-rug-cam.mjs <port> <A|B>');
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
const call = (method, params) =>
  new Promise((ok) => {
    const id = ++seq;
    pending.set(id, ok);
    ws.send(JSON.stringify({ id, method, params }));
  });
const evaluate = async (expression) => {
  const m = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  const ex = m.result?.exceptionDetails;
  if (ex) return { error: ex.exception?.description || ex.text };
  return m.result?.result?.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Runs at document start on every load. It keeps drawing so the captureStream keeps producing frames,
// and it patches getUserMedia as soon as navigator.mediaDevices exists.
const INJECT = `(() => {
  try { window.__rugPattern = localStorage.getItem('yaqeen.rugCamPattern') || 'A'; } catch (e) { window.__rugPattern = 'A'; }
  if (!window.__rugCam) {
    const c = document.createElement('canvas');
    c.width = 320; c.height = 240;
    const ctx = c.getContext('2d');
    const draw = () => {
      const A = window.__rugPattern !== 'B';
      ctx.fillStyle = A ? '#1b3a5c' : '#c0392b';
      ctx.fillRect(0, 0, 320, 240);
      ctx.fillStyle = A ? '#f5f0e1' : '#101010';
      ctx.fillRect(A ? 20 : 190, 20, 110, 90);
      ctx.beginPath();
      ctx.arc(A ? 250 : 60, 170, 46, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = A ? '#050505' : '#efefef';
      ctx.fillRect(A ? 30 : 200, 150, 80, 70);
      ctx.fillStyle = A ? '#8a8a8a' : '#3a3a3a';
      ctx.fillRect(A ? 150 : 90, 40, 40, 160);
    };
    draw();
    window.setInterval(draw, 120);
    window.__rugCam = c.captureStream(12);
  }
  const patch = () => {
    const md = navigator.mediaDevices;
    if (!md || typeof md.getUserMedia !== 'function') return false;
    if (md.__rugPatched) return true;
    const orig = md.getUserMedia.bind(md);
    md.getUserMedia = async (constraints) => {
      if (constraints && constraints.video) return window.__rugCam;
      return orig(constraints);
    };
    md.__rugPatched = true;
    return true;
  };
  if (!patch()) {
    const t = window.setInterval(() => { if (patch()) window.clearInterval(t); }, 50);
    window.setTimeout(() => window.clearInterval(t), 15000);
  }
  window.__rugCamInstalled = true;
  return true;
})()`;

await call('Page.enable', {});
const added = await call('Page.addScriptToEvaluateOnNewDocument', { source: INJECT });
if (!added.result?.identifier) {
  console.log(JSON.stringify({ ok: false, stage: 'inject', added }));
  ws.close();
  process.exit(1);
}

// The pattern the next load starts with, then reload so the override is in place before the app boots.
await evaluate(`(() => { try { localStorage.setItem('yaqeen.rugCamPattern', '${pattern}'); } catch (e) {} return true; })()`);
await call('Page.reload', { ignoreCache: false });

let state = null;
for (let i = 0; i < 60; i++) {
  await sleep(500);
  const r = await evaluate(`(() => ({
    installed: window.__rugCamInstalled === true,
    patched: !!(navigator.mediaDevices && navigator.mediaDevices.__rugPatched),
    pattern: window.__rugPattern,
    canvas: !!window.__rugCam,
    ready: typeof window.__yaqeenTest === 'object',
  }))()`);
  if (r && r.installed && r.patched && r.canvas && r.ready) { state = r; break; }
  state = r;
}

const ok = !!(state && state.installed && state.patched && state.canvas);
console.log(JSON.stringify({ ok, pattern, state }));
ws.close();
process.exit(ok ? 0 : 1);
