(async () => {
  // 1.0.44 turned every native <input type="number"> into a NumberField, because a native number input
  // draws ASCII whatever the page says. The money field is the one that has to keep its fraction, so
  // this row types a fraction the way a person would and then follows it into the app's own state:
  // if the field only looked right and dropped the decimal, the added line would read ١٢٥ instead of
  // ١٢٫٥ and this row would fail on the list, not on the field.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = { ok: false };
  const setNative = (el, value) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  localStorage.setItem('yaqeen.device.lang', 'ar');
  window.__yaqeenGo({ name: 'budget' });
  await wait(1400);

  const body = () => document.body.innerText || '';
  if (!body().includes('مصروف جديد')) {
    out.step = 'the budget screen did not open';
    return out;
  }

  const fields = [...document.querySelectorAll('input')];
  out.number_inputs_on_screen = fields.filter((i) => i.type === 'number').length;
  const amount = fields.find((i) => i.getAttribute('aria-label') === 'المبلغ');
  const item = fields.find((i) => (i.getAttribute('placeholder') || '') === 'البند');
  if (!amount || !item) {
    out.step = 'the amount or item field is not on the budget screen';
    out.labels = fields.map((i) => `${i.type}:${i.getAttribute('aria-label') || i.getAttribute('placeholder') || ''}`);
    return out;
  }
  out.type = amount.type;
  out.inputmode = amount.getAttribute('inputmode');

  // A fraction typed in Arabic-Indic, which is what an Arabic keyboard produces.
  setNative(amount, '١٢٫٥');
  await wait(300);
  out.shown_after_arabic = amount.value;
  const latin = setNative(amount, '');
  out.cleared = latin === undefined ? null : amount.value;
  setNative(amount, '12.5');
  await wait(300);
  out.shown_after_latin = amount.value;

  setNative(item, 'قهوة');
  await wait(200);
  const addBtn = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim() === 'أضف');
  if (!addBtn || addBtn.disabled) {
    out.step = 'the add button was missing or disabled with a name and an amount filled';
    return out;
  }
  addBtn.click();
  await wait(800);
  out.list_has_fraction = body().includes('١٢٫٥');
  out.list_has_whole_number = /(^|[^\u066B.])١٢٥([^\u066B]|$)/.test(body());
  out.line_shown = (body().match(/قهوة[^\n]*/) || [''])[0];

  out.ok =
    out.number_inputs_on_screen === 0 &&
    out.type === 'text' &&
    out.inputmode === 'decimal' &&
    out.shown_after_arabic === '١٢٫٥' &&
    out.shown_after_latin === '١٢٫٥' &&
    out.list_has_fraction === true &&
    out.list_has_whole_number === false;
  return out;
})()
