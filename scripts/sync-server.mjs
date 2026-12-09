// Read or write one synced settings row for the throwaway CI account, from outside the app.
//
// The merge proof needs a second writer: a change made "on another device" while the phone holds its
// own copy. This signs in as the same account the emulator flow uses ($YQ_E2E_USER/$YQ_E2E_PASS, the
// credentials ci-account.mjs provisions for the job) and touches one key.
//
//   node scripts/sync-server.mjs set tasbihTarget 33
//   node scripts/sync-server.mjs get tasbihTarget
//
// Prints one JSON object: { ok, key, value }. The publishable key is the one that ships in the app
// bundle; Row Level Security is what protects the rows.
const URLBASE = process.env.YQ_SUPABASE_URL || 'https://hyzpqafzqhnabddbpsuh.supabase.co';
const KEY = process.env.YQ_SUPABASE_KEY || 'sb_publishable_xDPoBNzljXcavPzX6Cwxhg_klUiT3uy';
const DOMAIN = process.env.YQ_ALIAS_DOMAIN || 'users.yaqeen.app';

const [cmd, key, rawValue] = process.argv.slice(2);
const fail = (why) => {
  console.log(JSON.stringify({ ok: false, key: key ?? null, error: why }));
  process.exit(1);
};

const user = process.env.YQ_E2E_USER;
const pass = process.env.YQ_E2E_PASS;
if (!user || !pass) fail('no YQ_E2E_USER/YQ_E2E_PASS in the environment');
if (!key) fail('usage: sync-server.mjs set|get <key> [json value]');

const auth = await fetch(`${URLBASE}/auth/v1/token?grant_type=password`, {
  method: 'POST',
  headers: { apikey: KEY, 'content-type': 'application/json' },
  body: JSON.stringify({ email: `${user}@${DOMAIN}`, password: pass }),
});
const session = await auth.json().catch(() => ({}));
if (!auth.ok || !session.access_token) fail(`sign-in failed ${auth.status}`);
const token = session.access_token;
const uid = session.user?.id;
const headers = { apikey: KEY, authorization: `Bearer ${token}`, 'content-type': 'application/json' };

if (cmd === 'get') {
  const r = await fetch(`${URLBASE}/rest/v1/progress?select=key,value&key=eq.${encodeURIComponent(key)}`, { headers });
  const rows = await r.json().catch(() => null);
  if (!r.ok || !Array.isArray(rows)) fail(`read failed ${r.status}`);
  const row = rows[0];
  console.log(JSON.stringify({ ok: true, key, value: row ? row.value : null, present: !!row }));
  process.exit(0);
}

if (cmd === 'set') {
  if (rawValue === undefined) fail('set needs a value');
  let value;
  try {
    value = JSON.parse(rawValue);
  } catch {
    value = rawValue;
  }
  const r = await fetch(`${URLBASE}/rest/v1/progress`, {
    method: 'POST',
    headers: { ...headers, prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify([{ user_id: uid, key, value, updated_at: new Date().toISOString() }]),
  });
  const body = await r.json().catch(() => null);
  if (!r.ok) fail(`write failed ${r.status} ${JSON.stringify(body).slice(0, 200)}`);
  console.log(JSON.stringify({ ok: true, key, value }));
  process.exit(0);
}

fail(`unknown command ${cmd}`);
