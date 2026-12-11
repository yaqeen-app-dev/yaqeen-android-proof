(async () => {
  // Row 22 device proof: the tafsir under each ayah. Open the reader on al-Fatiha, open the first
  // verse's tools, press tafsir, and read the tafsir block the screen actually renders. The block is the
  // pre-line div; a screen that only swaps a label does not put text in it.
  //
  // 1.1 moved the control: the verses run as one mushaf flow and each verse's tools sit in the sheet
  // that opens from its number. This row used to look for the inline «الآية 1 — التفسير» button, which
  // no longer exists in that layout, so it failed while the tafsir worked. It now walks the same path a
  // person does and refuses to report unless the tools are actually open.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  window.__yaqeenGo({ name: 'reader', surah: 1 });
  await wait(2000);
  const labels = [...document.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') || '').filter(Boolean);
  const sheet = () => document.querySelector('.ayah-sheet');
  // Open the first verse's tools from its number.
  if (!sheet()) {
    const num = [...document.querySelectorAll('.mushaf-num')][0];
    if (num) { num.click(); await wait(800); }
  }
  const inSheet = sheet() && [...sheet().querySelectorAll('button')].find((b) => /^(التفسير|Tafsir)$/.test((b.textContent || '').trim()));
  const inline = [...document.querySelectorAll('button')].find((b) => /الآية 1 — التفسير|Ayah 1 — tafsir/.test(b.getAttribute('aria-label') || ''));
  const btn = inSheet || inline;
  if (!btn) return { ok: false, why: 'no tafsir control for the first ayah', sheetOpen: Boolean(sheet()), labels: labels.slice(0, 25) };
  btn.click();
  // The tafsir text of the verse: the mushaf sheet prints it in .tafsir-text, the card layout in a
  // pre-line block. Read whichever the screen actually rendered.
  let text = '';
  let missing = false;
  for (let i = 0; i < 12; i++) {
    await wait(1000);
    const el = document.querySelector('.tafsir-text')
      || [...document.querySelectorAll('div')].find((d) => d.style && d.style.whiteSpace === 'pre-line' && (d.innerText || '').trim().length > 40);
    text = el ? (el.innerText || el.textContent || '').trim() : '';
    if (/لم يُضمَّن التفسير|not bundled/.test(document.body.innerText || '')) { missing = true; break; }
    if (text.length > 40) break;
  }
  const body = document.body.innerText || '';
  const loading = /يُحمَّل التفسير|Loading tafsir/.test(body);
  const failed = /تعذر التحميل؛ يحتاج أول مرة إنترنت|Could not load; the first load needs internet/.test(body);
  return {
    ok: text.length > 40,
    chars: text.length,
    missingFromBuild: missing,
    sample: text.slice(0, 220),
    from: inSheet ? 'verse tools' : 'inline control',
    loading,
    failedOffline: failed,
  };
})()
