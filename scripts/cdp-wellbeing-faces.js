(async () => {
  // The mood row is the one place where a missing glyph reads as a missing option: on 1.0.56 the fourth
  // face was an empty box because the system font had no glyph for that emoji. The faces are drawn in the
  // app from 1.0.57, so this row asserts five buttons, five names and five SVG faces with real boxes, and
  // it photographs the row.
  // Run 48657087513: the row passed and the screenshot was the recovery-code card sitting over the screen,
  // so the picture proved nothing. A row whose artifact does not show the thing it claims is the defect
  // this rewrite removes: dismiss the card the way a person does, then measure, then shoot.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const txt = () => document.body.innerText || '';
  const dismissRecoveryCard = async () => {
    const inputs = [...document.querySelectorAll('input')];
    const codeInput = inputs.find((i) => /الرقم|code/i.test((i.getAttribute('placeholder') || '') + ' ' + (i.getAttribute('aria-label') || '')));
    if (!codeInput) return 'no card';
    const m = txt().match(/(?:^|\n)\s*([٠-٩0-9]{6})\s*(?:\n|$)/);
    if (!m) return 'card but no code on screen';
    const latin = m[1].replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(codeInput, latin);
    codeInput.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(500);
    const save = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim() === 'حفظته');
    if (!save) return 'no save button';
    save.click();
    await wait(1800);
    return 'card dismissed';
  };
  const card = await dismissRecoveryCard();
  if (typeof window.__yaqeenGo !== 'function') return { ok: false, why: 'no tour seam on this build', card };
  window.__yaqeenGo({ name: 'wellbeing' });
  await wait(1800);
  const btns = [...document.querySelectorAll('button')].filter((b) => (b.getAttribute('aria-label') || '').includes('مزاج'));
  const drawn = btns.map((b) => {
    const svg = b.querySelector('svg');
    const r = svg ? svg.getBoundingClientRect() : null;
    const br = b.getBoundingClientRect();
    // A face under an overlay is drawn but not shown. What counts is a face a person could see: inside the
    // viewport, and whatever sits at its centre point is the face itself, not a card on top of it.
    const mid = document.elementFromPoint(Math.round(br.x + br.width / 2), Math.round(br.y + br.height / 2));
    const uncovered = Boolean(mid && (b.contains(mid) || mid === b));
    return {
      label: b.getAttribute('aria-label'),
      shapes: svg ? svg.querySelectorAll('path,circle,ellipse,line').length : 0,
      w: r ? Math.round(r.width) : 0,
      h: r ? Math.round(r.height) : 0,
      onScreen: br.top >= 0 && br.bottom <= window.innerHeight,
      uncovered,
    };
  });
  const named = drawn.filter((d) => (d.label || '').trim()).length;
  const visible = drawn.filter((d) => d.shapes >= 3 && d.w >= 10 && d.h >= 10 && d.onScreen && d.uncovered).length;
  return { ok: btns.length === 5 && named === 5 && visible === 5, card, count: btns.length, named, visible, faces: drawn };
})()
