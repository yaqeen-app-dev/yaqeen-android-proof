#!/usr/bin/env node
// DELETE ONE HARNESS ACCOUNT FROM OUTSIDE THE APP.
//
// Why this exists: a harness account (`zz.ci.*`) was created on the production project and could not be deleted,
// because the only deletion path was "sign in as the account in the app and press delete" - and its credentials had
// already been destroyed. A test account must be removable from outside the app, or every run risks an orphan.
//
// The service-role key is read from the environment and NEVER written, printed, or passed as an argument, and this
// script is meant for a machine that holds the key, not for CI (standing rule: no service-role key in Actions).
// No dependencies: it talks to the Auth admin API with fetch.
//
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/ci-delete-account.mjs zz.ci.98f5ec9c --apply
//
// Without --apply it only reports what it WOULD delete. It refuses more than one match, and it refuses any target
// that does not look like a harness account unless --any is given.
const target = process.argv[2];
const apply = process.argv.includes('--apply');
const any = process.argv.includes('--any');
if (!target) { console.error('usage: node scripts/ci-delete-account.mjs <username|email|id> [--apply] [--any]'); process.exit(2); }

const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(target);
const email = target.includes('@') ? target : `${target}@users.yaqeen.app`;
if (!isUuid && !any && !target.startsWith('zz.ci.')) {
  console.error(`refusing: "${target}" is not a zz.ci.* harness account. Real accounts are <username>@users.yaqeen.app. Pass --any only if you mean it.`);
  process.exit(2);
}

const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error('refusing: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must both be set'); process.exit(2); }

const H = { apikey: key, authorization: `Bearer ${key}` };

// 1. FIND, AND PROVE THERE IS EXACTLY ONE. A delete that reports success tells you it ran; proving a single target
//    tells you it was the right one.
let match = null;
if (isUuid) {
  const r = await fetch(`${url}/auth/v1/admin/users/${target}`, { headers: H });
  if (r.ok) match = await r.json();
} else {
  for (let page = 1; page <= 50 && !match; page++) {
    const r = await fetch(`${url}/auth/v1/admin/users?page=${page}&per_page=200`, { headers: H });
    if (!r.ok) { console.error(`lookup failed: HTTP ${r.status} ${(await r.text()).slice(0, 160)}`); process.exit(1); }
    const body = await r.json();
    const list = body.users ?? [];
    const hits = list.filter((u) => (u.email || '').toLowerCase() === email.toLowerCase());
    if (hits.length > 1) { console.error(`refusing: ${hits.length} accounts match ${email}; narrow it to an id`); process.exit(1); }
    if (hits.length === 1) match = hits[0];
    if (list.length < 200) break;
  }
}
if (!match) { console.error('no account matches ' + target + ' - nothing to delete'); process.exit(1); }
console.log(`matched: ${match.id} ${match.email} created ${match.created_at ?? match.createdAt ?? '(unknown)'}`);
if (!apply) { console.log('dry run - nothing deleted. Re-run with --apply to delete this one account.'); process.exit(0); }

// 2. DELETE BY ID, AND READ BACK WHAT THE SERVER SAYS IT REMOVED.
const d = await fetch(`${url}/auth/v1/admin/users/${match.id}`, { method: 'DELETE', headers: H });
const dText = (await d.text()).slice(0, 200);
console.log(`delete: HTTP ${d.status} ${dText}`);

// 3. VERIFY ABSENCE IN A SEPARATE REQUEST. The delete's own response is not proof it is gone.
const v = await fetch(`${url}/auth/v1/admin/users/${match.id}`, { headers: H });
console.log(`still_there: ${v.ok ? 1 : 0} (HTTP ${v.status} on a fresh lookup)`);
process.exit(v.ok ? 1 : 0);
