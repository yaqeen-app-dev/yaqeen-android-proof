// The child makes the 24-hour code on the device, by pressing «أنشئ رمزاً» on the family screen, and the
// row reads the eight characters the app puts on screen. That code is what the guardian types next.
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const txt = () => document.body.innerText || '';
  const btn = (re) => [...document.querySelectorAll('button')].find((b) => !b.disabled && re.test((b.textContent || '').trim())) || null;
  const click = (re) => { const b = btn(re); if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true; };
  const waitFor = async (fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = fn(); if (v) return v; await sleep(250); } return null; };
  const out = { ok: false, steps: {} };
  const loaded = () => /ما دورك في العائلة|أنشئ رمزاً|رمز الابن|لوحة العائلة|أولياء الأمر المرتبطون/.test(txt());

  let opened = null;
  for (let i = 0; i < 4 && !opened; i++) {
    click(/^المزيد$/); await sleep(1200);
    const row = [...document.querySelectorAll('button, div, a')].find((e) => /^حساب العائلة/.test((e.textContent || '').trim()) && e.children.length <= 3);
    if (row) { row.scrollIntoView({ block: 'center' }); row.click(); }
    const gold = await waitFor(() => (/الطرفان يريان أرقاماً عامة فقط/.test(txt()) ? true : null), 15000);
    opened = gold ? await waitFor(() => (loaded() ? 'family screen loaded' : null), 30000) : null;
  }
  out.steps.family_screen_opens = { ok: !!opened, saw: opened ? 'الطرفان يريان أرقاماً عامة فقط' : txt().slice(0, 300) };

  const chooserSeen = /ما دورك في العائلة/.test(txt());
  let pressed = false;
  if (chooserSeen) { pressed = click(/^أنا الابن أو البنت$/); await sleep(1500); }
  out.steps.role_choice_shows_the_child_half = { ok: !!btn(/^أنشئ رمزاً$/), chooser_seen: chooserSeen, pressed, saw: chooserSeen ? 'أنا الابن أو البنت|أنشئ رمزاً' : 'أنشئ رمزاً' };

  const made = click(/^أنشئ رمزاً$/);
  const codeEl = await waitFor(() => document.querySelector('[aria-label="الرمز"]'), 20000);
  const shown = codeEl ? (codeEl.innerText || '').trim() : '';
  const code = shown.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  out.steps.child_makes_a_code = { ok: !!made && code.length === 8, clicked: made, code, saw: code.length === 8 ? 'a code is on screen' : txt().slice(-200) };
  out.ok = !!(out.steps.child_makes_a_code.ok);
  return out;
})()
