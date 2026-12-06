(async () => {
  // Row 159: every interactive control on the five nav tabs must have an accessible name. This is
  // the same measure a screen reader uses to decide what to announce, computed from the live DOM.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const name = (el) => {
    const aria = el.getAttribute('aria-label');
    if (aria && aria.trim()) return aria.trim();
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const t = by.split(/\s+/).map((id) => document.getElementById(id)?.textContent || '').join(' ').trim();
      if (t) return t;
    }
    const t = (el.textContent || '').trim();
    if (t) return t;
    const title = el.getAttribute('title');
    if (title && title.trim()) return title.trim();
    const lab = el.closest('label');
    if (lab && (lab.textContent || '').trim()) return lab.textContent.trim();
    if (el.tagName === 'INPUT') {
      const v = el.getAttribute('value');
      if (v && v.trim()) return v.trim();
      const ph = el.getAttribute('placeholder');
      if (ph && ph.trim()) return ph.trim();
    }
    return '';
  };
  const tabs = ['home', 'quran', 'prayer', 'adhkar', 'more'];
  const report = {};
  let unnamedTotal = 0;
  for (const tab of tabs) {
    window.__yaqeenGo({ name: tab });
    await wait(900);
    const ctrls = [...document.querySelectorAll('button, a[href], input, select, textarea, [role=button], [role=switch]')].filter((el) => el.offsetParent !== null);
    const unnamed = ctrls.filter((el) => !name(el)).map((el) => `${el.tagName.toLowerCase()}${el.className ? '.' + String(el.className).split(' ')[0] : ''}`);
    report[tab] = { controls: ctrls.length, unnamed: unnamed.slice(0, 8), unnamedCount: unnamed.length };
    unnamedTotal += unnamed.length;
  }
  return { ok: unnamedTotal === 0, unnamedTotal, report };
})()
