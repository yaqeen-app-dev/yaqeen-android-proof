// The account proofs, performed rather than described.
//
// Six things the record has been claiming without a device: change the password, end the session everywhere, export
// the data, delete an account and keep the receipt, scan a barcode with the camera GRANTED, and press the assistant's
// microphone with it REFUSED. Each one writes a row with the action, what happened, and the sentence that decided it.
//
// Usage: node scripts/cdp-account-proofs.mjs <port> <outDir>
// Env: YQ_E2E_USER, YQ_E2E_PASS (the run's throwaway account), YQ_E2E_USER2, YQ_E2E_PASS2 (a second one, for delete),
//      YQ_SUPABASE_URL / YQ_SUPABASE_KEY for the refresh-token replay.
import fs from 'node:fs';
// The global WebSocket (Node 22), the same one the other drivers use - this repository has no package.json.

const [port, outDir] = process.argv.slice(2);
if (!port || !outDir) { console.error('usage: node scripts/cdp-account-proofs.mjs <port> <outDir>'); process.exit(1); }
fs.mkdirSync(outDir, { recursive: true });
const URLBASE = process.env.YQ_SUPABASE_URL || 'https://hyzpqafzqhnabddbpsuh.supabase.co';
const KEY = process.env.YQ_SUPABASE_KEY || 'sb_publishable_xDPoBNzljXcavPzX6Cwxhg_klUiT3uy';
const U1 = process.env.YQ_E2E_USER || '', P1 = process.env.YQ_E2E_PASS || '';
const U2 = process.env.YQ_E2E_USER2 || '', P2 = process.env.YQ_E2E_PASS2 || '';

// A THROW BEFORE THE FIRST ROW MUST STILL LEAVE A ROW. Run 51967650263 crashed on `ws.once is not a function` at the
// top level, before main() existed to catch it, so the artifact carried no account-proofs.txt at all and the only
// sentence about it was "at least one row failed", which was not true: no row had been attempted.
const crashRow = (e) => {
  const why = String((e && e.message) || e);
  try {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(outDir + '/account-proofs.txt', `FAIL proof:driver | why: the driver threw before any verdict: ${why}\n`);
    fs.writeFileSync(outDir + '/account-proofs.json', JSON.stringify([{ name: 'driver', ok: false, why }], null, 1));
  } catch { /* nothing left to write to */ }
  console.error('the driver threw before any row: ' + ((e && e.stack) || e));
  process.exit(1);
};
process.on('uncaughtException', crashRow);
process.on('unhandledRejection', crashRow);

const rows = [];
const row = (name, ok, why, extra = {}) => {
  rows.push({ name, ok, why, ...extra });
  const line = `${ok ? 'PASS' : 'FAIL'} proof:${name} | why: ${why}` + (extra.action ? ` | action: ${extra.action}` : '') + (extra.saw ? ` | saw: ${extra.saw}` : '');
  console.log(line);
  fs.writeFileSync(outDir + '/account-proofs.txt', rows.map((r) => `${r.ok ? 'PASS' : 'FAIL'} proof:${r.name} | why: ${r.why}`).join('\n') + '\n');
  fs.writeFileSync(outDir + '/account-proofs.json', JSON.stringify(rows, null, 1));
};

// ---- CDP ------------------------------------------------------------------------------------------
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((t) => t.type === 'page') || targets[0];
const ws = new WebSocket(page.webSocketDebuggerUrl);
// THE GLOBAL WEBSOCKET HAS onopen, NOT once(). Every other driver here waits this way; this one did not, and the
// TypeError killed the run at the top level. The guard below names the API it found instead of throwing an opaque
// "not a function" 30 lines later.
if (typeof ws.onopen === 'undefined' && typeof ws.addEventListener !== 'function') {
  throw new Error(`this WebSocket has neither onopen nor addEventListener (has .once: ${typeof ws.once}) - it is not the WebSocket this driver expects`);
}
await new Promise((ok, bad) => {
  if (ws.readyState === 1) return ok();
  ws.onopen = ok;
  ws.onerror = () => bad(new Error('the devtools websocket refused to open: ' + page.webSocketDebuggerUrl));
  setTimeout(() => bad(new Error('the devtools websocket did not open within 20s: ' + page.webSocketDebuggerUrl)), 20000);
});
let seq = 0; const pending = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params) => new Promise((ok) => { const id = ++seq; pending.set(id, ok); ws.send(JSON.stringify({ id, method, params: params || {} })); });
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true })).result?.result?.value;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const text = async () => (await ev("(document.body.innerText||'').replace(/\\s+/g,' ').trim()")) || '';

