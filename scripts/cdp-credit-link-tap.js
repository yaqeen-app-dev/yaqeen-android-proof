(async () => {
  // The tap is the part a text check cannot prove: a link that looks right and goes nowhere passes every
  // reading of the DOM. This taps it and reports where the app's own page ended up.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  if (window.__yaqeenGo) window.__yaqeenGo({ name: 'content', id: 'duas' });
  await wait(2500);
  const a = document.querySelector('.quran-credit a');
  if (!a) return JSON.stringify({ ok: false, why: 'no link to tap' });
  const before = location.href;
  a.click();
  await wait(2500);
  const out = { clicked: true, href: a.getAttribute('href'), before, after: location.href };
  // The app must not have navigated its own page to the site: on the device the tap is a hand-off.
  out.appStayedPut = !location.href.includes('tanzil.net');
  out.ok = out.appStayedPut;
  return JSON.stringify(out);
})()
