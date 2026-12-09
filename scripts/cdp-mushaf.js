(async () => {
  // QA's headless browser showed سورة المائدة on the 3D mushaf's page while the selector and the DOM both
  // said «١. الفاتحة». A canvas that did not repaint in a browser without a GPU looks exactly like a wrong
  // surah, so this row asks the device: open the book, read what the page itself says, and check it against
  // the selector it was opened with. The screenshot this step always takes is the picture a person sees.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = { ok: false };
  localStorage.setItem('yaqeen.device.lang', 'ar');
  window.__yaqeenGo({ name: 'mushaf3d' });
  await wait(1800);

  const txt = (el) => (el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '');
  const all = document.body.innerText || '';
  out.screen_opened = all.includes('ثلاثي') || all.includes('كتاب مفتوح');

  // The selector is the control that names the surah; the page heading is what the open book prints.
  const select = document.querySelector('select');
  out.selector_value = select ? select.value : null;
  out.selector_label = select ? txt(select.options[select.selectedIndex]) : null;

  const faces = [...document.querySelectorAll('div')].filter((d) => d.style && d.style.textAlign === 'center' && d.style.fontWeight === '700');
  out.headings = faces.slice(0, 4).map(txt).filter(Boolean);

  // The verse text of the open page, taken from the widest text block on the book.
  const book = [...document.querySelectorAll('div')].filter((d) => d.style && /Amiri|Traditional Arabic/.test(d.style.fontFamily || ''));
  out.book_text = book.length ? txt(book[0]).slice(0, 80) : null;
  out.book_chars = book.length ? txt(book[0]).length : 0;

  const heading = out.headings[0] || '';
  const label = out.selector_label || '';
  // The heading has to name the surah the selector names. A page that prints another surah is a real bug;
  // an empty page means the book never painted, which is also a failure, and the screenshot says which.
  const named = label && heading && label.includes(heading);
  out.ok = out.screen_opened === true && out.book_chars > 50 && named === true;
  return out;
})()
