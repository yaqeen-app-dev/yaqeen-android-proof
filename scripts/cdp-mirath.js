(async () => {
  // QA pass 29: 1 شقيقة + 1 أخت لأب on 120,000 dropped the paternal sister completely - she had no row
  // and the full sister printed 1/1 (120,000). She takes the sixth that completes two thirds, and the
  // leftover returns to both by radd: 90,000 to the full sister and 30,000 to the paternal one.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const digits = (s) =>
    String(s || '')
      .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660))
      .replace(/[\u066B\u066C,\u00A0\s]/g, '');
  const setVal = (el, v) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const clickText = (t) => {
    const el = Array.from(document.querySelectorAll('button, a, [role="button"], div, span')).find((e) => (e.textContent || '').trim() === t);
    if (el) { el.click(); return true; }
    return false;
  };
  const bump = async (label, times) => {
    for (let i = 0; i < times; i++) {
      const row = Array.from(document.querySelectorAll('.row.between')).find((r) => (r.textContent || '').includes(label));
      if (!row) return false;
      const btns = row.querySelectorAll('button');
      if (!btns.length) return false;
      btns[btns.length - 1].click();
      await wait(250);
    }
    return true;
  };
  const rows = () =>
    Array.from(document.querySelectorAll('.item')).map((it) => {
      const title = (it.querySelector('.item-title') || {}).textContent || '';
      const frac = (it.querySelector('b') || {}).textContent || '';
      const sub = (it.querySelector('.item-sub') || {}).textContent || '';
      const each = (sub.split('لكل واحد:')[1] || '').trim();
      const total = (sub.split('الإجمالي:')[1] || '').split('—')[0].trim();
      return { title: title.trim(), frac: frac.trim(), total: digits(total), each: digits(each) };
    });

  if (!/حاسبة المواريث/.test(document.body.innerText || '')) {
    clickText('المزيد'); await wait(1400);
    const link = Array.from(document.querySelectorAll('button, a, [role="button"]')).find((e) => /حاسبة المواريث/.test(e.textContent || ''));
    if (link) { link.scrollIntoView({ block: 'center' }); await wait(300); link.click(); await wait(1500); }
  }
  if (!/حاسبة المواريث/.test(document.body.innerText || '')) return { ok: false, why: 'mirath screen did not open' };

  const est = document.querySelector('input.search');
  if (est) setVal(est, '120000');
  await wait(400);

  const okBump = (await bump('الأخوات الشقيقات', 1)) && (await bump('الأخوات لأب', 1));
  await wait(900);
  const form1 = rows();
  const f1 = form1.find((r) => /الشقيقة/.test(r.title));
  const p1 = form1.find((r) => /لأب/.test(r.title));
  const form1Ok = !!f1 && !!p1 && f1.total === '90000' && p1.total === '30000';

  await bump('الأخوات لأب', 1);
  await wait(900);
  const form2 = rows();
  const f2 = form2.find((r) => /الشقيقة/.test(r.title));
  const p2 = form2.find((r) => /لأب/.test(r.title));
  const form2Ok = !!f2 && !!p2 && f2.total === '90000' && p2.total === '30000' && p2.each === '15000';

  // Leave the screen on the shares card so the screenshot the harness takes shows the numbers.
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  const card = Array.from(document.querySelectorAll('.card')).find((c) => /الأنصبة/.test(c.textContent || ''));
  if (card) card.scrollIntoView({ block: 'start' });
  await wait(500);

  return {
    ok: okBump && form1Ok && form2Ok,
    form1Ok,
    form2Ok,
    form1,
    form2,
    sourceShown: /islamqa\.info\/[a-z]{2}\/answers\/160012/.test(document.body.innerText || ''),
    lang: document.documentElement.lang,
  };
})()
