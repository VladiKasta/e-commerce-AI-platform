#!/usr/bin/env bash
# A fresh Compose project for every invocation. Never remove volumes or use the working project.
set -euo pipefail
cd "$(dirname "$0")/../.."
project="ecommerce-integration-$(date -u +%Y%m%d%H%M%S)-${RANDOM}"
compose=(docker compose -p "$project" -f docker-compose.yml -f docker-compose.test.yml --profile mailpit)
echo "Isolated test project: $project (volumes retained after exit)"
cleanup() {
  local result=$?
  if (( result != 0 )); then "${compose[@]}" logs --no-color --tail=80 medusa storefront || true; fi
  "${compose[@]}" down --remove-orphans
}
trap cleanup EXIT
export INTEGRATION_TEST_PROJECT="$project"
"${compose[@]}" up -d --wait postgres redis meilisearch mailpit
"${compose[@]}" run --rm --no-deps init
# Reproduce the two demo catalogue generations expected by the existing newest-sort assertion.
# Only this freshly created database is addressed; no working data is mounted or reset.
"${compose[@]}" exec -T postgres sh -ec 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d starter_integration' <<'SQL'
UPDATE product SET created_at = CASE
  WHEN handle IN ('longsliv-meduza', 'sumka-shopper-eko') THEN TIMESTAMPTZ '2026-01-02 00:00:00+00'
  ELSE TIMESTAMPTZ '2026-01-01 00:00:00+00'
END;
SQL
"${compose[@]}" run --rm --no-deps init pnpm search:reindex
"${compose[@]}" up -d --no-deps --wait medusa storefront
# exec uses the running Nuxt container: localhost:3000 and its cookies have the same origin.
"${compose[@]}" exec -T -e ADMIN_EMAIL -e ADMIN_PASSWORD -e MEILISEARCH_MASTER_KEY -e PAYMENT_DEMO_WEBHOOK_SECRET storefront sh -ec '
  . /server/test-config/.env
  export NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY="$MEDUSA_PUBLISHABLE_KEY"
  node tests/setup/verify-demo.mjs
  pnpm exec vitest run "$@"
' sh "$@"
