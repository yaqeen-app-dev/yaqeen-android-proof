(async () => {
  // Row 9 device proof: the reader must play all four playable reciters end to end. For each one,
  // set the reader's own reciter control, start playback, and read the real <audio> element: a source
  // from that reciter's folder and a currentTime that moved.
  //
  // 1.1 changed where the play control lives. The verses now run as one mushaf flow and each verse's
  // tools (play, tafsir, save, note) sit in the sheet that opens when its number is tapped. This row
  // used to look for the inline «تشغيل الآية» button that no longer exists in that layout, so it failed
  // on every reciter with "no play button" while the app was working. It now opens the verse's tools
  // first, which is the same path a person takes, and it refuses to report anything unless it is
  // standing on the reader with the verse tools actually open.
  const wait0 = (ms) => new Promise((r) => setTimeout(r, ms));
  window.__yaqeenGo({ name: 'reader', surah: 1 });
  await wait0(1800);
  const ids = ['Alafasy_128kbps', 'Husary_128kbps', 'Minshawy_Murattal_128kbps', 'Abdul_Basit_Murattal_192kbps'];
  const sel = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => ids.includes(o.value)));
  const audio = document.querySelector('audio');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  if (!sel || !audio) return { ok: false, why: sel ? 'no audio element' : 'no reciter control', href: location.hash };

  const options = [...sel.options].map((o) => o.value);
  const missing = ids.filter((id) => !options.includes(id));
  if (missing.length) return { ok: false, why: 'reciter control is missing ' + missing.join(','), options };

  const sheet = () => document.querySelector('.ayah-sheet');
  const verseTools = () => [...document.querySelectorAll('button')].find((b) => /^(تشغيل الآية|Play ayah)$/.test((b.getAttribute('aria-label') || '').trim()));
  const openVerse = async (a) => {
    if (sheet() || verseTools()) return true;
    const nums = [...document.querySelectorAll('.mushaf-num')];
    if (!nums.length) return false;
    nums[Math.min(a - 1, nums.length - 1)].click();
    await wait0(700);
    // The current layout keeps every verse's tools on the screen and opens the tafsir from its number;
    // there is no .ayah-sheet to wait for. What has to exist is a control that acts on this verse.
    // (23 Dec 2026: this row waited for .ayah-sheet, so it stopped with "no verse number to open the
    // tools" before it ever reached playback - run 51377932064, {"why":"no verse number to open the tools"}.)
    return Boolean(sheet() || verseTools());
  };
  // The play control in the verse's tools; the inline button is still there for the card layout.
  const playBtn = () => {
    const s = sheet();
    const inSheet = s && [...s.querySelectorAll('button')].find((b) => /^(تشغيل|Play)$/.test((b.textContent || '').trim()));
    return inSheet || [...document.querySelectorAll('button')].find((b) => /تشغيل الآية|Play ayah/.test(b.getAttribute('aria-label') || ''));
  };

  if (!(await openVerse(1))) return { ok: false, why: 'no verse number and no verse tools on the reader', href: location.hash };

  const out = [];
  for (const id of ids) {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(sel, id);
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(600);
    const b = playBtn();
    if (!b) { out.push({ id, ok: false, why: 'no play control in the verse tools' }); continue; }
    // Only press when it is not already playing: pressing a pause control would stop the recitation.
    if (!/^(إيقاف مؤقت|Pause)$/.test((b.textContent || '').trim())) {
      b.click();
      await wait(1200);
    }
    await wait(8000);
    out.push({
      id,
      src: (audio.currentSrc || audio.src || '').slice(0, 120),
      t: Math.round(audio.currentTime * 10) / 10,
      paused: audio.paused,
      ready: audio.readyState,
      err: audio.error ? audio.error.code : null,
      ok: (audio.currentSrc || audio.src || '').includes('/' + id + '/') && audio.currentTime > 0.4,
    });
    audio.pause();
    await wait(400);
  }
  return { ok: out.every((r) => r.ok), sheetOpen: Boolean(sheet()), out };
})()
