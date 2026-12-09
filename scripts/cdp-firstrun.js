// Runs inside the app's WebView (see cdp-eval.mjs). Row 241, the first-run setup: the app must greet
// a device that has never opened it and carry it through its own setup steps. Read through the page,
// not uiautomator: on this screen the accessibility dump came back with every text empty while the
// screen was plainly drawn (run 47827290969, artifacts/first-run.xml).
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const body = () => (document.body.innerText || '').replace(/\s+/g, ' ');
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

  let first = '';
  for (let i = 0; i < 20; i++) {
    first = body();
    if (first.includes('أهلاً بك في يقين')) break;
    await wait(500);
  }
  const nextHit = findBtn('التالي');
  if (!nextHit) return { ok: false, why: 'no next button on the first screen', first: first.slice(0, 200) };
  nextHit.el.click();
  let second = '';
  for (let i = 0; i < 20; i++) {
    await wait(500);
    second = body();
    if (second.includes('اختر اللغة')) break;
  }
  const next2Hit = findBtn('التالي');
  if (next2Hit) {
    next2Hit.el.click();
    await wait(1500);
  }
  const third = body();
  return {
    ok: first.includes('أهلاً بك في يقين') && second.includes('اختر اللغة'),
    welcome: first.includes('أهلاً بك في يقين'),
    languageStep: second.includes('اختر اللغة'),
    locationStep: third.includes('حدد موقعك'),
    first: first.slice(0, 120),
    second: second.slice(0, 120),
    third: third.slice(0, 120),
    nextRoute: nextHit.route,
    next2Route: next2Hit ? next2Hit.route : null,
  };
})()
