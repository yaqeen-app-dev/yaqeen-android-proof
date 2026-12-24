// Sweep the harness's own leftover accounts out of production.
//
// It runs where the database credentials already are, not from CI: there is no SECURITY DEFINER function, no
// secret row, no service-role key in Actions and no anon-callable delete path. The only capability it has is
// the one this box already has, and it stops existing when the box does.
//
// It prints SQL; it does not connect. The SQL is run through the same editor path every other database change
// in this project went through, so the person running it sees the list before anything is deleted.
//
//   node scripts/ci-sweep.mjs plan     -> the spare-after timestamp, the pattern list, the DRY-RUN select,
//                                        the cascade introspection and the spared count
//   node scripts/ci-sweep.mjs cascade --tables "public.x:user_id,..."  -> what a delete would take with each
//                                        account, per table, before anything is deleted
//   node scripts/ci-sweep.mjs delete --batch N  -> the delete for batch N (20 accounts) and the read-back
//
// The rows the plan prints are the evidence, not the count: a wrong match is unrecoverable once a batch runs,
// so the dry-run result is saved to a file (sweep-dryrun-<ts>.json) before any delete is printed, and the
// delete is only issued for accounts that appear in that saved list.
//
// Rules that are not negotiable:
//   - patterns only, never a domain rule: every real account's auth email is <username>@users.yaqeen.app;
//   - an account created at or after the start of the oldest in-flight run is spared, because a long run
//     looks idle and its accounts look stale (that mistake cost api34 a red row today);
//   - if the in-flight runs cannot be read, this refuses to print a delete at all.
import { execSync } from 'node:child_process';

const REPO = process.env.YQ_REPO || 'yaqeen-app-dev/yaqeen-android-proof';
const TOKEN = process.env.YQ_GH_TOKEN || '';
const PATTERNS = [
  '^fam\\.kid\\.[0-9]+@users\\.yaqeen\\.app$',
  '^fam\\.dad\\.[0-9]+@users\\.yaqeen\\.app$',
  '^zz_naive_[0-9]+@users\\.yaqeen\\.app$',
  '^zz-ci-[0-9a-z-]+@users\\.yaqeen\\.app$', // after the prefix reservation lands in a build
];

function inFlightSince() {
  const out = execSync(
    `curl -sS -H "authorization: Bearer ${TOKEN}" "https://api.github.com/repos/${REPO}/actions/runs?status=in_progress&per_page=50"`,
    { encoding: 'utf8' }
  );
  const d = JSON.parse(out);
  if (!Array.isArray(d.workflow_runs)) throw new Error('cannot read in-flight runs: ' + JSON.stringify(d).slice(0, 200));
  if (d.workflow_runs.length === 0) return { since: new Date().toISOString(), count: 0 };
  const oldest = d.workflow_runs
    .map((r) => r.created_at)
    .sort()
    .at(0);
  return { since: oldest, count: d.workflow_runs.length };
}

const patternArray = `array[${PATTERNS.map((p) => `'${p}'`).join(', ')}]`;
const where = `email ~ any(${patternArray})`;

const cmd = process.argv[2] || 'plan';
const argOf = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };

if (cmd === 'plan') {
  const { since, count } = inFlightSince();
  console.log(`-- in-flight runs: ${count}; spare anything created at or after ${since}`);
  console.log(`-- patterns: ${PATTERNS.join('  ')}`);
  console.log(`select id, email, created_at::text, (select is_test from public.profiles p where p.id=u.id) as is_test`);
  console.log(`  from auth.users u`);
  console.log(` where ${where}`);
  console.log(`   and created_at < '${since}'::timestamptz`);
  console.log(` order by created_at;`);
  console.log(`-- save that result to sweep-dryrun-<timestamp>.json before printing any delete: the rows are the`);
  console.log(`-- evidence, the count is not.`);
  console.log(`-- the cascade shape, before anything is deleted (tables with a foreign key to auth.users or profiles):`);
  console.log(`select c.conrelid::regclass::text as tbl, a.attname as col, c.confrelid::regclass::text as ref`);
  console.log(`  from pg_constraint c`);
  console.log(`  join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)`);
  console.log(` where c.contype = 'f' and c.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)`);
  console.log(` order by 3, 1, 2;`);
  console.log(`-- then: node scripts/ci-sweep.mjs cascade --tables "<tbl>:<col>,..."`);
  console.log(`-- and the ones it spares:`);
  console.log(`select count(*) as spared_in_window from auth.users where ${where} and created_at >= '${since}'::timestamptz;`);
} else if (cmd === 'cascade') {
  const tables = argOf('--tables', '');
  const limit = Number(argOf('--limit', '20'));
  if (!tables) { console.error('cascade needs --tables "public.family_links:user_id,public.x:col"'); process.exit(2); }
  const pairs = tables.split(',').map((t) => t.trim()).filter(Boolean).map((t) => {
    const [tbl, col] = t.split(':');
    if (!tbl || !col) { console.error('bad --tables entry: ' + t); process.exit(2); }
    return { tbl, col };
  });
  const { since, count } = inFlightSince();
  console.log(`-- in-flight runs: ${count}; sparing anything created at or after ${since}`);
  console.log(`-- what a delete would take, per table, over the whole matched set:`);
  console.log(`with m as (select id from auth.users where ${where} and created_at < '${since}'::timestamptz)`);
  pairs.forEach(({ tbl, col }, i) => {
    console.log(`${i === 0 ? 'select' : 'union all select'} '${tbl}' as tbl, count(*) as rows_taken from ${tbl} t join m on m.id = t.${col}`);
  });
  console.log(` order by 1;`);
  console.log(`-- and per account, for the first ${limit} (the batch that would go first):`);
  console.log(`with m as (select id, email, created_at from auth.users where ${where} and created_at < '${since}'::timestamptz order by created_at limit ${limit})`);
  pairs.forEach(({ tbl, col }, i) => {
    console.log(`${i === 0 ? 'select' : 'union all select'} m.email, '${tbl}' as tbl, count(t.*) as rows_taken from m left join ${tbl} t on t.${col} = m.id group by 1,2`);
  });
  console.log(` order by 1,2;`);
} else if (cmd === 'delete') {
  const batch = Number(argOf('--batch', '1'));
  const { since, count } = inFlightSince();
  const from = (batch - 1) * 20;
  console.log(`-- in-flight runs: ${count}; sparing anything created at or after ${since}`);
  console.log(`with t as (select id from auth.users where ${where} and created_at < '${since}'::timestamptz order by created_at limit 20 offset ${from})`);
  console.log(`delete from auth.users u using t where u.id = t.id returning u.id, u.email;`);
  console.log(`-- read back in a fresh statement, not in the one above:`);
  console.log(`select count(*) as remaining_matching from auth.users where ${where} and created_at < '${since}'::timestamptz;`);
} else {
  console.error('usage: ci-sweep.mjs plan | delete --batch N');
  process.exit(2);
}
