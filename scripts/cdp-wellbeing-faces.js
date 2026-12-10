(async () => {
  // The mood row is the one place where a missing glyph reads as a missing option: on 1.0.56 the fourth
  // face was an empty box because the system font had no glyph for that emoji. The faces are drawn in the
  // app from 1.0.57, so this row asserts five buttons, five names and five SVG faces with real boxes on
  // the device, not just in the browser.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  if (typeof window.__yaqeenGo !== 'function') return { ok: false, why: 'no tour seam on this build' };
  window.__yaqeenGo({ name: 'wellbeing' });
  await wait(1600);
  const btns = [...document.querySelectorAll('button')].filter((b) => (b.getAttribute('aria-label') || '').includes('مزاج'));
  const drawn = btns.map((b) => {
    const svg = b.querySelector('svg');
    const r = svg ? svg.getBoundingClientRect() : null;
    return {
      label: b.getAttribute('aria-label'),
      shapes: svg ? svg.querySelectorAll('path,circle,ellipse,line').length : 0,
      w: r ? Math.round(r.width) : 0,
      h: r ? Math.round(r.height) : 0,
    };
  });
  const named = drawn.filter((d) => (d.label || '').trim()).length;
  const visible = drawn.filter((d) => d.shapes >= 3 && d.w >= 10 && d.h >= 10).length;
  return { ok: btns.length === 5 && named === 5 && visible === 5, count: btns.length, named, visible, faces: drawn };
})()
