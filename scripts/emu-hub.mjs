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
import { loadExpectations, checkScreen } from './reading-check.mjs';
import { languageVerdict, localeVerdict } from './lang-match.mjs';
import { fillHelper } from './helper-inject.mjs';

// ---- the classifier, as pure functions so they can be proved without an emulator -------------------
// The old rule compared the LENGTH of the body text before and after a press, after a fixed 800ms, and
// looked at only the first two controls. Three defects: a screen whose text changes but keeps its length
// read as unchanged; a fixed wait is not a settle; two controls is not coverage.
export const normText = (s) => String(s || '').replace(/\s+/g, ' ').trim();

export function textHash(s) {
  let h = 0x811c9dc5;
  const t = normText(s);
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

// The five ways a row earns EXERCISED, kept as separate flags so a row can say which one credited it.
// Mirrors the browser sweep's rules (passes/emulator-requirements-1.1.15.md section 1):
//   ownChanged     the pressed control's own state changed
//   delta          the screen's text changed by 20 characters or more
//   stateChanged   a control's label changed
//   fpChanged      the fingerprint changed AND the screen had already stopped changing before the press
//   numericCredit  the text changed without the fingerprint changing, and the change is not a clock
const CLOCK = /[0-9\u0660-\u0669]{1,2}:[0-9\u0660-\u0669]{2}(?::[0-9\u0660-\u0669]{2})?/g;

// WHAT IS NOT THE SCREEN'S OWN CONTROL.
// Run 51957332137 came back 135 EXERCISED and 132 of them were credited by the same press on the floating
// assistant button: its Arabic label is 39 characters, so it slipped under the 40-character control limit and
// sat first in the list on every screen, and opening the assistant sheet changes the text by more than 20
// characters - which the classifier read as the screen answering. Run 51951752507 had the same hole in
// English, where 48 rows were credited by pressing the «Home» tab: the excluded-tab list held the Arabic tab
// names only, so the English ones were swept as hub entries and the tab bar counted as a control. Both lists
// are now in one place, in both languages, and both are tested by name below.
export const TAB_LABELS = ['رجوع', 'Back', 'الرئيسية', 'القرآن', 'الصلاة', 'الأذكار', 'المزيد', 'More', 'إغلاق', 'Close', 'الأقسام', 'Sections', 'Home', 'Quran', 'Prayer', 'Adhkar', 'Dhikr'];
// No \b after the Arabic alternatives: JavaScript's word boundary is ASCII, so /المساعد\b/ never matches a
// label made of Arabic letters, and the first version of this fix passed the English case and failed the Arabic
// one - caught by the self-test below before any run, which is the only reason it is not in a third sweep.
export const GLOBAL_LABEL = /^(مساعد الميزات|المساعد|Assistant)/;
export const isGlobalLabel = (t) => {
  const s0 = String(t || '').replace(/\s+/g, ' ').trim();
  if (!s0) return false;
  return TAB_LABELS.includes(s0) || GLOBAL_LABEL.test(s0);
};
export const stripClocks = (s) => normText(s).replace(CLOCK, '⏱');

export function decide(before, after) {
  const ownChanged = before.sig !== null && after.sig !== null && before.sig !== after.sig;
  const delta = Math.abs((after.len ?? 0) - (before.len ?? 0)) >= 20;
  const stateChanged = before.labels !== after.labels;
  const fpChanged = before.fp !== after.fp && before.stableBefore === true;
  const numericCredit = before.hash !== after.hash && before.fp === after.fp
    && stripClocks(before.text) !== stripClocks(after.text);
  const credited = [];
  if (ownChanged) credited.push('ownChanged');
  if (delta) credited.push('delta>=20');
  if (stateChanged) credited.push('stateChanged');
  if (fpChanged) credited.push('fpChanged');
  if (numericCredit) credited.push('numericCredit');
  return { exercised: credited.length > 0, credited, ownChanged, delta, stateChanged, fpChanged, numericCredit };
}

// Poll until the screen stops changing BEFORE a press too: a screen still settling when the press lands must
// not be credited as having answered it. Returns whether it was stable, and the state it settled on.
export async function stableBefore(readState, maxMs = 3000, stepMs = 300) {
  const t0 = Date.now();
  let prev = await readState();
  while (Date.now() - t0 < maxMs) {
    await new Promise((r) => setTimeout(r, stepMs));
    const now = await readState();
    if (now.hash === prev.hash && now.fp === prev.fp) return { state: now, stable: true, ms: Date.now() - t0 };
    prev = now;
  }
  return { state: prev, stable: false, ms: Date.now() - t0 };
}

// Poll until the screen stops changing (two identical reads), capped, so a slow render is not mistaken
// for a dead control and a screen that never settles is recorded with the wait it actually took.
export async function settle(read, maxMs = 3000, stepMs = 300) {
  const t0 = Date.now();
  let prev = await read();
  let waited = 0;
  while (Date.now() - t0 < maxMs) {
    await new Promise((r) => setTimeout(r, stepMs));
    const now = await read();
    waited = Date.now() - t0;
    if (normText(now) === normText(prev)) return { text: now, ms: waited, stable: true };
    prev = now;
  }
  return { text: prev, ms: waited, stable: false };
}

// --classifier-self-test: proves the new rule fires where the old one could not, before any emulator run.
if (process.argv.includes('--classifier-self-test')) {
  let fail = 0;
  const oldRule = (a, b) => Math.abs(normText(b).length - normText(a).length) >= 20;
  const st = (text, labels = 'a|b', fp = 'F1', sig = null, stableBefore = true) =>
    ({ text, hash: textHash(text), len: normText(text).length, labels, fp, sig, stableBefore });
  const cases = [
    // each rule credited alone, and the clock exclusion
    { name: 'own state changed', b: st('نفس النص', 'a|b', 'F1', 'x'), a: st('نفس النص', 'a|b', 'F1', 'y'), want: 'ownChanged' },
    { name: 'text grew by 20+', b: st('قصير'), a: st('قصير جدا وقد ظهر نص طويل بعد الضغط'), want: 'delta>=20' },
    { name: 'a control label changed', b: st('نفس النص', 'a|b'), a: st('نفس النص', 'a|b*'), want: 'stateChanged' },
    { name: 'fingerprint changed after a stable screen', b: st('نفس النص', 'a|b', 'F1', null, true), a: st('نفس النص', 'a|b', 'F2', null, true), want: 'fpChanged' },
    { name: 'fingerprint changed but the screen was still settling', b: st('نفس النص', 'a|b', 'F1', null, false), a: st('نفس النص', 'a|b', 'F2', null, false), want: null },
    { name: 'a counter changed, not a clock', b: st('العدد ٤'), a: st('العدد ٥'), want: 'numericCredit' },
    { name: 'only a clock changed', b: st('الظهر ١١:٥٧'), a: st('الظهر ١١:٥٨'), want: null },
    { name: 'nothing changed', b: st('لا شيء'), a: st('لا شيء'), want: null },
  ];
  for (const c of cases) {
    const d = decide(c.b, c.a);
    const got = d.exercised ? d.credited.join(',') : null;
    const ok = c.want === null ? !d.exercised : d.exercised && d.credited.includes(c.want);
    if (!ok) { console.error(`SELFTEST FAIL ${c.name}: wanted ${c.want}, got ${got}`); fail++; }
    else console.log(`  ${c.name}: ${got === null ? 'no credit (OPENED)' : 'credited ' + got}`);
  }
  const noSig = decide({ text: 'x', hash: textHash('x'), len: 1, labels: 'a', fp: 'F', sig: null, stableBefore: true },
                       { text: 'x', hash: textHash('x'), len: 1, labels: 'a', fp: 'F', sig: 'b', stableBefore: true });
  if (noSig.exercised) { console.error('SELFTEST FAIL: a null before-signature counted as a change'); fail++; }
  let reads = ['a', 'a'];
  const quick = await settle(async () => reads.shift() ?? 'a', 1000, 10);
  if (!quick.stable || quick.ms > 500) { console.error('SELFTEST FAIL: settle did not stop on a stable screen'); fail++; }
  let n = 0;
  const slow = await settle(async () => 'v' + (n++), 300, 50);
  if (slow.stable) { console.error('SELFTEST FAIL: settle called a never-settling screen stable'); fail++; }
  // The two strings that hollowed two sweeps, plus the ones that must still count as real controls.
  const globalCases = [
    ['المساعد: اكتب ما تريد وسأدلك على الشاشة', true, 'the Arabic assistant button that credited 132 rows'],
    ['Assistant: type what you want and I will take you there', true, 'the English assistant button'],
    ['Home', true, 'the English home tab that credited 48 rows'],
    ['الرئيسية', true, 'the Arabic home tab'],
    ['قرّاء العالم', false, 'a real hub entry'],
    ['العمل دون إنترنت', false, 'a real hub entry'],
    ['Abdul Basit Murattal', false, 'a real control on a screen'],
  ];
  for (const [label, want, why] of globalCases) {
    if (isGlobalLabel(label) !== want) { console.error('SELFTEST FAIL: ' + why + ' should be global=' + want + ' but isGlobalLabel said ' + isGlobalLabel(label)); fail++; }
  }
  if (fail === 0) console.log('classifier self-test: ' + globalCases.length + ' global/tab cases behaved');
  console.log(fail ? `CLASSIFIER SELF-TEST FAILED: ${fail}` : 'CLASSIFIER SELF-TEST PASSED: text hash catches equal-length changes, sig changes count, null sigs do not, settle stops on stability and reports a screen that never settles, and the assistant button and the tab bar are not controls in either language');
  // The arithmetic behind the defect, so the next person can check it without an emulator: the Arabic
  // assistant label is 39 characters and the English one 54, against a control limit of 40.
  const arFab = 'المساعد: اكتب ما تريد وسأدلك على الشاشة';
  const enFab = 'Assistant: type what you want and I will take you there';
  console.log('assistant label lengths: ar=' + arFab.length + ' en=' + enFab.length + ' (the old 40-character control limit is why only the Arabic one became a control)');
  if (arFab.length > 40) { console.error('SELFTEST FAIL: the Arabic assistant label is no longer the 39-character string this defect was diagnosed on'); fail++; }
  if (!(isGlobalLabel(arFab) && isGlobalLabel(enFab))) { console.error('SELFTEST FAIL: a global control would still be pressable'); fail++; }
  process.exit(fail ? 1 : 0);
}

const [port, outDir] = process.argv.slice(2);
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
if (typeof ws === 'undefined' || typeof pending === 'undefined') { console.error('the CDP state is not in scope at the helper: the file is nested wrongly'); process.exit(9); }
// THE HELPER DIES WHEN THE PAGE DOES. Run 51964814699 reached the Arabic hub and then found no
// window.__hubSweep at all: the driver navigates with location.href to get the ?tour=1 bridge, and a page load
// throws the whole window object away, so everything injected before it is gone. The absence read as "the hub has
// no entries" for two runs.
//
// The fix is not to inject harder: every call that touches the helper checks it is an object first, re-injects if
// it is not, and SAYS SO. An instrument that silently repairs itself is one step from an instrument that silently
// lies, so the count and each moment are written to helper-reinjections.txt and printed.
let reinjections = 0;
const rawEvaluate = (expression) => new Promise((ok) => {
  const id = ++seq; pending.set(id, ok);
  ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, userGesture: true } }));
});
const helperPresent = async () => {
  const r = await rawEvaluate('typeof window.__hubSweep');
  return r.result?.result?.value === 'object';
};
const reinjectHelper = async (why) => {
  if (!globalThis.__helperJs) return false;
  await rawEvaluate(globalThis.__helperJs);
  const ok = await helperPresent();
  reinjections++;
  const line = `re-inject #${reinjections} at ${new Date().toISOString()} (${why}): helper ${ok ? 'present again' : 'STILL MISSING'}`;
  fs.appendFileSync(process.env.HUB_OUT || 'artifacts', '');
  try { fs.appendFileSync((globalThis.__outDir || 'artifacts') + '/helper-reinjections.txt', line + '\n'); } catch { /* the file is written later if the directory is not ready */ }
  console.log(line);
  return ok;
};
const evaluate = async (expression) => {
  const touchesHelper = expression.includes('__hubSweep');
  if (touchesHelper && !(await helperPresent())) await reinjectHelper('before a call that needs it');
  const first = await rawEvaluate(expression);
  const failed = first.result?.exceptionDetails || first.result?.result?.value === undefined;
  if (touchesHelper && failed) {
    // A call that fails while the helper is present is a real failure; only re-inject when it is actually gone.
    if (!(await helperPresent())) {
      if (await reinjectHelper('a call failed and the helper was gone')) return rawEvaluate(expression);
    }
  }
  return first;
};
const sendCdp = (method, params) => new Promise((ok) => {
  const id = ++seq; pending.set(id, ok);
  ws.send(JSON.stringify({ id, method, params: params || {} }));
});

