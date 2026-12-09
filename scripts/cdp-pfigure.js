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
    // The heading is «١/٩. تكبيرة الإحرام» in Arabic, so the counter has to accept Arabic-Indic
    // digits; the ASCII-only version read every step as null (run 48393649626) while the figure was
    // drawn 15 lines deep at each of the 9 steps.
    const m = (document.body.innerText || '').match(/([0-9\u0660-\u0669]+)\/([0-9\u0660-\u0669]+)\.\s*([^\n]+)/);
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
