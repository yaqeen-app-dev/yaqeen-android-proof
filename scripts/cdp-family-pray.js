// Five real prayer marks on the prayer screen, so the other side's card has a number that is not zero,
// and the streak line the app draws itself. Nothing here writes state directly: each mark is a press on
// the app's own prayer chip, and the figure the row reports is the line the app puts under them.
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

  // ---- the prayer tab ----
  let onPrayer = null;
  for (let i = 0; i < 4 && !onPrayer; i++) {
    click(/^الصلاة$/); await sleep(1500);
    onPrayer = await waitFor(() => (/الفجر/.test(txt()) && /العشاء/.test(txt()) ? 'the five prayers are on screen' : null), 12000);
  }
  out.steps.prayer_screen = { ok: !!onPrayer, saw: onPrayer || txt().slice(0, 200) };

  // ---- five presses, one per prayer ----
  const names = ['الفجر', 'الظهر', 'العصر', 'المغرب', 'العشاء'];
  const marked = [];
  for (const n of names) {
    const before = txt();
    const hit = click(new RegExp('^' + n));
    await sleep(700);
    marked.push({ prayer: n, pressed: hit, changed: txt() !== before });
  }
  const line = (txt().match(/سلسلة[^\n]*|ابدأ سلسلتك[^\n]*/) || [''])[0];
  const today = (line.match(/اليوم\s*([٠-٩0-9]+)\s*\/\s*([٠-٩0-9]+)/) || []).slice(1);
  const streak = (line.match(/سلسلة\s*([٠-٩0-9]+)/) || [])[1] || null;
  const digits = (s) => (s || '').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660));
  out.steps.prayers_marked = {
    ok: marked.filter((m) => m.pressed).length === 5 && digits(today[0]) === '5',
    marked, line,
    today: today[0] ? digits(today[0]) : null, of: today[1] ? digits(today[1]) : null,
    streak: streak ? digits(streak) : null,
    saw: line || txt().slice(0, 200),
  };

  // ---- push it, so the other account reads it ----
  // The Account screen prints how many prayers this account has logged, so the same screen can be read
  // before and after the button. Run 48487300276: pressing «زامن الآن» replaced the device's copy with the
  // account's older one, five prayers became none, and the empty copy was pushed back up, so the other
  // side's card read zero. The row keeps that fact instead of hiding it.
  click(/^المزيد$/); await sleep(1200);
  rowByPrefix('حسابي'); await sleep(1500);
  const loggedCount = () => {
    const m = (txt().match(/صلوات مسجلة[\s\S]{0,40}?([٠-٩0-9]+)/) || [])[1];
    return m === undefined ? null : digits(m);
  };
  const before = loggedCount();
  const synced = click(/^زامن الآن$/);
  await sleep(9000);
  const after = loggedCount();
  out.steps.synced = {
    ok: !!synced, synced, logged_before: before, logged_after: after,
    survived: before !== null && after !== null && Number(before) > 0 && before === after,
    saw: synced ? `prayers logged on the account screen: ${before} before the button, ${after} after it` : txt().slice(0, 200),
  };
  out.ok = !!(onPrayer && out.steps.prayers_marked.ok);
  return out;
})()
