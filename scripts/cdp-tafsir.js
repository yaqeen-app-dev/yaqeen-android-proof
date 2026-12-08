(async () => {
  // Row 22 device proof: the tafsir under each ayah. Open the reader on al-Fatiha, press the tafsir
  // control on the first ayah, and read the tafsir the screen actually renders.
  //
  // Run 48115489316 returned chars:0 here and it was this script, not the app: it looked for a div with
  // an inline white-space:pre-line, while src/screens/Reader.tsx renders <p class="tafsir-text"> styled by
  // src/styles.css, and it tested for two strings ("Loading tafsir", "the first load needs internet") that
  // the screen no longer has. Read the element the screen really uses, and require the block to sit under
  // the ayah rather than somewhere else on the page.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  window.__yaqeenGo({ name: 'reader', surah: 1 });
  await wait(2000);
  const btn = [...document.querySelectorAll('button')].find((b) =>
    /تفسير الآية|Tafsir of this ayah/.test(b.getAttribute('aria-label') || ''),
  );
  if (!btn) {
    const labels = [...document.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') || '').filter(Boolean);
    return { ok: false, why: 'no tafsir control on the first ayah', labels: labels.slice(0, 25) };
  }
  btn.click();
  let text = '';
  for (let i = 0; i < 12; i++) {
    await wait(1000);
    const p = document.querySelector('.tafsir-text');
    text = p ? (p.textContent || '').trim() : '';
    if (text.length > 40) break;
  }
  const p = document.querySelector('.tafsir-text');
  const panel = p ? p.closest('.tafsir-panel') : null;
  const verse = panel ? panel.parentElement : null;
  const panelText = panel ? (panel.innerText || '') : '';
  const verseText = verse ? (verse.innerText || '') : '';
  return {
    ok: text.length > 40,
    chars: text.length,
    sample: text.slice(0, 220),
    // The block must sit inside the same verse as the ayah it explains, not float somewhere else.
    underTheAyah: /بِسْمِ/.test(verseText),
    verseChars: verseText.length,
    // The credit line the app prints with a bundled tafsir, read from the panel itself.
    credit: /التفسير الميسّر|Tafsir al-Muyassar/.test(panelText),
    // Which of the panel's own states the screen is in when no text came back.
    opening: /جارٍ الفتح|Opening/.test(panelText),
    notBundled: /لم يُضمَّن التفسير|not bundled in this build/.test(panelText),
  };
})()
