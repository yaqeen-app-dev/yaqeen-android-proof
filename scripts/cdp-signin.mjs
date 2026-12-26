// Sign in on the emulator through the app's own form, over the DevTools protocol.
// The wall has no bypass on purpose, so the only way to reach the screens is to sign in like a
// person does. Credentials come from the same repository secrets the browser suite uses
// (YQ_E2E_USER / YQ_E2E_PASS): a test account marked is_test on the server, excluded from counts.
// Usage: node scripts/cdp-signin.mjs <port>
const [port] = process.argv.slice(2);
if (!port) {
  console.error('usage: node scripts/cdp-signin.mjs <port>');
  process.exit(1);
}
const user = process.env.YQ_E2E_USER;
const pass = process.env.YQ_E2E_PASS;
if (!user || !pass) {
  console.error('YQ_E2E_USER / YQ_E2E_PASS are not set');
  process.exit(2);
}

const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
if (!page) {
  console.error('no page target');
  process.exit(3);
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok, bad) => {
  ws.onopen = ok;
  ws.onerror = () => bad(new Error('websocket failed'));
});
let seq = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m);
    pending.delete(m.id);
  }
};
const send = (method, params = {}) =>
  new Promise((ok) => {
    const id = ++seq;
    pending.set(id, ok);
    ws.send(JSON.stringify({ id, method, params }));
  });
