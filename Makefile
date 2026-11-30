# ============================================================================
# eCommerce Starter Kit — команды управления
# ============================================================================
# Полное описание проекта: README.md
# Переменные окружения:    .env.example и docs/configuration.md
# Установка с нуля:         docs/installation.md

.DEFAULT_GOAL := help
SHELL := /bin/bash
.SILENT:

SCRIPTS := infrastructure/scripts

# Этап 5.2.3: Mailpit (локальный SMTP-ящик) запускается командами ниже только
# при MAILPIT_ENABLED=true в корневом .env (profile compose; в production — false).
MAILPIT := $(shell test "$$(grep -E '^MAILPIT_ENABLED=true' .env 2>/dev/null | head -1)" = "MAILPIT_ENABLED=true" && echo mailpit)

# Этап 7.3: опциональная CMS Strapi 5 CE (profile cms) — сервисы запускаются
# только при CMS_ENABLED=true в корневом .env. Перечисление strapi в списке
# сервисов автоматически активирует профиль cms и тянет зависимость cms-init.
CMS := $(shell test "$$(grep -E '^CMS_ENABLED=true' .env 2>/dev/null | head -1)" = "CMS_ENABLED=true" && echo strapi)

# Флаги --profile для команд up/dev, запускающих ПОЛНЫЙ стек: перечисление
# опционального сервиса в аргументах up ограничило бы запуск только им и его
# зависимостями (проверено живьем, этап 7.3 — до этого make up при
# MAILPIT_ENABLED=true поднимал только mailpit, не поднимая остальной стек).
MAILPIT_PROFILE := $(shell test "$$(grep -E '^MAILPIT_ENABLED=true' .env 2>/dev/null | head -1)" = "MAILPIT_ENABLED=true" && echo --profile mailpit)
CMS_PROFILE := $(shell test "$$(grep -E '^CMS_ENABLED=true' .env 2>/dev/null | head -1)" = "CMS_ENABLED=true" && echo --profile cms)
PROFILES := $(MAILPIT_PROFILE) $(CMS_PROFILE)

.PHONY: help init up down dev build logs status migrate seed lint typecheck test search-init search-reindex search-status search-reconcile search-logs

help: ## Показать список команд
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) \
		| awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}'

# ── Основной сценарий запуска ───────────────────────────────────────────────

init: ## Полная инициализация с нуля (проверки, секреты, миграции, seed, запуск)
	@bash $(SCRIPTS)/check-prerequisites.sh
	@bash $(SCRIPTS)/generate-secrets.sh
	@if command -v node >/dev/null 2>&1; then \
		node $(SCRIPTS)/validate-env.mjs || exit 1; \
	fi
	@docker compose up -d postgres redis meilisearch $(MAILPIT) --wait
	@docker compose build medusa storefront $(CMS)
	@echo "==> Инициализация базы данных (идемпотентно)"
	@docker compose run --rm init
	@docker compose up -d --no-deps --renew-anon-volumes --wait medusa storefront
ifneq ($(CMS),)
	@echo "==> Инициализация CMS: изолированная БД Strapi + запуск Strapi (идемпотентно)"
	@docker compose --profile cms up -d --wait strapi
endif
	@bash $(SCRIPTS)/status.sh --wait
	@echo ""
	@echo "Готово. Medusa Admin: http://localhost:$$(grep -E '^MEDUSA_PORT=' .env | cut -d= -f2)/app"
	@echo "Логин администратора хранится в .env (ADMIN_EMAIL / ADMIN_PASSWORD)."
ifneq ($(MAILPIT),)
	@echo "Mailpit (email-тестирование): http://localhost:$$(grep -E '^MAILPIT_UI_PORT=' .env | cut -d= -f2 || echo 8025)"
endif
ifneq ($(CMS),)
	@echo "Strapi Admin (CMS): http://localhost:$$(grep -E '^STRAPI_PORT=' .env | cut -d= -f2 || echo 1337)/admin"
	@echo "Логин CMS хранится в .env (CMS_ADMIN_EMAIL / CMS_ADMIN_PASSWORD)."
endif

# ── Управление стеком ────────────────────────────────────────────────────────

up: ## Запустить все сервисы в фоне (после make init)
	@docker compose $(PROFILES) up -d --build --renew-anon-volumes --wait
	@bash $(SCRIPTS)/status.sh --wait