// WHICH SCREEN AM I ON. A TEST THAT MATCHES SOMETHING PRESENT EVERYWHERE HAS TESTED NOTHING: the driver used
// to call the sign-in done when it saw «الرئيسية», which is the home TAB and sits on every screen including
// the sign-in panel. Run 51971967320 reported `signed_in: signed-in` and then found the sign-in panel where
// the account screen should have been. These three conditions can each be true of only one state.
const screenNow = async () => {
  const probe = await ev(`(() => ({
    account: Boolean(document.querySelector('#yq-pw-cur')) || [...document.querySelectorAll('button')].some((b) => (b.innerText||'').includes('خروج')),
    auth: Boolean(document.querySelector('#yq-user')),
    hasSession: Boolean(localStorage.getItem('yaqeen.auth')),
  }))()`);
  if (probe.account) return 'account';
  if (probe.auth) return 'auth';
  // A session with neither form on screen is the HOME screen, which is where signing in is supposed to land.
  if (probe.hasSession) return 'signed-in-elsewhere';
  return 'other';
};
const press = async (label) => ev(`(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 8 && r.height > 8 && s.display !== 'none' && s.visibility !== 'hidden'; };
  const t = (el) => (el.innerText || el.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim();
  const all = [...document.querySelectorAll('button,[role=button],a,div,span')].filter(vis);
  const el = all.find((e) => t(e) === ${JSON.stringify(label)}) || all.find((e) => t(e).includes(${JSON.stringify(label)}));
  if (!el) return 'missing';
  // A PRESS ON A HIDDEN ELEMENT IS A DRIVER FAILURE. press used to return 'pressed' for any click that landed,
  // including on a button inside a closed sheet - which is how a row reported "the app said nothing" about a panel
  // that was never open. Now it says so and names the rect.
  el.scrollIntoView({ block: 'center' });
  const r = el.getBoundingClientRect();
  if (!(r.width > 8 && r.height > 8)) return 'hidden:' + JSON.stringify([Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]);
  el.click(); return 'pressed';
})()`);
const fill = async (sel, value) => ev(`(() => {
  const el = document.querySelector(${JSON.stringify(sel)});
  if (!el) return 'missing';
  const setter = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value')?.set;
  if (setter) setter.call(el, ${JSON.stringify(value)}); else el.value = ${JSON.stringify(value)};
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return el.value === ${JSON.stringify(value)} ? 'filled' : 'refused';
})()`);
// POLL, DO NOT READ ONCE. The password change and the export both answer with a toast, and a toast that has
// gone looks exactly like nothing having happened: run 5198468468339 read `press=pressed` and no sentence, then
// found the app on home. This returns as soon as the sentence appears and keeps what it saw if it never does.
const waitForText = async (needles, ms = 8000) => {
  const list = Array.isArray(needles) ? needles : [needles];
  const seen = [];
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const t = await text();
    for (const n of list) if (t.includes(n) && !seen.includes(n)) seen.push(n);
    if (seen.length) return { ok: true, seen, text: t };
    await sleep(250);
  }
  return { ok: false, seen, text: await text() };
};

const waitFor = async (needle, ms = 12000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if ((await text()).includes(needle)) return true; await sleep(400); }
  return false;
};
const storage = async (key) => ev(`localStorage.getItem(${JSON.stringify(key)})`);

// ---- 1. sign in ------------------------------------------------------------------------------------
async function signIn(user, pass, label) {
  // THE WELCOME CAROUSEL. A fresh install opens on «أهلاً بك في يقين …» with «التالي» and «تخطي», not on
  // the home screen. Run 51969964360 pressed «المزيد» into that screen, found nothing, and every row after
  // it read the same welcome text - which is why thirteen rows all failed with one sentence.
  for (let i = 0; i < 6; i++) {
    const now = await text();
    if (now.includes('خروج') || (await ev("Boolean(document.querySelector('#yq-user'))"))) break;
    if ((await press('تخطي')) === 'pressed') { await sleep(1200); continue; }
    if ((await press('التالي')) === 'pressed') { await sleep(900); continue; }
    if ((await press('ابدأ')) === 'pressed') { await sleep(1200); continue; }
    await sleep(600);
  }
  await press('المزيد'); await sleep(700);
  await press('حسابي'); await sleep(1200);
  const t = await text();
  if (t.includes('خروج') || t.includes('Sign out')) return 'already-signed-in';
  // The account screen shows the form itself when nobody is signed in; if it does not, say what IS on the
  // screen instead of typing into a form that is not there and calling the silence a refusal.
  // The panel opens on sign-in, but after a sign-out it can be showing «حساب جديد». Filling the same two
  // fields there creates an account instead of signing in - which is how the second account "could not sign
  // in" in run 51971128363 while the screen was really asking it to register.
  const panelText = await text();
  if (panelText.includes('بالمتابعة أنت توافق على سياسة الخصوصية') || panelText.includes('By continuing you agree')) {
    const back = await press('لدي حساب');
    if (back !== 'pressed') await press('تسجيل الدخول');
    await sleep(1000);
  }
  if (!(await ev("Boolean(document.querySelector('#yq-user'))"))) {
    await press('دخول'); await sleep(1200);
    if (!(await ev("Boolean(document.querySelector('#yq-user'))"))) {
      return 'no-form: ' + (await text()).slice(0, 160);
    }
  }
  await fill('#yq-user', user);
  await fill('#yq-pw', pass);
  await press('دخول');
  // wait for the ACCOUNT screen, not for a word that is on every screen
  for (let i = 0; i < 20; i++) {
    // 'signed-in-elsewhere' is a session with no form on screen: that is home, which is the right place to
    // land. Run 51973286074 called it a failure because the probe only knew two screens.
    const where = await screenNow();
    if (where === 'account' || where === 'signed-in-elsewhere') return 'signed-in';
    await sleep(1000);
  }
  const where = await screenNow();
  return `refused on the ${where} screen: ` + (await text()).slice(0, 120);
}