const evaluate = async (expression) => {
  const m = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (m.result?.exceptionDetails) return { error: m.result.exceptionDetails.exception?.description || m.result.exceptionDetails.text };
  return { value: m.result?.result?.value };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const setValue = (selector, value) =>
  `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`;

// A run can start on a device that is already signed in: a reused snapshot, or a session that
// outlived the previous run. There is no form then, and failing the step for it reported the app as
// broken when the harness was only looking for a wall that was not there (run 48040026349).
// "No wall on screen" is not the same as signed in. The app runs in guest mode without an account,
// and in guest mode there is no wall either, so this step used to report success without ever signing
// in. Every check after it then ran against a guest app: the Account screen showed the sign-in form
// and the account row failed, which read like an app defect for a whole run (48163125281).
const hasSession = async () =>
  (await evaluate("(() => !!Object.keys(localStorage).find((k) => k === 'yaqeen.auth' || /^sb-.*-auth-token/.test(k)))()")).value === true;
const onWall = async () =>
  (await evaluate("(() => !!document.querySelector('#yq-user'))()")).value === true;

// This app authenticates by USERNAME. A finder that looks for input[type=email] or a «بريد» placeholder
// walks straight past a text field labelled «مثال: ahmed.88» and then reports "no form here" - which is
// what run 51931337999 did, on a screen where the form was present and in the viewport. So the anchor is
// the PASSWORD field, which exists on any auth form whatever the identifier is, and the username is the
// nearest text input to it. When neither exists the diagnostic lists every field on the page, so the next
// failure says which shapes were there instead of only which shape was expected.
const formShapes = async () =>
  (await evaluate(`(() => {
    const els = [...document.querySelectorAll('input,textarea')];
    return els.map((e) => ({ type: e.type || 'text', id: e.id || null, name: e.name || null,
      placeholder: e.placeholder || null, aria: e.getAttribute('aria-label') || null,
      vis: !!(e.getBoundingClientRect().width > 0) }));
  })()`)).value || [];
const hasPassword = async () => (await formShapes()).some((f) => f.type === 'password' && f.vis);

// "fields on the page: []" was ambiguous: it could not say whether the page held no inputs at all or held
// two the finder filtered out. Those are opposite conclusions about the app. So always print the census -
// every input, its type and its placeholder - before the finder says anything.
const census = async () =>
  (await evaluate(`(() => {
    const els = [...document.querySelectorAll('input,textarea,select')];
    return els.map((e) => ({ type: e.type || e.tagName.toLowerCase(), placeholder: e.placeholder || null,
      id: e.id || null, vis: !!(e.getBoundingClientRect().width > 0) }));
  })()`)).value || [];
const censusLine = (all) => 'inputs: ' + all.length + ' [' +
  all.map((f) => (f.type || '?') + '/' + (f.placeholder || '')).join(', ') + ']';

// A count of zero cannot tell "home, as a guest" from "the account screen mid-render" from "an error view" -
// all four produce the same empty list. When there is nothing to fill, say WHERE the page was.
const whereAmI = async () =>
  (await evaluate(`(() => {
    const t = (x) => (x || '').replace(/\\s+/g, ' ').trim();
    const heads = [...document.querySelectorAll('h1,h2,h3')].map((e) => t(e.innerText)).filter(Boolean);
    // Every visible control, not the first twelve: the bottom tab bar sits after all the home content in
    // the DOM, and «الرئيسية» was the twelfth entry in run 51934452162 - so a slice(0,12) hid the five tabs
    // the route actually presses. Named separately as well, because that is the line a human reads first.
    const tabs = [...document.querySelectorAll('button,[role=button],a')]
      .filter((e) => { const b = e.getBoundingClientRect(); return b.width > 8 && b.height > 8; })
      .map((e) => t(e.innerText)).filter(Boolean);
    const tabbar = [...document.querySelectorAll('nav.tabbar button, .tabbar-inner button')]
      .map((e) => t(e.innerText)).filter(Boolean);
    const root = document.getElementById('root');
    return { url: location.href, title: document.title || null, heading: heads[0] || null, tabbar, tabs,
             rootChildren: root ? root.childElementCount : null,
             bodyStart: t(document.body.innerText).slice(0, 140) };
  })()`)).value;

// Fill the password field and the nearest text field to it, whatever the identifiers are.

let signedIn = await hasSession();

// A FRESH INSTALL LANDS ON THE ONBOARDING WELCOME SCREEN, not on home: run 51934452162's own diagnostic
// printed heading «Welcome to Yaqeen» with tabs ["Next","Skip"] and zero inputs. Every route below assumes
// home, so the onboarding has to be dismissed first - which is what a person does, and what the update
// harness already did with tap_text «تخطي» before anyone asked the sign-in finder to route.
const onboarding = async () =>
  (await evaluate(`(() => {
    const t = (x) => (x || '').replace(/\\s+/g, ' ').trim();
    const heads = [...document.querySelectorAll('h1,h2,h3')].map((e) => t(e.innerText)).filter(Boolean);
    const els = [...document.querySelectorAll('button,[role=button],a')].filter((e) => {
      const b = e.getBoundingClientRect(); return b.width > 8 && b.height > 8;
    });
    const skip = els.find((e) => /^(تخطي|تخطى|Skip|تجاوز)$/.test(t(e.innerText)));
    if (!skip) return { present: false, heading: heads[0] || null };
    skip.click();
    return { present: true, pressed: t(skip.innerText), heading: heads[0] || null };
  })()`)).value;
const ob = await onboarding();
if (ob?.present) {
  console.log('onboarding: was on «' + (ob.heading || '?') + '», pressed «' + ob.pressed + '»');
  for (let i = 0; i < 10; i++) { await sleep(500); if (await hasPassword()) break; }
}
// Guest mode: the form lives on the Account screen. Two ways there, tried in order, because the bridge
// only exists when the page was opened with ?tour=1 and an installed app never is: run 51932960739 came
// back with "fields on the page: []", i.e. the screen was never opened at all, not that it was the wrong shape.
if (!signedIn && !(await hasPassword())) {
  const viaBridge = (await evaluate("(() => { if (window.__yaqeenGo) { window.__yaqeenGo({ name: 'account' }); return 'bridge'; } return 'none'; })()")).value;
  for (let i = 0; i < 8; i++) { await sleep(600); if (await hasPassword()) break; }
  if (!(await hasPassword())) {
    // The account screen is NOT on the tab bar. src/App.tsx line 777: the five tabs are home, quran,
    // prayer, adhkar, more - and حسابي lives one level in, on the More screen (src/screens/More.tsx:232).
    // A finder that presses a حسابي tab is looking for something the app does not have, which is why
    // run 51933835004 printed tab=no-tab on a home screen that was rendering perfectly well.
    const press = async (pattern) => (await evaluate(`(() => {
      const norm = (x) => (x || '').replace(/[\\u0640\\s\\d\\u0660-\\u0669]/g, '').trim();
      const re = new RegExp(${JSON.stringify(pattern)});
      const els = [...document.querySelectorAll('button,[role=button],a,div,span,li')].filter((e) => {
        const b = e.getBoundingClientRect(); return b.width > 8 && b.height > 8;
      });
      const el = els.find((e) => re.test(norm(e.innerText)));
      if (!el) return 'no-match';
      el.scrollIntoView({ block: 'center' }); el.click(); return 'pressed';
    })()`)).value;
    const viaTab = await press('^(المزيد|More)$');
    for (let i = 0; i < 6; i++) { await sleep(400); if ((await press('^(حسابي|Myaccount)$')) === 'pressed') break; }
    // Run 51936117211 signed in and still printed `more=not-found`, because this was computed in the
    // instant after the press and before the screen re-rendered: a label that contradicted the very next
    // line. Wait for the field, and only then say what happened.
    for (let i = 0; i < 12; i++) { await sleep(500); if (await hasPassword()) break; }
    const viaMore = (await hasPassword()) ? 'account-row' : 'not-found';
    console.log('route to the account screen: bridge=' + viaBridge + ' tab=' + viaTab + ' more=' + viaMore);
    for (let i = 0; i < 12; i++) { await sleep(600); if (await hasPassword()) break; }
  }
}
if (signedIn) {
  console.log('already signed in: a stored session is in place');
  ws.close();
  process.exit(0);
}
const allInputs = await census();
console.log(censusLine(allInputs));
if (!(await hasPassword())) {
  const shapes = await formShapes();
  console.error('no password field on the wall or on the account screen; cannot sign in');
  console.error('fields on the page: ' + JSON.stringify(shapes));
  console.error('where I was: ' + JSON.stringify(await whereAmI()));
  ws.close();
  process.exit(3);
}

const filled = await evaluate(`(() => {
  const vis = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
  const fields = [...document.querySelectorAll('input')].filter(vis);
  const pw = fields.find((e) => e.type === 'password');
  const user = fields.find((e) => e !== pw && !/^(password|hidden|checkbox|radio)$/.test(e.type || 'text'));
  const set = (el, v) => { const d = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    d.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
  if (!pw || !user) return { ok: false, why: 'no password field, or no text field beside it', count: fields.length };
  set(user, ${JSON.stringify(user)}); set(pw, ${JSON.stringify(pass)});
  return { ok: user.value === ${JSON.stringify(user)} && pw.value === ${JSON.stringify(pass)},
           userChars: user.value.length, pwChars: pw.value.length,
           userPick: (user.type || 'text') + '/' + (user.placeholder || ''),
           pwPick: (pw.type || '') + '/' + (pw.placeholder || '') };
})()`);
console.log('finder chose: user=' + (filled.value?.userPick || 'NONE') + ' password=' + (filled.value?.pwPick || 'NONE'));
console.log('username shape typed: ' + (user.includes('@') ? 'email' : 'bare username (the app appends @users.yaqeen.app)'));
if (filled.value?.ok !== true) {
  console.error('could not fill the sign-in form', JSON.stringify(filled.value ?? filled));
  process.exit(4);
}
await sleep(400);
const clicked = await evaluate(
  "(() => { const b = [...document.querySelectorAll('button')].find(x => !x.disabled && /دخول|تسجيل الدخول|Sign in|Login/.test(x.textContent)); if (!b) return false; b.click(); return true; })()",
);
if (clicked.value !== true) {
  console.error('no sign-in button found');
  process.exit(5);
}

// Run 48203796316: both API levels printed "still on the wall after 30s" at the first sign-in, then a
// later probe in the same run showed the form closed with yaqeen.user.v1 stored - the emulator is just
// slow to settle on a cold start. 30 s was the harness's patience, not the app's limit, so it went to 90 s.
//
// Run 48245804997: 90 s was still not enough on api30, and the artifact says why the app is slow here
// rather than broken. supabase has already stored the auth token by then (authKey true, authUser
// 758c8faa) and the form is still up, because src/screens/AuthPanel.tsx finishes the sign-in only after
// hasRecoveryCode() and, when that says no, newRecoveryCode() - two extra round trips the UI waits on.
// On the live build in a browser the same path closes the form in 1.5 s; on a cold 2-core emulator it
// took longer than 90 s. The row keeps its subject (the app showing itself signed in) and gets 240 s.
for (let i = 0; i < 160; i++) {
  await sleep(1500);
  const state = await evaluate("(() => ({ wall: !!document.querySelector('#yq-user'), text: (document.body.innerText || '').slice(0, 200) }))()");
  const v = state.value || {};
  if (!v.wall) {
    // The form closing is not the proof; a stored session is.
    const ok = await hasSession();
    console.log(`SIGNED IN after ${i + 1} checks (stored session: ${ok}): ${String(v.text).replace(/\s+/g, ' ').slice(0, 80)}`);
    ws.close();
    process.exit(ok ? 0 : 7);
  }
}
console.error('still on the wall after 240s');
ws.close();
process.exit(6);