down: ## Остановить все сервисы (данные и volumes сохраняются)
	# Флаги профилей обязательны: без них docker compose down не останавливает
	# сервисы неактивных профилей (mailpit/strapi продолжали бы работать).
	@docker compose --profile mailpit --profile cms down

dev: ## Запустить все сервисы в foreground с логами (hot reload)
	@docker compose $(PROFILES) up --build --renew-anon-volumes

build: ## Пересобрать Docker-образы backend, storefront и (при CMS_ENABLED=true) cms
	@docker compose build medusa storefront $(CMS)

logs: ## Показать логи всех сервисов (Ctrl+C для выхода)
	@docker compose logs -f --tail=100

status: ## Проверить доступность всех сервисов
	@bash $(SCRIPTS)/status.sh

# ── Обслуживание данных ──────────────────────────────────────────────────────
# Все команды идемпотентны и безопасны: данные и volumes не удаляются.

migrate: ## Применить миграции Medusa (включая поисковые индексы)
	@docker compose run --rm init sh /server/infrastructure/scripts/init.sh migrate

seed: ## Запустить seed-скрипт (магазин, регион, канал, ключ, демо-товары)
	@docker compose run --rm init sh /server/infrastructure/scripts/init.sh seed

# ── Поиск (Meilisearch) ─────────────────────────────────────────────────────
# Команды работают с включенным стеком (make up). Все операции идемпотентны:
# данные каталога не удаляются, повторный запуск безопасен.

search-init: ## Инициализация поиска: индексы, настройки, первоначальная индексация
	@docker compose exec -T medusa sh -c "cd /server/backend && ./node_modules/.bin/medusa exec ./src/scripts/search-init.ts"

search-reindex: ## Полная переиндексация каталога (атомарная замена версии индекса)
	@docker compose exec -T medusa sh -c "cd /server/backend && ./node_modules/.bin/medusa exec ./src/scripts/search-reindex.ts"

search-status: ## Статус поиска: здоровье, индексы, счетчики, проверка API
	@docker compose exec -T medusa sh -c "cd /server/backend && ./node_modules/.bin/medusa exec ./src/scripts/search-status.ts"

search-reconcile: ## Сверка индекса с PostgreSQL: точечный ремонт расхождений
	@docker compose exec -T medusa sh -c "cd /server/backend && ./node_modules/.bin/medusa exec ./src/scripts/search-reconcile.ts"

search-logs: ## Логи Meilisearch (Ctrl+C для выхода)
	@docker compose logs -f --tail=100 meilisearch

# ── Проверки качества ────────────────────────────────────────────────────────
# Запускаются внутри Docker — Node.js и pnpm на хосте не требуются.

lint: ## Линтинг backend (medusa lint) и storefront (eslint)
	@docker compose run --rm --no-deps init sh /server/infrastructure/scripts/init.sh lint
	@docker compose run --rm --no-deps storefront pnpm lint

typecheck: ## Проверка типов backend (tsc) и storefront (vue-tsc)
	@docker compose run --rm --no-deps init sh /server/infrastructure/scripts/init.sh typecheck
	@docker compose run --rm --no-deps storefront pnpm typecheck

test: ## Автотесты storefront: unit + интеграционные на живой Medusa
	# Этап 6.5: защита от случайного запуска разрушающих тестов на production —
	# интеграционные тесты создают заказы/письма и изменяют складские остатки
	# того магазина, на который указывает корневой .env.
	@if grep -qE '^NODE_ENV=production' .env 2>/dev/null; then \
		echo "ОШИБКА: make test запрещен при NODE_ENV=production в .env."; \
		echo "Интеграционные тесты создают заказы, письма и списывают складские остатки."; \
		exit 1; \
	fi
	@test -n "$(MAILPIT)" && docker compose up -d --wait mailpit >/dev/null 2>&1 || true
	@docker compose run --rm --no-deps -e ADMIN_EMAIL -e ADMIN_PASSWORD -e MEILISEARCH_HOST -e MEILISEARCH_MASTER_KEY -e MAILPIT_HOST=$${MAILPIT_HOST:-http://mailpit:8025} -e PAYMENT_DEMO_WEBHOOK_SECRET storefront pnpm test
