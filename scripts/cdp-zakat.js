(async () => {
  // QA pass 27: the nisab was always 85 g of gold, so a silver-only holding of 600 g at 80 (48,000)
  // was told it was below the nisab (552,500) and owed nothing. This drives the calculator the way a
  // person would and reads what the screen actually says: the label must name the basis it applied,
  // and a silver-only holding must owe 2.5% of 48,000 = 1,200.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const setVal = (el, v) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const digits = (s) =>
    String(s || '')
      .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660))
      .replace(/[\u066B\u066C,\u00A0\s]/g, '');

  if (window.__yaqeenGo) window.__yaqeenGo({ name: 'zakat' });
  await wait(1500);

  const inputs = Array.from(document.querySelectorAll('input.search'));
  if (inputs.length < 7) return { ok: false, why: 'inputs not found', found: inputs.length };
  // Order on the screen: cash, business, gold g, silver g, debts, gold price, silver price.
  const want = ['0', '0', '0', '600', '0', '6500', '80'];
  inputs.slice(0, 7).forEach((el, i) => setVal(el, want[i]));
  await wait(1200);

  const rowOf = (prefix) => {
    const row = Array.from(document.querySelectorAll('.time-row')).find((r) => (r.textContent || '').includes(prefix));
    if (!row) return null;
    const val = row.querySelector('.val');
    return { label: (row.querySelector('span') || {}).textContent || '', value: val ? val.textContent : '' };
  };
  const nisab = rowOf('النصاب');
  const due = rowOf('الزكاة المستحقة');
  const body = document.body.innerText || '';
  const sourceShown = /islamqa\.info\/[a-z]{2}\/answers\/193553/.test(body);
  const goldOnly = /النصاب \([^)]*ذهب\)/.test(body);
  const silverBasis = /النصاب \([^)]*فضة\)/.test(body);

  const silverOk = !!nisab && !!due && digits(nisab.value) === '47600' && digits(due.value) === '1200' && silverBasis && sourceShown;

  // Second case, QA pass 27: with both prices left at zero there is no nisab to reach, so the screen
  // must ask for a price instead of printing a zero threshold and a "below the nisab" sentence.
  setVal(inputs[0], '1000');
  setVal(inputs[1], '0');
  setVal(inputs[2], '0');
  setVal(inputs[3], '0');
  setVal(inputs[4], '0');
  setVal(inputs[5], '0');
  setVal(inputs[6], '0');
  await wait(1500);
  const zeroBody = document.body.innerText || '';
  const zeroNisab = rowOf('النصاب');
  const zeroDue = rowOf('الزكاة المستحقة');
  const zeroOk =
    /لا يمكن حساب النصاب/.test(zeroBody) &&
    !/لم يبلغ مالك النصاب/.test(zeroBody) &&
    !!zeroNisab && zeroNisab.value.trim() === '—' &&
    !!zeroDue && zeroDue.value.trim() === '—';

  // Leave the screen on the result card, keyboard down, so the screenshot the harness takes after this
  // step shows the numbers rather than the input the script happened to finish typing into.
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  const resultCard = Array.from(document.querySelectorAll('.card')).find((c) => /إجمالي الأصول/.test(c.textContent || ''));
  if (resultCard) resultCard.scrollIntoView({ block: 'center' });
  await wait(500);

  return {
    ok: silverOk && zeroOk,
    silverOk,
    zeroOk,
    nisabLabel: nisab ? nisab.label.trim() : null,
    nisabValue: nisab ? nisab.value.trim() : null,
    dueValue: due ? due.value.trim() : null,
    zeroNisabLabel: zeroNisab ? zeroNisab.label.trim() : null,
    zeroNisabValue: zeroNisab ? zeroNisab.value.trim() : null,
    zeroDueValue: zeroDue ? zeroDue.value.trim() : null,
    zeroSentence: (zeroBody.match(/لا يمكن حساب النصاب[^\n]*/) || [null])[0],
    silverBasis,
    goldOnly,
    sourceShown,
    lang: document.documentElement.lang,
  };
})()
