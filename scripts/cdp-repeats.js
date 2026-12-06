(async () => {
  // Row 206 device proof: open the mutashabihat screen, press the example button, and read the result
  // block. The button is a real click on the app's own control; the search then runs on the device.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  window.__yaqeenGo({ name: 'repeats' });
  await wait(1200);
  const btn = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').includes('جرّب مثالاً'));
  if (!btn) return { ok: false, why: 'no example button', text: (document.body.innerText || '').slice(0, 120) };
  btn.click();
  for (let i = 0; i < 12; i++) {
    await wait(500);
    const body = document.body.innerText || '';
    if (body.includes('الموضع الذي اخترته')) {
      return { ok: true, hasPlaces: body.includes('تتكرر بنصها في'), sample: body.slice(body.indexOf('الموضع الذي اخترته'), body.indexOf('الموضع الذي اخترته') + 160) };
    }
  }
  return { ok: false, why: 'results never rendered', text: (document.body.innerText || '').slice(0, 200) };
})()
