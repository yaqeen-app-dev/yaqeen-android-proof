# Rules for anything that selects rows to change or delete

Written 25 Dec 2026, after the `is_test` question. These hold for every script, sweep and check in this repo.

## 1. No sweep, script or check may key on `is_test`

`is_test` is our bookkeeping, not a property of the account. It is set by us on rows we created, and the only thing stopping a client from changing it is a `BEFORE UPDATE` trigger (`profiles_protect_role`) whose guard is skipped whenever `request.jwt.claims` is null — a direct connection, a definer function, or any path without a JWT. A stale or wrong flag would point a destructive action at a real user, and `is_test` is exactly the kind of flag that goes stale.

Measured on production 25 Dec 2026, so nobody re-derives it from assumptions:

- `authenticated` holds column `UPDATE` on seven `profiles` columns only: `age_range, family_name, first_name, gender, goal, is_muslim, name`. `is_test` is not among them.
- `profiles_protect_role` raises `is_test change not allowed` for any JWT role other than `service_role`.
- So the flag is not client-writable today — and the rule does not depend on that staying true.

Deleting accounts is a decision for the owner of the database, in words, each time. The 32 `is_test` accounts found on 25 Dec are recorded, not deleted.

## 2. Never select by domain or by pattern

Real accounts are `<username>@users.yaqeen.app`. The test accounts share that shape. Any selector built from an email pattern will eventually match a person.

## 3. Read the live database, not the migrations

Measured 25 Dec 2026: live grants on `progress`, `ideas`, `duas` and `profiles` do not match what the migrations write, and `pg_default_acl` today gives `anon`/`authenticated` only `MAINTAIN` on new `public` relations, which does not explain those grants either. Production privileges are therefore not reproducible from this repo, and a file review cannot say what a role can do. Query `information_schema.column_privileges` / `role_table_grants`, `pg_policies` and `pg_default_acl` before any claim about access.

## 4. Before deleting: list the in-flight runs

List the workflow runs and take the start time of the oldest one still running. Spare every account created after that time. If the run list cannot be read, delete nothing.

## 5. Read back in a fresh statement

`delete ... returning` with a count reports the pre-delete snapshot. Prove the delete with a new statement, and expect the numbers you wrote down before it ran.
