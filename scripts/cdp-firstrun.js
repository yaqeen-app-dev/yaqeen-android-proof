// Runs inside the app's WebView (see cdp-eval.mjs). Row 241, the first-run setup: the app must greet
// a device that has never opened it and carry it through its own setup steps. Read through the page,
// not uiautomator: on this screen the accessibility dump came back with every text empty while the
// screen was plainly drawn (run 47827290969, artifacts/first-run.xml).
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const body = () => (document.body.innerText || '').replace(/\s+/g, ' ');
  let first = '';
  for (let i = 0; i < 20; i++) {
    first = body();
    if (first.includes('أهلاً بك في يقين')) break;
    await wait(500);
  }
  const next = [...document.querySelectorAll('button')].find((b) => (b.innerText || '').trim() === 'التالي');
  if (!next) return { ok: false, why: 'no next button on the first screen', first: first.slice(0, 200) };
  next.click();
  let second = '';
  for (let i = 0; i < 20; i++) {
    await wait(500);
    second = body();
    if (second.includes('اختر اللغة')) break;
  }
  const next2 = [...document.querySelectorAll('button')].find((b) => (b.innerText || '').trim() === 'التالي');
  if (next2) {
    next2.click();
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
  };
})()