// Back to the hub, whatever screen the last entry left behind. A feature screen can hide the tab
// bar, so the tab click alone is not enough; Back is what a person would press.
// One definition of "this is the hub", used by the arrival check and by backToHub. A bare test for
// «الأقسام» was true on the offline-mode screen too, which stranded two runs: the sweep believed it
// was home, open() then failed, and every later row was "entry not found". The hub's own subtitle is
// unique to it, and the control count is something no feature screen can fake.
// The five rows where "it opened" tells you nothing (passes/emulator-requirements-1.1.15.md section 2).
// Each names the control that has to be driven and what has to be recorded; the browser answers on 1.1.15 are
// in the requirements file and are not repeated here, because a device number must not be seeded with them.
const CONTROL_ROWS = {
  'خطوات الصلاة بالصوت': { kind: 'next', control: 'التالي' },
  'بطاقات الوضوء والصلاة للأطفال': { kind: 'next', control: 'التالي' },
  'الوضوء (خطوات مصورة)': { kind: 'next', control: 'التالي' },
  'المصحف ثلاثي الأبعاد': { kind: 'select', value: '106' },
  'دفتر الدروس': { kind: 'type', fields: [['العنوان', 'درس من الرحلة'], ['الملاحظة', 'ملاحظة عن الصبر']], save: 'حفظ', reload: true },
};

