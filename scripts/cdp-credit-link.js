(async () => {
  // Tanzil's terms ask for the source named AND a link to tanzil.net. This reads the credit line as the
  // app emits it: the anchor's href, whether it is on screen, and whether anything sits over it.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  if (window.__yaqeenGo) window.__yaqeenGo({ name: 'content', id: 'duas' });
  await wait(2500);
  const credit = document.querySelector('.quran-credit');
  const a = credit ? credit.querySelector('a') : null;
  if (!a) return { ok: false, why: 'no link in the credit line', credit: credit ? (credit.textContent || '').trim() : null };
  const r = a.getBoundingClientRect();
  const at = document.elementFromPoint(Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2));
  const out = {
    href: a.getAttribute('href'),
    text: (a.textContent || '').trim(),
    inView: r.top >= 0 && r.bottom <= window.innerHeight,
    covered: !(at === a || a.contains(at) || at?.contains(a)),
    width: Math.round(r.width),
    height: Math.round(r.height),
  };
  // The Arabic UI names the source «مشروع تنزيل», the English one «Tanzil Project». Both name Tanzil.
  out.ok = out.href === 'https://tanzil.net' && out.inView && !out.covered && /(Tanzil|تنزيل)/.test(out.text) && out.width >= 40;
  return out;
})()
