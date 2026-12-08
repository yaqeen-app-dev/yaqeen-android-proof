// Sets the reminder screen's own time field to two minutes from the device's clock, so the reminder the
// harness adds next is due in two minutes and the OS has to hold that alarm and fire it.
// Nothing moves the device clock: the old check jumped the clock to just before the alarm, the app then
// re-registered its daily reminder for the next occurrence in the new timeline, and the alarm sat eleven
// hours out (run 47914338005: whenElapsed=+11h3m58s), so it could never fire inside the check.
// The field is React-controlled, so the value goes in through the native setter and an input event, and
// the value is read back a moment later: if React did not take it, the render puts the old time back.
(async () => {
  const el = document.querySelector('input[aria-label="الوقت / Time"]') || document.querySelector('input[type="time"]');
  if (!el) return { ok: false, reason: 'no time field on the reminders screen' };
  const t = new Date(Date.now() + 120000);
  const v = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 400));
  return { ok: el.value === v, set: v, shown_after: el.value, device_now: new Date().toString() };
})()
