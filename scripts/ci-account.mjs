// Provisions and removes the throwaway account the emulator flow signs in with, so no
// credential has to live in the repository or in a workflow secret.
//   node scripts/ci-account.mjs create --out /tmp/ci-account.json   (writes mode 600, prints the username only)
//   node scripts/ci-account.mjs delete --in  /tmp/ci-account.json
// The publishable key is the one that already ships inside the app bundle; every table is
// protected by Row Level Security, so it grants nothing on its own.
import fs from 'node:fs';

const URLBASE = process.env.YQ_SUPABASE_URL || 'https://hyzpqafzqhnabddbpsuh.supabase.co';
const KEY = process.env.YQ_SUPABASE_KEY || 'sb_publishable_xDPoBNzljXcavPzX6Cwxhg_klUiT3uy';
const DOMAIN = process.env.YQ_ALIAS_DOMAIN || 'users.yaqeen.app';

const argv = process.argv.slice(2);
const cmd = argv[0];
const argOf = (name, dflt) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
};

const json = (r) => r.text().then((t) => { try { return JSON.parse(t); } catch { return { raw: t }; } });

async function create() {
  const out = argOf('--out', '/tmp/ci-account.json');
  const username = 'ci' + Date.now().toString(36) + Math.floor(Math.random() * 900 + 100);
  const password = 'Ci' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2) + '!9';
  const r = await fetch(`${URLBASE}/auth/v1/signup`, {
    method: 'POST',
    headers: { apikey: KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ email: `${username}@${DOMAIN}`, password, data: { name: 'CI sweep' } }),
  });
  const body = await json(r);
  if (!r.ok || !body.access_token) {
    console.error('signup failed', r.status, JSON.stringify(body).slice(0, 300));
    process.exit(1);
  }
  // Mark it is_test on the server so a database-side count cannot swallow it. The account sets the flag
  // on its own profile row, which RLS allows and which needs no service key; the app never reads is_test.
  // The mark is best-effort and must say so when it fails: since 0029 the profile guard pins is_test for
  // every caller that is not service_role, so a client can no longer set it and this will fail on every
  // account from now on. A silent failure here is how twelve unmarked accounts were left in production.
  try {
    const mr = await fetch(`${URLBASE}/rest/v1/profiles?id=eq.${body.user.id}`, {
      method: 'PATCH',
      headers: { apikey: KEY, authorization: `Bearer ${body.access_token}`, 'content-type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify({ is_test: true }),
    });
    if (!mr.ok) {
      console.error(`MARK FAILED: ${username} was created but is_test was not set (http ${mr.status}): ${(await mr.text()).slice(0, 160)}`);
      console.error('MARK FAILED: the account name is the only marker this account will have; do not rely on is_test.');
    }
  } catch (e) {
    console.error(`MARK FAILED: ${username} was created but the is_test request threw: ${e}`);
  }
  fs.writeFileSync(out, JSON.stringify({ username, password, email: `${username}@${DOMAIN}`, user_id: body.user?.id }), { mode: 0o600 });
  console.log(username);
}

async function del() {
  const file = argOf('--in', '/tmp/ci-account.json');
  const acc = JSON.parse(fs.readFileSync(file, 'utf8'));
  const tr = await fetch(`${URLBASE}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ email: acc.email, password: acc.password }),
  });
  const tok = await json(tr);
  if (!tr.ok || !tok.access_token) { console.error('sign-in failed', tr.status, JSON.stringify(tok).slice(0, 200)); process.exit(1); }
  const dr = await fetch(`${URLBASE}/rest/v1/rpc/delete_my_account`, {
    method: 'POST',
    headers: { apikey: KEY, authorization: `Bearer ${tok.access_token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ p_confirm: 'DELETE' }),
  });
  if (!dr.ok) { console.error('delete failed', dr.status, (await dr.text()).slice(0, 200)); process.exit(1); }
  // HTTP 200 is not a deletion. The RPC answers true or false in the body, and until 24 Dec this file
  // never read it: a false came back 200, printed "deleted <username>", exited 0, and left the account
  // alive with a clean-looking log. Two accounts are stuck that way. Read the body, then prove the
  // account is gone by requiring a sign-in attempt to fail.
  const dbody = await json(dr);
  if (dbody !== true) {
    console.error(`delete returned ${JSON.stringify(dbody).slice(0, 200)} - the account was NOT deleted`);
    process.exit(1);
  }
  const check = await fetch(`${URLBASE}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ email: acc.email, password: acc.password }),
  });
  const cbody = await json(check);
  if (cbody.access_token) {
    console.error(`delete said true but ${acc.username} still signs in - the account survives its own deletion`);
    process.exit(1);
  }
  fs.rmSync(file, { force: true });
  console.log(`deleted ${acc.username} (verified: sign-in now refused)`);
}

if (cmd === 'create') await create();
else if (cmd === 'delete') await del();
else { console.error('usage: ci-account.mjs create --out FILE | delete --in FILE'); process.exit(2); }
