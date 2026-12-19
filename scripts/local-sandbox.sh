#!/usr/bin/env bash
set -euo pipefail

sandbox=$(mktemp -d /tmp/localllm-sandbox.XXXXXX)
postgres_bin=${SANDBOX_PG_BIN:-}
app_pid=''
ollama_pid=''
container=''
cluster_started=false

cleanup() {
  if [[ -n "$app_pid" ]]; then kill "$app_pid" 2>/dev/null || true; wait "$app_pid" 2>/dev/null || true; fi
  if [[ -n "$ollama_pid" ]]; then kill "$ollama_pid" 2>/dev/null || true; wait "$ollama_pid" 2>/dev/null || true; fi
  if [[ -n "$container" ]]; then docker rm -f "$container" >/dev/null || true; fi
  if "$cluster_started"; then "$postgres_bin/pg_ctl" -D "$sandbox/db" -m fast -w stop >/dev/null || true; fi
  rm -rf -- "$sandbox"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

free_port() {
  node -e 'const s = require("node:net").createServer(); s.listen(0, "127.0.0.1", () => { console.log(s.address().port); s.close(); });'
}

if [[ -z "$postgres_bin" && -x /Applications/Postgres.app/Contents/Versions/latest/bin/initdb ]]; then
  postgres_bin=/Applications/Postgres.app/Contents/Versions/latest/bin
fi
password=$(node -e 'console.log(require("node:crypto").randomBytes(18).toString("hex"))')
postgres_port=$(free_port)
export DATABASE_URL="postgresql://sandbox_owner:$password@127.0.0.1:$postgres_port/localllm_sandbox"

if [[ -n "$postgres_bin" && "${SANDBOX_USE_DOCKER:-0}" != 1 ]]; then
  umask 077
  printf '%s\n' "$password" > "$sandbox/password"
  "$postgres_bin/initdb" -D "$sandbox/db" -U sandbox_owner --auth=scram-sha-256 --pwfile="$sandbox/password" --no-locale -E UTF8 > "$sandbox/init.log" 2>&1 || { cat "$sandbox/init.log"; exit 1; }
  "$postgres_bin/pg_ctl" -D "$sandbox/db" -l "$sandbox/postgres.log" -o "-h 127.0.0.1 -p $postgres_port -k $sandbox" -w start >/dev/null || { cat "$sandbox/postgres.log"; exit 1; }
  cluster_started=true
  PGPASSWORD="$password" "$postgres_bin/createdb" -h 127.0.0.1 -p "$postgres_port" -U sandbox_owner localllm_sandbox
else
  container=$(docker run --rm -d -p "127.0.0.1:$postgres_port:5432" \
    -e "POSTGRES_PASSWORD=$password" -e POSTGRES_USER=sandbox_owner -e POSTGRES_DB=localllm_sandbox pgvector/pgvector:pg19)
fi

node --input-type=module <<'NODE'
import pg from 'pg';
import { setTimeout as delay } from 'node:timers/promises';
for (let attempt = 0; ; attempt++) {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 1_000 });
  try {
    await client.connect();
    await client.query('CREATE EXTENSION vector');
    break;
  } catch (error) {
    if (attempt >= 59 || !['ECONNREFUSED', '57P03'].includes(error.code)) throw error;
  } finally {
    await client.end().catch(() => {});
  }
  await delay(500);
}
NODE
npm run db:migrate

export OLLAMA_BASE_URL=${OLLAMA_BASE_URL:-http://127.0.0.1:11434}
if [[ "${SANDBOX_FAKE_OLLAMA:-0}" == 1 ]]; then
  export OLLAMA_BASE_URL="http://127.0.0.1:$(free_port)"
  node scripts/test/fake-ollama.mjs > "$sandbox/ollama.log" 2>&1 &
  ollama_pid=$!
fi

app_port=$(free_port)
export SANDBOX_APP_URL="http://127.0.0.1:$app_port"
export NEXT_TELEMETRY_DISABLED=1
./node_modules/.bin/next start --hostname 127.0.0.1 --port "$app_port" > "$sandbox/app.log" 2>&1 &
app_pid=$!
for ((attempt = 0; attempt < 40; attempt++)); do
  if curl --noproxy '*' -fsS --max-time 3 "$SANDBOX_APP_URL/api/health" >/dev/null 2>&1; then
    "$@"
    exit
  fi
  kill -0 "$app_pid" 2>/dev/null || break
  sleep .25
done
cat "$sandbox/app.log" >&2
if [[ -s "$sandbox/ollama.log" ]]; then cat "$sandbox/ollama.log" >&2; fi
echo 'Local sandbox did not become healthy. Verify pgvector, Ollama, and the Next.js production build.' >&2
exit 1
