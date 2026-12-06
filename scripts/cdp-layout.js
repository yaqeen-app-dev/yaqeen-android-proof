(() => {
  const sub = document.querySelector('.brand-sub');
  const ch = document.querySelector('.brand-char');
  let header = false;
  if (sub && ch) {
    // Measure the tagline's real text box (a Range), not the element box: the text overflowed
    // its box on the first run, so the element rect said "no overlap" while the pixels did.
    const r = document.createRange();
    r.selectNodeContents(sub);
    const a = r.getBoundingClientRect(), b = ch.getBoundingClientRect();
    header = a.width > 0 && (a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1);
  }
  const city = document.querySelector('[data-yq="city-line"]');
  const date = document.querySelector('[data-yq="date-line"]');
  const hasYear = (t) => /\d{4}|[\u0660-\u0669]{4}/.test(t || '');
  const dateOwnLine = !!city && !!date && !hasYear(city.textContent) && hasYear(date.textContent);
  return { header, date: dateOwnLine };
})()
