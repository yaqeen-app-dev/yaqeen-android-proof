// Walk every screen inside the app's real WebView on the emulator, through the Chrome
// DevTools protocol: open each view, wait for it to render, record how much text it put
// on screen, and save a screenshot. A screen that renders nothing is a failure, not a
// pass, so the run fails when any view comes back empty.
// Usage: node scripts/cdp-sweep.mjs <port> <outDir> <specs.json>
import fs from 'node:fs';

const [port, outDir, specPath] = process.argv.slice(2);
if (!port || !outDir || !specPath) {
  console.error('usage: node scripts/cdp-sweep.mjs <port> <outDir> <specs.json>');
  process.exit(1);
}
const specs = JSON.parse(fs.readFileSync(specPath, 'utf8'));
fs.mkdirSync(outDir, { recursive: true });

const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
if (!page) {
  console.error('no page target; saw:', list.map((t) => `${t.type}:${t.url}`).join(' | '));
  process.exit(2);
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

// The app exposes its router when the page carries ?tour=1: the same router the UI uses.
await evaluate("location.search = '?tour=1'");
await sleep(4000);
const seam = await evaluate('typeof window.__yaqeenGo');
if (seam.value !== 'function') {
  console.error('tour seam missing:', JSON.stringify(seam));
  process.exit(3);
}
await send('Page.enable');

// Phrases that change with the calendar are written as tokens and filled from the device's own date, so
// the sweep keeps asserting the real value instead of the day it happened to be written on. Two
// expectations rotted that way and went red on 2026-12-08 while both screens were correct: the daily
// view was pinned to "الاثنين" (it was Monday when written) and the tracking view to the 27th of the
// Hijri month. The tokens make those assertions self-maintaining rather than weaker.
const wd = await evaluate("['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'][new Date().getDay()]");
const tokens = { weekday_ar: wd.value || '' };
const fill = (s) => String(s).replace(/\{(\w+)\}/g, (m, k) => (k in tokens && tokens[k] ? tokens[k] : m));

const results = [];
for (const spec of specs) {
  const raw = typeof spec === 'string' ? { name: spec } : spec;
  const { expect: wantRaw, also, ...view } = raw;
  const want = wantRaw === undefined ? undefined : fill(wantRaw);
  const alsoWant = (Array.isArray(also) ? also : []).map(fill);
  const label = `${view.name}${view.surah ? `-${view.surah}` : ''}${view.id ? `-${view.id}` : ''}`.replace(/[^a-zA-Z0-9-]/g, '');
  const go = await evaluate(`window.__yaqeenGo(${JSON.stringify(view)}), true`);
  // A fixed 900ms caught the admin screen at 85 characters with its guard line not yet rendered, so the
  // row read as a missing phrase while the screen was correct (1.1.10, run 51408324403: VIEW admin len=87
  // expect=MISS; the same screen at 1.8s is 163 characters and carries «هذه الصفحة للمشرفين فقط»).
  // Wait for the text to stop growing instead, with a ceiling so a screen that never renders still fails
  // on its own merits. Stable screens break out in ~500ms, which is no slower than the sleep it replaces.
  let lastLen = -1;
  for (let i = 0; i < 12; i++) {
    await sleep(250);
    const now = await evaluate('(document.body.innerText || "").length');
    const len = now.value ?? 0;
    // The shell is stable long before a screen's own text arrives: admin sat at 87 characters with the
    // guard line still loading, so stability alone is not enough. Hold a two-second floor, then accept
    // stability, and give up at three seconds so a screen that never renders still fails on its merits.
    if (i >= 7 && len >= 40 && len === lastLen) break;
    lastLen = len;
  }
  const info = await evaluate(
    "(() => { const t = document.body.innerText || ''; const els = [...document.querySelectorAll('button,a,input,select,textarea,[role=button]')]; const bad = els.filter((e) => { const txt = (e.innerText || '').trim(); const lab = e.getAttribute('aria-label') || e.getAttribute('title') || e.getAttribute('placeholder') || e.getAttribute('alt') || ''; return !txt && !lab; }); return { len: t.length, head: t.replace(/\\s+/g, ' ').slice(0, 120), text: t.replace(/\\s+/g, ' ').slice(0, 6000), interactive: els.length, unlabeled: bad.length }; })()",
  );
  // The digit rule, measured on every view instead of on eight of them: a digit takes the script of the
  // text around it. A line is flagged when it carries a Latin digit, at least three Arabic letters and no
  // Latin word; the last condition is what keeps a citation address, a licence name or a brand out of it.
  // The prayer-tracking grid printed 1..31 inside «ديسمبر ٢٠٢٦» and no row looked at that screen: the
  // static gate only flags a formatter used wrongly, and a bare number in JSX never reaches a formatter.
  // Character codes instead of a regex range so the expression carries no escapes of its own.
  // The digit probe reads each element, not each line. Two blind spots the line read had, both seen on the
  // 1.0.55 build: a number in its own element never shares a line with the Arabic sentence it belongs to
  // (the kaaba counter reads "0/7" alone), and one Latin word anywhere on the line excused every Latin
  // digit beside it (the stocks sentence carries "AAOIFI" and four Latin percentages). The element's own
  // text is checked, with the nearest Arabic block around it as context.
  const digitProbe = await evaluate(
    "(() => { const A0 = String.fromCharCode(1536); const A1 = String.fromCharCode(1791); const ar = (s) => [...s].filter((c) => c >= A0 && c <= A1).length; const out = []; const seen = new Set(); for (const e of document.querySelectorAll('body *')) { if (e.children.length) continue; const t = (e.textContent || '').replace(/\\s+/g, ' ').trim(); if (!t || !/[0-9]/.test(t)) continue; let block = ''; let n = e; for (let k = 0; k < 4 && n; k++) { n = n.parentElement; if (!n) continue; const bt = (n.textContent || '').replace(/\\s+/g, ' ').trim(); if (ar(bt) >= 3) { block = bt.slice(0, 200); break; } } if (ar(block) < 3) continue; const key = t + '|' + block.slice(0, 40); if (seen.has(key)) continue; seen.add(key); out.push({ t, block }); } return out.slice(0, 30); })()",
  );
  const cap = await send('Page.captureScreenshot', { format: 'png' });
  let shot = false;
  if (cap.result?.data) {
    fs.writeFileSync(`${outDir}/view-${label}.png`, Buffer.from(cap.result.data, 'base64'));
    shot = true;
  }
// A hand-typed Arabic phrase can carry its combining marks in the other order (shadda before fatha or
// after) and still render identically. That once failed the basmala row while the app's own text was
// right: the app had lam-shadda-fatha and the expectation had lam-fatha-shadda. Compare the marks of
// each run in one fixed order on both sides, so mark order alone can never fail a row.
const marks = (v) =>
  String(v || '').replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]+/g, (m) => [...m].sort().join(''));

  const row = {
    view: label,
    len: info.value?.len ?? 0,
    head: info.value?.head ?? String(info.error || ''),
    interactive: info.value?.interactive ?? 0,
    unlabeled: info.value?.unlabeled ?? 0,
    shot,
    expect: want || null,
    expectOk: want ? marks(info.value?.text).includes(marks(want)) : null,
    also: alsoWant,
    alsoMiss: alsoWant.filter((p) => !marks(info.value?.text).includes(marks(p))),
    error: go.error || null,
    // The rendered text is kept so a row's proof phrase can be taken from what the screen
    // actually shows, instead of being guessed from the source.
    text: info.value?.text ?? '',
    digits: Array.isArray(digitProbe.value) ? digitProbe.value : [],
  };
  results.push(row);
  process.stdout.write(`VIEW ${label} len=${row.len} interactive=${row.interactive} unlabeled=${row.unlabeled} shot=${shot} expect=${want ? (row.expectOk ? 'ok' : 'MISS') : '-'} also=${alsoWant.length ? `${alsoWant.length - row.alsoMiss.length}/${alsoWant.length}` : '-'}\n`);
}
fs.writeFileSync(`${outDir}/sweep.json`, JSON.stringify(results, null, 1));
const unlabeled = results.reduce((n, r) => n + r.unlabeled, 0);
console.log(`A11Y ${unlabeled} interactive controls without an accessible name across ${results.length} screens`);
const bad = results.filter((r) => !r.len || r.len < 40);
const miss = results.filter((r) => r.expect && !r.expectOk);
console.log(`SWEEP ${results.length} views, ${bad.length} with no text${bad.length ? `: ${bad.map((b) => b.view).join(', ')}` : ''}`);
console.log(`CONTENT ${results.filter((r) => r.expect).length} views checked against their own text, ${miss.length} missing expected text${miss.length ? `: ${miss.map((b) => b.view).join(', ')}` : ''}`);
const rowPhrases = results.reduce((n, r) => n + r.also.length, 0);
const rowMiss = results.flatMap((r) => r.alsoMiss.map((p) => `${r.view}:${p}`));
console.log(`ROWS ${rowPhrases} feature phrases asserted on their own screen, ${rowMiss.length} row phrases missing${rowMiss.length ? `: ${rowMiss.join(', ')}` : ''}`);
// The rule we settled with him: a digit a person reads takes the script of the sentence around it, but a
// citation, a licence, a phone number, a version label and a code alphabet stay Latin. The row used to
// count those as defects too, so it could never go green on a build that followed the rule. Split them:
// a line that is one of the allowed kinds is reported, not failed.
const allowedDigits = (leaf, block) => {
  const c = leaf + ' ' + block;
  // a URL, a Latin token or a Latin word of its own is not an Arabic line
  if (/https?:|www\.|\.(org|com|net|app|gov)\b/i.test(leaf)) return true;
  // A Latin token that carries letters is a name, an account id or a code («YQ-N87TR», a username), and
  // the rule keeps those Latin. A leaf of bare digits is still checked against its block below, which is
  // what caught «الزمر · 53».
  if (/[A-Za-z]/.test(leaf) && !/[\u0600-\u06FF]/.test(leaf)) return true;
  if (/[A-Za-z]{2,}[- ]?\d/.test(leaf)) return true;
  if (/[A-Za-z]{3,}/.test(leaf)) return true;
  // The dua wall has no delete path (docs/DUA-WALL-NO-DELETE.md), so the gate's own test duas stay on the
  // screen after the run. Their names carry the probe's timestamp: that is our test data, not the app's
  // text, and it cannot be cleaned. Any other Latin digit on that screen still fails.
  if (/^دعاء الفحص\s*[0-9]{4,}/.test(leaf)) return true;
  // a licence or a version label
  if (/CC BY|الملك العام|بترخيص|الإصدار|رخصة/.test(c)) return true;
  // a Quran citation: «الزمر · 53», «القرآن 13:28», «(البقرة 282)». A limit label of the same shape,
  // «(الحد 5)», is a number a person reads, so it is excluded by name rather than by shape.
  if (!/الحد/.test(c) && (/[\u0600-\u06FF]{3,}\s*·\s*[0-9]+/.test(leaf) || /[0-9]+:[0-9]+/.test(leaf) || /[(][^()]*[\u0600-\u06FF]{4,}[^()]*[0-9]+[^()]*[)]/.test(c))) return true;
  // a phone number
  if (/(اتصل|الخط|النجدة|الساخن|الخط الساخن)/.test(c) && /[0-9]{3,}/.test(leaf)) return true;
  return false;
};
for (const r of results) {
  const items = Array.isArray(r.digits) ? r.digits : [];
  r.digitsAllowed = items.filter((d) => allowedDigits(d.t, d.block)).map((d) => d.t);
  r.digitsBlocked = items.filter((d) => !allowedDigits(d.t, d.block)).map((d) => `${d.t} | ${d.block.slice(0, 90)}`);
}
const blockedViews = results.filter((r) => (r.digitsBlocked || []).length);
const blockedLines = blockedViews.reduce((n, r) => n + r.digitsBlocked.length, 0);
const allowedViews = results.filter((r) => (r.digitsAllowed || []).length);
const allowedLines = allowedViews.reduce((n, r) => n + r.digitsAllowed.length, 0);
console.log(`DIGITS ${blockedViews.length} views printing Latin digits on an Arabic line, ${blockedLines} lines${blockedViews.length ? `: ${blockedViews.map((r) => r.view).join(', ')}` : ''}`);
console.log(`ALLOWED ${allowedViews.length} views with Latin that stays Latin, ${allowedLines} lines (version label, licence, phone number, Quran citation): ${allowedViews.map((r) => r.view).join(', ')}`);
ws.close();
process.exit(bad.length || miss.length || rowMiss.length || blockedViews.length ? 1 : 0);
