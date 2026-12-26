// Which language did the app render in? Decided from its own text, not from a flag.
//
// The point of this file: a driver that accepts either language still assumes there are two, so a third
// language passes silently. Here the app's rendered language is compared with the DEVICE's own locale, and
// a mismatch is a FAIL row rather than a quiet pass. Pure, so it can be proved without an emulator.
export function appLanguage(text) {
  const t = String(text || '');
  const arabic = (t.match(/[\u0600-\u06FF]/g) || []).length;
  const latin = (t.match(/[A-Za-z]/g) || []).length;
  if (arabic === 0 && latin === 0) return 'unknown';
  return arabic > latin ? 'ar' : 'en';
}

// The language a device locale asks for. '' means this file cannot say, which is itself a FAIL: an
// unreadable locale must not be treated as agreement.
export function expectedLanguage(locale) {
  const l = String(locale || '').trim().toLowerCase();
  if (l.startsWith('ar')) return 'ar';
  if (l.startsWith('en')) return 'en';
  return '';
}

export function languageVerdict(deviceLocale, renderedText) {
  const want = expectedLanguage(deviceLocale);
  const got = appLanguage(renderedText);
  if (!want) return { ok: false, want: '', got, why: 'device locale is ' + (deviceLocale || 'unread') + ', so there is nothing to compare the app against' };
  if (got === 'unknown') return { ok: false, want, got, why: 'the app rendered no readable letters, so its language cannot be judged' };
  if (got !== want) return { ok: false, want, got, why: 'device says ' + deviceLocale + ' but the app rendered in ' + got };
  return { ok: true, want, got, why: 'app rendered in ' + got + ', matching the device locale ' + deviceLocale };
}

// Did the phone actually take the locale the sweep asked for? Without this, a device that quietly stayed
// en-US compares English against English and passes: the same silent agreement that let 51951752507 call
// itself an Arabic sweep while rendering every one of its 140 entries in English.
export function localeVerdict(wantLocale, deviceLocale) {
  const want = String(wantLocale || '').trim();
  if (!want) return { ok: true, why: 'no locale was requested, so nothing to check' };
  const got = String(deviceLocale || '').trim();
  if (!got) return { ok: false, why: 'the sweep asked for ' + want + ' but the phone reported no locale at all' };
  if (got.toLowerCase() === want.toLowerCase()) return { ok: true, why: 'the phone is ' + got + ', as asked' };
  // Same language, different region is not a failure: an ar phone is an ar phone, and the sweep asserts the
  // language. A different language is.
  if (expectedLanguage(got) && expectedLanguage(got) === expectedLanguage(want)) {
    return { ok: true, why: 'the phone is ' + got + ', the same language as the ' + want + ' asked for' };
  }
  return { ok: false, why: 'the sweep asked for ' + want + ' but the phone is ' + got };
}
