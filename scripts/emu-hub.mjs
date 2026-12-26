// Walk the app's own feature index on the emulator, inside the real WebView, through the
// Chrome DevTools protocol. For every hub entry: open it, record the screen it reaches,
// then use the controls it offers and record whether the app answered.
//
// The three verdicts, kept distinct on purpose:
//   EXERCISED  the entry opened its screen and at least one control produced a change
//   OPENED     the entry opened its screen but nothing on it answered a press
//   READING    the entry opened a screen with no controls at all; content was present
//   FAIL       an exception or an empty screen
//
// Usage: node scripts/emu-hub.mjs <port> <outDir>
import fs from 'node:fs';
import { verdict as hollowVerdict } from './hollow.mjs';

import { exercised as countsAsExercised, why } from './hub-verdict.mjs';

const [port, outDir] = process.argv.slice(2);
// Press one named control on the entry before the generic two, and record what the screen said before
// and after. The map's own panel is the case: the sweep's generic press lands on the point that is
// already selected, so a place name swapped for another place name is a change a length rule can miss.
//   HUB_PRESS='المدينة' HUB_ONLY_ENTRY='السيرة على الخريطة' node scripts/emu-hub.mjs ...
const FORCE_PRESS = process.env.HUB_PRESS || '';
if (!port || !outDir) { console.error('usage: node scripts/emu-hub.mjs <port> <outDir>'); process.exit(1); }
fs.mkdirSync(outDir, { recursive: true });

