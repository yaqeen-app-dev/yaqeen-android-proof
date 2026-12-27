# Delete a harness account

A harness account (`zz.ci.*`) must be removable from outside the app. One was created on the production project and
could not be deleted, because the only deletion path was "sign in as the account in the app and press delete" - and its
credentials had already been destroyed.

**The prevention is the guard, not the tool.** What stranded that account was not a missing script: it was a shell with a
bad working directory, and an `rm` that ran anyway and destroyed the credentials before the deletion had been verified.
So: keep the credentials until the deletion is verified, and put `set -euo pipefail` on any destructive sequence. A tool
only cleans up after a failure the guard should have prevented.

The procedure below is proven, needs no key on any machine, and its evidence is the queries themselves.

## Where

Supabase dashboard → project `yaqeen` (`hyzpqafzqhnabddbpsuh`, main / PRODUCTION) → SQL Editor. No service-role key in a
repo, an Action, or a message.

## 1. Find, and prove there is exactly one row

```sql
select id, email, raw_user_meta_data->>'display_name' as name, created_at
from auth.users
where email ilike '%<fragment>%'
   or (raw_user_meta_data->>'display_name') like '%<name>%';
```

Read the result before going further. **Exactly one row, or stop.** A delete that reports success tells you it ran;
proving a single target tells you it was the right one. A real account is `<username>@users.yaqeen.app` and a harness
account is `zz.ci.<timestamp><n>@users.yaqeen.app` - if the row you are looking at is the first shape, you are about to
delete a person's account.

## 2. Delete by id, and return what went

```sql
with del as (delete from auth.users where id = '<id>'::uuid returning id, email)
select (select count(*) from del) as deleted,
       (select string_agg(id::text || ' ' || email, ', ') from del) as removed;
```

Expect `deleted = 1` and `removed` naming the id and email. `deleted = 0` means the id was wrong and nothing happened.

## 3. Verify absence in a separate query

```sql
select count(*) as still_there from auth.users
where id = '<id>'::uuid or email = '<email>';
```

`still_there = 0`. The delete's own response is not proof; a fresh lookup is.

## 4. Record it

The id, the email, the created timestamp, `deleted=1`, and `still_there=0`. Not «I deleted it».

## Why there is no script

One was written (`ci-delete-account.mjs`) and then deleted rather than kept unproven: it needs the service-role key in
the environment, nobody who may run it has that key, and **an unproven script that nobody may run is worse than no
script** - the next person finds it, assumes it works, and runs it against production at the moment they are already in
trouble. Its guards survive here as the written procedure: refuse a non-`zz.ci.*` target, prove a single match, delete by
id, verify separately, record the id.
