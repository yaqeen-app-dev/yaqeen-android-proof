// Pick an adhan voice and a fajr voice through the app's own chips, in the real WebView.
// Run 48198883404: the channel rows used tap_text('المسجد النبوي') and the harness tap log recorded
// "wanted='المسجد النبوي' hit=None" - uiautomator never sees the chip text, so no voice was ever
// chosen and no channel was ever asked for. That made four rows measure nothing.
// A chip is a real button in the page, so this clicks the element itself and reports what it hit.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const go = async (name) => {
    try {
      if (typeof window.__yaqeenGo === 'function') window.__yaqeenGo({ name });
    } catch (e) {
      /* the seam is optional; the chips may already be on screen */
    }
    await wait(1500);
  };
  await go('prayer');
  const buttons = () => Array.from(document.querySelectorAll('button')).filter((b) => (b.textContent || '').trim());
  const click = async (label) => {
    const list = buttons().filter((b) => (b.textContent || '').trim() === label);
    if (!list.length) {
      // One more try: the screen may still have been settling when the first look happened.
      await wait(1500);
      const again = buttons().filter((b) => (b.textContent || '').trim() === label);
      if (!again.length) {
        return {
          ok: false,
          label,
          reason: 'chip not in the page',
          onPrayer: /صوت الأذان/.test(document.body.innerText || ''),
          seen: buttons().map((b) => b.textContent.trim()).slice(0, 60),
        };
      }
      list.push(...again);
    }
    const el = list[0];
    el.scrollIntoView({ block: 'center' });
    el.click();
    await wait(4000);
    const after = buttons().filter((b) => (b.textContent || '').trim() === label)[0];
    return { ok: true, label, chips_with_that_label: list.length, cls_after: after ? after.className : null };
  };
  // «المسجد النبوي» is in both voice lists; the first one is the adhan group. «مسجد مالمو» is fajr-only.
  const adhan = await click('المسجد النبوي');
  const fajr = await click('مسجد مالمو');
  return { ok: adhan.ok && fajr.ok, adhan, fajr };
})()