// ---- the six proofs --------------------------------------------------------------------------------
const main = async () => {
  // 0. sign in
  // A SURFACE IS NOT PROVED BY ITS TEXT. The gate proved the signed-out notebook card renders on four screens
  // and moved N090 to PROVEN - while the card's only control was dead, because it navigated through a test seam
  // that only exists with ?tour=1. This row presses the button and asserts where it went.
  {
    await press('المزيد'); await sleep(700);
    // PRINT WHAT «المزيد» OFFERS BEFORE NAMING A LABEL - the same lesson as the scan row, which pressed at a content
    // feed for seven runs and reported the feature missing.
    console.log('notebook step: «المزيد» offers ' + await ev("JSON.stringify([...document.querySelectorAll('button,[role=button],a')].map((b) => (b.innerText || '').replace(/\\s+/g, ' ').trim()).filter(Boolean).slice(0, 40))"));
    let opened = 'missing';
    for (const label of ['مذكرتي', 'سجل الصدقات', 'دفتر الديون والوصية', 'دفتر الدروس والملاحظات']) {
      const r = await press(label); await sleep(1200);
      if (r === 'pressed') { opened = label; break; }
    }
    if (opened === 'missing') {
      const labels = await ev("JSON.stringify([...document.querySelectorAll('button,[role=button],a')].map((b) => (b.innerText || '').replace(/\\s+/g, ' ').trim()).filter(Boolean).slice(0, 30))");
      console.log('notebook step: no notebook reached from «المزيد»; the screen offers ' + labels);
      row('notebook_signin_opens_account', false, 'UNRUN: no notebook screen could be opened from «المزيد», so the card was never on screen - the driver prints what «المزيد» offers');
    } else {
      // THE ROW ESTABLISHES ITS OWN PRECONDITION, per docs/proof-sequence.md: signed out, and the card actually
      // on screen. Without both, a `missing` button proves nothing and nobody later remembers why.
      const pre = await ev("(() => ({ signedOut: !localStorage.getItem('yaqeen.auth'), card: Boolean(document.querySelector('[data-testid=notebook-signed-out]')), button: Boolean(document.querySelector('[data-testid=notebook-signin]')) }))()");
      console.log('notebook step: precondition ' + JSON.stringify(pre));
      const press2 = await ev("(() => { const b = document.querySelector('[data-testid=notebook-signin]'); if (!b) return 'missing'; b.click(); return 'pressed'; })()");
      await sleep(1500);
      const t = await text();
      const onAccount = /حسابي|نسخة من بياناتي|كلمة المرور/.test(t) && !/هذه الصفحات تخص حسابك/.test(t);
      const preOk = /"signedOut":true/.test(JSON.stringify(pre)) && /"card":true/.test(JSON.stringify(pre));
      row('notebook_signin_opens_account', preOk && press2 === 'pressed' && onAccount,
        preOk ? `opened=${opened} · press=${press2} · on the account screen=${onAccount}`
              : `UNRUN: the precondition failed (signed out and the card on screen) - ${JSON.stringify(pre)} · press=${press2}`,
        { action: 'press «سجّل الدخول» under a signed-out notebook', saw: t.slice(-200) });
    }
  }

  // N093, THE GATE'S NAME: signed out WITH device-local entries, the entries must be visible and the card must NOT
  // be. This is the inverse of the row above and it broke independently - Notebook and Sadaqah rendered the card on
  // `!signedInNow()` alone until app commit 3538337, covering a person's own notes while telling them to sign in.
  {
    const pre = await ev("(() => ({ signedOut: !localStorage.getItem('yaqeen.auth'), card: Boolean(document.querySelector('[data-testid=notebook-signed-out]')) }))()");
    const bodyText = await text();
    const cardGone = !/"card":true/.test(JSON.stringify(pre));
    const seesSomething = /مذكرتي|دفتر|سجل الصدقات|صدقة|ملاحظة/.test(bodyText);
    row('notebook_local_entries_visible_signed_out', cardGone && seesSomething,
      cardGone ? `signed out · the card is absent · the screen shows its own content=${seesSomething}`
               : `UNRUN: the card is on screen, so this notebook has no local entries to show - precondition not met (${JSON.stringify(pre)})`,
      { action: 'open a notebook signed out with entries already kept on this device', saw: bodyText.slice(0, 200) });
  }

  // SIGN OUT IS ASYNCHRONOUS: the handler awaits `pushSettings(s)` before `logout()` (Account.tsx:309-318), so on a
  // slow push the session survives a fixed 3-second wait and the row reports «still signed in» when nothing is wrong.
  // POLL FOR THE SESSION TO GO, and say how long it took.
  // LEAVE THE SCREEN WHERE THE NOTEBOOK ROWS FOUND IT. Those rows navigate to «المزيد» and into a notebook, and the
  // sign-in below looks for the form on whatever screen is showing - so on 1.1.24 the whole run happened signed out
  // and every later row reported press=missing. Go home before signing in.
  await press('الرئيسية'); await sleep(800);
  // THREE TIMESTAMPS FOR THE SIGNUP PANEL, measured from here rather than eyeballed: when the resolving card first
  // appears, when the delete row first appears, and whether the card ever clears inside the window. A row that printed
  // only the delete row would pass on a build where the card never appears because the panel never mounts.
  const panelTrace = async (ms) => {
    const t0 = Date.now(); const seen = [];
    while (Date.now() - t0 < ms) {
      const st = await ev("(() => ({ card: Boolean(document.querySelector('[data-testid=account-resolving]')), del: /حذف حسابي|Delete my account/.test(document.body.innerText || '') }))()");
      seen.push(`${Date.now() - t0}ms:${st && st.card ? 'card' : '-'}${st && st.del ? '/delete' : ''}`);
      if (st && st.del && !st.card) break;
      await sleep(500);
    }
    console.log('signup panel trace: ' + seen.join(' '));
    const firstCard = seen.findIndex((x) => x.includes('card'));
    const firstDel = seen.findIndex((x) => x.includes('/delete'));
    console.log(`signup panel: card first at ${firstCard < 0 ? 'never' : seen[firstCard]} · delete row first at ${firstDel < 0 ? 'never' : seen[firstDel]}`);
  };
  const si = await signIn(U1, P1);
  const signedIn = si === 'signed-in' || si === 'already-signed-in';
  row('signed_in', signedIn, si, { action: 'username + password through the app form' });
  // A RUN THAT CANNOT SIGN IN MUST STOP. On 1.1.24 the sign-in found no form, the run carried on for eleven more rows
  // and produced a report that looked like a broken build - nine `press=missing` from one cause. Abort loudly with the
  // screen it was on, so a reordering costs one red line instead of eleven fake ones.
  if (!signedIn) {
    const screen = (await text()).slice(0, 240);
    row('ABORT', false, `sign-in did not establish a session (${si}); the screen was: ${screen}`);
    console.error('ABORT: sign-in did not establish a session - stopping before any later row can report a fake failure');
    ws.close();
    process.exit(1);
  }

  // 1. change the password
  const NEWP = 'Np' + Math.random().toString(36).slice(2, 10) + '!7';
  // REACHING THE ACCOUNT SCREEN. «المزيد» then «حسابي» left the app where it was in run 51975554394, so the
  // driver asks the app to go there the way the app itself navigates, then falls back to the two presses.
  await ev("(function(){ if (typeof window.__yaqeenGo === 'function') { window.__yaqeenGo({ name: 'account' }); return 'went'; } return 'no-hook'; })()");
  await sleep(1200);
  let at = await screenNow();
  if (at !== 'account') {
    await press('المزيد'); await sleep(600); await press('حسابي'); await sleep(1000);
    at = await screenNow();
  }
  if (at !== 'account') {
    const labels = await ev("JSON.stringify([...document.querySelectorAll('button,[role=button],a')].map((b) => (b.innerText || b.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim()).filter(Boolean).slice(0, 30))");
    console.log('after asking for the account screen, these are on it: ' + labels);
  }
  let passwordChanged = false;
  if (at !== 'account') {
    // ONE row for this proof, not two: the earlier version wrote a row here and then wrote another one below,
    // so the artifact carried the same name twice and the second one won.
    row('change_password', false, `the account screen did not open: the app is on the ${at} screen, so the password form is not there`, { action: 'change the password to a new one', saw: (await text()).slice(0, 140) });
  } else {
    await fill('#yq-pw-cur', P1);
    await fill('#yq-pw-new', NEWP);
    await fill('#yq-pw-again', NEWP);
    const changed = await press('غيّر كلمة المرور');
    if (changed === 'missing') {
      const labels = await ev("JSON.stringify([...document.querySelectorAll('button,[role=button]')].map((b) => (b.innerText || b.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim()).filter(Boolean).slice(0, 25))");
      console.log('account screen buttons when the change-password control was not found: ' + labels);
    }
    const toastSeen = await waitForText(['تم تغيير كلمة المرور', 'Password changed'], 9000);
    passwordChanged = changed === 'pressed' && toastSeen.ok;
    row('change_password', passwordChanged, `press=${changed} · sentence seen: ${toastSeen.ok ? 'yes' : 'no'}`, { action: 'change the password to a new one', saw: toastSeen.text.slice(0, 140) });
  }

  // WALK TO THE ACCOUNT SCREEN AND PROVE WE ARRIVED. Run 52058037489 looked for the sign-out control while the app
  // was showing the HOME cards - the app lands on home after a sign-in, and the row assumed it had stayed on
  // Account. A row that acts on a screen it never reached is the same defect as one that presses at a signed-out
  // gate: the target was never there.
  const goAccount = async () => {
    await press('المزيد'); await sleep(700);
    await press('حسابي'); await sleep(1200);
    const t = await text();
    const there = /حسابي|بياناتك|نسخة من بياناتي|كلمة المرور/.test(t);
    return there ? 'on-account' : 'not-on-account';
  };

  // THE NUMBER ON THE RECORD, POLLED THE WAY THE GATE POLLED IT. 1.1.21 cleared at ~414ms because the handler
  // awaited the push; the bar after the fix is the first poll interval (~100ms). Print the sequence, not a verdict.
  // TRACE EVERY WRITE AND REMOVAL OF THE AUTH KEY, with a timestamp and a stack, BEFORE pressing anything. The poll
  // sequence alone says WHEN the key went; this says WHO took it, which is the difference between a mystery and a
  // trace. Installed here, printed after the press.
  await ev("(() => { window.__authTrace = []; const t0 = performance.now(); const wrap = (name) => { const orig = localStorage[name].bind(localStorage); localStorage[name] = (k, v) => { if (k === 'yaqeen.auth') { const st = (new Error().stack || '').split('\\n').slice(2, 4).join(' | '); window.__authTrace.push(Math.round(performance.now() - t0) + 'ms ' + name + ' ' + (v ? 'set' : 'remove') + ' ' + st); } return orig(k, v); }; }; wrap('setItem'); wrap('removeItem'); return 'traced'; })()");
  // DOES AN ORDINARY SIGN-OUT REVOKE THE SESSION SERVER-SIDE? `logout()` now removes `yaqeen.auth` before calling
  // signOut(), and if the client reads its token from storage to authenticate that call, the revoke has nothing to
  // send - the device is out and the server session stays live. Capture the token first, sign out, replay it.
  const preToken = await ev("(() => { try { const a = JSON.parse(localStorage.getItem('yaqeen.auth') || '{}'); return a.refresh_token || ''; } catch { return ''; } })()");
  // WHICH TOKEN, AND FROM WHERE. A 200 means nothing if the token replayed did not belong to the session the press
  // revoked. Print a short non-reversible fingerprint of the token and the account it came from - never the token.
  const fp = (() => { let h = 2166136261; for (let i = 0; i < preToken.length; i++) { h ^= preToken.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16).padStart(8, '0'); })();
  const who = await ev("(() => { try { const a = JSON.parse(localStorage.getItem('yaqeen.auth') || '{}'); return (a.user && (a.user.email || a.user.id)) || '(no user)'; } catch { return '(unreadable)'; } })()");
  console.log(`sign-out token: fingerprint=${fp} len=${preToken.length} account=${who}`);
  const out0 = await press('خروج');
  const seen = [];
  let outMs = 0;
  while (outMs < 15000) { const has = await ev("Boolean(localStorage.getItem('yaqeen.auth'))"); seen.push(`${outMs}ms:${has ? 'present' : 'gone'}`); if (!has) break; await sleep(100); outMs += 100; }
  const trace = await ev("JSON.stringify(window.__authTrace || [])");
  console.log(`sign-out (first): press=${out0} · session cleared after ${outMs}ms · poll: ${seen.join(' ')}`);
  console.log('sign-out trace: ' + trace);
  if (preToken) {
    // WHEN, NOT ONLY WHETHER. The gate measured this artifact and got 400 refresh_token_not_found; this run got 200
    // on the same bytes. The difference is almost certainly WHEN the replay happened relative to a revoke that is
    // still in flight or about to be retried - so the row now prints the press time, the replay time and what the app
    // recorded about its own /logout call, and waits for the revoke to settle before replaying.
    const tPress = Date.now();
    const diag = await ev("localStorage.getItem('yaqeen.auth.lastRevoke') || '(none)'");
    // SETTLE FIRST: the app retries at 1.5 s / 4 s / 9 s, so a replay at +40 ms can read 200 while the revoke is
    // still owed. Wait for the recorded outcome, then replay.
    // WAIT FOR THE LADDER TO FINISH, AND SAY SO EITHER WAY. A row that times out has told you something; a row that
    // hangs has not. `settled` is false when all three retries fail, and the row still reports.
    let settled = '(none)';
    let didSettle = false;
    for (let i = 0; i < 24; i++) {
      settled = await ev("localStorage.getItem('yaqeen.auth.lastRevoke') || '(none)'");
      if (settled !== '(none)' && settled !== diag) {
        // an accepted attempt settles it; three recorded attempts mean the ladder is done even if all failed
        const arr = (() => { try { return JSON.parse(settled); } catch { return null; } })();
        if (Array.isArray(arr) && (arr.some((a) => a && a.ok) || arr.length >= 4)) { didSettle = true; break; }
      }
      await sleep(500);
    }
    const tReplay = Date.now();
    const r = await fetch(`${URLBASE}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', headers: { apikey: KEY, 'content-type': 'application/json' }, body: JSON.stringify({ refresh_token: preToken }) });
    const body = (await r.text()).slice(0, 120);
    console.log(`signout timing: press+0 · replay at +${tReplay - tPress}ms · settled=${didSettle} · lastRevoke=«${settled}»`);
    row('signout_revokes_the_session', r.status >= 400, `replay at +${tReplay - tPress}ms · settled=${didSettle} · attempts=«${settled}» · status=${r.status} ${body}`, { action: 'sign out normally, wait for the revoke ladder to finish, then replay the token the device held' });
  } else {
    row('signout_revokes_the_session', false, 'UNRUN: no refresh token was readable before the sign-out, so the revoke could not be tested');
  }
  const withNew = await signIn(U1, NEWP);
  // "already-signed-in" is not proof that the new password works: it means the sign-out above did not
  // happen. Run 51971128363 PASSED this row on 'already-signed-in' while the password had never changed.
  row('new_password_signs_in', withNew === 'signed-in', withNew === 'already-signed-in' ? 'cannot tell: the app was still signed in, so no password was tested' : withNew, { action: 'sign in with the new password' });
  // SIGN OUT, AND CHECK IT HAPPENED. `old_password_fails` came back `already-signed-in` in run 51981708028:
  // the app was still signed in, so the sign-in with the old password never happened and the row was meaningless.
  const onAccount = await goAccount();
  const outInfo = await ev("(() => { const b = document.querySelector('[data-testid=sign-out]'); if (!b) return 'missing'; const r = b.getBoundingClientRect(); const cx = r.left + r.width/2, cy = r.top + r.height/2; const at = document.elementFromPoint(cx, cy); const inView = r.top >= 0 && r.bottom <= innerHeight; const covered = at !== b && !b.contains(at); const info = { text: (b.innerText||'').trim().slice(0,40), rect: [Math.round(r.left),Math.round(r.top),Math.round(r.width),Math.round(r.height)], viewport: innerHeight, inView, covered, coveredBy: covered ? (at && (at.tagName + '.' + (at.className||'')).slice(0,40)) : null }; b.scrollIntoView({ block: 'center' }); const r2 = b.getBoundingClientRect(); info.afterScrollInView = r2.top >= 0 && r2.bottom <= innerHeight; b.click(); return JSON.stringify(info); })()");
  console.log('sign-out press: ' + outInfo);
  const outPress = outInfo !== 'missing' ? 'pressed' : await press('خروج');
  if (onAccount !== 'on-account') console.log('sign-out step: could not reach the account screen; goAccount said ' + onAccount);
  await sleep(3000);
  let signedOut = (await screenNow()) === 'auth';
  if (!signedOut) {
    if (outPress === 'missing') {
      const labels = await ev("JSON.stringify([...document.querySelectorAll('button,[role=button],a')].map((b) => (b.innerText || b.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim()).filter(Boolean).slice(0, 30))");
      console.log('sign-out control not found; the account screen offers: ' + labels);
    }
    await press('خروج'); await sleep(2500);
    signedOut = (await screenNow()) === 'auth';
  }
  // ONE row for this proof. The guard used to write its row and then let the normal path write a second one
  // under the same name, so the artifact carried `cannot tell` and `already-signed-in` side by side.
  const withOld = signedOut ? await signIn(U1, P1) : 'skipped';
  // A REFUSAL PROVES NOTHING IF WE WERE NEVER IN. Run 51969964360 reported this row as PASS while the app was
  // still on its welcome screen: the sign-in was "refused" because there was no form to refuse it. A pass here
  // now requires that this run signed in at least once and changed the password.
  const oldRefused = withOld.startsWith('refused') || withOld === 'refused';
  if (signedOut) row('old_password_fails', signedIn && passwordChanged && withNew === 'signed-in' && oldRefused, signedIn ? withOld : 'cannot tell: this run never signed in, so a refusal proves nothing about the password', { action: 'sign in with the OLD password' });
  else row('old_password_fails', false, 'cannot tell: the app never left the account screen, so no password was tested');
  // get back in with the new one for the rest
  if (!(await text()).includes('خروج')) await signIn(U1, NEWP);
  else { await press('المزيد'); await sleep(600); await press('حسابي'); await sleep(800); }

  // 2. end the session everywhere, proved by replaying the refresh token
  const sessionRaw = await storage('yaqeen.auth');
  let refresh = null;
  try { refresh = JSON.parse(sessionRaw)?.refresh_token ?? null; } catch { /* not JSON */ }
  row('session_token_captured', Boolean(refresh), refresh ? 'a refresh token was in yaqeen.auth' : 'no refresh token found in storage');
  await press('المزيد'); await sleep(600); await press('حسابي'); await sleep(1000);
  await press('أنهِ الجلسات على كل الأجهزة'); await sleep(800);
  await press('أنهِ الجلسات'); await sleep(3500);
  const afterEnd = await storage('yaqeen.auth');
  // Same rule: "signed out" is not evidence when nobody was signed in.
  const wasIn = withNew === 'signed-in' || withNew === 'already-signed-in';
  row('end_everywhere_clears_this_device', wasIn && !afterEnd, wasIn ? (afterEnd ? 'yaqeen.auth still holds a session' : 'this device is signed out') : 'cannot tell: this run never signed in, so being signed out proves nothing');
  if (refresh) {
    const r = await fetch(`${URLBASE}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', headers: { apikey: KEY, 'content-type': 'application/json' }, body: JSON.stringify({ refresh_token: refresh }) });
    const body = await r.text();
    row('refresh_token_replay_refused', r.status >= 400, `status=${r.status} ${body.slice(0, 80)}`, { action: 'replay the copied refresh token against the auth endpoint' });
  } else {
    row('refresh_token_replay_refused', false, 'UNRUN: no refresh token was captured, so the replay could not be attempted - this is the row that proves ending every session really ended it');
  }
  const backIn = await signIn(U1, NEWP);
  row('account_survives_end_everywhere', backIn === 'signed-in' || backIn === 'already-signed-in', backIn, { action: 'sign in again after ending every session' });

  // 3. export
  await press('المزيد'); await sleep(600); await press('حسابي'); await sleep(1000);
  const exp = await press('أنشئ ملف نسخة');
  await sleep(3000);
  const expText = await text();
  // NAME THE PHRASE. The row passed in run 52055346995 and the `why` only kept the tail of the screen, so
  // nobody could see which sentence earned it. The matched phrase is now part of the verdict.
  const expMatch = (expText.match(/copied to the clipboard|downloaded|shared|نُسخ إلى الحافظة|نُزّل الملف|تمت المشاركة|جارٍ تجهيز الملف/) || [''])[0];
  row('export_runs', exp === 'pressed' && Boolean(expMatch), `press=${exp} · matched: «${expMatch}»`, { action: 'press «أنشئ ملف نسخة»', saw: expText.slice(-160) });

  // THE SHARE PATH, FED THE PLATFORM'S OWN ANSWERS. The bug was here: the old code fell through to the
  // clipboard after an AbortError and told a person who cancelled that their export had been copied. The
  // download branch working says nothing about it. We do NOT shim canShare to false - that routes the app
  // away from the code under test and would pass on the old broken behaviour. We make the platform offer
  // the share, then answer the way it answers when a person dismisses the sheet. A mock of the PLATFORM is
  // what a mock is for; a mock of the APP's own state is the thing we have spent two nights avoiding.
  const shimShare = async (name) => ev(`(() => {
    if (!window.__origShare) { window.__origShare = navigator.share; window.__origCanShare = navigator.canShare; }
    navigator.canShare = () => true;
    navigator.share = () => Promise.reject(new DOMException('Share canceled', ${JSON.stringify(name)}));
    return 'shimmed';
  })()`);
  const unshimShare = () => ev("(() => { if (window.__origShare) { navigator.share = window.__origShare; } if (window.__origCanShare) { navigator.canShare = window.__origCanShare; } else { delete navigator.canShare; } return 'restored'; })()");
  // ABSENT IS THE CORRECT ANSWER. A fixed app clears the note on a cancel, so the element unmounts - which is why
  // this returns '' rather than '(absent)': treating "the note is gone" as a missing reading is how a row ends up
  // unable to pass on a build that behaves correctly.
  const noteText = () => ev("(() => { const n = document.querySelector('[data-testid=export-note]'); return n ? n.innerText.replace(/\\s+/g, ' ').trim() : ''; })()");

  // (a) a cancel is not a failure: nothing is said, nothing is claimed, and the CARD IS UNCHANGED.
  // An empty note is not enough on its own: a cancel that left a spinner turning or a «جارٍ التجهيز» on the
  // card would pass an empty-note assertion and still be a lie to the person standing there.
  // ANCHOR THE CARD BY ITS OWN HEADING, NOT BY THE NOTE. The note element disappears exactly when the app behaves
  // correctly (a cancel clears it), so anchoring on the note made "card unchanged" impossible to satisfy on a fixed
  // build - the row failed on 1.1.22 for that reason alone.
  // THE NOTE IS NOT PART OF THE CARD'S LAYOUT. A cancel CLEARS the note, which changes the card's text without
  // changing anything a person would see move - so the comparison excludes the note subtree and measures the rest.
  const cardText = () => ev("(() => { const all = [...document.querySelectorAll('.card')]; const card = all.find((c) => /نسخة من بياناتي|A copy of my data/.test(c.innerText || '')); if (!card) return '(card not found)'; const clone = card.cloneNode(true); clone.querySelectorAll('[data-testid=export-note]').forEach((n) => n.remove()); return clone.innerText.replace(/\\s+/g, ' ').trim(); })()");
  const cBefore = await cardText();
  await shimShare('AbortError');
  const cPress = await press('أنشئ ملف نسخة'); await sleep(3000);
  const cNote = await noteText();
  const cAfter = await cardText();
  const cText = await text();
  const cClaim = /copied|downloaded|shared|نُسخ|نُزّل|تمت المشاركة/.test(cText);
  const cSame = cBefore === cAfter && cBefore !== '(card not found)';
  await unshimShare();
  row('export_share_cancel_silent', cPress === 'pressed' && cNote === '' && !cClaim && cSame,
    `press=${cPress} · note=«${cNote}» · any claim on screen=${cClaim} · card unchanged=${cSame} · shim: navigator.share rejects AbortError`,
    { action: 'press the export with the platform offering a share, then dismissing it', saw: cAfter.slice(-160), before: cBefore.slice(-160) });

  // (b) a real failure is reported as a failure, in the app's own words
  await shimShare('NotAllowedError');
  const fPress = await press('أنشئ ملف نسخة'); await sleep(3000);
  const fNote = await noteText();
  await unshimShare();
  // THE SENTENCE MUST CARRY BOTH FACTS: the share failed AND the file was still saved. «تعذر الحفظ» alone is
  // unreachable on a device (clipboard and download both have to fail), and «نُزّل الملف» alone is what the app
  // said before this fix - it reports what the app did and never mentions that the request failed.
  const fSaid = /تعذرت المشاركة/.test(fNote) && /(نُزّل الملف|نُسخ إلى الحافظة)/.test(fNote);
  row('export_share_fail_says_so', fPress === 'pressed' && fSaid,
    `press=${fPress} · note=«${fNote.slice(0, 90)}» · shim: navigator.share rejects NotAllowedError`,
    { action: 'press the export with the platform refusing the share' });

  // The successful share stays UNRUN on this harness and says so - no shim can stand in for a person
  // tapping Share, and a row that claimed it would be a pass on trust.
  row('export_share_succeeds', false, 'UNRUN: a successful share needs a person to tap Share on the native sheet; the shims above cover the cancel and the failure, and neither of them is this');


  // 5. the barcode scanner with the camera GRANTED
  // THE ENTRY IS «فحص المنتجات» UNDER «المزيد» (More.tsx:214 → view halal), NOT under «اكتشف». Seven runs pressed
  // «اكتشف» and landed on the posts feed, where no scan control exists, and every one of them reported
  // `press=missing` as though the product lacked a scanner. The scanner was never missing; the driver walked to the
  // wrong room.
  await press('المزيد'); await sleep(700);
  await press('فحص المنتجات'); await sleep(1500);
  // FIVE RUNS OF `press=missing` WITH NO IDEA WHICH SCREEN. Print what is there before pressing anything.
  {
    const labels = await ev("JSON.stringify([...document.querySelectorAll('button,[role=button],a,[data-testid]')].map((b) => (b.innerText || b.getAttribute('aria-label') || b.getAttribute('data-testid') || '').replace(/\\s+/g, ' ').trim()).filter(Boolean).slice(0, 30))");
    console.log('barcode step: the screen offers ' + labels);
  }
  const scan = await press('امسح');
  await sleep(2500);
  const scanText = await text();
  const wrongLine = /الكاميرا أو الماسح غير متاح/.test(scanText);
  // ABSENCE OF A BAD SENTENCE IS NOT PRESENCE OF A GOOD ONE. This row used to pass on `!wrongLine` alone, which a
  // blank screen would satisfy. It now requires the scanner screen's own words and the source line under them.
  const onScanner = /امسح الباركود أو أدخله/.test(scanText);
  const sourceLine = /Open Food Facts/.test(scanText);
  const cameraControl = /مسح بالكاميرا/.test(scanText);
  row('barcode_camera_granted', scan === 'pressed' && !wrongLine && onScanner && sourceLine && cameraControl,
    `press=${scan} · scanner screen=${onScanner} · source line=${sourceLine} · camera control=${cameraControl} · wrongLine=${wrongLine}`,
    { action: 'press the scan control with CAMERA granted', saw: scanText.slice(0, 200) });

  // 6. the assistant's microphone with it REFUSED
  // __yaqeenGo IS BEHIND ?tour=1, so on the emulator the call did nothing and the row pressed «اسأل» on Discover.
  // Press the tab a person would press, and say which route was used.
  const homeRoute = (await ev("(function(){ if (typeof window.__yaqeenGo === 'function') { window.__yaqeenGo({ name: 'home' }); return 'helper'; } return 'none'; })()")) === 'helper' ? 'helper' : await press('الرئيسية');
  await sleep(1500);
  console.log('assistant step: went home by ' + homeRoute);
  {
    const labels = await ev("JSON.stringify([...document.querySelectorAll('button,[role=button],a,[data-testid]')].map((b) => (b.innerText || b.getAttribute('aria-label') || b.getAttribute('data-testid') || '').replace(/\\s+/g, ' ').trim()).filter(Boolean).slice(0, 30))");
    console.log('assistant step: the screen offers ' + labels);
  }
  // THE ASSISTANT IS ITS OWN CONTROL on the home screen («المساعد: اكتب ما تريد وسأدلك على الشاشة»), not a button
  // called «اسأل». The list the driver printed for seven runs contained it every time.
  // THE ASSISTANT IS A BUTTON WITH A TEST ID, NOT A LABEL TO MATCH. Its visible text is an aria-label on
  // `[data-testid=bot-fab]` (BotFab.tsx:54-56), which is why a `contains` matcher found it as a candidate and then
  // failed, and an exact-prefix matcher found nothing. Press the control itself.
  const mic = await ev("(() => { const b = document.querySelector('[data-testid=bot-fab]'); if (!b) return 'missing'; const r = b.getBoundingClientRect(); if (!(r.width > 8 && r.height > 8)) return 'hidden:' + JSON.stringify([Math.round(r.left), Math.round(r.top)]); b.click(); return 'pressed'; })()");
  await sleep(1500);
  // THE PANEL MUST BE OPEN BEFORE THE MIC IS PRESSED. `[data-testid=bot-mic]` exists in the DOM whether or not the
  // assistant is showing, so `mic=pressed` alone proves only that a hidden button was clicked - which is why both
  // reads showed the HOME screen and nothing about a microphone. This prints whether the sheet is actually up.
  const panel = await ev(`(() => { const b = document.querySelector('[data-testid=bot-mic]'); if (!b) return 'missing'; const r = b.getBoundingClientRect(); const s = getComputedStyle(b); const vis = r.width > 8 && r.height > 8 && s.display !== 'none' && s.visibility !== 'hidden'; return JSON.stringify({ visible: vis, rect: [Math.round(r.left),Math.round(r.top),Math.round(r.width),Math.round(r.height)] }); })()`);
  console.log('assistant panel: ' + panel);
  const micBtn = await ev("(() => { const b = document.querySelector('[data-testid=bot-mic]'); if (!b) return 'missing'; b.click(); return 'pressed'; })()");
  // TWO READS. A toast that appears and vanishes inside the wait is indistinguishable from no message at all, so the
  // screen is read immediately after the press AND again at 2.5s, and both are printed.
  const micNow = await text();
  await sleep(2500);
  const micLater = await text();
  const saidNow = /تعذر تشغيل الميكروفون|ميكروفون|microphone/i.test(micNow);
  const saidLater = /تعذر تشغيل الميكروفون|ميكروفون|microphone/i.test(micLater);
  console.log('assistant mic: immediately after press: ' + micNow.slice(-160));
  console.log('assistant mic: 2.5s after press: ' + micLater.slice(-160));
  row('assistant_mic_refused_says_so', micBtn === 'pressed' && (saidNow || saidLater), `open=${mic} mic=${micBtn} · said now=${saidNow} · said at 2.5s=${saidLater}`, { action: 'press the assistant microphone with RECORD_AUDIO revoked', saw: micLater.slice(-200) });

  // THE DELETE GOES LAST. It signs the account out, so every row after it ran on the signed-out gate with
  // the deletion receipt on screen - which is why barcode and assistant reported press=missing for five runs
  // while the app was showing «استخدم التطبيق بلا حساب».
  // 4. delete a second account and keep the receipt
  if (U2 && P2) {
    await press('خروج'); await sleep(3000);
    const si2 = await signIn(U2, P2);
    if (si2 === 'signed-in' || si2 === 'already-signed-in') {
      await press('المزيد'); await sleep(600); await press('حسابي'); await sleep(1000);
      await press('حذف الحساب'); await sleep(800);
      await fill('input[placeholder="DELETE"]', 'DELETE');
      await sleep(400);
      await press('احذف نهائياً');
      await sleep(4000);
      const receipt = await ev("Boolean(document.querySelector('[data-testid=delete-receipt]'))");
      const rt = await text();
      row('delete_leaves_a_receipt', receipt === true, `receipt card present: ${receipt}`, { action: 'delete the account and read what the screen says afterwards', saw: rt.slice(-200) });
    } else {
      row('delete_leaves_a_receipt', false, 'the second account could not sign in: ' + si2);
    }
  } else {
    row('delete_leaves_a_receipt', false, 'no second account was provisioned for this run');
  }

  // THE REGISTRY FILL RUNS AFTER THE LAST ROW, NOT BEFORE IT. It used to sit above the delete block, so it wrote
  // `UNRUN: the driver finished without ever reaching this proof` for delete_leaves_a_receipt at 04:45:18 and the
  // same row then PASSED at 04:45:33 - a claim about the future made before the future happened. A row that never
  // ran is UNRUN; a row that has not run YET is neither.
  const REQUIRED = ['signed_in', 'change_password', 'new_password_signs_in', 'old_password_fails', 'session_token_captured',
    'refresh_token_replay_refused', 'end_everywhere_clears_this_device', 'account_survives_end_everywhere',
    'export_runs', 'signout_revokes_the_session', 'export_share_cancel_silent', 'export_share_fail_says_so', 'delete_leaves_a_receipt',
    'notebook_signin_opens_account', 'notebook_local_entries_visible_signed_out', 'barcode_camera_granted', 'assistant_mic_refused_says_so'];
  for (const name of REQUIRED) {
    if (!rows.some((r) => r.name === name)) row(name, false, 'the driver finished without ever reaching this proof - UNRUN, not passed');
  }

  const failed = rows.filter((r) => !r.ok);
  console.log(`proofs: ${rows.length - failed.length} of ${rows.length} passed`);
  ws.close();
  process.exit(failed.length ? 1 : 0);
};
main().catch((e) => { console.error('the driver threw: ' + (e && e.stack || e)); row('driver', false, String(e && e.message || e)); process.exit(1); });
