#!/usr/bin/env node
// The naive pass's hollow detector, as one implementation shared by the runner and by its own self-test.
//
// A step is a measurement only if the app actually mounted and the screen is not the one before it. Run
// 51534157198's successor reported twenty steps over one unchanged English body and still exited 0; this is
// the code that makes that a failed run. It is also, until 25 Dec, code nobody had seen fire - a detector
// that has never fired is a comment. `--self-test` is the proof, and it feeds the same functions the runner
// calls rather than a copy of them.
//
//   node scripts/hollow.mjs --self-test
//   node scripts/hollow.mjs --json-file step.json --prev-file .lastbody --label "3 typo"
//     exit 0 = measured, exit 2 = hollow (first line says which, with the reason)
import fs from 'node:fs';

export function bodyOf(text) {
  let d;
  try { d = JSON.parse(text); } catch { return { body: '', mounted: null, parsable: false }; }
  if (!d || typeof d !== 'object') return { body: '', mounted: null, parsable: false };
  const body = d.body || (Array.isArray(d.screens) && d.screens[0] && d.screens[0].body) || '';
  return { body: String(body).slice(0, 120), mounted: d.mounted === false ? false : true, parsable: true };
}

export function verdict(text, prev) {
  const { body, mounted, parsable } = bodyOf(text);
  if (!parsable) return { hollow: true, reason: 'the step produced no parsable result', body };
  if (mounted === false) return { hollow: true, reason: 'the app never mounted in that WebView', body };
  if (body && prev && body === prev) return { hollow: true, reason: 'same screen as the step before it', body };
  return { hollow: false, reason: `measured, ${body.length} chars`, body };
}

// One implementation, importable: the CLI below runs only when this file is the entry point. Without this
// guard, importing the detector for the sweep executed its argument parsing and crashed the run on an empty
// --json-file path (run 51767645792). The functions the sweep calls are unchanged.
const isEntryPoint = process.argv[1] && /hollow\.mjs$/.test(process.argv[1]);

const args = isEntryPoint ? process.argv.slice(2) : [];
const arg = (k, d = '') => { const i = args.indexOf(k); return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : d; };

if (isEntryPoint && args.includes('--self-test')) {
  const cases = [
    ['the app never mounted', JSON.stringify({ mounted: false, body: '' }), '', true],
    ['the same screen twice', JSON.stringify({ mounted: true, body: 'الظهر ١١:٥٦ ص' }), 'الظهر ١١:٥٦ ص', true],
    ['no parsable output', 'ERROR: cdp closed', '', true],
    ['a real screen change', JSON.stringify({ mounted: true, body: 'أدخل اسم المستخدم' }), 'الظهر ١١:٥٦ ص', false],
    ['the first step, no previous', JSON.stringify({ mounted: true, body: 'أهلاً بك' }), '', false],
  ];
  let bad = 0;
  for (const [name, text, prev, want] of cases) {
    const v = verdict(text, prev);
    const ok = v.hollow === want;
    if (!ok) bad++;
    console.log(`${ok ? 'PASS' : 'FAIL'} self-test: ${name} -> ${v.hollow ? 'HOLLOW' : 'measured'} (${v.reason})${ok ? '' : ` EXPECTED ${want ? 'HOLLOW' : 'measured'}`}`);
  }
  console.log(bad ? `SELF-TEST FAILED: ${bad} case(s)` : `SELF-TEST PASSED: ${cases.length} cases, ${cases.filter(c => c[3]).length} of them hollow and rejected`);
  process.exit(bad ? 1 : 0);
}

if (!isEntryPoint) { /* imported: nothing below runs */ } else {
const text = fs.readFileSync(arg('--json-file'), 'utf8');
let prev = '';
try { prev = fs.readFileSync(arg('--prev-file'), 'utf8'); } catch {}
const v = verdict(text, prev);
if (arg('--prev-file')) { try { fs.writeFileSync(arg('--prev-file'), v.body); } catch {} }
const label = arg('--label', 'step');
console.log(`${v.hollow ? 'HOLLOW' : 'OK'} ${label}: ${v.reason}`);
process.exit(v.hollow ? 2 : 0);
}
