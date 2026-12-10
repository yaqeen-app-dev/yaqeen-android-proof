// Sets up the second account the family device rows need: the child. It creates a throwaway account,
// asks the server for that child's 24-hour link code (the same call the «أنشئ رمزاً» button makes), and
// writes both to a file only this run reads. Nothing here is a device row: the rows press the app's own
// buttons. This is the harness standing in for "the child made a code on their phone", and the report
// says so wherever a number comes from this file.
//   node scripts/family-child-setup.mjs create --out /tmp/family-child.json
//   node scripts/family-child-setup.mjs delete --in  /tmp/family-child.json
import fs from 'node:fs';

const URLBASE = process.env.YQ_SUPABASE_URL || 'https://hyzpqafzqhnabddbpsuh.supabase.co';
const KEY = process.env.YQ_SUPABASE_KEY || 'sb_publishable_xDPoBNzljXcavPzX6Cwxhg_klUiT3uy';
const DOMAIN = process.env.YQ_ALIAS_DOMAIN || 'users.yaqeen.app';
const NAME = process.env.YQ_FAMILY_CHILD_NAME || 'Family child';

const argv = process.argv.slice(2);
const cmd = argv[0];
const argOf = (n, d) => { const i = argv.indexOf(n); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const json = (r) => r.text().then((t) => { try { return JSON.parse(t); } catch { return { raw: t }; } });

async function token(email, password) {
  const r = await fetch(`${URLBASE}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const b = await json(r);
  if (!r.ok || !b.access_token) { console.error('sign-in failed', r.status, JSON.stringify(b).slice(0, 200)); process.exit(1); }
  return b.access_token;
}

async function create() {
  const out = argOf('--out', '/tmp/family-child.json');
  const username = 'kid' + Date.now().toString(36) + Math.floor(Math.random() * 900 + 100);
  const password = 'Ki' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2) + '!7';
  const email = `${username}@${DOMAIN}`;
  const r = await fetch(`${URLBASE}/auth/v1/signup`, {
    method: 'POST',
    headers: { apikey: KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, data: { name: NAME } }),
  });
  const body = await json(r);
  if (!r.ok || !body.access_token) { console.error('signup failed', r.status, JSON.stringify(body).slice(0, 300)); process.exit(1); }
  const tok = body.access_token;
  const cr = await fetch(`${URLBASE}/rest/v1/rpc/family_make_code`, {
    method: 'POST',
    headers: { apikey: KEY, authorization: `Bearer ${tok}`, 'content-type': 'application/json' },
    body: '{}',
  });
  const code = await json(cr);
  if (!cr.ok || typeof code !== 'string' || code.length < 8) {
    console.error('family_make_code failed', cr.status, JSON.stringify(code).slice(0, 300));
    process.exit(1);
  }
  fs.writeFileSync(out, JSON.stringify({ username, password, email, user_id: body.user?.id, code, name: NAME }), { mode: 0o600 });
  // The code itself never goes to the log: the row that needs it reads the file.
  console.log(JSON.stringify({ created: username, code_len: code.length }));
}

async function del() {
  const file = argOf('--in', '/tmp/family-child.json');
  const acc = JSON.parse(fs.readFileSync(file, 'utf8'));
  const tok = await token(acc.email, acc.password);
  const r = await fetch(`${URLBASE}/rest/v1/rpc/delete_my_account`, {
    method: 'POST',
    headers: { apikey: KEY, authorization: `Bearer ${tok}`, 'content-type': 'application/json' },
    body: '{}',
  });
  console.log(JSON.stringify({ deleted: r.ok, status: r.status }));
}

if (cmd === 'create') await create();
else if (cmd === 'delete') await del();
else { console.error('usage: create|delete'); process.exit(2); }
