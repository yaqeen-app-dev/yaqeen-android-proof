// The emulator runner executes `script:` ONE LINE AT A TIME with `sh -c`. So a block that only works as a whole -
// a `{ ... }` group, a for/while/case, a heredoc - is a syntax error on its own line, and the job dies before it
// installs anything. That has now happened three times in this repository (51949507449, the hub brace, 51966860131),
// and each time the fix was to move the body into a shell file and call it in one line.
//
// A rule that lives in a document gets skipped at exactly the moment someone writes a new workflow - which is when
// they are thinking about the proof, not the runner. So it lives here instead: this reads every workflow, finds every
// `script:` block, and fails when a line can only work if the whole block is one `sh -c`. The workflow file looks like
// a shell script and is not one.
//
// Run it in the same breath as the device job's first step, and on every push that touches .github/workflows.
import fs from 'node:fs';
import path from 'node:path';

const DIR = '.github/workflows';

/** One line of a script block that cannot survive being run alone.
 *
 *  The runner's semantics are the test: every line is its own `sh -c`, so every line must also be COMPLETE on its own.
 *  That is exactly "the nesting depth is zero at the end of each line", which passes one-line loops and one-line brace
 *  groups (both legal) and fails a brace group or a loop that continues onto the next line (both fatal).
 */
