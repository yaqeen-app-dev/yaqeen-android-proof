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
  const block = () => document.querySelector('.tafsir-text')
    || [...document.querySelectorAll('div')].find((d) => d.style && d.style.whiteSpace === 'pre-line' && (d.innerText || '').trim().length > 40);
  // The layout the reader actually renders: the ayah number IS the tafsir control, and pressing it puts
  // the block on the screen. No sheet is involved. (23 Dec 2026: this row required .ayah-sheet, which the
  // reader does not render, so it reported a missing control while the block was one tap away. Run
  // 51377932064 is the proof: sheetOpen false, with «تفسير الآية» on every ayah's number.)
  const nums = [...document.querySelectorAll('.mushaf-num')];
  if (nums.length) { nums[0].click(); await wait(1200); }
  // Older layout, kept as a fallback: the number opens a sheet that carries a «التفسير» button.
  let from = 'ayah number';
  let btn = null;
  if (!block()) {
    const s = sheet();
    btn = (s && [...s.querySelectorAll('button')].find((b) => /^(التفسير|Tafsir)$/.test((b.textContent || '').trim())))
      || [...document.querySelectorAll('button')].find((b) => /الآية 1 — التفسير|Ayah 1 — tafsir/.test(b.getAttribute('aria-label') || ''));
    if (btn) { from = s ? 'verse tools' : 'inline control'; btn.click(); }
  }
  if (!block() && !btn) return { ok: false, why: 'no tafsir control and no tafsir block for the first ayah', sheetOpen: Boolean(sheet()), numbers: nums.length, labels: labels.slice(0, 25) };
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
    from,
    loading,
    failedOffline: failed,
  };
})()
