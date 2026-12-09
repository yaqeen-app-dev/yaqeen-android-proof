// Open the rug-photo screen from inside the page.
// Run 48198883404: the row used tap_text('سجّل المكانين') and the tap log recorded
// wanted='سجّل المكانين' hit=None, while the screen dump was the sections list - so the settings
// screen was never opened, the photo screen was never reached, and the three rug rows measured a
// screen they were not on. The view is reachable through the app's own navigation seam.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    if (typeof window.__yaqeenGo === 'function') window.__yaqeenGo({ name: 'settings' });
  } catch (e) {
    /* fall through to the click */
  }
  await wait(1800);
  const buttons = () => Array.from(document.querySelectorAll('button')).filter((b) => (b.textContent || '').trim());
  // A label that a copy pass lengthens must not stop a click: run 48255179360 lost five channel rows
  // to an exact-text chip match after «المسجد النبوي» became «أذان من المسجد النبوي (تسجيل)». Exact
  // first, then the shortest button whose text contains the label; the route is reported.
  const findBtn = (label) => {
    const list = [...document.querySelectorAll('button')].filter((b) => (b.textContent || '').trim());
    const exact = list.find((b) => (b.textContent || '').trim() === label);
    if (exact) return { el: exact, route: 'exact' };
    const near = list
      .filter((b) => (b.textContent || '').includes(label))
      .sort((a, c) => (a.textContent || '').trim().length - (c.textContent || '').trim().length)[0];
    return near ? { el: near, route: 'substring' } : null;
  };

  const hit = findBtn('سجّل المكانين');
  const open = hit && hit.el;
  if (!open) {
    return { ok: false, reason: 'the record button is not on the screen', seen: buttons().map((b) => b.textContent.trim()).slice(0, 40) };
  }
  open.scrollIntoView({ block: 'center' });
  open.click();
  await wait(2500);
  return { ok: true, clicked: (open.textContent || '').trim(), route: hit.route };
})()
