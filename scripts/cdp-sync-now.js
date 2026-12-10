// Presses the Account screen's «زامن الآن» the way a person does: the «المزيد» tab, the «حسابي» row, then
// the button. Used by the row that checks the button keeps a newer value the account holds instead of
// putting this device's older copy back.
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const txt = () => document.body.innerText || '';
  const btn = (re) => [...document.querySelectorAll('button')].find((b) => !b.disabled && re.test((b.textContent || '').trim())) || null;
  const click = (re) => { const b = btn(re); if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true; };
  const rowByPrefix = (label) => {
    const r = [...document.querySelectorAll('button, .tab, a')].find((e) => !e.disabled && (e.textContent || '').trim().startsWith(label));
    if (!r) return false;
    r.scrollIntoView({ block: 'center' }); r.click(); return true;
  };
  const waitFor = async (fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = fn(); if (v) return v; await sleep(250); } return null; };
  const out = { ok: false, steps: {} };

  let onAccount = null;
  for (let i = 0; i < 4 && !onAccount; i++) {
    click(/^المزيد$/); await sleep(1300);
    rowByPrefix('حسابي'); await sleep(1600);
    onAccount = await waitFor(() => (/زامن الآن/.test(txt()) ? 'the account screen is up' : null), 12000);
  }
  out.steps.account_screen = { ok: !!onAccount, saw: onAccount || txt().slice(0, 200) };

  const pressed = click(/^زامن الآن$/);
  // The toast is the app's own answer that the button ran; it is read right after the press because it goes.
  const toast = await waitFor(() => (/تمت المزامنة|المزامنة متوقفة/.test(txt()) ? (txt().match(/تمت المزامنة|المزامنة متوقفة[^\n]*/) || [''])[0] : null), 15000);
  out.steps.sync_now = { ok: !!pressed && !!toast, pressed, toast, saw: toast || txt().slice(0, 200) };
  out.ok = !!out.steps.sync_now.ok;
  return out;
})()
