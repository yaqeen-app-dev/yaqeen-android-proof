// Row 151, the NASA images beside verses about the sun and moon. The point of the check is that the
// pictures are really in the app (not a broken image box), that each one carries its credit and source,
// and that the verses render as Quranic text. Lazy loading means the images only load once they are on
// screen, so the check scrolls the page first.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  window.__yaqeenGo({ name: 'cosmos' });
  await wait(1500);
  for (let y = 0; y < 4000; y += 600) {
    window.scrollTo(0, y);
    await wait(250);
  }
  window.scrollTo(0, 0);
  await wait(800);
  const imgs = [...document.querySelectorAll('img')].map((i) => ({ src: i.getAttribute('src') || '', w: i.naturalWidth, h: i.naturalHeight }));
  const t = document.body.innerText || '';
  const out = {
    images: imgs.length,
    loaded: imgs.filter((i) => i.w > 0 && i.h > 0).length,
    sizes: imgs.map((i) => `${i.w}x${i.h}`),
    nasaCredit: /NASA|ناسا/.test(t),
    nasaSourceLinks: (t.match(/https?:\/\/[^\s]*nasa\.gov[^\s]*/gi) || []).length,
    // The reference is «القرآن ٢:٢٩» in Arabic: same citation, either digit script.
    verseRefs: (t.match(/القرآن [0-9\u0660-\u0669]+:[0-9\u0660-\u0669]+|Quran [0-9\u0660-\u0669]+:[0-9\u0660-\u0669]+/g) || []).length,
    hasFactLines: document.querySelectorAll('li').length,
  };
  out.ok = out.loaded >= 2 && out.nasaCredit && out.nasaSourceLinks >= 2 && out.verseRefs >= 2 && out.hasFactLines >= 2;
  return out;
})()
