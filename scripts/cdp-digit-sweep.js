(async () => {
  // QA pass 36: the same digit defect was filed on four screens in one night while the home card printed
  // ٠٥:٠٧ correctly. This walks the main screens in Arabic and fails if any of them prints ASCII digits
  // on a line that is otherwise Arabic, so the next screen written cannot regress it.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  // 'tracking' is here because it was the screen that mixed scripts and no row looked at it: the month
  // header read «ديسمبر ٢٠٢٦» and the day cells read 1..31, in one view. The static gate could not see it
  // either - it flags a formatter used wrongly, and the grid printed a bare Number(d.slice(8)).
  const names = ['home', 'tracking', 'khatma', 'worldkhatma', 'budget', 'zakat', 'mirath', 'kids', 'helpcentre'];
  const ARABIC = /[\u0600-\u06FF]{3,}/;
  const LATIN_WORD = /[A-Za-z]{3,}/; // a URL, a source name or an English gloss: not a number we render
  // A licence keeps its own name in Latin letters, digits and all: «رخصة نسب المصنف · CC BY 3.0» was
  // flagged on four screens because CC and BY are two letters each. The name is right as printed.
  const LICENCE = /(CC BY|CC-BY|CC0|MIT|GPL|Apache|BSD)/;
  const flagged = [];
  const seen = [];
  for (const name of names) {
    try {
      window.__yaqeenGo({ name });
    } catch {
      flagged.push({ name, line: 'navigation failed' });
      continue;
    }
    await wait(1400);
    const text = document.body.innerText || '';
    seen.push({ name, chars: text.length });
    for (const raw of text.split('\n')) {
      const line = raw.trim();
      if (!line || !/[0-9]/.test(line)) continue;
      if (!ARABIC.test(line) || LATIN_WORD.test(line) || LICENCE.test(line)) continue;
      flagged.push({ name, line });
    }
  }
  return { ok: flagged.length === 0, screens: seen.length, flagged: flagged.slice(0, 40) };
})();
