// Row checks on the real Android WebView: seed a state, open the screen, assert what it
// actually rendered, and save a screenshot per row. Each check names the row of the
// work order it is evidence for. A failed check fails the run.
// Usage: node scripts/emu-rows.mjs <port> <outDir>
import fs from 'node:fs';

const [port, outDir] = process.argv.slice(2);
if (!port || !outDir) {
  console.error('usage: node scripts/emu-rows.mjs <port> <outDir>');
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });

const todayExpr =
  "(() => { const d = new Date(); const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); return k; })()";

const CHECKS = [
  // row: work-order row, view: what to open, seed/act: JS in the page, expect: strings that must be on screen
  { row: '226', view: { name: 'helpcentre' }, expect: ['مركز المساعدة', 'أرقام المساعدة الرسمية'] },
  {
    row: '226-search',
    view: { name: 'helpcentre' },
    act: "[...document.querySelectorAll('button')].find(b => b.textContent.includes('كيف أتوضأ')).click(), true",
    expect: ['نتيجة'],
  },
  {
    row: '213',
    view: { name: 'tracking' },
    seed: `(() => { const k = ${todayExpr}; window.__yaqeenTest.update({ prayerLog: { [k]: ['fajr', 'dhuhr'] }, prayerTags: { [k]: { fajr: ['mosque'] } } }); return k; })()`,
    // The app prints Arabic-Indic digits inside Arabic sentences (the digit rule), so this expects «١».
    expect: ['وسوم صلوات اليوم', 'في المسجد ١'],
  },
  {
    row: '171',
    view: { name: 'prayer' },
    act: `(() => { const el = document.querySelector('input[aria-label="ابحث عن مدينتك"]'); if (!el) return false; const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; set.call(el, 'المنيا'); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`,
    expect: ['المنيا'],
  },
  {
    // Row 28: the night reading mode has to be more than a chip that lights up. Flip the theme off and
    // back, read the real background variable each time, and require the night one to differ and to be
    // warm (red above blue: it is a low-blue theme). The seeded theme is restored before returning, so
    // the screenshot on this row still shows the reader in night mode.
    row: '28-seed',
    view: { name: 'reader', surah: 1 },
    seed: "window.__yaqeenTest.update({ theme: 'night-read' }), true",
    expect: [],
    expr: `(async () => {
      const root = document.documentElement;
      const prev = root.dataset.theme;
      const bg = () => getComputedStyle(root).getPropertyValue('--bg').trim();
      window.__yaqeenTest.update({ theme: 'dark-gold' });
      await new Promise(r => setTimeout(r, 600));
      const day = bg();
      window.__yaqeenTest.update({ theme: 'night-read' });
      await new Promise(r => setTimeout(r, 600));
      const night = bg();
      const hex = night.replace('#', '');
      const warm = hex.length === 6 && parseInt(hex.slice(0, 2), 16) > parseInt(hex.slice(4, 6), 16);
      const applied = root.dataset.theme;
      window.__yaqeenTest.update({ theme: prev || 'night-read' });
      return { ok: applied === 'night-read' && day !== night && warm, applied, day, night, warm };
    })()`,
  },
  { row: '36', view: { name: 'khushu' }, expect: ['ابدأ'] },
  { row: '187', view: { name: 'tasbih' }, expect: ['تراجع خطوة'] },
  { row: '178', view: { name: 'prayer' }, expect: ['الإقامة'] },
  { row: '181', view: { name: 'prayer' }, expect: ['قبل خروج الوقت'] },
  {
    row: '210',
    view: { name: 'notifcentre' },
    expr: "document.querySelectorAll('input[type=checkbox]').length >= 7",
  },
  { row: '175', view: { name: 'dhikrstrip' }, expect: ['شريط الذكر'] },
  {
    row: '174',
    view: { name: 'worldkhatma' },
    act: "[...document.querySelectorAll('button')].find(b => b.textContent.includes('أرشيف')).click(), true",
    expect: ['أرشيف'],
  },
  { row: '189', view: { name: 'duascheduler' }, expect: ['جدول الأدعية', 'دعاء كل أسبوع'] },
  {
    // Row 75: low-vision / elderly mode must actually enlarge the text, not just set a flag. Measure the
    // body font size in general mode and in elderly mode and require the second to be bigger. The seeded
    // mode is restored before returning so the row's screenshot still shows the large-text home.
    row: '75',
    view: { name: 'home' },
    seed: "window.__yaqeenTest.update({ audience: 'elderly' }), true",
    expect: ['مواقيت'],
    expr: `(async () => {
      const root = document.documentElement;
      const prev = root.dataset.audience;
      const px = () => parseFloat(getComputedStyle(document.body).fontSize);
      window.__yaqeenTest.update({ audience: 'general' });
      await new Promise(r => setTimeout(r, 600));
      const normal = px();
      window.__yaqeenTest.update({ audience: 'elderly' });
      await new Promise(r => setTimeout(r, 600));
      const large = px();
      const text = root.dataset.text;
      window.__yaqeenTest.update({ audience: prev || 'elderly' });
      return { ok: text === 'large' && large > normal && large >= 18, text, normal, large };
    })()`,
  },
  { row: '169', view: { name: 'ethics' }, expect: ['أخلاق الجيرة والعمل', 'صحيح البخاري ٦٠١٨'] },
  {
    row: '94',
    view: { name: 'account' },
    expr: "document.body.innerText.includes('مزامنة') || document.body.innerText.includes('sync')",
  },
  {
    // R8 and R10 are the features that replace the two rows the work order calls impossible; their
    // rows can only be dropped once these work.
    row: 'R8',
    view: { name: 'qlab' },
    act: "[...document.querySelectorAll('button')].find(b => (b.textContent||'').includes('أطول وأقصر الآيات')).click(), true",
    expect: ['الأطول', 'الأقصر'],
  },
  {
    row: 'R10',
    view: { name: 'qlab' },
    act: "[...document.querySelectorAll('button')].find(b => (b.textContent||'').includes('مدة القراءة')).click(), true",
    // The per-juz line is «الجزء ١» on the Arabic screen (QuranLab prints arDigits), so the literal
    // this row asks for is the one the app actually renders; the ASCII «1» never appeared.
    expect: ['القرآن كله (دقيقة)', 'الجزء ١'],
  },
  {
    row: '12',
    view: { name: 'audio', surah: 1 },
    expect: ['الفاتحة'],
  },
];