const EXPECT = (() => {
  try { return loadExpectations(new URL('../passes/reading-expectations.json', import.meta.url)); } catch { return {}; }
})();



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
        const filled = fillHelper(HELPER, TAB_LABELS, GLOBAL_LABEL);
if (!filled.ok) {
  // A helper that never loaded is not a hub with no entries. Say which it was, in the artifact and in the row.
  fs.writeFileSync(outDir + '/helper-inject.txt', filled.why + '\n');
  fs.writeFileSync(outDir + '/hub-flow.txt', 'FAIL row hub:helper ' + filled.why + '\n');
  console.error('helper injection failed: ' + filled.why);
  ws.close();
  process.exit(1);
}
const HELPER_JS = filled.code;
globalThis.__helperJs = HELPER_JS;
globalThis.__outDir = outDir;
await evaluate(HELPER_JS);
fs.writeFileSync(outDir + '/helper-reinjections.txt', '');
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
  const TAB_LABELS_JS = __TAB_LABELS__;
  const GLOBAL_RE_JS = __GLOBAL_RE__;
  const isGlobalLabelJS = (t) => { const s0 = String(t || '').replace(/\\s+/g, ' ').trim(); return !!s0 && (TAB_LABELS_JS.includes(s0) || GLOBAL_RE_JS.test(s0)); };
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
  const TABS = __TAB_LABELS__;
  // A global control is not this screen's control: the assistant button is on every screen, and pressing it
  // opens a sheet whose text change the classifier used to read as the screen answering (run 51957332137:
  // 132 of 135 rows). The tab bar is navigation. Neither may be pressed or credited.
  const isGlobal = (el) => {
    if (el.closest && el.closest('[data-testid="bot-fab"]')) return true;
    if (el.closest && el.closest('nav')) return true;
    return isGlobalLabelJS(txt(el)) || isGlobalLabelJS(el.getAttribute('aria-label') || '');
  };
  return {
    entries() {
      const els = [...document.querySelectorAll('button,[role=button],a[href]')].filter(el => vis(el) && !offOrigin(el) && !isGlobal(el));
      return els.map(txt).filter(t => t && !isGlobalLabelJS(t));
    },
    // Where the entries went. Two runs reported «hub entries: 0» and the driver could not say why, because an
    // empty list and a list everything was filtered out of look exactly the same from outside. This counts the
    // candidates and names the ones each rule dropped.
    entryDiag() {
      const all = [...document.querySelectorAll('button,[role=button],a[href]')];
      const rows = all.map(el => ({ t: txt(el), vis: vis(el), off: offOrigin(el), glob: isGlobal(el) }));
      return {
        total: rows.length,
        visible: rows.filter(r => r.vis).length,
        droppedOffOrigin: rows.filter(r => r.vis && r.off).map(r => r.t).slice(0, 8),
        droppedGlobal: rows.filter(r => r.vis && !r.off && r.glob).map(r => r.t).slice(0, 12),
        kept: rows.filter(r => r.vis && !r.off && !r.glob).map(r => r.t).slice(0, 12),
      };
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
      const own = [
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
    state() {
      const body = (document.body.innerText || '').replace(/\\s+/g, ' ').trim();
      const ctrls = [...document.querySelectorAll('button,[role=button],input,select,textarea,div,span,li,a')]
        .filter(el => vis(el) && getComputedStyle(el).cursor === 'pointer' && !offOrigin(el) && !isGlobal(el))
        // The elements are turned into {el, t} here: without this the filter below reads .t on an
        // Element, every control is dropped, and the whole run reports zero controls on every screen.
        .map(el => ({ el, t: txt(el) }))
        // Identity, not label length: the assistant button's Arabic label is 39 characters and its English one
        // is 54, which is the only reason the same defect appeared in one language and not the other.
        .filter(o => o.t && o.t.length <= 60 && !DANGER.test(o.t) && !isGlobalLabelJS(o.t) && !isGlobal(o.el))
        .slice(0, 6)
        .map(o => o.t);
      return { body, ctrls };
    },
    press(label) {
      if (isGlobalLabelJS(label)) return 'global';
      const el = [...document.querySelectorAll('button,[role=button],input,select,textarea,div,span,li,a')]
        .filter(el => vis(el) && getComputedStyle(el).cursor === 'pointer')
        .find(e => txt(e) === label);
      if (!el) return 'missing';
      if (isGlobal(el)) return 'global';
      if (offOrigin(el)) return 'external';
      el.scrollIntoView({ block: 'center' }); el.click(); return 'pressed';
    },
    // §2 primitives: the two rows that "opened" tells you nothing about need a way to pick an option and a
    // way to type. Both read their own work back, because a fill that never reached the field looks exactly
    // like a dead screen (the browser's own near-miss on the notebook row).
    setSelect(label, value) {
      const sels = [...document.querySelectorAll('select')].filter(vis);
      const el = sels.find(e => (e.getAttribute('aria-label') || e.name || '').includes(label)) || sels[0];
      if (!el) return { ok: false, why: 'no select on screen' };
      el.value = String(value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return { ok: el.value === String(value), value: el.value, options: el.options ? el.options.length : 0 };
    },
    typeInto(label, text) {
      const fields = [...document.querySelectorAll('input,textarea')].filter(vis)
        .filter(e => !/^(checkbox|radio|hidden)$/.test(e.type || ''));
      const el = fields.find(e => ((e.getAttribute('aria-label') || e.placeholder || e.name || '') + ' ' + (e.labels && e.labels[0] ? e.labels[0].innerText : '')).includes(label)) || fields[0];
      if (!el) return { ok: false, why: 'no field on screen' };
      const setter = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value')?.set;
      if (setter) setter.call(el, text); else el.value = text;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.focus();
      return { ok: el.value === text, readBack: el.value, chars: el.value.length };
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

const diag = (await evaluate('JSON.stringify(window.__hubSweep.entryDiag())')).result?.result?.value;
fs.writeFileSync(outDir + '/hub-entries-diag.txt', diag || 'the diagnostic itself returned nothing');
console.log('hub entries diagnostic: ' + (diag || 'nothing'));
const entRes = await evaluate('JSON.stringify(window.__hubSweep.entries())');
const entErr = entRes.error || entRes.result?.error;
if (entErr) {
  // A throw in the entry list is not an empty hub.
  fs.writeFileSync(outDir + '/hub-flow.txt', 'FAIL row hub:entries the entry list threw: ' + JSON.stringify(entErr).slice(0, 300) + ' | diagnostic: ' + (diag || 'none') + '\n');
  console.error('entry list threw: ' + JSON.stringify(entErr).slice(0, 300));
  ws.close();
  process.exit(1);
}
const entries = entRes.result?.result?.value;
const names = JSON.parse(entries || '[]');
console.log('hub entries:', names.length);
console.log('hub entry list: ' + JSON.stringify(names));
if (!names.length) {
  // The hub was reached and offered nothing to sweep. That is a harness fact, and a sweep of nothing must not
  // read as a clean sweep: two runs reported «exercised=0 opened-only=0 failed=0» before this guard existed.
  fs.writeFileSync(outDir + '/hub-flow.txt', 'FAIL row hub:entries the hub was reached and the entry list is empty | diagnostic: ' + (diag || 'none') + '\n');
  console.error('hub reached but the entry list is empty; diagnostic: ' + (diag || 'none'));
  ws.close();
  process.exit(1);
}
const flow = [];
const rows = [];
// Written before the first entry and appended after each one, so a sweep that dies part way still
// leaves the entries it did prove. A missing file then means the sweep never started, which is a
// different fact from a sweep that stopped early.
fs.writeFileSync(`${outDir}/hub-flow.txt`, '');
fs.writeFileSync(`${outDir}/hub-rows.json`, '[]');

// THE LANGUAGE IS ASSERTED, NOT ASSUMED. The entries are read out of the app's own rendered hub, so a
// sweep on an Arabic phone must produce an Arabic hub - and on run 51951752507 it produced an English one
// because the emulator had quietly refused the locale properties and nobody compared the two. HUB_LOCALE
// is the device's own locale, read by scripts/hub-sweep.sh before the app was touched; scripts/lang-match.mjs
// decides the app's rendered language from its own text. A third language, an unreadable locale or a
// rendered screen with no letters all FAIL here rather than passing quietly.
const DEVICE_LOCALE = String(process.env.HUB_LOCALE || '').trim();
const hubBody = (await evaluate('(document.body.innerText||"").slice(0,4000)')).result?.result?.value || '';
const lang = languageVerdict(DEVICE_LOCALE, hubBody);
fs.appendFileSync(outDir + '/hub-mode.txt', 'device-locale=' + (DEVICE_LOCALE || 'unread') + '\napp-language=' + lang.got + '\nlanguage-matches=' + lang.ok + '\n');
console.log('language: device=' + (DEVICE_LOCALE || 'unread') + ' app=' + lang.got + ' matches=' + lang.ok + ' (' + lang.why + ')');
if (!lang.ok) {
  fs.appendFileSync(outDir + '/hub-flow.txt', 'FAIL row hub:language ' + lang.why + '\n');
}
// And the phone must be in the locale the sweep asked for, or an English phone passes an English sweep
// while the run is described as Arabic. Both facts are recorded before the first entry is opened.
const WANT_LOCALE = String(process.env.HUB_WANT_LOCALE || '').trim();
const loc = localeVerdict(WANT_LOCALE, DEVICE_LOCALE);
fs.appendFileSync(outDir + '/hub-mode.txt', 'wanted-locale=' + (WANT_LOCALE || 'none') + '\nlocale-as-asked=' + loc.ok + '\n');
console.log('locale: wanted=' + (WANT_LOCALE || 'none') + ' device=' + (DEVICE_LOCALE || 'unread') + ' as-asked=' + loc.ok + ' (' + loc.why + ')');
if (!loc.ok) {
  fs.appendFileSync(outDir + '/hub-flow.txt', 'FAIL row hub:locale ' + loc.why + '\n');
}

for (const name of names) {
  const atHub = await backToHub(name);
  if (atHub !== 'hub') { console.error('could not get back to the hub before ' + name); await diagnoseStuck(name); }
  await evaluate('window.__hubSweep.closeAssistant()');
  await new Promise((r) => setTimeout(r, 200));
  const opened = (await evaluate(`window.__hubSweep.open(${JSON.stringify(name)})`)).result?.result?.value;
  await new Promise((r) => setTimeout(r, 1100));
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
  const st = (await evaluate('JSON.stringify(window.__hubSweep.state())')).result?.result?.value;
  const state = JSON.parse(st || '{"body":"","ctrls":[]}');
  const rec = { entry: name, len: state.body.length, controls: state.ctrls.length, pressed: [], verdict: 'FAIL' };
  if (!opened) { rec.verdict = 'FAIL'; rec.note = 'entry not found in the hub'; }
  else if (state.body.length < 60) { rec.verdict = 'FAIL'; rec.note = 'screen rendered almost nothing'; }
  else if (!state.ctrls.length) { rec.verdict = 'READING'; }
  else {
    let changed = 0;
    // Every control on the screen, not the first two: a row whose working control is the third one used
    // to read as OPENED no matter what a person would find.
    const readState = async () => {
      const st2 = (await evaluate('JSON.stringify(window.__hubSweep.state())')).result?.result?.value;
      const s2 = JSON.parse(st2 || '{"body":"","ctrls":[]}');
      const labels = s2.ctrls.join('|');
      return { text: s2.body, hash: textHash(s2.body), len: normText(s2.body).length, labels, fp: textHash(labels), ctrls: s2.ctrls };
    };
    for (const c of state.ctrls.slice(0, 6)) {
      // The screen has to have stopped changing BEFORE the press, or a settle still in flight is credited
      // to the control (passes/emulator-requirements-1.1.15.md, section 1).
      const pre = await stableBefore(readState);
      const sigOf = async () => (await evaluate(`window.__hubSweep.sig(${JSON.stringify(c)})`)).result?.result?.value ?? null;
      const before = { ...pre.state, sig: await sigOf(), stableBefore: pre.stable };
      const pressed = (await evaluate(`window.__hubSweep.press(${JSON.stringify(c)})`)).result?.result?.value || 'missing';
      if (pressed === 'external') { rec.pressed.push({ c, external: true }); console.log('skipped external link control: ' + c); continue; }
      const settled = await settle(async () => (await evaluate('(document.body.innerText||"").replace(/\\s+/g," ").trim()')).result?.result?.value || '');
      const post = await readState();
      const after = { ...post, text: settled.text, hash: textHash(settled.text), len: normText(settled.text).length, sig: await sigOf(), stableBefore: pre.stable };
      // NAVIGATION IS NOT A FEATURE ANSWERING. A press that lands back on the hub moved the app somewhere else;
      // it did not exercise the screen. Counting it is how 48 rows in run 51951752507 were credited by pressing
      // the Home tab, and how a sweep can look green while proving nothing about the screen it named.
      const hubAfter = (await evaluate(HUB_JS)).result?.result?.value?.hub === true;
      if (hubAfter) {
        rec.pressed.push({ c, credited: [], navigated: 'hub', settleMs: settled.ms, settled: settled.stable, stableBefore: pre.stable });
        console.log('press navigated to the hub, no credit: ' + c);
        await evaluate(`window.__hubSweep.open(${JSON.stringify(name)})`);
        await new Promise((r) => setTimeout(r, 800));
        continue;
      }
      const d = decide(before, after);
      rec.pressed.push({ c, credited: d.credited, settleMs: settled.ms, settled: settled.stable, stableBefore: pre.stable });
      if (d.exercised) { changed++; rec.credited = d.credited; break; }
      await backToHub(name);
      await evaluate(`window.__hubSweep.open(${JSON.stringify(name)})`);
      await new Promise((r) => setTimeout(r, 700));
      await evaluate('window.__hubSweep.closeAssistant()');
      await new Promise((r) => setTimeout(r, 200));
    }
    if (changed) {
      await backToHub(name);
    }
    rec.verdict = changed > 0 ? 'EXERCISED' : 'OPENED';
  }
  // (c) a reading screen is checked for its content, not for having opened: the frozen strings from the
  // gate are compared against what the screen actually shows. A screen that opened with no data is BROKEN.
  const content = checkScreen(name, state.body, EXPECT);
  rec.content = content;
  if (content.known && content.missing.length) {
    rec.verdict = 'BROKEN';
    rec.note = `content missing: ${content.missing.length} of ${content.checked} frozen string(s) absent, first: ${String(content.missing[0]).slice(0, 90)}`;
  }

  // A row with a named control is driven by that control, not by whatever happens to be pressed first.
  const spec = CONTROL_ROWS[name];
  if (spec) {
    const beforeText = normText(state.body);
    const detail = { kind: spec.kind, steps: [] };
    if (spec.kind === 'next') {
      const r = (await evaluate(`window.__hubSweep.press(${JSON.stringify(spec.control)})`)).result?.result?.value || 'missing';
      detail.steps.push({ press: spec.control, result: r });
      await new Promise((res) => setTimeout(res, 1200));
    } else if (spec.kind === 'select') {
      const r = (await evaluate(`window.__hubSweep.setSelect('', ${JSON.stringify(spec.value)})`)).result?.result?.value;
      detail.steps.push({ setSelect: spec.value, result: r });
      if (!r || r.ok !== true) { rec.verdict = 'HOLLOW'; rec.note = 'the surah select did not take the value: ' + JSON.stringify(r); }
      await new Promise((res) => setTimeout(res, 1200));
    } else if (spec.kind === 'type') {
      let typed = 0;
      for (const [label, text] of spec.fields) {
        const r = (await evaluate(`window.__hubSweep.typeInto(${JSON.stringify(label)}, ${JSON.stringify(text)})`)).result?.result?.value;
        detail.steps.push({ typeInto: label, result: r });
        if (r && r.ok === true) typed++;
      }
      // The browser's own near-miss: a fill that never reached the field looks exactly like a dead screen.
      // If the fields did not take the text, this is a harness failure (HOLLOW), not a broken screen.
      if (typed !== spec.fields.length) {
        rec.verdict = 'HOLLOW';
        rec.note = `the fill did not reach ${spec.fields.length - typed} of ${spec.fields.length} field(s) - not pressing ${spec.save} on an empty form`;
      } else {
        const r = (await evaluate(`window.__hubSweep.press(${JSON.stringify(spec.save)})`)).result?.result?.value || 'missing';
        detail.steps.push({ press: spec.save, result: r });
        await new Promise((res) => setTimeout(res, 1500));
        if (spec.reload) {
          await evaluate("(function(){location.href='https://localhost/';return 'reload';})()");
          await new Promise((res) => setTimeout(res, 6000));
          await evaluate(HELPER);
          await new Promise((res) => setTimeout(res, 1500));
          await evaluate(`window.__hubSweep.open(${JSON.stringify(name)})`);
          await new Promise((res) => setTimeout(res, 1200));
        }
      }
    }
    const afterState = (await evaluate('JSON.stringify(window.__hubSweep.state())')).result?.result?.value;
    const afterParsed = JSON.parse(afterState || '{"body":"","ctrls":[]}');
    detail.before = beforeText.slice(0, 200);
    detail.after = normText(afterParsed.body).slice(0, 200);
    detail.beforeLen = beforeText.length;
    detail.afterLen = normText(afterParsed.body).length;
    rec.controlRow = detail;
    if (rec.verdict !== 'HOLLOW') {
      rec.verdict = detail.before !== detail.after ? 'EXERCISED' : 'HOLLOW';
      if (rec.verdict === 'HOLLOW') rec.note = 'the screen text is identical before and after the named control was driven';
      else rec.credited = ['named-control'];
    }
  }

  rows.push(rec);
  const tried = (rec.pressed || []).map((q) => `${q.c}(${(q.credited || []).join('+') || 'no-credit'}; settle=${q.settleMs}ms${q.settled === false ? ',NEVER-SETTLED' : ''}${q.stableBefore === false ? ',NOT-STABLE-BEFORE' : ''})`).join('; ');
  // Which control earned the verdict, on every row and not only on the opened ones: 132 rows credited by one
  // global button was invisible in the summary and obvious the moment the detail was read.
  const creditedBy = (rec.pressed || []).filter((q) => (q.credited || []).length).map((q) => q.c);
  const line = `${rec.verdict === 'FAIL' ? 'FAIL' : 'PASS'} row hub:${name} ${rec.verdict} len=${rec.len} controls=${rec.controls}`
    + (rec.verdict === 'EXERCISED' ? ` | by: ${creditedBy.join(' + ') || (rec.controlRow ? 'named-control' : 'none')}` : '')
    + (rec.verdict === 'OPENED' || rec.verdict === 'EXERCISED' ? ` | pressed: ${tried || 'none'}` : '');
  flow.push(rec.verdict === 'FAIL'
    ? `${line} | screen: ${(state.body || '').replace(/\\s+/g, ' ').slice(0, 140)} | note: ${rec.note || ''}`
    : line);
  fs.writeFileSync(`${outDir}/hub-flow.txt`, flow.join('\n') + '\n');
  fs.writeFileSync(`${outDir}/hub-rows.json`, JSON.stringify(rows, null, 1));
}
fs.writeFileSync(`${outDir}/hub-flow.txt`, flow.join('\n') + '\n');
fs.writeFileSync(`${outDir}/hub-rows.json`, JSON.stringify(rows, null, 1));
fs.appendFileSync(outDir + '/hub-mode.txt', 'helper-reinjections=' + reinjections + '\n');
console.log('helper re-injections: ' + reinjections + (reinjections ? ' (the page loaded under the driver that many times)' : ' (the helper survived the whole sweep)'));
const c = {}; for (const r of rows) c[r.verdict] = (c[r.verdict] || 0) + 1;
console.log('verdicts', JSON.stringify(c));
const failed = rows.filter(r => r.verdict === 'FAIL');
if (failed.length) { console.error('failures:', JSON.stringify(failed.slice(0, 10))); process.exit(1); }
ws.close();


