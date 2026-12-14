#!/usr/bin/env bash
# A fresh Compose project for every invocation. Never remove volumes or use the working project.
set -euo pipefail
cd "$(dirname "$0")/../.."
project="ecommerce-integration-$(date -u +%Y%m%d%H%M%S)-${RANDOM}"
# Per-run credentials never reuse the working store's secrets or operator account.
# Exported only to this process tree; never written to the working .env or logs.
random_secret() { openssl rand -hex 32; }
export POSTGRES_USER=starter_integration
export POSTGRES_PASSWORD="$(random_secret)"
export POSTGRES_HOST=postgres
export POSTGRES_DB=starter_integration
export ADMIN_EMAIL="admin-${project}@example.test"
export ADMIN_PASSWORD="$(random_secret)"
export MEILISEARCH_MASTER_KEY="$(random_secret)"
export JWT_SECRET="$(random_secret)"
export COOKIE_SECRET="$(random_secret)"
export NUXT_SESSION_PASSWORD="$(random_secret)"
export PAYMENT_DEMO_WEBHOOK_SECRET="$(random_secret)"
export MEDUSA_PUBLISHABLE_KEY=''
export BACKUP_ADMIN_ENABLED=false
export BACKUP_ADMIN_USER_IDS=''
export BACKUP_RUNNER_URL=''
export BACKUP_RUNNER_TOKEN=''
compose=(docker compose -p "$project" -f docker-compose.yml -f docker-compose.test.yml --profile mailpit)
if [ "${NOTIFICATION_OUTAGE_ACCEPTANCE:-false}" = true ] || [ "${NOTIFICATION_RETENTION_ACCEPTANCE:-false}" = true ]; then compose+=(-f docker-compose.notifications-test.yml); fi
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
# Admin password travels only through stdin, never Compose configuration or argv.
printf '{"action":"bootstrap","email":"%s","password":"%s"}' "$ADMIN_EMAIL" "$ADMIN_PASSWORD" | "${compose[@]}" run --rm -T --no-deps init pnpm exec medusa exec ./src/scripts/manage-admin.ts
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
if [ "${NOTIFICATION_OUTAGE_ACCEPTANCE:-false}" = true ] || [ "${NOTIFICATION_RETENTION_ACCEPTANCE:-false}" = true ]; then
  "${compose[@]}" exec -T -d storefront node tests/fixtures/notification-smtp.mjs
  printf '{"email":"%s","password":"%s"}' "$ADMIN_EMAIL" "$ADMIN_PASSWORD" | "${compose[@]}" exec -T -e SDK_TEST_ENV=isolated -e NOTIFICATION_RETENTION_ACCEPTANCE="${NOTIFICATION_RETENTION_ACCEPTANCE:-false}" medusa pnpm exec medusa exec ./src/scripts/notification-acceptance.ts
  exit
fi
# exec uses the running Nuxt container: localhost:3000 and its cookies have the same origin.
"${compose[@]}" exec -T -e ADMIN_EMAIL -e ADMIN_PASSWORD -e MEILISEARCH_MASTER_KEY -e PAYMENT_DEMO_WEBHOOK_SECRET -e JWT_SECRET -e NUXT_SESSION_PASSWORD storefront sh -ec '
  . /server/test-config/.env
  export NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY="$MEDUSA_PUBLISHABLE_KEY"
  node tests/setup/verify-demo.mjs
  pnpm exec vitest run "$@"
' sh "$@"
