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
  // The reserved prefix, so every account this mints is covered by the sweep's pattern from the moment it
  // exists. The old generator minted 'ci' + a base36 timestamp, which the sweep did not cover at all:
  // eleven such accounts were sitting in production on 24 Dec. The generator is the durable fix; the
  // pattern list only catches up.
  // --username lets a proof mint a deliberately shaped name (fam.kid.<n>, a realistic one) instead of the
  // generated zz-ci- shape. Nothing else about the account changes.
  // DOTS, NOT HYPHENS. The app's own username pattern is /^[a-z0-9_.]{3,20}$/ (ml() in the bundle appends
  // @users.yaqeen.app to a bare username), so a `zz-ci-...` account can be created by the API and can never
  // be typed into the app's sign-in form - the form rejects it at validation and the run reads that as a
  // failed sign-in. An account has to be shaped for the thing that will use it.
  const username = argOf('--username', '') || ('zz.ci.' + Date.now().toString(36) + Math.floor(Math.random() * 900 + 100));
  if (!/^[a-z0-9_.]{3,20}$/.test(username)) {
    console.error(`refusing to mint "${username}": the app's own username pattern is /^[a-z0-9_.]{3,20}$/, so this name could be created but never typed into the sign-in form`);
    process.exit(2);
  }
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
  // No is_test write any more. Since 0029 the profile guard pins is_test for every caller that is not
  // service_role, and since 0030 the authenticated role has no grant to write the column either, so the
  // attempt was a guaranteed 403 in every log (run 51583278523: 42501). The account's NAME is the marker:
  // it carries the reserved prefix the sweep matches.
  // THE ACCOUNT IS SHAPED LIKE ONE THE APP MAKES, OR IT IS NOT A FIXTURE FOR THE APP'S PATHS.
  // A raw /auth/v1/signup creates an auth user and nothing else: no profile, and - the one that mattered - no
  // recovery code, because the code is minted by the app's own rpc('set_recovery_code') after signup. On 26 Dec the
  // gate reported that "a probe signup never displayed a recovery code"; the reason was here, not in the app: the
  // probe's accounts were minted through this back door, so there was never a code to display, and no account the
  // harness created could have been recovered by its owner. Mint the code the same way the app does.
  // The code lives in this file only - mode 600, in the runner's temp directory - and never in a log, a row or a
  // message, which is the standing rule for it.
  let recoveryCode = null;
  try {
    const tr = await fetch(`${URLBASE}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ email: `${username}@${DOMAIN}`, password }),
    });
    const tok = await json(tr);
    if (tr.ok && tok.access_token) {
      for (let i = 0; i < 6 && !recoveryCode; i++) {
        const code = String(Math.floor(100000 + Math.random() * 900000));
        const rr = await fetch(`${URLBASE}/rest/v1/rpc/set_recovery_code`, {
          method: 'POST',
          headers: { apikey: KEY, authorization: `Bearer ${tok.access_token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ p_code: code }),
        });
        if (rr.ok) recoveryCode = code;
        else {
          const e = await json(rr);
          if (!/code_taken|duplicate|unique/i.test(JSON.stringify(e))) break;
        }
      }
    }
  } catch {
    // A code that could not be minted is reported, not hidden: a fixture without one cannot be used to prove
    // anything about recovery, and the run should know that rather than discover it later.
  }
  fs.writeFileSync(out, JSON.stringify({ username, password, email: `${username}@${DOMAIN}`, user_id: body.user?.id, recoveryCode }), { mode: 0o600 });
  console.log(username);
  if (!recoveryCode) console.error('note: this account has no recovery code (set_recovery_code failed); it cannot be used to prove recovery');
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
