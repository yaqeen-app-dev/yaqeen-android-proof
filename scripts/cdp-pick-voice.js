// Pick an adhan voice and a fajr voice through the app's own chips, in the real WebView.
// Run 48198883404: the channel rows used tap_text('المسجد النبوي') and the harness tap log recorded
// "wanted='المسجد النبوي' hit=None" - uiautomator never sees the chip text, so no voice was ever chosen.
// Run 48255179360: the click went through the page but selected by exact text, and the copy pass had
// lengthened the labels to «أذان من المسجد النبوي (تسجيل)» / «أذان الفجر من مسجد مالمو», so click()
// answered "chip not in the page" again and no channel was ever asked for.
// The selector no longer depends on the wording: it takes the chip's data-voice attribute when the build
// has one, and otherwise looks inside the chip's own aria-label group for a substring of the label, so a
// longer label cannot stop the click a third time. The route it took is printed with the result.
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
  const groupOf = (b) => {
    const g = b.closest('[role="group"]');
    return g ? g.getAttribute('aria-label') || '' : '';
  };
  const pick = async (voice, groupLabel, needle) => {
    const look = () => {
      const byAttr = Array.from(document.querySelectorAll(`button[data-voice="${voice}"]`)).filter((b) => groupOf(b).includes(groupLabel));
      if (byAttr.length) return { el: byAttr[0], route: 'data-voice' };
      const byText = buttons().filter((b) => groupOf(b).includes(groupLabel) && (b.textContent || '').includes(needle));
      if (byText.length) return { el: byText[0], route: 'group+substring' };
      return null;
    };
    let hit = look();
    if (!hit) {
      await wait(1500);
      hit = look();
    }
    if (!hit) {
      return {
        ok: false,
        voice,
        group: groupLabel,
        reason: 'chip not in its group',
        seen: buttons().map((b) => groupOf(b) + '|' + (b.textContent || '').trim()).slice(0, 80),
      };
    }
    const el = hit.el;
    const label = (el.textContent || '').trim();
    el.scrollIntoView({ block: 'center' });
    el.click();
    await wait(4000);
    const after =
      Array.from(document.querySelectorAll(`button[data-voice="${voice}"]`)).filter((b) => groupOf(b).includes(groupLabel))[0] ||
      buttons().filter((b) => groupOf(b).includes(groupLabel) && (b.textContent || '').trim() === label)[0];
    return {
      ok: true,
      voice,
      route: hit.route,
      label,
      pressed: after ? after.getAttribute('aria-pressed') : null,
      cls_after: after ? after.className : null,
    };
  };
  const adhan = await pick('madinah', 'صوت الأذان', 'المسجد النبوي');
  const fajr = await pick('malmo', 'صوت الفجر', 'مسجد مالمو');
  return { ok: adhan.ok && fajr.ok, adhan, fajr };
})()
