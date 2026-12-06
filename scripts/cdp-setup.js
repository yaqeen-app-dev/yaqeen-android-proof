// Runs inside the app's WebView (see cdp-eval.mjs). Puts the device into the state the phone-only
// checks need: a location so the adhan plan can be built, notifications on, and the voice-control
// button visible.
//
// This used to write localStorage directly under 'yaqeen.settings.v1'. That key is only the
// signed-out store: once an account is signed in the app reads 'yaqeen.settings.v1:<accountId>',
// so every value written here was ignored. That is why the voice button never rendered and why the
// alarm and reminder checks found zero alarms: there was no location, so no plan, so nothing was
// scheduled. Go through the app's own update() and then read the state back, so the result says
// whether the app really took the values.
(async () => {
  const t0 = window.__yaqeenTest;
  const t = t0;
  if (!t || !t.update) return { ok: false, reason: 'no test hook' };
  t.update({
    coords: t.state().coords || { lat: 28.0919, lon: 30.7554, city: 'المنيا', country: 'EG' },
    notifications: true,
    voiceControl: true,
    prayerAlerts: t.state().prayerAlerts || { fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true },
  });
  // React applies the update on the next render and the seam re-installs itself with the new state
  // after that, so reading back in the same tick returns the OLD state and reported ok:false even
  // though the app had taken the values (run 47693932746). Wait for the re-render, then read the
  // fresh hook.
  await new Promise((r) => setTimeout(r, 2000));
  const s = window.__yaqeenTest.state();
  return {
    ok: !!s.coords && s.notifications === true && s.voiceControl === true,
    coords: s.coords,
    voiceControl: !!s.voiceControl,
    notifications: !!s.notifications,
    keys: Object.keys(localStorage).filter((k) => k.startsWith('yaqeen.settings')),
    lang: s.lang || null,
  };
})()
