#!/usr/bin/env bash
set -euo pipefail
src="$(cd "$(dirname "$0")/../.." && pwd)"
export src
cd "$src/.."
{
 tr -d '\r' <qa_portable/run.sh | sed -n '1,/^node setup.mjs sql$/p'
 cat <<'RUN'
export GOTRUE_MAILER_AUTOCONFIRM=false GOTRUE_SMTP_HOST=127.0.0.1 GOTRUE_SMTP_PORT=59025
export GOTRUE_SMTP_ADMIN_EMAIL=sender@local.invalid GOTRUE_SMTP_SENDER_NAME=QA
export GOTRUE_MAILER_URLPATHS_CONFIRMATION=/verify API_EXTERNAL_URL=http://127.0.0.1:59991
export GOTRUE_URI_ALLOW_LIST=http://127.0.0.1:3000/v2/index.html
for sql in "$src"/supabase/candidates/{20261218,20261220}*.sql;do node ../role-tools/sql.mjs <"$sql";done
./auth serve >/dev/null 2>&1 & pids+=($!)
./postgrest >"$QA_DIR/rest.log" 2>&1 & pids+=($!)
export QA_ANON=sb_publishable_$(openssl rand -hex 24)
node proxy.mjs >"$QA_DIR/proxy.log" 2>&1 & pids+=($!)
for port in 59991/health 59992/;do curl -fsS --retry 4 --retry-connrefused "http://127.0.0.1:$port" >/dev/null;done
test -f "$QA_DIR/ready"
for pid in "${pids[@]}";do kill -0 "$pid";done
unset PGRST_JWT_SECRET GOTRUE_JWT_SECRET
node -e "require('fs').writeFileSync(process.env.RAP12_FIXTURE_FILE,JSON.stringify({environment:'local',apiUrl:'http://127.0.0.1:54321',baseUrl:'http://127.0.0.1:3000',anonKey:process.env.QA_ANON,actors:{}}))"
cd ../roles
test ! -e v2/v4-local-config.json
cp "$src"/v2/{*.js,*.css,index.html} v2/
cp "$src"/tests/e2e/{signup-mail-local,rap12-local-host}.mjs tests/e2e/
node tests/e2e/rap12-local-host.mjs >/dev/null 2>&1 & host=$!
pids+=($host)
curl -fsS --retry 3 --retry-connrefused http://127.0.0.1:3000/__rap12/ >/dev/null
kill -0 "$host"
for role in student parent; do node tests/e2e/signup-mail-local.mjs "$role"; done
RUN
} | bash -e
