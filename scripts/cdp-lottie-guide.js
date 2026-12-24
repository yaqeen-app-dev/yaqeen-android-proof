// One step of the animated prayer and wudu guides, read inside the app's own WebView.
//
// The screen plays the clip that belongs to the step and stops on the posture's hold frame. This
// check drives it the way a person does (the router seam to open the guide, التالي to step) and then
// reads three things: which step is on screen, which frames the player was given, and whether the
// figure actually stops. The stop is a comparison of the rendered drawing over three seconds, not an
// eyeball: a slow loop and a still frame look identical in one screenshot.
//
// window.__lottieMode = { seq, index, mode: 'settle' | 'still' | 'timing', expect: {from, to} }
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const mode = window.__lottieMode || {};
  const seq = mode.seq === 'wudu' ? 'wudu' : 'salah';
  const index = Number(mode.index || 0);
  const out = { ok: false, seq, index, mode: mode.mode || 'settle' };
  const txt = () => document.body.innerText || '';
  const go = window.__yaqeenGo;
  if (typeof go !== 'function') return { ok: false, why: 'no router seam (__yaqeenGo)' };

  const label = (b) => (b.textContent || '').trim();
  const button = (re) => [...document.querySelectorAll('button')].find((b) => !b.disabled && re.test(label(b))) || null;
  const next = () => button(/^(التالي|Next)$/);
  const prev = () => button(/^(السابق|Previous)$/);
  const heading = () => (document.getElementById('hp-title') || {}).textContent || null;
  const line = () => (document.getElementById('hp-instruction') || {}).textContent || null;
  const clipEl = () => document.querySelector('[data-motion-clip]');
  const svg = () => {
    const c = clipEl();
    return c ? c.querySelector('svg') : null;
  };
  const drawing = () => {
    const s = svg();
    return s ? s.outerHTML : '';
  };
  const hash = (s) => {
    let h = 5381;
    for (let i = 0; i < s.length; i += 1) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
    return h.toString(16);
  };

  // Leave the guide and come back: re-entering the same route does not reset it, so the sequence
  // would still be on whatever step the last check left. A route bounce also makes the step under
  // test mount fresh, which is what lets the samples below catch the run from its first frame.
  go({ name: 'home' });
  await wait(400);
  go({ name: 'howto', seq });
  await wait(1200);
  for (let k = 0; k < index; k += 1) {
    const b = next();
    if (!b) return { ...out, ok: false, why: `no التالي button at step ${k + 1}` };
    b.click();
    await wait(320);
  }
  // Sampled the instant the step is on screen: the run has just started, so these are its first
  // frames. A player that never started, or that stopped on the frame it began on, settles on the
  // same drawing; a step that really played does not.
  const early = [hash(drawing())];
  await wait(150);
  early.push(hash(drawing()));
  out.heading = heading();
  out.line = line();

  // Wait for the clip's element to exist at all: a build without the animation keeps the <img>.
  const deadline = Date.now() + 7000;
  while (!clipEl() && Date.now() < deadline) await wait(150);
  const el = clipEl();
  if (!el) {
    return {
      ...out,
      ok: false,
      why: 'no animated figure on this step (the still illustration is showing)',
      still: !!document.querySelector('.hp-stage img'),
      heading: out.heading,
    };
  }
  out.clip = el.getAttribute('data-motion-clip');
  out.from = Number(el.getAttribute('data-motion-from'));
  out.to = Number(el.getAttribute('data-motion-to'));
  out.state = el.getAttribute('data-motion-state');

  if (mode.mode === 'timing') {
    // Replay this step's run and sample the frame intervals while it plays.
    const p = prev();
    if (p && !p.disabled) {
      p.click();
      await wait(500);
    }
    const n = next();
    if (!n) return { ...out, ok: false, why: 'no التالي button to replay the step' };
    const gaps = [];
    let last = 0;
    let stop = false;
    const tick = (t) => {
      if (last) gaps.push(t - last);
      last = t;
      if (!stop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    n.click();
    await wait(2200);
    stop = true;
    gaps.sort((a, b) => a - b);
    const at = (q) => (gaps.length ? Math.round(gaps[Math.min(gaps.length - 1, Math.floor(q * gaps.length))] * 10) / 10 : null);
    out.frames = gaps.length;
    out.p50 = at(0.5);
    out.p95 = at(0.95);
    out.max = Math.round((gaps[gaps.length - 1] || 0) * 10) / 10;
    out.over33 = gaps.filter((g) => g > 33).length;
    out.over50 = gaps.filter((g) => g > 50).length;
  }

  // Let the run finish: the drawing is at rest when its markup stops changing.
  // A slow renderer repeats a frame while the comp is still advancing (the emulator's software
  // renderer draws one frame in ~100 ms at the tail), so a short stability window declares rest in
  // the middle of a run. A second and a bit of an unchanging drawing is long enough to mean stopped.
  let settled = '';
  let still = 0;
  const settleStart = Date.now();
  while (Date.now() - settleStart < 20000) {
    const now = drawing();
    if (now && now === settled) still += 1;
    else {
      still = 0;
      settled = now;
    }
    if (still >= 12) break;
    await wait(100);
  }
  out.settleMs = Date.now() - settleStart;
  const h0 = hash(drawing());
  await wait(1500);
  const h1 = hash(drawing());
  await wait(1500);
  const h2 = hash(drawing());
  out.restHashes = [h0, h1, h2];
  out.stillFor3s = h0 === h1 && h1 === h2;
  out.earlyHashes = early;
  // A step whose run starts and ends on different frames must show a different drawing at rest than
  // at the start. Equal hashes mean the figure never moved, or ended on the frame it began on.
  out.moved = early.every((h) => h !== h0);

  // The controls the owner asked to keep are still on the screen.
  out.controls = {
    written: !!button(/النسخة المكتوبة|Written version/),
    threeD: !!button(/المجسَّم|3D/),
    prev: !!prev(),
    next: !!next(),
  };

  // With motion off the step must keep its illustration and play nothing.
  if (mode.mode === 'off') {
    document.documentElement.dataset.motion = 'off';
    await wait(600);
    out.offStillImage = !!document.querySelector('.hp-stage img');
    out.offClip = !!clipEl();
    delete document.documentElement.dataset.motion;
    out.ok = out.offStillImage && !out.offClip;
    return out;
  }

  const expect = mode.expect;
  out.framesOk = expect ? out.from === expect.from && out.to === expect.to : null;
  // The first step of each sequence has no posture before it to travel from: its run is the opening
  // hold itself, so a still figure there is correct, not a failure to play.
  const wantMove = mode.expectMove !== false;
  out.wantMove = wantMove;
  out.ok = out.stillFor3s && (!wantMove || out.moved) && (out.framesOk === null || out.framesOk === true);
  return out;
})()
