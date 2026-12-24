// One step of the animated prayer and wudu guides, read inside the app's own WebView.
//
// Three modes, because a screenshot and a measurement cannot be taken at the same moment:
//   rest    open the guide, step to the step under test, wait until the drawing stops changing,
//           and report the step's heading, the frames the player was given, and what is in the DOM
//           (how many paths, how many of them painted, the drawing's box inside the viewBox, and the
//           size the svg was given on screen). The shell screenshots immediately after this returns.
//   verify  the same step, held still: is the drawing identical now, at +1.5 s and at +3 s, and does
//           the drawing differ from the one the run started on (so a player that never started, or
//           that stopped on its first frame, cannot pass).
//   dump    the settled drawing's markup, so it can be rendered off-device and compared with the
//           reference render of the same hold frame.
//
// window.__lottieMode = { seq, index, mode, expectMove, expect: { from, to } }
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const mode = window.__lottieMode || {};
  const seq = mode.seq === 'wudu' ? 'wudu' : 'salah';
  const index = Number(mode.index || 0);
  const kind = mode.mode || 'rest';
  const out = { ok: false, seq, index, mode: kind };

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
  const canvasEl = () => {
    const c = clipEl();
    return c ? c.querySelector('canvas') : null;
  };
  // A canvas figure has no DOM geometry: its box is the bounds of the painted pixels, reported in
  // the clip's own units so the numbers mean the same thing as the SVG renderer's.
  const canvasFacts = () => {
    const cv = canvasEl();
    if (!cv) return null;
    const ctx = cv.getContext('2d');
    if (!ctx) return null;
    const w = cv.width;
    const h = cv.height;
    const data = ctx.getImageData(0, 0, w, h).data;
    let painted = 0;
    let minX = w;
    let minY = h;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        if (data[(y * w + x) * 4 + 3] > 8) {
          painted += 1;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    const k = 358 / w;
    const box = maxX >= 0 ? [Math.round(minX * k), Math.round(minY * k), Math.round((maxX - minX) * k), Math.round((maxY - minY) * k)] : null;
    return { painted, box, size: [Math.round(cv.getBoundingClientRect().width), Math.round(cv.getBoundingClientRect().height)] };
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

  if (kind === 'dump') {
    const s = svg();
    return { ok: !!s, markup: s ? s.outerHTML : '', heading: heading() };
  }

  if (kind === 'verify') {
    const h0 = hash(drawing());
    await wait(1500);
    const h1 = hash(drawing());
    await wait(1500);
    const h2 = hash(drawing());
    out.restHashes = [h0, h1, h2];
    out.stillFor3s = !!h0 && h0 === h1 && h1 === h2;
    out.ok = out.stillFor3s;
    return out;
  }

  // The guide exists in both languages and the Arabic copy is longer, so the language is an input to
  // the check rather than an accident of the phone. The tour seam writes the same setting the user
  // changes on the settings screen.
  if (mode.lang && window.__yaqeenTest) {
    window.__yaqeenTest.update({ lang: mode.lang });
    await wait(600);
  }
  out.lang = mode.lang || null;

  // rest (and timing, which is rest plus a replay with the frame intervals sampled)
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
  const early = [hash(drawing())];
  await wait(150);
  early.push(hash(drawing()));
  out.heading = heading();
  out.line = line();

  const deadline = Date.now() + 7000;
  while (!clipEl() && Date.now() < deadline) await wait(150);
  const el = clipEl();
  if (!el) {
    return { ...out, ok: false, why: 'no animated figure on this step (the still illustration is showing)', still: !!document.querySelector('.hp-stage img') };
  }
  out.clip = el.getAttribute('data-motion-clip');
  out.from = Number(el.getAttribute('data-motion-from'));
  out.to = Number(el.getAttribute('data-motion-to'));

  // Rest: 2.5 s of an unchanging drawing. The software renderer here draws a frame in up to 100 ms
  // and can repeat a frame for a long moment while the comp advances, so a short window declares
  // rest in the middle of a run.
  let settled = '';
  let still = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < 25000) {
    const now = drawing();
    if (now && now === settled) still += 1;
    else {
      still = 0;
      settled = now;
    }
    if (still >= 25) break;
    await wait(100);
  }
  out.settleMs = Date.now() - t0;

  // What is actually on the stage, independent of the row: paths, painted paths, the drawing's box
  // inside the viewBox, and the size the svg was given on screen.
  const s = svg();
  if (s) {
    const paths = [...s.querySelectorAll('path')];
    let box = null;
    try {
      const b = s.getBBox();
      box = [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)];
    } catch {
      box = null;
    }
    const r = s.getBoundingClientRect();
    out.dom = {
      svg: true,
      paths: paths.length,
      painted: paths.filter((p) => (p.getAttribute('d') || '').length > 2).length,
      bbox: box,
      viewBox: s.getAttribute('viewBox'),
      size: [Math.round(r.width), Math.round(r.height)],
    };
  } else {
    const cf = canvasFacts();
    out.dom = cf ? { svg: false, renderer: 'canvas', paths: 0, painted: cf.painted, bbox: cf.box, viewBox: '0 0 358 336', size: cf.size } : { svg: false };
  }

  if (kind === 'timing') {
    // Replay this step's run and sample the frame intervals while it plays.
    const p2 = prev();
    if (p2 && !p2.disabled) {
      p2.click();
      await wait(500);
    }
    const gaps = [];
    let last = 0;
    let stop = false;
    const tick = (t) => {
      if (last) gaps.push(t - last);
      last = t;
      if (!stop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    const n2 = next();
    if (n2) n2.click();
    await wait(2200);
    stop = true;
    gaps.sort((a, b) => a - b);
    const at = (q) => (gaps.length ? Math.round(gaps[Math.min(gaps.length - 1, Math.floor(q * gaps.length))] * 10) / 10 : null);
    out.frames = gaps.length;
    out.p50 = at(0.5);
    out.p95 = at(0.95);
    out.max = gaps.length ? Math.round(gaps[gaps.length - 1] * 10) / 10 : null;
    out.over33 = gaps.filter((g) => g > 33).length;
    out.over50 = gaps.filter((g) => g > 50).length;
  }

  out.earlyHashes = early;
  out.restHash = hash(settled);
  out.moved = early.every((h) => h !== out.restHash);
  out.wantMove = mode.expectMove !== false;
  out.framesOk = mode.expect ? out.from === mode.expect.from && out.to === mode.expect.to : null;
  // A drawing that exists but occupies no box is the empty stage: on the old build seven stages
  // reported sixteen painted paths and a box of 0x0, and the rows called them passes because the box
  // was reported and never asserted. It is asserted now.
  const boxOk = !!out.dom.bbox && out.dom.bbox[2] > 20 && out.dom.bbox[3] > 40;
  out.boxOk = boxOk;
  out.ok = !!out.dom.svg && out.dom.painted > 0 && boxOk && (!out.wantMove || out.moved) && (out.framesOk === null || out.framesOk === true);
  return out;
})()
