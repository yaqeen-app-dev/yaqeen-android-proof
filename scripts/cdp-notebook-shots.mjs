// THE DEVICE LOOK ON THE FOUR NOTEBOOK SCREENS. Eight images: each notebook with a copy present and without.
//
// The copy line («نسخة أخرى من العنصر نفسه…») is proved by unit tests and has never been seen by a person. This
// driver opens each notebook, captures the card, and records what the pixels are supposed to show so a reader can
// check the image against a stated claim instead of squinting at it.
//
// Usage: node scripts/cdp-notebook-shots.mjs <port> <outDir>
// Env: YQ_E2E_USER / YQ_E2E_PASS (the run's throwaway account), YQ_SHOT_COPY=1 to also capture the with-copy case
//      (that needs an entry whose `copyOf` is set, which only a real merge produces - without it those four images
//      are recorded as UNRUN rather than faked).
import fs from 'node:fs';

const [port, outDir] = process.argv.slice(2);
if (!port || !outDir) { console.error('usage: node scripts/cdp-notebook-shots.mjs <port> <outDir>'); process.exit(1); }
fs.mkdirSync(outDir, { recursive: true });
const wantCopy = process.env.YQ_SHOT_COPY === '1';

const rows = [];
const row = (name, ok, why, extra = {}) => {
  rows.push({ name, ok, why, ...extra });
  console.log(`${ok ? 'PASS' : 'FAIL'} shot:${name} | why: ${why}`);
  fs.writeFileSync(outDir + '/notebook-shots.txt', rows.map((r) => `${r.ok ? 'PASS' : 'FAIL'} shot:${r.name} | why: ${r.why}`).join('\n') + '\n');
};

const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((t) => t.type === 'page') || targets[0];
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok, bad) => {
  if (ws.readyState === 1) return ok();
  ws.onopen = ok;
  ws.onerror = () => bad(new Error('devtools websocket refused: ' + page.webSocketDebuggerUrl));
  setTimeout(() => bad(new Error('devtools websocket did not open within 20s')), 20000);
});
let seq = 0; const pending = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params) => new Promise((ok) => { const id = ++seq; pending.set(id, ok); ws.send(JSON.stringify({ id, method, params: params || {} })); });
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true })).result?.result?.value;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  const b64 = r.result?.data;
  if (!b64) { row(name, false, 'Page.captureScreenshot returned no data'); return false; }
  fs.writeFileSync(`${outDir}/${name}.png`, Buffer.from(b64, 'base64'));
  return true;
};
const press = async (label) => ev(`(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 8 && r.height > 8 && s.display !== 'none' && s.visibility !== 'hidden'; };
  const t = (el) => (el.innerText || el.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim();
  const all = [...document.querySelectorAll('button,[role=button],a,div,span')].filter(vis);
  const el = all.find((e) => t(e) === ${JSON.stringify(label)}) || all.find((e) => t(e).includes(${JSON.stringify(label)}));
  if (!el) return 'missing';
  el.scrollIntoView({ block: 'center' }); el.click(); return 'pressed';
})()`);

const BOOKS = [
  { key: 'sadaqah', label: 'سجل الصدقات', open: ['المزيد', 'سجل الصدقات'] },
  { key: 'debts', label: 'دفتر الديون والوصية', open: ['المزيد', 'دفتر الديون والوصية'] },
  { key: 'journal', label: 'مذكرتي', open: ['المزيد', 'مذكرتي'] },
  { key: 'notebook', label: 'دفتر الدروس والملاحظات', open: ['المزيد', 'دفتر الدروس والملاحظات'] },
];

// WHAT EACH IMAGE MUST SHOW, stated before it is taken. A screenshot nobody described is a screenshot nobody checks.
for (const b of BOOKS) {
  let opened = 'missing';
  for (const step of b.open) { const r = await press(step); await sleep(1200); if (r === 'pressed') opened = step; }
  if (opened === 'missing') { row(`${b.key}-open`, false, 'no control opened this notebook from «المزيد»'); continue; }
  // THE ENTRY'S OWN DATE, NOT «A DATE SOMEWHERE». Counting date-shaped strings on the page passes on a header, a
  // neighbouring entry or the card's own timestamp - a pattern that matches something present everywhere has tested
  // nothing. This finds the date element INSIDE THE SAME CARD as the copy line and records its text and rect, so the
  // assertion is about that element and cannot be satisfied by a different one.
  const probe = await ev(`(() => {
    const cards = [...document.querySelectorAll('.card')];
    const copyLine = document.querySelector('[data-testid=other-copy]');
    const signedOutCard = document.querySelector('[data-testid=notebook-signed-out]');
    let date = null;
    if (copyLine) {
      const card = copyLine.closest('.card');
      const el = card ? [...card.querySelectorAll('*')].find((n) => n.children.length === 0 && /\\d{4}-\\d{2}-\\d{2}|\\d{1,2}\\/\\d{1,2}/.test((n.textContent || '').trim())) : null;
      if (el) { const r = el.getBoundingClientRect(); date = { text: (el.textContent || '').trim().slice(0, 20), rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], visible: r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight }; }
    }
    return JSON.stringify({ cards: cards.length, copyLine: Boolean(copyLine), signedOutCard: Boolean(signedOutCard), date, view: (document.body.innerText||'').slice(0, 80) });
  })()`);
  const p = JSON.parse(probe || '{}');
  if (p.signedOutCard) {
    // The empty state: the copy line MUST be absent here. That is the "without" image.
    const ok = await shot(`${b.key}-without-copy`);
    row(`${b.key}-without-copy`, ok && p.copyLine === false, `signed-out card present=${p.signedOutCard} · copy line present=${p.copyLine} (must be false) · cards=${p.cards}`);
  } else if (wantCopy) {
    const ok = await shot(`${b.key}-with-copy`);
    const d = p.date || {};
    row(`${b.key}-with-copy`, ok && p.copyLine === true && d.visible === true,
      `copy line present=${p.copyLine} (must be true) · cards=${p.cards} · the entry's OWN date element: text=«${d.text ?? 'not found'}» rect=${JSON.stringify(d.rect ?? null)} visible=${d.visible} (must be true - the line must not push the date off the card)`);
  } else {
    row(`${b.key}-with-copy`, false, 'UNRUN: no entry carries copyOf on this device, and a real merge is the only honest way to produce one - run with YQ_SHOT_COPY=1 after the merge harness has made a conflict');
  }
  // THE LINE MUST NEVER RENDER UNCONDITIONALLY. Whatever state we are in, if no entry carries copyOf the line must
  // be absent - this is the assertion that catches a component rendered for everyone.
  const leak = await ev("Boolean(document.querySelector('[data-testid=other-copy]'))");
  const anyCopy = await ev("(() => { try { const s = JSON.parse(localStorage.getItem('yaqeen.settings.v1:' + (JSON.parse(localStorage.getItem('yaqeen.auth')||'{}').user?.id || '')) || '{}'); const arr = [...(s.sadaqah||[]), ...(s.debts||[]), ...(s.journal||[]), ...(s.lessonNotes||[])]; return arr.some((x) => x && x.copyOf); } catch { return null; } })()");
  row(`${b.key}-no-unconditional-line`, (anyCopy === true) || (leak === false), `line on screen=${leak} · any entry carries copyOf=${anyCopy} (line must be absent when nothing carries it)`);
}

console.log(`shots: ${rows.filter((r) => r.ok).length} of ${rows.length} passed`);
ws.close();
process.exit(rows.every((r) => r.ok) ? 0 : 1);