export function offendingLines(script) {
  const bad = [];
  const lines = String(script || '').split('\n');
  lines.forEach((raw, i) => {
    const line = raw.replace(/\s+$/, '');
    const t = line.trim();
    if (!t || t.startsWith('#')) return;
    const n = i + 1;
    // ${VAR:-default} and ${{ matrix.x }} are expansions, not brace groups: take both out before counting braces
    const bare = t.replace(/\$\{\{[^}]*\}\}/g, 'EXPR').replace(/\$\{[^}]*\}/g, 'VAR');
    const opens = (bare.match(/(^|[^$])\{/g) || []).length
      + (bare.match(/(^|[;&|(]\s*)(for|while|until|select|case|if)\b/g) || []).length;
    const closes = (bare.match(/\}/g) || []).length
      + (bare.match(/(^|[;&|(]\s*)(done|esac|fi)\b/g) || []).length;
    if (opens > closes) bad.push({ n, line: t, why: 'opens a construct that does not close on this line: the runner gives this line to `sh -c` alone, so the rest never arrives' });
    if (closes > opens) bad.push({ n, line: t, why: 'closes a construct opened on an earlier line: that earlier line died on its own first' });
    if (/<<-?\s*['"]?[A-Za-z_]+['"]?\s*$/.test(t)) bad.push({ n, line: t, why: 'a heredoc: its body is not part of this line' });
  });
  return bad;
}

// ---- the self-test: the detector must fail on a block that died in production, and pass the pattern that works ----
const KNOWN_BAD = `mkdir -p artifacts
{
  echo "before: $(adb shell getprop persist.sys.locale)"
} > artifacts/device-locale.txt
sh scripts/set-phone-locale.sh >> artifacts/device-locale.txt 2>&1`;
const KNOWN_BAD_LOOP = `adb logcat -c
for _i in $(seq 1 30); do
  adb shell pidof com.yaqeen.app | grep -q . && break
  sleep 2
done`;
const KNOWN_GOOD = `mkdir -p artifacts
set -o pipefail
sh scripts/account-proofs-run.sh artifacts
node scripts/check-workflow-scripts.mjs
echo "socket=\${S:-none}" | tee artifacts/cdp.txt`;

let fail = 0;
if (!offendingLines(KNOWN_BAD).length) { console.error('SELFTEST FAIL: the brace block that killed run 51966860131 was not flagged'); fail++; }
if (!offendingLines(KNOWN_BAD_LOOP).length) { console.error('SELFTEST FAIL: a multi-line for loop was not flagged'); fail++; }
if (offendingLines(KNOWN_GOOD).length) { console.error('SELFTEST FAIL: the one-line pattern was flagged: ' + JSON.stringify(offendingLines(KNOWN_GOOD))); fail++; }
if (fail) { console.error('the detector cannot be trusted, so neither can a green result'); process.exit(1); }
console.log(`self-test: the brace block, the loop and the one-line pattern all behaved`);

// ---- duplicate keys: YAML keeps the last one and GitHub may refuse the whole file ----
// I added `paths:` to update-in-place.yml without noticing it already had one. The file parsed, GitHub rejected it,
// and the run appeared as ".github/workflows/update-in-place.yml failed" - a workflow that could not read its own name.
export function duplicateKeys(text) {
  const bad = [];
  let stack = []; // { indent, keys:Set } - one scope per mapping, and a list item starts a new one
  text.split('\n').forEach((raw, i) => {
    const t = raw.trim();
    if (!t || t.startsWith('#')) return;
    const li = /^(\s*)-\s*([A-Za-z0-9_.\-]+):/.exec(raw);
    if (li) {
      // a step (or any list item) is its own mapping: the keys before it belong to the list, not to this item
      stack = stack.filter((sc) => sc.indent < li[1].length);
      stack.push({ indent: li[1].length + 2, keys: new Set([li[2]]) });
      return;
    }
    if (/^\s*-\s/.test(raw) || t === '-') {
      // a plain list item does not end the mapping it sits in: drop only the scopes deeper than the dash
      const ind = raw.length - raw.trimStart().length;
      stack = stack.filter((sc) => sc.indent < ind);
      return;
    }
    const m = /^(\s*)([A-Za-z0-9_.\-]+):(\s|$)/.exec(raw);
    if (!m) return;
    const indent = m[1].length;
    while (stack.length && indent < stack[stack.length - 1].indent) stack.pop();
    if (!stack.length || indent > stack[stack.length - 1].indent) stack.push({ indent, keys: new Set() });
    const top = stack[stack.length - 1];
    if (top.keys.has(m[2])) bad.push({ n: i + 1, key: m[2], line: t });
    top.keys.add(m[2]);
  });
  return bad;
}

// ---- every workflow in the repository ----
const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => /\.ya?ml$/.test(f)) : [];
let flagged = 0;
for (const f of files) {
  const text = fs.readFileSync(path.join(DIR, f), 'utf8').split('\n');
  // find `script: |` blocks by indentation: everything more indented than the `script:` line
  for (let i = 0; i < text.length; i++) {
    const m = /^(\s*)script:\s*\|/.exec(text[i]);
    if (!m) continue;
    const indent = m[1].length;
    const body = [];
    let j = i + 1;
    for (; j < text.length; j++) {
      const line = text[j];
      if (!line.trim()) { body.push(line); continue; }
      const ind = line.length - line.trimStart().length;
      if (ind <= indent) break;
      body.push(line);
    }
    const bad = offendingLines(body.join('\n'));
    if (bad.length) {
      flagged++;
      console.error(`FAIL ${f}: the script block at line ${i + 1} cannot run one line at a time -`);
      for (const b of bad) console.error(`   line ${b.n}: ${b.why}\n     ${b.line}`);
      console.error(`   put the body in a shell file under scripts/ and call it in one line, as scripts/hub-sweep.sh, scripts/doors-run.sh and scripts/account-proofs-run.sh do.`);
    }
    i = j - 1;
  }
}
let dupes = 0;
for (const f of files) {
  const d = duplicateKeys(fs.readFileSync(path.join(DIR, f), 'utf8'));
  if (d.length) {
    dupes++;
    console.error(`FAIL ${f}: the same key appears twice in one block, and YAML keeps the last one -`);
    for (const x of d) console.error(`   line ${x.n}: ${x.key}:  ${x.line}`);
    console.error(`   GitHub may then reject the whole file and the run shows up as "${f} failed", unable to read its own name.`);
  }
}
if (flagged || dupes) {
  console.error(`workflow script check: ${flagged} block(s) would die on the runner's first line, ${dupes} file(s) with a duplicate key`);
  process.exit(1);
}
console.log(`workflow script check: ${files.length} workflows, every script: block survives being run one line at a time`);
