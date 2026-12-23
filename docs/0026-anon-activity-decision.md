# 0026_anon_activity.sql: not applied, and why

The migration exists in the app repository at `c89331b` and **is not applied**. 1.1.8 does not need
it: the client stops calling `track_view` and `touch_last_seen` while signed out, so the two failed
requests per anonymous screen view are gone without it.

The owner's decision was to keep the counting that already exists, which is the signed-in counting,
and to change the marketing sentence instead. Anonymous counting was never requested, so the
anonymous grants in 0026 serve a case nobody asked for.

## The file as it stands is wrong, not merely risky

Found in the gate's review, and worth recording so it is never carried forward:

1. `track_view`'s anonymous branch inserts into `public.usage_daily`, the same table the signed-in
   path writes to. Anonymous hits would be mixed into real ones, and the file's own header comment
   claims the opposite.
2. The 500-label cap is a count followed by an insert, so two concurrent calls both pass it.
3. That same cap counts signed-in rows too, so a busy day silently switches anonymous counting off.
4. The caps bound what gets stored, not what gets spent: every request still runs the function, and
   an anonymous caller can drive any label to 200,000, which makes the numbers forgeable.
5. An unauthenticated write into a production table with no per-caller throttle is a spam surface.

## If it is ever revisited, this is the price

- a per-install random token as the throttle key, rather than a client address PostgREST cannot see
- atomic caps, not a read-then-upsert
- a whitelist of the app's own 142 screens instead of a shape check on the label
- a comment stating that `anon_daily` must never get a permissive read policy
- and a rate limit in front of the function before any grant, not after

`log_client_error` is the same question and the same answer: no anonymous write grant, so signed-out
errors do not reach the error log and the census covers signed-in users only.
