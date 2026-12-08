(async () => {
  // QA pass 25: «متابعة القراءة» reopened at verse 1 however far a person had read, because nothing saved
  // the position on scroll. This reads the stored position, opens a surah, scrolls it, and reads the store
  // again. The row passes only when the stored ayah actually moved, so a build that writes verse 1 on open
  // and nothing afterwards cannot pass it.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const stored = () => {
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith('yaqeen.settings.v1')) continue;
      try {
        const v = JSON.parse(localStorage.getItem(k) || '{}');
        if (v && v.lastRead) return { surah: v.lastRead.surah, ayah: v.lastRead.ayah };
      } catch (e) {
        /* leave an unreadable store alone */
      }
    }
    return null;
  };
  const before = stored();
  if (window.__yaqeenGo) window.__yaqeenGo({ name: 'reader', surah: 67, ayah: 1 });
  await wait(2500);
  const atOpen = stored();
  const scrolled = [];
  for (let i = 0; i < 6; i++) {
    window.scrollBy(0, 900);
    await wait(450);
    scrolled.push(Math.round(window.scrollY));
  }
  await wait(900); // the reader's save is debounced
  const after = stored();
  return {
    ok: !!(after && after.surah === 67 && after.ayah > 1),
    before,
    atOpen,
    after,
    scrolled,
  };
})()
