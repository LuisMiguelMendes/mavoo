#!/usr/bin/env bash
# Testa migrations + RLS em um Postgres local (NÃO toca no Supabase real).
# Requisitos: um servidor PostgreSQL 15+ acessível e o psql.
# Uso:  PGHOST=localhost PGPORT=5432 PGUSER=postgres ./scripts/test-db.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB="rls_test_$$"
cleanup() { dropdb --if-exists "$DB" >/dev/null 2>&1 || true; }
trap cleanup EXIT
createdb "$DB"
export PGDATABASE="$DB"
psql -v ON_ERROR_STOP=1 -q -f scripts/test-db-stub.sql
for f in supabase/migrations/*.sql; do
  echo "→ aplicando $f"
  psql -v ON_ERROR_STOP=1 -q -f "$f"
done
output=$(psql -v ON_ERROR_STOP=1 -f supabase/tests/01_rls_test.sql 2>&1) || {
  printf '%s\n' "$output"
  exit 1
}
printf '%s\n' "$output" | grep -E '^(ok |not ok |1\.\.|psql:.*ERROR|ERROR)' || true
if printf '%s\n' "$output" | grep -q '^not ok '; then
  exit 1
fi
