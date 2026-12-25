// Smoke the emulator workflow the way the runner executes it: each line of a `script:` block on its own.
//
// Three faults in a row each cost a full dispatch and each would have died here in seconds:
//   - a for/do/done split across lines, which the runner runs one line at a time;
//   - the pinned-build guard living in a job the dispatch never runs;
//   - a CLI script imported as a module, which executes its own argument parsing.
// This is not a substitute for the run. It is a check that the run will at least start.
//
// Usage: node scripts/smoke-workflow.mjs [workflow.yml]
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const wf = process.argv[2] || '.github/workflows/android-emulator.yml';
const lines = fs.readFileSync(wf, 'utf8').split('\n');
let bad = 0;

// (a) every line of every script block must parse as its own sh -c
let inScript = false, indent = 0, n = 0;
for (let i = 0; i < lines.length; i++) {
  const line = lines[i];
  const m = line.match(/^(\s*)script: \|\s*$/);
  if (m) { inScript = true; indent = m[1].length + 2; continue; }
  if (!inScript) continue;
  if (line.trim() && line.search(/\S/) < indent) { inScript = false; continue; }
  const body = line.trim();
  if (!body || body.startsWith('#')) continue;
  n++;
  try {
    execFileSync('sh', ['-n', '-c', body], { stdio: 'pipe' });
  } catch (e) {
    bad++;
    console.log(`FAIL line ${i + 1}: this line alone is not valid sh - ${body.slice(0, 80)}`);
    console.log(`     ${String(e.stderr || '').trim().split('\n')[0]}`);
  }
}
console.log(`${bad ? 'FAIL' : 'PASS'} script lines: ${n} lines of every script block, each run as its own sh -c`);

// (b) the job that actually runs for hub_only must carry the pinned-build guard
const hubStart = lines.findIndex((l, i) => /^\s{2}hub:\s*$/.test(l) && /hub_only == '1'/.test(lines.slice(i, i + 4).join('\n')));
if (hubStart < 0) {
  console.log('FAIL no hub-sweep job in the workflow');
  bad++;
} else {
  const rest = lines.slice(hubStart).join('\n');
  const ok = rest.includes('index-bJS7cy5p.js') && rest.includes('124c73cf457e47792b63adb7520eaccb5410e3f654ccf629c6a44d4866b1f42f');
  console.log(`${ok ? 'PASS' : 'FAIL'} the hub-sweep job carries the pinned-build guard (sha256 and entry bundle)`);
  if (!ok) bad++;
}

// (d) one shared setup, called by every job that measures. The three faults of 25 Dec were all the same
// wound: the hub job carried its own copy of setup and drifted from the main job - the pinned-build
// guard, the locale, and finally the ordering, which killed the app. So: both jobs must call
// scripts/device-setup.sh, and no job may set the locale or install the APK on its own.
{
  const blocks = [];
  let cur = null, ind = 0, job = '?';
  for (let i = 0; i < lines.length; i++) {
    const jm = lines[i].match(/^\s{2}([a-zA-Z0-9_-]+):\s*$/);
    if (jm) job = jm[1];
    const m = lines[i].match(/^(\s*)script: \|\s*$/);
    if (m) { cur = { job, start: i + 1, body: [] }; blocks.push(cur); ind = m[1].length + 2; continue; }
    if (!cur) continue;
    if (lines[i].trim() && lines[i].search(/\S/) < ind) { cur = null; continue; }
    cur.body.push(lines[i]);
  }
  const body = (b) => b.body.join('\n');
  const setup = blocks.filter((b) => body(b).includes('scripts/device-setup.sh'));
  const want = ['emulator', 'hub', 'speech'];
  for (const j of want) {
    const ok = setup.some((b) => b.job === j);
    console.log(`${ok ? 'PASS' : 'FAIL'} the ${j} job prepares the device with scripts/device-setup.sh`);
    if (!ok) bad++;
  }
  for (const b of blocks) {
    const t = body(b);
    const locale = t.includes('set-phone-locale.sh');
    const install = /\badb install\b|\bpm install\b/.test(t);
    const ok = !locale && !install;
    console.log(`${ok ? 'PASS' : 'FAIL'} the ${b.job} job sets no locale and installs no APK of its own (setup lives in one place)`);
    if (!ok) bad++;
  }
}

// (e) what counts as exercised: proved in both directions. The first rule counted characters, and run
// 51778041981 filed seven entries as "opened only" whose screens had answered a press - a panel that
// opens by 19 characters is not less of an exercise than one that opens by 20. A rule that decides a
// bucket has to be arguable in one place and proved, or it will be wrong again.
{
  const { exercised } = await import('./hub-verdict.mjs');
  const cases = [
    ['a control whose own state changed', { ownChanged: true, grew: 0, fpBefore: 'a', fpAfter: 'a' }, true],
    ['a panel that opened by 19 characters (the run 51778041981 case)', { ownChanged: false, grew: 19, fpBefore: 'a', fpAfter: 'b' }, true],
    ['text that grew 20 characters', { ownChanged: false, grew: 20, fpBefore: 'a', fpAfter: 'a' }, true],
    ['a screen whose fingerprint changed with no text growth', { ownChanged: false, grew: 0, fpBefore: '1|100|0|50', fpAfter: '1|300|1|50' }, true],
    ['two presses that changed nothing at all (the eight suspects)', { ownChanged: false, grew: 0, fpBefore: '1|100|0|50', fpAfter: '1|100|0|50' }, false],
    ['a press that was never found on the screen', { ownChanged: false, grew: 0, fpBefore: null, fpAfter: null }, false],
    ['a counter that went ٠ to ١, same length, digits stripped (المسبحة)', { ownChanged: false, grew: 0, fpBefore: '1|100|0|50', fpAfter: '1|100|0|50', labelBefore: '٠', labelAfter: '١' }, true],
    ['a control whose label did not move', { ownChanged: false, grew: 0, fpBefore: '1|100|0|50', fpAfter: '1|100|0|50', labelBefore: 'استمع', labelAfter: 'استمع' }, false],
  ];
  for (const [name, input, want] of cases) {
    const got = exercised(input);
    const ok = got === want;
    console.log(`${ok ? 'PASS' : 'FAIL'} exercised() says ${want} for ${name}`);
    if (!ok) bad++;
  }
}

// (c) the sweep's detector must be importable, and must still be a CLI
try {
  const mod = await import('./hollow.mjs');
  const v = mod.verdict(JSON.stringify({ body: 'x' }), 'x');
  const ok = typeof mod.verdict === 'function' && v.hollow === true;
  console.log(`${ok ? 'PASS' : 'FAIL'} hollow.mjs imports and still calls a repeated body hollow`);
  if (!ok) bad++;
} catch (e) {
  console.log(`FAIL importing hollow.mjs threw: ${e.message}`);
  bad++;
}

console.log(bad ? `SMOKE FAILED: ${bad} check(s)` : 'SMOKE PASSED');
process.exit(bad ? 1 : 0);
