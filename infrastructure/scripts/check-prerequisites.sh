#!/usr/bin/env bash
# Проверка предварительных требований хост-машины.
#
# Для запуска проекта нужны: make, Docker (compose v2), Node.js≥22.23.4, openssl и curl.
# PostgreSQL, Redis, Meilisearch и pnpm устанавливать не требуется; Node.js нужен операторским командам —
# все сервисы работают в Docker.

set -euo pipefail

fail() {
  echo "✗ $1" >&2
  exit 1
}

ok() {
  echo "✓ $1"
}

command -v node >/dev/null 2>&1 || fail "Node.js >=22.23.4 необходим для безопасных операторских команд"
node -e 'const [major,minor,patch]=process.versions.node.split(".").map(Number);if(major<22||(major===22&&(minor<23||(minor===23&&patch<4))))process.exit(1)' || fail "Node.js >=22.23.4 необходим"
command -v docker >/dev/null 2>&1 || fail "Docker не установлен (https://docs.docker.com/get-docker/)"
docker info >/dev/null 2>&1 || fail "Docker daemon не запущен. Запустите Docker Desktop или `systemctl start docker`"
docker compose version >/dev/null 2>&1 || fail "docker compose (v2) недоступен"
command -v openssl >/dev/null 2>&1 || fail "openssl не найден"
command -v curl >/dev/null 2>&1 || fail "curl не найден"

[ -f .env ] || [ -f .env.example ] || fail "Не найден .env или .env.example в корне проекта"

ok "Docker $(docker --version | grep -oE '[0-9]+\.[0-9]+\.[0-9]+')"
ok "Docker Compose $(docker compose version --short)"
ok "openssl и curl доступны"