// The DevTools port is forwarded by the workflow and may take a few seconds to answer. Poll it
// instead of assuming it, and record why it never came up.
let list = null;
let lastErr = '';
for (let i = 0; i < 45; i++) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/json`);
    if (r.ok) { list = await r.json(); break; }
    lastErr = 'HTTP ' + r.status;
  } catch (e) { lastErr = String(e && e.message || e); }
  await new Promise((r) => setTimeout(r, 2000));
}
if (!list) {
  const msg = 'the devtools socket on port ' + port + ' never answered: ' + lastErr;
  console.error(msg);
  fs.writeFileSync(outDir + '/hub-mode.txt', 'mode=attach-failed\nreason=' + msg + '\n');
  fs.writeFileSync(outDir + '/hub-flow.txt', 'FAIL row hub:setup ' + msg + '\n');
  process.exit(3);
}
const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
if (!page) { console.error('no page target; saw:', list.map((t) => `${t.type}:${t.url}`).join(' | ')); process.exit(2); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = () => bad(new Error('websocket failed')); });
let seq = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const evaluate = (expression) => new Promise((ok) => {
  const id = ++seq; pending.set(id, ok);
  ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, userGesture: true } }));
});
const sendCdp = (method, params) => new Promise((ok) => {
  const id = ++seq; pending.set(id, ok);
  ws.send(JSON.stringify({ id, method, params: params || {} }));
});
// A screenshot of the entry's own screen, taken inside the sweep and before any navigation back. The
// workflow's after-sweep capture is the LAST screen of the run, and an exercised entry navigates back to
// the hub - twice now a capture at the end of a script photographed something other than what it was
// named for. The picture belongs where the press happens.
// Returns the file's size and the screen's own first line, not `true`. `shot: true` said only that a
// file had been written: run 51809161652's row said shot: true and its entry-1.png was the hub. A reader
// has to be able to tell a picture of the entry from a picture of the hub without opening it.
const shoot = async (file) => {
  try {
    const r = await sendCdp('Page.captureScreenshot', { format: 'png' });
    const b64 = r?.result?.data;
    if (!b64) return { bytes: 0, head: '' };
    const buf = Buffer.from(b64, 'base64');
    fs.writeFileSync(file, buf);
    const raw = (await evaluate('document.body.innerText || ""')).result?.result?.value ?? '';
    return { bytes: buf.length, head: String(raw).replace(/\s+/g, ' ').trim().slice(0, 60) };
  } catch { return { bytes: 0, head: '' }; }
};

// Back to the hub, whatever screen the last entry left behind. A feature screen can hide the tab
// bar, so the tab click alone is not enough; Back is what a person would press.
// One definition of "this is the hub", used by the arrival check and by backToHub. A bare test for
// «الأقسام» was true on the offline-mode screen too, which stranded two runs: the sweep believed it
// was home, open() then failed, and every later row was "entry not found". The hub's own subtitle is
// unique to it, and the control count is something no feature screen can fake.
const HUB_JS = "(function(){const b=(document.body.innerText||'');const n=[...document.querySelectorAll('button,[role=button],a[href]')].filter(e=>{const q=e.getBoundingClientRect();return q.width>8&&q.height>8;}).length;const title=/كل ميزة في قسمها|Every feature in its topic section/.test(b);return {hub:title&&n>=40,title:title,controls:n,head:b.replace(/\\s+/g,' ').slice(0,120)};})()";

async function backToHub(label) {
  const onHub = async () => {
    const r = await evaluate(HUB_JS);
    return (r.result?.result?.value || {}).hub === true;
  };
  // What the screen says, so a log line can name where the sweep was and where it ended.
  const screen = async () => (await evaluate("(function(){return (document.body.innerText||'').replace(/\\s+/g,' ').trim().slice(0,60);})()")).result?.result?.value || '';
  const from = await screen();
  const took = [];
  const done = async (result) => {
    const to = await screen();
    console.log('backToHub(' + label + '): ' + (took.length ? took.join('>') : 'already-hub') + ' | from="' + from.slice(0, 45) + '" to="' + to.slice(0, 45) + '" result=' + result);
    return result;
  };
  for (let i = 0; i < 6; i++) {
    if (await onHub()) return await done('hub');
    // The app's own router is the reliable way back, and it exists (the run logged bridge=true).
    // It was never being used because the Back branch always matched first and did nothing.
    const went = (await evaluate("(function(){try{if(typeof window.__yaqeenGo==='function'){window.__yaqeenGo({name:'more'});return 'bridge';}}catch(e){}return 'none';})()")).result?.result?.value || 'none';
    if (went === 'bridge') { took.push('router'); await new Promise((r) => setTimeout(r, 1200)); continue; }
    // The app's Back is a div or span with a pointer cursor, not a button or a link, so match any
    // element whose own text is exactly the back label and that looks clickable.
    const how = (await evaluate("(function(){const vis=e=>{const r=e.getBoundingClientRect();return r.width>8&&r.height>8&&getComputedStyle(e).visibility!=='hidden';};const txt=e=>(e.innerText||e.getAttribute('aria-label')||'').replace(/\\s+/g,' ').trim();const cands=[...document.querySelectorAll('button,[role=button],a,div,span,li')].filter(e=>vis(e)&&/^(رجوع|Back|‹|رجوع ‹|⟵)$/.test(txt(e)));if(cands.length){cands[0].click();return 'back';}return 'none';})()")).result?.result?.value || 'none';
    if (how === 'back') { took.push('back'); }
    else {
      const tab = await evaluate('window.__hubSweep.go()');
      if ((tab.result?.result?.value || 'none') !== 'none') { took.push('tab'); }
      else {
        // Last resort: reload the app root, which always lands on a screen with the tab bar.
        await evaluate("(function(){location.href='https://localhost/';return 'reload';})()");
        await new Promise((r) => setTimeout(r, 6000));
        // A reload throws away the injected helper, so put it back before anything else uses it.
        await evaluate(HELPER);
        await new Promise((r) => setTimeout(r, 1500));
        took.push('reload');
        console.log('helper re-injected after reload at ' + label);
      }
    }
    await new Promise((r) => setTimeout(r, 900));
  }
  return await done((await onHub()) ? 'hub' : 'stuck');
}

// When the sweep cannot get back to the hub, capture what the WebView actually looks like rather
// than only the text it will repeat. A frozen page and a working page can read the same through
// innerText; a screenshot, the visibility state and the focus state tell them apart.
let stuckCount = 0;
async function diagnoseStuck(label) {
  stuckCount++;
  const r = await evaluate("(function(){const b=(document.body.innerText||'').replace(/\\s+/g,' ').trim();return {visibility:document.visibilityState,focused:document.hasFocus(),href:location.href,sheet:Boolean(document.querySelector('.bot-sheet')),dialog:Boolean(document.querySelector('[role=dialog]')),buttons:[...document.querySelectorAll('button,[role=button],a[href]')].filter(e=>{const q=e.getBoundingClientRect();return q.width>8&&q.height>8;}).length,head:b.slice(0,160)};})()");
  const info = r.result?.result?.value || {};
  const line = 'stuck at ' + label + ' | ' + JSON.stringify(info);
  console.log(line);
  fs.appendFileSync(outDir + '/stuck.txt', line + '\n');
  try {
    const shot = await sendCdp('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
    const data = shot.result?.data;
    if (data) fs.writeFileSync(outDir + '/stuck-' + stuckCount + '.jpg', Buffer.from(data, 'base64'));
  } catch (e) {
    fs.appendFileSync(outDir + '/stuck.txt', 'screenshot failed at ' + label + ': ' + String(e && e.message || e) + '\n');
  }
}

// wait for React to mount. The bridge (__yaqeenGo) only exists when the page URL carries ?tour=1,
// so the app counts as mounted once either the bridge or the app's own More tab is there.
for (let i = 0; i < 40; i++) {
  const r = await evaluate("(typeof window.__yaqeenGo==='function')||[...document.querySelectorAll('button,a,[role=button]')].some(e=>/^(المزيد|More)$/.test((e.innerText||'').trim()))");
  if (r.result?.result?.value === true) break;
  await new Promise((r) => setTimeout(r, 1500));
}

// The app exposes its own router (window.__yaqeenGo) only when the page URL carries ?tour=1, and that
// router is what reliably returns to the hub between entries. Without it the sweep strands on the
// first screen that hides the tab bar, which is exactly what happened on the last two runs.
let bridge = (await evaluate('typeof window.__yaqeenGo')).result?.result?.value === 'function';
if (!bridge) {
  await evaluate("(function(){location.href='https://localhost/?tour=1';return 'nav';})()");
  await new Promise((r) => setTimeout(r, 8000));
  for (let i = 0; i < 20; i++) {
    bridge = (await evaluate('typeof window.__yaqeenGo')).result?.result?.value === 'function';
    if (bridge) break;
    await new Promise((r) => setTimeout(r, 1500));
  }
}
console.log('bridge available: ' + bridge);

const HELPER = `
window.__hubSweep = (function () {
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
    return r.width > 8 && r.height > 8 && s.display !== 'none' && s.visibility !== 'hidden'; };
  // Anything that would leave the app: a control inside a link to another origin. Pressing one hands
  // the URL to the system browser, which backgrounds the app and freezes the WebView for the rest of
  // the run. The list, the open and the press all refuse it, so a green run cannot come from a sweep
  // that quietly stopped pressing.
  const offOrigin = (el) => {
    const a = el.closest ? el.closest('a[href]') : null;
    if (!a) return false;
    try {
      const h = new URL(a.getAttribute('href'), location.href);
      return h.origin !== location.origin;
    } catch (e) { return false; }
  };
  const txt = (el) => (el.innerText || el.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim();
  const DANGER = /حذف|مسح|خروج|إلغاء الاشتراك|إعادة تعيين|تسجيل الخروج/;
  const TABS = ['رجوع','Back','الرئيسية','القرآن','الصلاة','الأذكار','المزيد','More','إغلاق','Close','الأقسام','Sections'];
  return {
    entries() {
      const els = [...document.querySelectorAll('button,[role=button],a[href]')].filter(el => vis(el) && !offOrigin(el));
      return els.map(txt).filter(t => t && !TABS.includes(t) && !t.startsWith('مساعد الميزات'));
    },
    open(label) {
      const el = [...document.querySelectorAll('button,[role=button],a[href]')].filter(vis).find(e => txt(e) === label);
      if (!el) return false; el.click(); return true;
    },
    closeAssistant() {
      // The assistant's own button is a toggle: while its sheet is open it renders «×», so the label
      // that opened it no longer matches. Press the toggle itself rather than hunting for a close label.
      if (document.querySelector('.bot-sheet')) {
        const fab = document.querySelector('[data-testid="bot-fab"]');
        if (fab) { fab.click(); return 'fab'; }
      }
      const el = [...document.querySelectorAll('button,[role=button]')].filter(vis).find(e => /^(إغلاق|Close)$/.test(txt(e)));
      if (el) { el.click(); return 'close'; } return 'none';
    },
    // The pressed control's own state: selection, toggles and tabs change here and nowhere else. A
    // chosen reciter, a switched tab or a flipped toggle leaves the page's text the same length.
    sig(label) {
      const el = [...document.querySelectorAll('button,[role=button],input,select,textarea,div,span,li,a')]
        .filter(vis).find(e => txt(e) === label);
      if (!el) return null;
      // The element's own text belongs in the signature. Run 51782206162 left المسبحة at grew=0 with the
      // fingerprint unchanged after a press - and a counter that goes ٠ -> ١ changes no length and no
      // digit-stripped text, so every measure the sweep had was blind to it. The second press could not
      // even find "٠" again, which is what a counter that moved looks like. A control whose own label
      // changes has answered, whatever the page did.
      const own = [
        (el.innerText || el.value || '').replace(/\s+/g, ' ').trim().slice(0, 40),
        el.className || '',
        el.getAttribute('aria-selected') || '',
        el.getAttribute('aria-pressed') || '',
        el.getAttribute('aria-checked') || '',
        el.getAttribute('aria-current') || '',
        el.getAttribute('data-state') || '',
      ].join('|');
      const par = el.parentElement ? (el.parentElement.className || '') : '';
      return own + '#' + par;
    },
    // A fingerprint of the screen that does not depend on how many characters a panel holds: how many
    // elements there are, how tall the page is, whether a dialog or an expanded control appeared, and the
    // text length with digits stripped (the header countdown ticks and would otherwise move it).
    fp() {
      const t = (document.body.innerText || '').replace(/[0-9\u0660-\u0669]/g, '').replace(/\s+/g, ' ').trim();
      return [document.querySelectorAll('*').length, document.documentElement.scrollHeight,
              document.querySelectorAll('[role=dialog],[aria-expanded=true]').length, t.length].join('|');
    },
    state() {
      const body = (document.body.innerText || '').replace(/\\s+/g, ' ').trim();
      const ctrls = [...document.querySelectorAll('button,[role=button],input,select,textarea,div,span,li,a')]
        .filter(el => vis(el) && getComputedStyle(el).cursor === 'pointer' && !offOrigin(el))
        // The elements are turned into {el, t} here: without this the filter below reads .t on an
        // Element, every control is dropped, and the whole run reports zero controls on every screen.
        .map(el => ({ el, t: txt(el) }))
        .filter(o => o.t && o.t.length <= 40 && !DANGER.test(o.t) && !TABS.includes(o.t) && !o.t.startsWith('مساعد الميزات'))
        // Things that are meant to be pressed come first: a button, a link, a field. Run 51795212141
        // spent both of its presses on حائط الدعاء on a prayer card - "دعاء الفحص 095932 آمين ١", the
        // test prayer an earlier run posted to the wall - because wall content with a pointer cursor
        // sorted the same as a control. Pressing a prayer does nothing, because there is nothing for it
        // to do, and the entry was filed as if the screen had not answered.
        .map(o => ({ ...o, act: (/^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(o.el.tagName) || o.el.getAttribute('role') === 'button' || o.el.tagName === 'A') ? 0 : 1 }))
        .sort((x, y) => x.act - y.act)
        // One press per label: the same label twice is one control pressed twice, not two controls.
        .filter((o, i, arr) => arr.findIndex(q => q.t === o.t) === i)
        .slice(0, 6);
      return { body, ctrls: ctrls.map(o => o.t), actionable: ctrls.filter(o => o.act === 0).length };
    },
    press(label) {
      const el = [...document.querySelectorAll('button,[role=button],input,select,textarea,div,span,li,a')]
        .filter(el => vis(el) && getComputedStyle(el).cursor === 'pointer')
        .find(e => txt(e) === label);
      if (!el) { window.__hubSweep._last = null; return 'missing'; }
      if (offOrigin(el)) { window.__hubSweep._last = null; return 'external'; }
      // Keep the ELEMENT, not its label. Run 51784901575 pressed المسبحة's ٠ and then looked for a control
      // reading ٠ again: if the counter had moved to ١ there was nothing to find, the signature came back
      // null, and "both sides non-null" made a working counter look like a dead one for the second time.
      // A held reference answers the question directly: what does THIS element say now.
      const before = (el.innerText || el.value || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      el.scrollIntoView({ block: 'center' }); el.click();
      window.__hubSweep._last = { label, before, el };
      return 'pressed';
    },
    lastPress() {
      const l = window.__hubSweep._last;
      if (!l) return null;
      const after = l.el && l.el.isConnected ? (l.el.innerText || l.el.value || '').replace(/\s+/g, ' ').trim().slice(0, 60) : '(element gone)';
      return JSON.stringify({ label: l.label, before: l.before, after });
    },
    go() {
      if (typeof window.__yaqeenGo === 'function') { try { window.__yaqeenGo({ name: 'more' }); return 'bridge'; } catch (e) {} }
      const el = [...document.querySelectorAll('button,[role=button],a,div,span')].filter(vis).find(e => /^(المزيد|More)$/.test(txt(e)) || /^(المزيد|More)$/.test(e.getAttribute('aria-label') || ''));
      if (el) { el.click(); return 'tab'; }
      return 'none';
    }
  };
})(); true;`;
await evaluate(HELPER);

// Whatever stands between the app and its hub gets dismissed here, and the sweep records what that
// was. It never stops on this: the deployed build opens straight into the app with no account at all,
// so a wall may not exist. If the hub still cannot be reached, the entry loop reports that honestly.
let mode = 'direct';
const wayIn = await evaluate("(function(){const els=[...document.querySelectorAll('button,[role=button],a')].filter(e=>e.offsetParent);const pick=(re)=>els.find(e=>re.test((e.innerText||'').trim()));const g=pick(/بلا حساب|بدون حساب/);if(g){g.click();return 'guest';}const s=pick(/تخطي|Skip/);if(s){s.click();return 'onboarding-skip';}return 'none';})()");
mode = wayIn.result?.result?.value || 'none';
await new Promise(r => setTimeout(r, 2500));
const landing = (await evaluate('(document.body.innerText||"").replace(/\\s+/g," ").trim().slice(0,160)')).result?.result?.value || '';
fs.writeFileSync(outDir + '/hub-mode.txt', 'mode=' + mode + '\nlanding=' + landing + '\n');
console.log('way in: ' + mode + ' | landing: ' + landing.slice(0, 80));

// The version the app itself prints, for the gate's version-agreement row. Collected from the app's
// own text, not from the APK, so a deposit that misreports itself shows up as a disagreement.
const verScan = await evaluate("(function(){const t=(document.body.innerText||'');const m=t.match(/\\b\\d+\\.\\d+\\.\\d+\\b/g);return m?[...new Set(m)].slice(0,5):[];})()");
const appVers = verScan.result?.result?.value || [];
fs.appendFileSync(outDir + '/hub-mode.txt', 'app-version=' + JSON.stringify(appVers) + '\n');
console.log('app-version on screen: ' + JSON.stringify(appVers));

// Go to the hub before listing anything, and prove we are on it. Run 51046205588 listed the home
// screen's own cards instead - 10 FAIL and 6 EXERCISED that were never hub entries at all - because
// the sweep read the screen it happened to land on. A setup FAIL is the honest outcome here.
let onHub = false;
let hubScreen = '';
for (let i = 0; i < 4 && !onHub; i++) {
  const r = await evaluate(HUB_JS);
  const v = r.result?.result?.value || {};
  onHub = v.hub === true; hubScreen = v.head || hubScreen;
  if (!onHub) { await backToHub('arrival'); }
}
fs.appendFileSync(outDir + '/hub-mode.txt', 'hub-reached=' + onHub + '\nhub-screen=' + hubScreen + '\n');
if (!onHub) {
  await diagnoseStuck('arrival');
  fs.writeFileSync(outDir + '/hub-flow.txt', 'FAIL row hub:setup the hub screen was never reached | screen: ' + hubScreen + '\n');
  console.error('hub never reached; screen said: ' + hubScreen);
  ws.close();
  process.exit(1);
}
console.log('hub reached: ' + hubScreen.slice(0, 80));

const entries = (await evaluate('JSON.stringify(window.__hubSweep.entries())')).result?.result?.value;
let expectedCount = 0;
try { expectedCount = JSON.parse(entries || '[]').length; } catch { expectedCount = 0; }
const names = JSON.parse(entries || '[]');
console.log('hub entries:', names.length);
console.log('hub entry list: ' + JSON.stringify(names));
// One entry can be re-checked without a full sweep: HUB_ONLY_ENTRY names it, and the TOTAL line then
// says expected=1, because a re-check of one entry is a measurement of one entry and must not be read as
// a 136-entry sweep. This exists because run 51778041981 left one entry that opened, rendered server
// data and did not change when its control was pressed, and answering that should not cost fourteen
// minutes and a fresh dispatch of the whole list.
const onlyEntry = process.env.HUB_ONLY_ENTRY || '';
let sweepNames = names;
if (onlyEntry) {
  const frags = onlyEntry.split(',').map((x) => x.trim()).filter(Boolean);
  // Exact names only: "مسار التعلم" is a substring of "اختبار مسار التعلم", and a fragment match would
  // quietly re-check two entries for one name and make the total lie.
  sweepNames = names.filter((n) => frags.includes(n));
  if (!sweepNames.length) { console.error('HUB_ONLY_ENTRY matched no hub entry: ' + onlyEntry); process.exit(2); }
  expectedCount = sweepNames.length;
  console.log('single-entry re-check: ' + JSON.stringify(sweepNames) + ' (expected=1)');
}
const flow = [];
const rows = [];
// Written before the first entry and appended after each one, so a sweep that dies part way still
// leaves the entries it did prove. A missing file then means the sweep never started, which is a
// different fact from a sweep that stopped early.
fs.writeFileSync(`${outDir}/hub-flow.txt`, '');
let prevBody = '';
fs.writeFileSync(`${outDir}/hub-rows.json`, '[]');

for (const name of sweepNames) {
  const atHub = await backToHub(name);
  if (atHub !== 'hub') { console.error('could not get back to the hub before ' + name); await diagnoseStuck(name); }
  await evaluate('window.__hubSweep.closeAssistant()');
  await new Promise((r) => setTimeout(r, 200));
  const opened = (await evaluate(`window.__hubSweep.open(${JSON.stringify(name)})`)).result?.result?.value;
  await new Promise((r) => setTimeout(r, 1100));
  // Wait for the screen to stop changing before reading it. حائط الدعاء renders one control before its
  // prayer wall loads and six after: run 51795212141 caught len=300 controls=1 on one run and len=532
  // controls=6 on another, and the bucket followed the state rather than the entry. Any harness that
  // presses in the first state is measuring a loading screen. This is a wait on content, not a longer
  // sleep: it returns as soon as two reads 350ms apart agree, and gives up after ten reads.
  let prevLen = -1, settle = 'gave-up(10)';
  for (let s = 0; s < 10; s++) {
    const l = (await evaluate('(document.body.innerText||"").length')).result?.result?.value ?? -1;
    if (l === prevLen) { settle = `settled(${s})`; break; }
    prevLen = l;
    await new Promise((r) => setTimeout(r, 350));
  }
  await evaluate('window.__hubSweep.closeAssistant()');
  await new Promise((r) => setTimeout(r, 250));
  if (!globalThis.__appVersion && /الإعدادات|Settings/.test(name)) {
    const v = (await evaluate("(function(){const t=(document.body.innerText||'');const m=t.match(/\\b\\d+\\.\\d+\\.\\d+\\b/g);return m?[...new Set(m)].slice(0,5):[];})()")).result?.result?.value || [];
    if (v.length) {
      globalThis.__appVersion = v;
      fs.appendFileSync(outDir + '/hub-mode.txt', 'app-version-from-settings=' + JSON.stringify(v) + '\n');
      console.log('app-version from Settings: ' + JSON.stringify(v));
    }
  }
  let forcedRec = null;
  if (FORCE_PRESS) {
    const b4 = (await evaluate('(document.body.innerText||"").replace(/\\s+/g," ").trim()')).result?.result?.value || '';
    const r = await evaluate(`window.__hubSweep.press(${JSON.stringify(FORCE_PRESS)})`);
    const res = r.result?.result?.value ?? 'missing';
    await new Promise((rr) => setTimeout(rr, 1500));
    const af = (await evaluate('(document.body.innerText||"").replace(/\\s+/g," ").trim()')).result?.result?.value || '';
    // Held in a local until the row object exists. Writing rec.forced here was a ReferenceError waiting
    // for the one dispatch that used it - the row is declared below, after the state read.
    // The first 240 characters are the wrong window: the map's panel sits below the fold, so a swapped
    // place name lives past the cut and both strings look identical. Record the region that actually
    // changed - the first difference and eighty characters either side of it - so the row answers the
    // question it was asked instead of showing the header twice.
    let at = -1;
    const n = Math.min(b4.length, af.length);
    for (let i = 0; i < n; i++) { if (b4[i] !== af[i]) { at = i; break; } }
    if (at < 0 && b4.length !== af.length) at = n;
    const win = (t) => (at < 0 ? t.slice(0, 160) : t.slice(Math.max(0, at - 80), at + 80));
    forcedRec = { label: FORCE_PRESS, result: res, changed: b4 !== af, at,
                  before: win(b4), after: win(af),
                  beforeHead: b4.slice(0, 160), afterHead: af.slice(0, 160) };
    // And the picture, here, while the entry's screen is still the one on the device.
    forcedRec.shot = await shoot(`${outDir}/forced-${rows.length + 1}.png`);
    console.log(`forced press ${JSON.stringify(FORCE_PRESS)}: ${res} changed=${b4 !== af}`);
  }
  const st = (await evaluate('JSON.stringify(window.__hubSweep.state())')).result?.result?.value;
  const state = JSON.parse(st || '{"body":"","ctrls":[]}');
  // The gate's detector, shared rather than copied: an entry whose screen is the one before it, or whose
  // WebView never mounted, is a hole in the sweep and never a pass.
  const hv = hollowVerdict(JSON.stringify({ body: state.body, mounted: true }), prevBody);
  prevBody = state.body;
  const rec = { entry: name, len: state.body.length, controls: state.ctrls.length, actionable: state.actionable,
                settle, ctrls: state.ctrls.slice(0, 4), pressed: [], verdict: 'FAIL' };
  if (forcedRec) rec.forced = forcedRec;
  if (!opened) { rec.verdict = 'FAIL'; rec.note = 'entry not found in the hub'; }
  else if (state.body.length < 60) { rec.verdict = 'FAIL'; rec.note = 'screen rendered almost nothing'; }
  if (hv.hollow) { rec.verdict = 'FAIL'; rec.note = 'hollow: ' + hv.reason; }
  else if (!state.ctrls.length) { rec.verdict = 'READING'; }
  else {
    let changed = 0;
    for (const c of state.ctrls.slice(0, 2)) {
      const before = state.body;
      const beforeSig = (await evaluate(`window.__hubSweep.sig(${JSON.stringify(c)})`)).result?.result?.value ?? null;
      const fpBefore = (await evaluate('window.__hubSweep.fp()')).result?.result?.value ?? null;
      const pressed = (await evaluate(`window.__hubSweep.press(${JSON.stringify(c)})`)).result?.result?.value || 'missing';
      if (pressed === 'external') { rec.pressed.push({ c, external: true }); console.log('skipped external link control: ' + c); continue; }
      await new Promise((r) => setTimeout(r, 800));
      const afterRaw = (await evaluate('(document.body.innerText||"").replace(/\\s+/g," ").trim()')).result?.result?.value || '';
      const afterSig = (await evaluate(`window.__hubSweep.sig(${JSON.stringify(c)})`)).result?.result?.value ?? null;
      const fpAfter = (await evaluate('window.__hubSweep.fp()')).result?.result?.value ?? null;
      const grew = Math.abs(afterRaw.length - before.length);
      // The control's own state, a large change in the page's text, or a change in the screen's
      // fingerprint (a panel opened, a list filled, a sheet appeared). Not the first 90 characters:
      // the header carries a countdown, so that test fires on its own. The rule lives in hub-verdict.mjs
      // because it was wrong once and a rule that cannot be argued with in one place gets wrong again.
      let ownChanged = beforeSig !== null && afterSig !== null && beforeSig !== afterSig;
      // And the pressed element's own label, read from a held reference: a counter that goes ٠ -> ١, a
      // button that becomes "جارٍ", a toggle that renames itself. This is the only measure that can see a
      // change made entirely of digits, which is exactly what المسبحة does.
      const lpRaw = (await evaluate('window.__hubSweep.lastPress()')).result?.result?.value ?? null;
      let lp = null;
      try { lp = lpRaw ? JSON.parse(lpRaw) : null; } catch { lp = null; }
      if (lp && lp.before !== lp.after) ownChanged = true;
      const hit = { c, grew, ownChanged, pressed, fpChanged: !!(fpBefore && fpAfter && fpBefore !== fpAfter),
                    labelBefore: lp?.before ?? null, labelAfter: lp?.after ?? null };
      rec.pressed.push(hit);
      // The press result is recorded, not swallowed: 'missing' means the control was never found, which is
      // a harness fault, and 'pressed' with nothing changed is a question about the app.
      if (hit.pressed === 'missing') rec.note = (rec.note ? rec.note + '; ' : '') + `control not found by text: ${c}`;
      if (countsAsExercised({ ownChanged, grew, fpBefore, fpAfter, labelBefore: lp?.before, labelAfter: lp?.after })) {
        // The reason goes on the row. A verdict whose reason is not in its own evidence is exactly what
        // this gate has spent the week refusing: run 51795212141 printed "pressed twice, grew 0" for an
        // entry in the OPENED bucket, and a reader could not tell whether the rule had changed or the
        // screen had. It prints why now, so it can only ever be the screen.
        rec.why = why({ ownChanged, grew, fpBefore, fpAfter, labelBefore: lp?.before, labelAfter: lp?.after });
        changed++; break;
      }
      await backToHub(name);
      await evaluate(`window.__hubSweep.open(${JSON.stringify(name)})`);
      await new Promise((r) => setTimeout(r, 700));
      await evaluate('window.__hubSweep.closeAssistant()');
      await new Promise((r) => setTimeout(r, 200));
    }
    // The entry's screen as the presses left it, taken HERE, before the navigation below. This used to
    // sit under the backToHub() call, so an exercised row was photographed on the hub while a comment
    // claimed it was taken before the navigation. The forced-press capture above is the picture of the
    // press itself; this one is the screen the presses left behind.
    rec.shot = await shoot(`${outDir}/entry-${rows.length + 1}.png`);
    if (changed) {
      await backToHub(name);
    }
    rec.verdict = changed > 0 ? 'EXERCISED' : 'OPENED';
  }
  rows.push(rec);
  const tried = (rec.pressed || []).map((q) => `${q.c}(grew=${q.grew},moved=${q.moved ? 1 : 0})`).join('; ');
  // The row carries what decided it: how the settle ended, how many of the controls are actionable, and
  // which labels they were. A screen that settled and a screen that hit the ceiling must not read alike.
  const line = `${rec.verdict === 'FAIL' ? 'FAIL' : 'PASS'} row hub:${name} ${rec.verdict} len=${rec.len} controls=${rec.controls} actionable=${rec.actionable} settle=${rec.settle}`
    + ` ctrls=[${(rec.ctrls || []).join(' | ')}]`
    + (rec.forced ? ` forced=${rec.forced.result} changed=${rec.forced.changed ? 'yes' : 'no'} before="${rec.forced.before.slice(0, 90)}" after="${rec.forced.after.slice(0, 90)}"` : '')
    + (rec.verdict === 'EXERCISED' ? ` | why: ${rec.why || 'unknown'}` : '')
    + (rec.verdict === 'OPENED' ? ` | pressed: ${tried || 'none'} | why: nothing changed` : '');
  flow.push(rec.verdict === 'FAIL'
    ? `${line} | screen: ${(state.body || '').replace(/\\s+/g, ' ').slice(0, 140)} | note: ${rec.note || ''}`
    : line);
  fs.writeFileSync(`${outDir}/hub-flow.txt`, flow.join('\n') + '\n');
  fs.writeFileSync(`${outDir}/hub-rows.json`, JSON.stringify(rows, null, 1));
}
// The three buckets, kept apart and named, with the total printed: acceptance is per entry, and a single
// blended "passed" number is not a sweep.
const bucket = (v) => rows.filter((r) => r.verdict === v);
const exercised = bucket('EXERCISED'), opened = bucket('OPENED'), failures = bucket('FAIL');
const summary = [
  `TOTAL expected=${expectedCount} visited=${rows.length} exercised=${exercised.length} opened-only=${opened.length} failed=${failures.length}`,
  `EXERCISED: ${exercised.map((r) => r.entry).join(', ') || 'none'}`,
  `OPENED-ONLY: ${opened.map((r) => r.entry).join(', ') || 'none'}`,
  `FAILED: ${failures.map((r) => `${r.entry} (${(r.note || 'no note')})`).join('; ') || 'none'}`,
  `NON-HOLLOW: every entry judged by scripts/hollow.mjs against the screen before it; a repeated or unparsable body is a FAIL, never a pass`,
];
if (!expectedCount) summary.unshift('TOTAL expected=UNKNOWN the hub did not report its entry list; the visited count below is not a total');
flow.push(...summary);
fs.writeFileSync(`${outDir}/hub-flow.txt`, flow.join('\n') + '\n');
fs.writeFileSync(`${outDir}/hub-rows.json`, JSON.stringify(rows, null, 1));
console.log(summary[0]);
const c = {}; for (const r of rows) c[r.verdict] = (c[r.verdict] || 0) + 1;
console.log('verdicts', JSON.stringify(c));
const failed = rows.filter(r => r.verdict === 'FAIL');
if (failed.length) { console.error('failures:', JSON.stringify(failed.slice(0, 10))); process.exit(1); }
ws.close();


