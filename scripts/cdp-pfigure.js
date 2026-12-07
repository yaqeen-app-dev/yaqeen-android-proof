// Row 144, the faceless figure of the prayer movements. It must match the app's own prayer guide step
// for step, so this check walks the whole sequence on the device, reads the heading of each step, and
// compares the order with the guide's own list. It also counts the drawing's lines and joints, so a
// screen that shows the headings with an empty frame fails instead of passing.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const expected = ['تكبيرة الإحرام', 'القيام والفاتحة', 'الركوع', 'الاعتدال', 'السجود', 'الجلوس بين السجدتين', 'السجدة الثانية', 'التشهد', 'التسليمتان'];
  const out = { steps: [], drawn: [] };
  window.__yaqeenGo({ name: 'pfigure' });
  await wait(1500);
  const heading = () => {
    const m = (document.body.innerText || '').match(/(\d+)\/(\d+)\.\s*([^\n]+)/);
    return m ? m[3].trim() : null;
  };
  for (let k = 0; k < expected.length; k++) {
    out.steps.push(heading());
    out.drawn.push(document.querySelectorAll('svg line, svg circle').length);
    const next = [...document.querySelectorAll('button')].find((b) => /التالي|Next/.test(b.textContent || ''));
    if (!next || next.disabled) break;
    next.click();
    await wait(450);
  }
  out.expected = expected;
  out.orderOk = JSON.stringify(out.steps) === JSON.stringify(expected);
  out.figureDrawn = out.drawn.length === expected.length && out.drawn.every((n) => n >= 6);
  out.ok = out.orderOk && out.figureDrawn;
  return out;
})()
