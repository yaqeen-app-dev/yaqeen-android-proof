(async () => {
  // Row 22 device proof: the tafsir under each ayah. Open the reader on al-Fatiha, press the tafsir
  // control on the first ayah, and read the tafsir block the screen actually renders. The block is the
  // pre-line div; a screen that only swaps a label does not put text in it.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  window.__yaqeenGo({ name: 'reader', surah: 1 });
  await wait(2000);
  const labels = [...document.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') || '').filter(Boolean);
  // The control's own label, read from src/screens/Reader.tsx. The old pattern here ("الآية 1 —
  // التفسير") never matched, so this check had never opened a tafsir at all (run 48103692780).
  const btn = [...document.querySelectorAll('button')].find((b) => /تفسير الآية|Tafsir of this ayah/.test(b.getAttribute('aria-label') || ''));
  if (!btn) return { ok: false, why: 'no tafsir control on the first ayah', labels: labels.slice(0, 25) };
  btn.click();
  let text = '';
  for (let i = 0; i < 12; i++) {
    await wait(1000);
    const block = [...document.querySelectorAll('div')].find(
      (d) => d.style && d.style.whiteSpace === 'pre-line' && (d.innerText || '').trim().length > 40,
    );
    text = block ? (block.innerText || '').trim() : '';
    if (text.length > 40) break;
  }
  const body = document.body.innerText || '';
  const loading = /يُحمَّل التفسير|Loading tafsir/.test(body);
  const failed = /تعذر التحميل؛ يحتاج أول مرة إنترنت|Could not load; the first load needs internet/.test(body);
  return {
    ok: text.length > 40,
    chars: text.length,
    sample: text.slice(0, 220),
    loading,
    failedOffline: failed,
  };
})()