const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
if (!page) {
  console.error('no page target');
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

await evaluate("location.search = '?tour=1'");
await sleep(4000);
const seam = await evaluate('typeof window.__yaqeenTest');
if (seam.value !== 'object') {
  console.error('test seam missing:', JSON.stringify(seam));
  process.exit(3);
}
await send('Page.enable');

const results = [];
for (const c of CHECKS) {
  const label = String(c.row).replace(/[^a-zA-Z0-9-]/g, '');
  if (c.seed) await evaluate(c.seed);
  await evaluate(`window.__yaqeenGo(${JSON.stringify(c.view)}), true`);
  await sleep(900);
  if (c.act) await evaluate(c.act);
  if (c.act) await sleep(700);
  const text = await evaluate("document.body.innerText || ''");
  const body = typeof text.value === 'string' ? text.value : '';
  let pass = true;
  const missing = [];
  for (const want of c.expect ?? []) {
    if (!body.includes(want)) {
      pass = false;
      missing.push(want);
    }
  }
  let detail;
  if (c.expr) {
    const e = await evaluate(c.expr);
    const v = e.value;
    // A plain true passes. A check that measured something returns {ok, ...numbers} so the numbers land
    // in rows.json: a check that says why it passed is worth more than one that only says it did.
    const ok = v === true || (v && typeof v === 'object' && v.ok === true);
    if (v && typeof v === 'object') detail = v;
    if (!ok) {
      pass = false;
      missing.push(`expr:${c.expr.slice(0, 60)}`);
    }
  }
  const cap = await send('Page.captureScreenshot', { format: 'png' });
  if (cap.result?.data) fs.writeFileSync(`${outDir}/row-${label}.png`, Buffer.from(cap.result.data, 'base64'));
  results.push({ row: c.row, view: c.view.name, pass, missing, head: body.replace(/\s+/g, ' ').slice(0, 120), ...(detail ? { detail } : {}) });
  process.stdout.write(`ROW ${c.row} ${pass ? 'PASS' : 'FAIL'}${pass ? '' : ` missing=${missing.join(',')}`}\n`);
}
fs.writeFileSync(`${outDir}/rows.json`, JSON.stringify(results, null, 1));
const failed = results.filter((r) => !r.pass);
console.log(`ROWS ${results.length} checks, ${failed.length} failed${failed.length ? `: ${failed.map((f) => f.row).join(', ')}` : ''}`);
ws.close();
process.exit(failed.length ? 1 : 0);
