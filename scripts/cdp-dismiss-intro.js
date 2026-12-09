// Walk past the welcome carousel from inside the page.
// Runs 48202775822, 48203796316, 48207724049 and 48207950707 all left the app sitting on the intro:
// the harness taps «تخطي» with uiautomator, which does not see the WebView's own buttons, and the CDP
// probes in those runs found the page holding nothing but ["التالي","تخطي"]. Every row that needs a
// screen then measured the welcome card. This clicks the card's own buttons until the app is home.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const text = () => document.body.innerText || '';
  const atHome = () => /الرئيسية|^Home$/m.test(text());
  const buttons = () => Array.from(document.querySelectorAll('button'));
  const seen = [];
  for (let i = 0; i < 10; i++) {
    if (atHome()) return { ok: true, tries: i, seen };
    const skip = buttons().find((b) => /^(تخطي|Skip)$/.test((b.textContent || '').trim()));
    const next = buttons().find((b) => /^(التالي|Next)$/.test((b.textContent || '').trim()));
    const target = skip || next;
    if (!target) {
      await wait(900);
      continue;
    }
    const label = (target.textContent || '').trim();
    seen.push(label);
    target.click();
    await wait(1000);
    // «التالي» only advances a page of the carousel; the skip is what ends it.
    if (label === 'التالي' || label === 'Next') {
      const s = buttons().find((b) => /^(تخطي|Skip)$/.test((b.textContent || '').trim()));
      if (s) {
        seen.push((s.textContent || '').trim());
        s.click();
        await wait(1000);
      }
    }
  }
  return {
    ok: atHome(),
    seen,
    buttons: buttons().map((b) => (b.textContent || '').trim()).slice(0, 12),
    text: text().replace(/\s+/g, ' ').slice(0, 200),
  };
})()
