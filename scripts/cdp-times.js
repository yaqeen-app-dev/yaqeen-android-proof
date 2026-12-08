(async () => {
  // QA pass 26: the prayer card reads «١١:٤٦ ص» while the app's own formatter pins Latin digits, and the
  // reminders row printed raw Latin. Both cannot be right, and whichever it is affects every time in the
  // app. This reads what the screen actually shows on both screens and compares the digit system, so the
  // answer is the phone's, not a reading of the source.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const kind = (s) => {
    const t = String(s || '');
    if (/[\u0660-\u0669]/.test(t)) return 'arabic-indic';
    if (/[0-9]/.test(t)) return 'latin';
    return 'none';
  };
  const meridiem = (s) => {
    const t = String(s || '');
    if (/[\u0635\u0645]\b|\u0635\u0646/.test(t)) return 'ar';
    if (/am|pm/i.test(t)) return 'latin';
    return 'none';
  };
  if (window.__yaqeenGo) window.__yaqeenGo({ name: 'home' });
  await wait(1800);
  const homeTime = (document.querySelector('.at') || {}).textContent || '';
  if (window.__yaqeenGo) window.__yaqeenGo({ name: 'reminders' });
  await wait(1800);
  const rows = Array.from(document.querySelectorAll('strong')).map((el) => el.textContent || '').filter((t) => /\d/.test(t) || /[\u0660-\u0669]/.test(t));
  const field = (document.querySelector('input[type="time"]') || {}).value || '';
  const homeKind = kind(homeTime);
  const rowKind = rows.length ? kind(rows[0]) : 'none';
  return {
    // The row passes when the app draws a time the same way on both screens. It does not decide which
    // system is right; it makes the app consistent, and the values it returns say which one it uses.
    ok: homeKind !== 'none' && rowKind !== 'none' && homeKind === rowKind,
    homeTime: homeTime.trim(),
    homeKind,
    homeMeridiem: meridiem(homeTime),
    reminderRows: rows.slice(0, 3),
    reminderRowKind: rowKind,
    reminderMeridiem: rows.length ? meridiem(rows[0]) : 'none',
    timeFieldValue: field,
    lang: document.documentElement.lang,
  };
})()
