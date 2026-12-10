// Drive the rug alarm's photo loop on the emulator through the DevTools protocol.
//
// The CI emulator runs with -camera-back none, so there is no camera to photograph. The stream the
// page gets is a canvas that draws one of two fixed pictures, installed over getUserMedia; everything
// else in this check is the real thing - the same WebView, the same dHash comparison, the same native
// service and notification. The harness taps through to the photo screen itself; this script only
// presses the camera and capture buttons and reads what the screen says afterwards.
//
// Usage: node scripts/cdp-rug-photos.mjs <port> <record|wrong|match>
// Prints one JSON object; exits 0 when the check it ran passed, 1 otherwise.
const [port, mode] = process.argv.slice(2);
if (!port || !mode) {
  console.error('usage: node scripts/cdp-rug-photos.mjs <port> <record|wrong|match>');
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
const send = (expression) =>
  new Promise((ok) => {
    const id = ++seq;
    pending.set(id, ok);
    ws.send(
      JSON.stringify({
        id,
        method: 'Runtime.evaluate',
        params: { expression, awaitPromise: true, returnByValue: true, userGesture: true },
      }),
    );
  });
const evaluate = async (expression) => {
  const m = await send(expression);
  const ex = m.result?.exceptionDetails;
  if (ex) return { error: ex.exception?.description || ex.text };
  return m.result?.result?.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const done = (obj) => {
  console.log(JSON.stringify(obj));
  ws.close();
  process.exit(obj && obj.ok ? 0 : 1);
};

// The synthetic camera. Two pictures that differ in the places a dHash looks at: overall brightness
// and the left-to-right ordering inside each band. Pattern B is a different "room", not a reshuffle.
const INSTALL = `(() => {
  if (!window.__rugCam) {
    const c = document.createElement('canvas');
    c.width = 320; c.height = 240;
    const ctx = c.getContext('2d');
    window.__rugPattern = 'A';
    const draw = () => {
      const A = window.__rugPattern === 'A';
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
    const stream = c.captureStream(12);
    window.__rugCam = stream;
    try {
      navigator.mediaDevices.getUserMedia = async () => stream;
    } catch (e) {
      return { ok: false, reason: 'could not replace getUserMedia' };
    }
  }
  return { ok: true, pattern: window.__rugPattern };
})()`;

const clickButton = (re) => `(() => {
  const rx = new RegExp(${JSON.stringify(re)});
  const b = [...document.querySelectorAll('button')].find((x) => rx.test((x.textContent || '').trim()) && !x.disabled);
  if (!b) return { ok: false, seen: [...document.querySelectorAll('button')].map((x) => (x.textContent || '').trim()).filter(Boolean).slice(0, 20) };
  b.click();
  return { ok: true, hit: (b.textContent || '').trim() };
})()`;

const readScreen = `(() => ({
  text: (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 600),
  stored: (() => { try { return localStorage.getItem('yaqeen.rugAlarm.v1'); } catch (e) { return null; } })(),
}))()`;

const alarmState = `(async () => {
  try {
    const s = await window.Capacitor.Plugins.YaqeenAlarm.state();
    return { ringing: !!s.ringing, silenced: !!s.silenced };
  } catch (e) {
    return { error: String(e) };
  }
})()`;

const install = await evaluate(INSTALL);
if (!install || install.ok !== true) done({ ok: false, stage: 'install', install });

// Run 48290423121: the capture read a 2x2 frame with a track already "ended" - the emulator's own
// emulated camera, not the canvas above. The override only reaches pages that ask for a stream AFTER it
// is installed, and on the rug screen the camera is already open, so nothing ever asked. Attach the
// canvas stream to the live video element instead and wait for real frames; the artifact says which
// frame size it got either way.
const attachCam = async () => {
  // Run 48493693016: the app opens the camera only when «افتح الكاميرا» is pressed, so on the two alarm
  // rows there was no <video> at all when this ran, and the row then captured whatever the element had -
  // the emulator's own 2x2 px camera. Wait for the element, and if it is holding a stream that is not the
  // canvas, swap it (pause, null, assign, play) instead of assigning over a playing element.
  const r = await evaluate(`(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    let v = null;
    for (let i = 0; i < 40; i++) { v = document.querySelector('video'); if (v) break; await wait(200); }
    if (!v) return { ok: false, why: 'no video element on the screen' };
    const before = { w: v.videoWidth, h: v.videoHeight, tracks: v.srcObject ? v.srcObject.getVideoTracks().map((t) => t.readyState) : null };
    if (v.srcObject !== window.__rugCam) {
      try { v.pause(); } catch (e) {}
      try { v.srcObject = null; } catch (e) {}
      v.srcObject = window.__rugCam;
      try { await v.play(); } catch (e) {}
    }
    for (let i = 0; i < 60; i++) {
      if (v.videoWidth >= 16 && v.readyState >= 2) return { ok: true, w: v.videoWidth, h: v.videoHeight, before, swapped: before.w !== v.videoWidth };
      await wait(150);
    }
    return { ok: false, why: 'no frames from the canvas', w: v.videoWidth, h: v.videoHeight, rs: v.readyState, before };
  })()`);
  return r;
};

const setPattern = async (p) => {
  const r = await evaluate(`(() => { window.__rugPattern = '${p}'; return window.__rugPattern; })()`);
  await sleep(700); // let a frame of the new picture reach the stream
  return r;
};

const openCam = async () => {
  const r = await evaluate(clickButton('افتح الكاميرا|Open the camera'));
  if (r && r.ok) await sleep(1500);
  return r;
};

// Run 48255179360: «التقط» was pressed 1.5 s after the camera opened, the video element still had
// videoWidth 0, hashOfVideoFrame answered null and the screen said «الصورة لم تُقرأ» - so nothing was
// ever recorded and the two rows that need a reference had nothing to compare against. The frame is
// now waited for, and its width, height and readyState go into the artifact either way, so a capture
// that still finds no frame says so instead of looking like an app that cannot read photos.
// hasSrc and the track states separate the two ways a capture can find nothing: the app never attached the
// stream to the element (hasSrc false), or it attached a stream that is not producing frames (tracks not
// live). Run 48276026545 reported w=0 h=0 rs=0 paused=true and could not tell those apart.
const frameState = `(() => {
  const v = document.querySelector('video');
  if (!v) return null;
  const st = v.srcObject;
  return {
    w: v.videoWidth,
    h: v.videoHeight,
    rs: v.readyState,
    paused: v.paused,
    hasSrc: !!st,
    tracks: st ? st.getVideoTracks().map((t) => t.readyState) : null,
  };
})()`;
const waitFrame = async (ms = 8000) => {
  const t0 = Date.now();
  let f = await evaluate(frameState);
  while ((!f || !f.w || f.rs < 2) && Date.now() - t0 < ms) {
    await sleep(300);
    f = await evaluate(frameState);
  }
  return f;
};
const capture = async () => {
  const frame = await waitFrame();
  const r = (await evaluate(clickButton('التقط|Take the photo'))) || {};
  await sleep(900);
  return { ...r, frame };
};

if (mode === 'record') {
  await setPattern('A');
  const attached = await attachCam();
  const cam = await openCam();
  const one = await capture();
  const two = await capture();
  const screen = await evaluate(readScreen);
  let refs = null;
  try {
    refs = JSON.parse(screen.stored || 'null');
  } catch (e) {
    refs = null;
  }
  const ok =
    !!(refs && refs.refs && /^[01]{64}$/.test(refs.refs.wudu || '') && /^[01]{64}$/.test(refs.refs.prayer || ''));
  done({ ok, mode, attached, cam, one, two, enabled: !!(refs && refs.enabled), screen: screen.text });
}

if (mode === 'wrong') {
  await setPattern('B');
  const cam = await openCam();
  const attached = await attachCam();
  const messages = [];
  for (let i = 0; i < 3; i++) {
    const one = await capture();
    const screen = await evaluate(readScreen);
    messages.push({
      saysNotTheSame: /ليست نفس المكان|not the same place/i.test(screen.text),
      stillRinging: /المنبّه يعمل|alarm is ringing/i.test(screen.text),
      frame: one.frame,
      screen: screen.text.slice(0, 240),
    });
  }
  const st = await evaluate(alarmState);
  const ok = messages.every((m) => m.saysNotTheSame && m.stillRinging) && st && st.ringing === true;
  done({ ok, mode, attached, cam, messages, state: st });
}

// A ring that starts with no references has nothing to compare, so the screen asks for the two photos
// instead. This mode rings from that state: two fresh captures, and the alarm has to stop because the
// person just photographed both places.
if (mode === 'fresh') {
  await setPattern('A');
  const attached = await attachCam();
  const before = await evaluate(alarmState);
  const cam = await openCam();
  const one = await capture();
  const mid = await evaluate(readScreen);
  const two = await capture();
  const screen = await evaluate(readScreen);
  const st = await evaluate(alarmState);
  const ok = /توقّف المنبّه|The alarm stopped/i.test(screen.text) && st && st.ringing === false;
  done({
    ok,
    mode,
    attached,
    before,
    cam,
    one,
    two,
    askedToRecord: /لا توجد صور محفوظة|No photos are saved/i.test(mid.text),
    screen: screen.text.slice(0, 240),
    state: st,
  });
}

if (mode === 'match') {
  await setPattern('A');
  const cam = await openCam();
  const attached = await attachCam();
  const one = await capture();
  const screen1 = await evaluate(readScreen);
  const two = await capture();
  const screen2 = await evaluate(readScreen);
  const st = await evaluate(alarmState);
  const ok = /توقّف المنبّه|The alarm stopped/i.test(screen2.text) && st && st.ringing === false;
  done({
    ok,
    mode,
    attached,
    cam,
    one,
    two,
    firstSaysMatched: /طابق|Matched/i.test(screen1.text),
    screen1: screen1.text.slice(0, 240),
    screen: screen2.text.slice(0, 240),
    state: st,
  });
}

done({ ok: false, reason: 'unknown mode ' + mode });
