// Compare the emulator sweep's buckets against the browser pass, entry by entry.
//
// The gate's shape: an entry matches when it lands in the same bucket, and only three outcomes exist -
// same bucket; a gain, possible only for the browser's opened-only entries going to exercised; or a
// regression, exercised in the browser and opened-only or failed on the emulator. "0 changes" is only a
// claim after every entry has been walked.
//
// Usage: node scripts/compare-buckets.mjs <hub-rows.json> <browser-buckets.md>
import fs from 'node:fs';

const [rowsPath, mdPath] = process.argv.slice(2);
if (!rowsPath || !mdPath) {
  console.error('usage: compare-buckets.mjs <hub-rows.json> <browser-buckets.md>');
  process.exit(1);
}

const md = fs.readFileSync(mdPath, 'utf8').split('\n');
const browser = new Map();
let section = '';
for (const line of md) {
  if (/^##\s+Exercised/i.test(line)) section = 'EXERCISED';
  else if (/^##\s+Opened only/i.test(line)) section = 'OPENED';
  else if (/^##\s+/.test(line)) section = '';
  const m = line.match(/^-\s+(.+?)\s+—/);
  if (m && section) browser.set(m[1].trim(), section);
}

const rows = JSON.parse(fs.readFileSync(rowsPath, 'utf8'));
const emu = new Map();
for (const r of rows) {
  const v = r.verdict === 'EXERCISED' ? 'EXERCISED' : r.verdict === 'OPENED' ? 'OPENED' : 'FAIL';
  emu.set(String(r.entry).trim(), { v, note: r.note || '', pressed: r.pressed || [] });
}

const same = [], gains = [], regressions = [], missing = [];
for (const [name, want] of browser) {
  const got = emu.get(name);
  if (!got) { missing.push(name); continue; }
  if (got.v === want) same.push(name);
  else if (want === 'OPENED' && got.v === 'EXERCISED') gains.push(name);
  else regressions.push(`${name}: browser ${want} -> emulator ${got.v}${got.note ? ` (${got.note})` : ''}`);
}
const extra = [...emu.keys()].filter((n) => !browser.has(n));

console.log(`BROWSER entries: ${browser.size} (${[...browser.values()].filter((v) => v === 'EXERCISED').length} exercised, ${[...browser.values()].filter((v) => v === 'OPENED').length} opened-only)`);
console.log(`EMULATOR entries: ${emu.size}`);
console.log(`SAME BUCKET: ${same.length}`);
console.log(`GAINS (opened-only -> exercised): ${gains.length}${gains.length ? ' - ' + gains.join(', ') : ''}`);
console.log(`REGRESSIONS: ${regressions.length}`);
for (const r of regressions) console.log(`  - ${r}`);
if (missing.length) console.log(`ON THE BROWSER LIST BUT NOT IN THE EMULATOR RUN: ${missing.length} - ${missing.join(', ')}`);
if (extra.length) console.log(`IN THE EMULATOR RUN BUT NOT ON THE BROWSER LIST: ${extra.length} - ${extra.join(', ')}`);
process.exit(regressions.length || missing.length ? 2 : 0);
