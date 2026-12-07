(async () => {
  // Row 47 device proof: the word being recited is highlighted as the chapter plays. Press the app's
  // own highlight control on the listen screen, then read the word the screen has painted and read it
  // again a few seconds later. A static paint is not a highlight; it has to move with the recitation.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const painted = () =>
    [...document.querySelectorAll('span')]
      .filter((s) => /212,\s*175,\s*55/.test(s.getAttribute('style') || ''))
      .map((s) => (s.innerText || '').trim())
      .filter(Boolean);
  window.__yaqeenGo({ name: 'audio', surah: 1 });
  await wait(2000);
  const btn = [...document.querySelectorAll('button')].find((b) =>
    /تشغيل مع تظليل الكلمة|Play with word highlight/.test(b.innerText || ''),
  );
  if (!btn) return { ok: false, why: 'no highlight control on the listen screen', body: (document.body.innerText || '').slice(0, 300) };
  btn.click();
  let first = null;
  for (let i = 0; i < 20; i++) {
    await wait(1000);
    const p = painted();
    if (p.length) { first = p.join(' '); break; }
  }
  const body = document.body.innerText || '';
  const offline = /تعذر تحميل التوقيت|Could not load the timing/.test(body);
  const running = /إيقاف التظليل|Stop highlight/.test(body);
  await wait(4000);
  const later = painted().join(' ');
  return {
    ok: !!first && !!later && first !== later,
    first: (first || '').slice(0, 60),
    later: (later || '').slice(0, 60),
    running,
    needsInternet: offline,
    body: body.slice(0, 200),
  };
})()
