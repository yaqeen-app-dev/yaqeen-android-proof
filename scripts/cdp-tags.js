(async () => {
  // Row 213 device proof. Opens the tracking screen with the app's own router (the More list tap is
  // covered by other checks and is flaky on this WebView), then uses the real buttons: log a prayer,
  // attach a context tag, and read the app's own state to prove the tag was stored - not just that a
  // button looks pressed - plus the seven-day line that separates on time from late.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const clickText = (t) => {
  // A label that a copy pass lengthens must not stop a click: run 48255179360 lost five channel rows
  // to an exact-text chip match after «المسجد النبوي» became «أذان من المسجد النبوي (تسجيل)». Exact
  // first, then the shortest button whose text contains the label; the route is reported.
  const findBtn = (label) => {
    const list = [...document.querySelectorAll('button')].filter((b) => (b.textContent || '').trim());
    const exact = list.find((b) => (b.textContent || '').trim() === label);
    if (exact) return { el: exact, route: 'exact' };
    const near = list
      .filter((b) => (b.textContent || '').includes(label))
      .sort((a, c) => (a.textContent || '').trim().length - (c.textContent || '').trim().length)[0];
    return near ? { el: near, route: 'substring' } : null;
  };

    const b = [...document.querySelectorAll('button')].find((x) => (x.textContent || '').includes(t));
    if (b) { b.click(); return true; }
    return false;
  };
  window.__yaqeenGo({ name: 'tracking' });
  await wait(1000);
  const onScreen = (document.body.innerText || '').includes('وسوم صلوات اليوم');
  // Log a prayer if the row offers it, then wait for the tag chips to appear: the chips only render
  // for a logged prayer, and clicking before they exist looked like "the tag did not store".
  const loggedNow = clickText('سجّلها');
  let chips = null;
  for (let i = 0; i < 20; i++) {
    await wait(250);
    chips = (findBtn('في المسجد') || {}).el || null;
    if (chips) break;
  }
  const tagged = chips ? (chips.click(), true) : false;
  if (tagged) await wait(900);
  const st = (window.__yaqeenTest && window.__yaqeenTest.state && window.__yaqeenTest.state()) || {};
  const d = new Date();
  const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const todayTags = (st.prayerTags || {})[key] || {};
  const tagCount = Object.values(todayTags).reduce((n, l) => n + (Array.isArray(l) ? l.length : 0), 0);
  const el = document.querySelector('[data-check="week-ontime-late"]');
  const weekLine = !!el && /\d+\s*\/\s*\d+/.test(el.textContent || '');
  return { ok: onScreen && weekLine && tagCount >= 1, onScreen, weekLine, tagCount, logged: ((st.prayerLog || {})[key] || []).length, tags: todayTags };
})()
