#!/usr/bin/env bash
# Генерация отсутствующих секретов в корневом .env.
#
# Правила:
#   - .env создается из .env.example, если его нет;
#   - секреты генерируются только если они ПУСТЫЕ или отсутствуют;
#   - существующие значения никогда не перезаписываются.
#
# Использование:
#   bash infrastructure/scripts/generate-secrets.sh [.env]

set -euo pipefail

ENV_FILE="${1:-.env}"
EXAMPLE_FILE=".env.example"

if [ ! -f "$ENV_FILE" ]; then
  if [ -f "$EXAMPLE_FILE" ]; then
    cp "$EXAMPLE_FILE" "$ENV_FILE"
    echo "• Создан $ENV_FILE из $EXAMPLE_FILE"
  else
    echo "Ошибка: не найден ни $ENV_FILE, ни $EXAMPLE_FILE" >&2
    exit 1
  fi
fi

gen_hex() {
  openssl rand -hex "$1"
}

env_value() {
  # Значение переменной из .env (последнее вхождение, без кавычек).
  grep -E "^$1=" "$ENV_FILE" | tail -n 1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'\$//"
}

set_env_value() {
  # Перезаписывает пустое значение существующей переменной; отсутствующая
  # переменная добавляется в конец файла (awk ниже не добавляет строки сам).
  local key="$1" value="$2" tmp
  if ! grep -qE "^$1=" "$ENV_FILE"; then
    printf '%s=%s\n' "$key" "$value" >> "$ENV_FILE"
    return
  fi
  tmp=$(mktemp)
  awk -v k="$key" -v v="$value" '
    index($0, k "=") == 1 { print k "=" v; next }
    { print }
  ' "$ENV_FILE" > "$tmp"
  mv "$tmp" "$ENV_FILE"
}

ensure_secret() {
  local key="$1" bytes="$2"
  if [ -z "$(env_value "$key")" ]; then
    set_env_value "$key" "$(gen_hex "$bytes")"
    echo "• Сгенерирован $key"
  else
    echo "• $key уже задан — не трогаю"
  fi
}

ensure_secret POSTGRES_PASSWORD 16
ensure_secret JWT_SECRET 32
ensure_secret COOKIE_SECRET 32
ensure_secret ADMIN_PASSWORD 8
ensure_secret MEILISEARCH_MASTER_KEY 16
ensure_secret PAYMENT_DEMO_WEBHOOK_SECRET 32

# ── CMS Strapi (этап 7.3) ────────────────────────────────────────────
# Секреты генерируются даже при отключенной CMS (заполняются единожды,
# повторные запуски не ротируют); обязательность проверяет validate-env.mjs
# только при CMS_ENABLED=true. APP_KEYS — ровно 4 ключа через запятую.
ensure_secret CMS_DB_PASSWORD 16
ensure_secret CMS_ADMIN_PASSWORD 8
ensure_secret STRAPI_API_TOKEN_SALT 16
ensure_secret STRAPI_ADMIN_JWT_SECRET 16
ensure_secret STRAPI_TRANSFER_TOKEN_SALT 16
if [ -z "$(env_value STRAPI_APP_KEYS)" ]; then
  set_env_value STRAPI_APP_KEYS "$(gen_hex 16),$(gen_hex 16),$(gen_hex 16),$(gen_hex 16)"
  echo "• Сгенерирован STRAPI_APP_KEYS"
else
  echo "• STRAPI_APP_KEYS уже задан — не трогаю"
fi

echo "Секреты готовы."
