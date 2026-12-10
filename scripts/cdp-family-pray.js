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

  // ---- read what is already marked, then press only what is not ----
  // Run 48505987145: the device still held 3 marks from the child phase of the same run, the row pressed all
  // five chips blindly, and five toggles left 2 of 5 marked - so a correct screen failed a row that never
  // looked at its starting state. Chip renders aria-pressed, so the state is readable and the row can own it:
  // press only the unmarked prayers and then require the app's own line to read ٥/٥.
  const names = ['الفجر', 'الظهر', 'العصر', 'المغرب', 'العشاء'];
  // The prayer chips are the app's Chip controls (class pill, aria-pressed). A plain button whose text
  // starts with the prayer name can be a reminder row instead, so the pill is preferred and the element
  // that was read is the element that gets pressed.
  const chipOf = (n) => [...document.querySelectorAll('button.pill')].find((b) => (b.textContent || '').trim().startsWith(n))
    || [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim().startsWith(n));
  const chipState = () => names.map((n) => {
    const c = chipOf(n);
    return { prayer: n, found: !!c, pill: !!(c && c.classList.contains('pill')), on: !!(c && (c.getAttribute('aria-pressed') === 'true' || c.classList.contains('active'))) };
  });
  const before_state = chipState();
  const marked = [];
  for (const st of before_state) {
    if (!st.found) { marked.push({ prayer: st.prayer, pressed: false, already: false, missing: true }); continue; }
    if (st.on) { marked.push({ prayer: st.prayer, pressed: false, already: true }); continue; }
    const before = txt();
    const el = chipOf(st.prayer);
    let hit = false;
    if (el) { el.scrollIntoView({ block: 'center' }); el.click(); hit = true; }
    await sleep(700);
    const after = chipOf(st.prayer);
    marked.push({ prayer: st.prayer, pressed: hit, already: false, on_now: !!(after && after.getAttribute('aria-pressed') === 'true'), changed: txt() !== before });
  }
  const after_state = chipState();
  const line = (txt().match(/سلسلة[^\n]*|ابدأ سلسلتك[^\n]*/) || [''])[0];
  const today = (line.match(/اليوم\s*([٠-٩0-9]+)\s*\/\s*([٠-٩0-9]+)/) || []).slice(1);
  const streak = (line.match(/سلسلة\s*([٠-٩0-9]+)/) || [])[1] || null;
  const digits = (s) => (s || '').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660));
  const allMarked = after_state.every((st) => st.on);
  out.steps.prayers_marked = {
    ok: allMarked && digits(today[0]) === '5',
    marked, before_state, after_state, line,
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
