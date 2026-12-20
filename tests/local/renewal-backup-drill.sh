#!/usr/bin/env bash
# WSL only, using the same disposable PostgreSQL/GoTrue kit as the role tests.
set -euo pipefail
src="$(cd "$(dirname "$0")/../.." && pwd)"
export src
cd "$src/.."
test -f qa_portable/run.sh
test -f "$HOME/tutor-qa-1218/role-tools/sql.mjs"
grep -q '^node setup.mjs sql$' <(tr -d '\r' < qa_portable/run.sh)
{
 tr -d '\r' < qa_portable/run.sh | sed -n '1,/^node setup.mjs sql$/p'
 cat <<'DRILL'
for f in "$src"/supabase/candidates/20261218*.sql "$src"/supabase/candidates/20261220*.sql "$src"/tests/{free-two,renewal,booking,digest,mail,journey}-isolated.sql; do
 echo "$(basename "$f")"
 node ../role-tools/sql.mjs < "$f"
done
node "$src"/tests/local/renewal-backup-drill.mjs
DRILL
} | bash -e
