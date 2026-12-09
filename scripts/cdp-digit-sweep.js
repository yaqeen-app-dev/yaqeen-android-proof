(async () => {
  // QA pass 36: the same digit defect was filed on four screens in one night while the home card printed
  // ٠٥:٠٧ correctly. This walks the main screens in Arabic and fails if any of them prints ASCII digits
  // on a line that is otherwise Arabic, so the next screen written cannot regress it.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const names = ['home', 'khatma', 'worldkhatma', 'budget', 'zakat', 'mirath', 'kids', 'helpcentre'];
  const ARABIC = /[\u0600-\u06FF]{3,}/;
  const LATIN_WORD = /[A-Za-z]{3,}/; // a URL, a source name or an English gloss: not a number we render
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
      if (!ARABIC.test(line) || LATIN_WORD.test(line)) continue;
      flagged.push({ name, line });
    }
  }
  console.log(JSON.stringify({ ok: flagged.length === 0, screens: seen.length, flagged: flagged.slice(0, 40) }));
})();
