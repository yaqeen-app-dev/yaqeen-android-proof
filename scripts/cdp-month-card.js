(async () => {
  // Row: the month card and the calendar under it are one picture of one store.
  // The frame the video was cut from showed «صلوات مسجلة ٠» beside «أيام كاملة ١» and a full day of dots.
  // This row logs five prayers through the app's own buttons, then reads the card's rendered numbers and
  // the calendar's dots and compares all three against the store itself, so a card that disagrees with
  // the calendar under it fails with the numbers attached instead of needing to be described.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const AR = '٠١٢٣٤٥٦٧٨٩';
  const toLatin = (s) => (s || '').replace(/[٠-٩]/g, (d) => String(AR.indexOf(d))).trim();
  window.__yaqeenGo({ name: 'tracking' });
  await wait(1200);
  // Five logged prayers is the state the card is about: a full day. The buttons are the app's own.
  for (let i = 0; i < 5; i++) {
    const b = [...document.querySelectorAll('button')].find((x) => (x.textContent || '').includes('سجّلها'));
    if (!b) break;
    b.click();
    await wait(700);
  }
  const st = (window.__yaqeenTest && window.__yaqeenTest.state && window.__yaqeenTest.state()) || {};
  const log = st.prayerLog || {};
  const days = Object.values(log).filter((l) => Array.isArray(l));
  const logged = days.reduce((n, l) => n + l.length, 0);
  const full = days.filter((l) => l.length >= 5).length;
  const shapes = Object.entries(log).map(([k, v]) => `${k}:${Array.isArray(v) ? 'array' : typeof v}`);
  const rows = [...document.querySelectorAll('.time-row')].map((r) => {
    const sp = r.querySelectorAll('span');
    return { label: (sp[0] && sp[0].textContent || '').trim(), value: (sp[1] && sp[1].textContent || '').trim() };
  });
  const pick = (label) => { const r = rows.find((x) => x.label === label); return r ? r.value : null; };
  const shownLogged = toLatin(pick('صلوات مسجلة'));
  const shownFull = toLatin(pick('أيام كاملة'));
  const dots = [...document.querySelectorAll('.cal-cell')].map((c) => c.querySelectorAll('.cal-dots i.on').length);
  const dotsMax = dots.length ? Math.max(...dots) : 0;
  const expectDots = Math.min(5, days.reduce((n, l) => Math.max(n, l.length), 0));
  const ok = logged >= 5 && shownLogged === String(logged) && shownFull === String(full) && dotsMax === expectDots;
  return { ok, logged, full, shownLogged, shownFull, dotsMax, expectDots, cellsWithDots: dots.filter((n) => n > 0).length, shapes: shapes.slice(0, 10) };
})()
