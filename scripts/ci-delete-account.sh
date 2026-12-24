#!/bin/sh
# Delete one throwaway account by its credentials, without needing the app or a session in the WebView.
# Every pass that creates an account must be able to remove it on ANY exit, including failure and
# SIGTERM, which is why this takes username and password rather than relying on the app's session:
# the run that leaves an account behind is exactly the run whose app never signed in.
# Usage: ci-delete-account.sh <username> <password>
set -u
U="${1:?usage: ci-delete-account.sh <username> <password>}"
case "$U" in *@*) ;; *) U="$U@${YQ_ALIAS_DOMAIN:-users.yaqeen.app}" ;; esac
P="${2:?usage: ci-delete-account.sh <username> <password>}"
B="${YQ_SUPABASE_URL:-https://hyzpqafzqhnabddbpsuh.supabase.co}"
K="${YQ_SUPABASE_KEY:-sb_publishable_xDPoBNzljXcavPzX6Cwxhg_klUiT3uy}"
TOK=$(curl -s -X POST "$B/auth/v1/token?grant_type=password" -H "apikey: $K" -H 'content-type: application/json' \
  -d "$(printf '{"email":"%s","password":"%s"}' "$U" "$P")" | python3 -c 'import sys,json;print(json.load(sys.stdin).get("access_token",""))' 2>/dev/null)
if [ -z "$TOK" ]; then echo "ci-delete-account: $U has no session (already gone, or the password changed)"; exit 0; fi
RES=$(curl -s -X POST "$B/rest/v1/rpc/delete_my_account" -H "apikey: $K" -H "authorization: Bearer $TOK" \
  -H 'content-type: application/json' -d '{"p_confirm":"DELETE"}')
if [ "$RES" = "true" ]; then echo "ci-delete-account: $U deleted"; exit 0; fi
echo "ci-delete-account: $U NOT deleted: $RES"; exit 1
