// Marks a harness account is_test on the server, so a database-side count cannot swallow it. The account
// sets the flag on its own profile row (RLS allows it, checked against the live project), so no service
// key is needed. The app itself never reads is_test.
//   node scripts/mark-test-account.mjs --user <username> --pass <password>
const BASE = process.env.YQ_SUPABASE_URL || 'https://hyzpqafzqhnabddbpsuh.supabase.co';
const KEY = process.env.YQ_SUPABASE_KEY || 'sb_publishable_xDPoBNzljXcavPzX6Cwxhg_klUiT3uy';
const DOMAIN = process.env.YQ_ALIAS_DOMAIN || 'users.yaqeen.app';
const argv = process.argv.slice(2);
const arg = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const user = arg('--user'), pass = arg('--pass');
if (!user || !pass) { console.error('usage: --user <username> --pass <password>'); process.exit(2); }
const email = user.includes('@') ? user : `${user}@${DOMAIN}`;
const tok = await (await fetch(`${BASE}/auth/v1/token?grant_type=password`, {
  method: 'POST', headers: { apikey: KEY, 'content-type': 'application/json' }, body: JSON.stringify({ email, password: pass }),
})).json();
if (!tok.access_token) { console.error('sign-in failed: ' + JSON.stringify(tok).slice(0, 200)); process.exit(1); }
const H = { apikey: KEY, authorization: `Bearer ${tok.access_token}`, 'content-type': 'application/json' };
const r = await fetch(`${BASE}/rest/v1/profiles?id=eq.${tok.user.id}`, { method: 'PATCH', headers: { ...H, Prefer: 'return=representation' }, body: JSON.stringify({ is_test: true }) });
const body = await r.json().catch(() => []);
const row = Array.isArray(body) && body[0] ? { is_test: body[0].is_test } : { is_test: null };
console.log(JSON.stringify({ account: user, status: r.status, ...row }));
if (!(r.ok && row.is_test === true)) process.exit(1);
