(async () => {
  // QA pass 37 (A): an Android WebView answers window.confirm() without ever showing it, so each of the
  // app's six confirmations was a button that silently did nothing. This taps the real reset button and
  // requires a dialog drawn in the page, then cancels and requires the data to still be there.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = { ok: false };
  const buttons = () => [...document.querySelectorAll('button')].map((b) => (b.textContent || '').trim());

  try {
    window.__yaqeenGo({ name: 'settings' });
  } catch (e) {
    out.why = 'navigation failed: ' + e;
    return out;
  }
  await wait(1600);

  const reset = [...document.querySelectorAll('button')].find((b) => /إعادة ضبط/.test(b.textContent || ''));
  if (!reset) {
    out.why = 'no reset button on the settings screen';
    out.buttons = buttons().slice(0, 30);
    return out;
  }
  reset.click();
  await wait(700);

  const dialog = document.querySelector('[role="dialog"]');
  out.dialogShown = !!dialog;
  out.dialogText = dialog ? (dialog.innerText || '').replace(/\n+/g, ' | ') : null;
  if (!dialog) {
    out.why = 'the reset button drew no dialog in the page';
    return out;
  }

  const cancel = [...dialog.querySelectorAll('button')].find((b) => /إلغاء|Cancel/.test(b.textContent || ''));
  out.dialogButtons = [...dialog.querySelectorAll('button')].map((b) => (b.textContent || '').trim());
  if (!cancel) {
    out.why = 'the dialog has no cancel button';
    return out;
  }
  cancel.click();
  await wait(600);

  out.closedAfterCancel = !document.querySelector('[role="dialog"]');
  const keys = Object.keys(localStorage).filter((k) => k.startsWith('yaqeen.'));
  out.keptSettings = keys.some((k) => k.startsWith('yaqeen.settings.v1'));
  out.keys = keys;
  // Run 48216015314: the 1.0.28 copy pass rewrote this line to «سيُحذف كل ما هو محفوظ على هذا الجهاز
  // لحسابك: ...» and the check still looked for the old «سيتم حذف إعداداتك», so a working dialog was red.
  out.ok = out.dialogShown && /سيُحذف كل ما هو محفوظ/.test(out.dialogText || '') && out.dialogButtons.includes('امسح كل شيء') && out.closedAfterCancel && out.keptSettings;
  if (!out.ok) out.why = 'a condition above is false';
  return out;
})();
