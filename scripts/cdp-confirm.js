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
    console.log(JSON.stringify(out));
    return;
  }
  await wait(1600);

  const reset = [...document.querySelectorAll('button')].find((b) => /إعادة ضبط/.test(b.textContent || ''));
  if (!reset) {
    out.why = 'no reset button on the settings screen';
    out.buttons = buttons().slice(0, 30);
    console.log(JSON.stringify(out));
    return;
  }
  reset.click();
  await wait(700);

  const dialog = document.querySelector('[role="dialog"]');
  out.dialogShown = !!dialog;
  out.dialogText = dialog ? (dialog.innerText || '').replace(/\n+/g, ' | ') : null;
  if (!dialog) {
    out.why = 'the reset button drew no dialog in the page';
    console.log(JSON.stringify(out));
    return;
  }

  const cancel = [...dialog.querySelectorAll('button')].find((b) => /إلغاء|Cancel/.test(b.textContent || ''));
  out.dialogButtons = [...dialog.querySelectorAll('button')].map((b) => (b.textContent || '').trim());
  if (!cancel) {
    out.why = 'the dialog has no cancel button';
    console.log(JSON.stringify(out));
    return;
  }
  cancel.click();
  await wait(600);

  out.closedAfterCancel = !document.querySelector('[role="dialog"]');
  const keys = Object.keys(localStorage).filter((k) => k.startsWith('yaqeen.'));
  out.keptSettings = keys.some((k) => k.startsWith('yaqeen.settings.v1'));
  out.keys = keys;
  out.ok = out.dialogShown && /سيتم حذف إعداداتك/.test(out.dialogText || '') && out.closedAfterCancel && out.keptSettings;
  if (!out.ok) out.why = 'a condition above is false';
  console.log(JSON.stringify(out));
})();
