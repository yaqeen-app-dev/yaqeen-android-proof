(async () => {
  // QA pass 21 on the phone: an adhkar card that holds more than one ayah has to draw the ayat in
  // Quran order, with each number on the line of the ayah it belongs to. The web build was checked
  // this way and by screenshot; this is the same reading of the DOM on the device.
  // The card is the three Quls in أذكار الصباح والمساء: 18 lines, 3 basmala lines with no number,
  // then 112:1-4, 113:1-5, 114:1-6.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const want = [1, 2, 3, 4, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 6];
  window.__yaqeenGo({ name: 'adhkar', category: 27 });
  let card = null;
  for (let i = 0; i < 20; i++) {
    await wait(500);
    const conts = [...document.querySelectorAll('.adhkar-text')];
    card = conts.find((c) => c.querySelectorAll('.adhkar-ayah').length > 10) || null;
    if (card) break;
  }
  if (!card) return { ok: false, why: 'no multi-ayah card rendered' };
  const lines = [...card.querySelectorAll('.adhkar-ayah')];
  const read = lines.map((d) => {
    const m = d.querySelector('.ayah-mark');
    const label = m ? m.getAttribute('aria-label') || '' : '';
    const digits = (label.match(/[0-9\u0660-\u0669]+/) || [''])[0];
    const arabic = '٠١٢٣٤٥٦٧٨٩';
    const num = digits
      ? Number(digits.replace(/[\u0660-\u0669]/g, (c) => String(arabic.indexOf(c))))
      : null;
    const text = (d.innerText || '').replace(/\s+/g, ' ').trim();
    // A number is only right if it sits on the line that quotes an ayah, never on a basmala line.
    return { num, text: text.slice(0, 24), basmala: /^بسم الله/.test(text) };
  });
  const marks = read.filter((r) => r.num !== null).map((r) => r.num);
  const marksOnBasmala = read.filter((r) => r.basmala && r.num !== null).length;
  const emptyNumbered = read.filter((r) => r.num !== null && r.text.length < 8).length;
  const ok =
    marks.length === want.length &&
    marks.every((n, i) => n === want[i]) &&
    marksOnBasmala === 0 &&
    emptyNumbered === 0;
  return {
    ok,
    lines: lines.length,
    marks,
    marksOnBasmala,
    emptyNumbered,
    first: read[0]?.text ?? null,
    last: read[read.length - 1]?.text ?? null,
  };
})()
