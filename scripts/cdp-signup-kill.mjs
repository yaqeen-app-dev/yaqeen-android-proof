// The recovery code is shown once, and the app has no email route back. So the question this row answers is
// the worst one in the product: create an account, and at the moment the card is up, take the app away -
// kill the process (or send it to the background) - then come back. Does the card return, is the person
// signed in, and is the account still usable with the password they just chose?
//
// Phases, because the kill has to happen from the shell between them:
//   node scripts/cdp-signup-kill.mjs <port> before   -> creates the account, stops on the code card
//   <shell kills or backgrounds the app, relaunches>
//   node scripts/cdp-signup-kill.mjs <port> after    -> reports what came back
// The six digits are never printed: the row records only whether a code was on screen.
const [port, phase] = process.argv.slice(2);
if (!port || !['before', 'after'].includes(phase)) {
  console.error('usage: node scripts/cdp-signup-kill.mjs <port> <before|after>');
  process.exit(1);
}
const fs = await import('node:fs');
const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
if (!page) { console.error('no page target'); process.exit(3); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = () => bad(new Error('websocket failed')); });
let seq = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params = {}) => new Promise((ok) => { const id = ++seq; pending.set(id, ok); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expression) => {
  const m = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (m.result?.exceptionDetails) return { error: m.result.exceptionDetails.exception?.description || m.result.exceptionDetails.text };
  return { value: m.result?.result?.value };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const body = async () => (await evaluate("document.body.innerText.replace(/\\s+/g,' ')")).value || '';
const press = (label) => evaluate(`(() => {
  const t = (x) => (x || '').replace(/\\s+/g, ' ').trim();
  const els = [...document.querySelectorAll('button')].filter((b) => t(b.textContent));
  const exact = els.find((b) => t(b.textContent) === ${JSON.stringify(label)});
  const near = exact || els.filter((b) => t(b.textContent).includes(${JSON.stringify(label)}))
    .sort((a, c) => t(a.textContent).length - t(c.textContent).length)[0];
  if (!near) return 'no-button';
  near.scrollIntoView({ block: 'center' }); near.click(); return 'pressed';
})()`);
const setVal = (sel, v) => evaluate(`(() => {
  const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return 'no-field';
  const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  set.call(el, ${JSON.stringify(v)});
  el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  return el.value === ${JSON.stringify(v)} ? 'set' : 'mismatch';
})()`);
// Pick the first chip in the group that follows a labelled block, which is how gender and religion are asked.
const pickFirstChip = (labelId) => evaluate(`(() => {
  const lab = document.getElementById(${JSON.stringify(labelId)});
  if (!lab) return 'no-group';
  let n = lab.nextElementSibling;
  while (n && !n.querySelector('button')) n = n.nextElementSibling;
  const b = n && n.querySelector('button');
  if (!b) return 'no-chip';
  b.click(); return (b.textContent || '').trim();
})()`);
const state = () => evaluate(`(() => {
  const txt = document.body.innerText || '';
  const code = txt.match(/[٠-٩]{6}/);
  const auth = Object.keys(localStorage).filter((k) => k === 'yaqeen.auth' || /^sb-.*-auth-token/.test(k));
  return {
    cardOnScreen: /كود الاسترجاع|رمز الاسترجاع|recovery code/i.test(txt),
    codeVisible: !!code,
    hasSession: auth.length > 0,
    heading: (txt.split('\\n').map((s) => s.trim()).filter(Boolean)[0] || '').slice(0, 80),
    bodyStart: txt.replace(/\\s+/g, ' ').slice(0, 200),
  };
})()`);

const STATE_FILE = '/tmp/signup-kill-state.json';
const waitFor = async (test, tries = 40) => { for (let i = 0; i < tries; i++) { const s = await state(); if (test(s)) return s; await sleep(500); } return await state(); };

if (phase === 'before') {
  // A name the app's own pattern accepts: letters, digits, dots and underscores, 3-20 characters.
  const user = 'zz.ci.' + Math.random().toString(36).slice(2, 8);
  const pass = 'Kill' + Math.random().toString(36).slice(2, 10) + '9';
  const steps = [];
  // Guest home -> حسابي -> حساب جديد.
  steps.push(['more', (await press('المزيد')).value]);
  steps.push(['account-row', (await press('حسابي')).value]);
  await sleep(1500);
  steps.push(['create-account', (await press('حساب جديد')).value]);
  await sleep(1500);
  steps.push(['gender', (await pickFirstChip('yq-gender')).value]);
  steps.push(['muslim', (await pickFirstChip('yq-muslim')).value]);
  steps.push(['first-name', (await setVal('#yq-first', 'Test')).value]);
  steps.push(['username', (await setVal('#yq-user', user)).value]);
  steps.push(['password', (await setVal('#yq-pw', pass)).value]);
  await sleep(300);
  steps.push(['submit', (await press('إنشاء الحساب')).value]);
  const card = await waitFor((s) => s.cardOnScreen || s.codeVisible, 40);
  fs.writeFileSync(STATE_FILE, JSON.stringify({ user, pass, steps, card }));
  // The row never carries the digits: only whether a card with a code was on screen.
  console.log(JSON.stringify({ phase, user, steps, cardShown: card.codeVisible || card.cardOnScreen, heading: card.heading, bodyStart: card.bodyStart }));
  ws.close();
  process.exit(card.codeVisible ? 0 : 9);
}

const saved = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
const now = await state();
// Can the account still be used with the password that was just chosen? That is the difference between
// "annoying, the code is lost" and "the account is a trap".
const signIn = await evaluate(`(async () => {
  const set = (sel, v) => { const el = document.querySelector(sel); if (!el) return false;
    const d = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    d.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; };
  if (!document.querySelector('#yq-user') || !document.querySelector('#yq-pw')) return 'no-form';
  set('#yq-user', ${JSON.stringify(saved.user)}); set('#yq-pw', ${JSON.stringify(saved.pass)});
  const b = [...document.querySelectorAll('button')].find((x) => /^(دخول|Sign in|Login)$/.test((x.textContent || '').trim()));
  if (!b) return 'no-signin-button';
  b.click(); return 'submitted';
})()`);
await sleep(6000);
const after = await state();
const out = {
  phase: 'after', user: saved.user, cardReturned: after.codeVisible || after.cardOnScreen,
  hasSession: after.hasSession, heading: after.heading, bodyStart: after.bodyStart,
  signInAttempt: signIn.value,
  canCreateCodeFromAccount: null,
};
// If we are back in the app, look for the control that issues a new code, because that is the only way out.
if (after.hasSession) {
  await press('المزيد'); await sleep(800); await press('حسابي'); await sleep(1200);
  const t = await body();
  out.canCreateCodeFromAccount = /كود استرجاع|إنشاء كود|كود جديد|recovery code/i.test(t);
}
console.log(JSON.stringify(out));
ws.close();
process.exit(0);
