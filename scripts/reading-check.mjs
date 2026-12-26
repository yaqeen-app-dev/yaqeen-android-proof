// Condition 2 (c): a reading screen is checked for its CONTENT, not for having opened.
//
// A sweep that reports "opened" for a screen whose data never loaded is the failure this catches: the
// screen is there, the text is not. The frozen strings come from the release gate (passes/
// reading-expectations.json) - each one proved present in the shipped assets, unique to its screen and
// stable across two independent captures. This module only compares them against what the device shows.
import { readFileSync } from 'node:fs';

export function loadExpectations(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();

export function checkScreen(title, body, expectations) {
  const want = expectations[title];
  if (!want) return { checked: 0, missing: [], known: false };
  const hay = norm(body);
  const missing = (want.strings || []).filter((s) => !hay.includes(norm(s)));
  return { checked: (want.strings || []).length, missing, known: true };
}

// --self-test proves the assertion fails before it is trusted on real screens: a full body passes, an
// emptied body fails, and a body missing exactly one frozen string names that string and nothing else.
if (process.argv[1] && process.argv[1].endsWith('reading-check.mjs') && process.argv.includes('--self-test')) {
  const exp = loadExpectations(new URL('../passes/reading-expectations.json', import.meta.url));
  const titles = Object.keys(exp);
  let fail = 0;
  for (const t of titles) {
    const full = exp[t].strings.join(' ');
    const pass = checkScreen(t, full, exp);
    if (pass.missing.length) { console.error(`SELFTEST FAIL ${t}: a body containing every frozen string reported missing ${pass.missing.length}`); fail++; }
    const empty = checkScreen(t, '', exp);
    if (empty.missing.length !== exp[t].strings.length) { console.error(`SELFTEST FAIL ${t}: an empty body reported ${empty.missing.length} missing of ${exp[t].strings.length}`); fail++; }
    if (exp[t].strings.length > 1) {
      const partial = checkScreen(t, exp[t].strings.slice(1).join(' '), exp);
      if (partial.missing.length !== 1 || partial.missing[0] !== exp[t].strings[0]) {
        console.error(`SELFTEST FAIL ${t}: dropping one string did not name exactly that string`);
        fail++;
      }
    }
  }
  const unknown = checkScreen('a screen nobody wrote expectations for', 'anything', exp);
  if (unknown.known !== false || unknown.checked !== 0) { console.error('SELFTEST FAIL: an unknown screen was treated as checked'); fail++; }
  console.log(fail ? `SELF-TEST FAILED: ${fail}` : `SELF-TEST PASSED: ${titles.length} screens, full body passes, empty body fails, one dropped string is named`);
  process.exit(fail ? 1 : 0);
}
