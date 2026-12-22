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

# Флаги --profile для команд up/dev, запускающих ПОЛНЫЙ стек: перечисление
# опционального сервиса в аргументах up ограничивало бы запуск только им и
# его зависимостями (make up при MAILPIT_ENABLED=true поднимал только
# mailpit, не поднимая остальной остановленный стек). Перенесено из
# archive/strapi-experiment (исправление этапа 7.3) без CMS-части.
MAILPIT_PROFILE := $(shell test "$$(grep -E '^MAILPIT_ENABLED=true' .env 2>/dev/null | head -1)" = "MAILPIT_ENABLED=true" && echo --profile mailpit)
PROFILES := $(MAILPIT_PROFILE)

.PHONY: help install install-prod admin-create admin-list admin-password admin-email admin-remove init up down dev build logs status migrate seed lint typecheck test search-init search-reindex search-status search-reconcile search-logs backup restore

help: ## Показать список команд
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) \
		| awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}'

# ── Основной сценарий запуска ───────────────────────────────────────────────

install: ## Интерактивная установка без пароля в .env (Node.js требуется на хосте)
	@node $(SCRIPTS)/operator.mjs install $(INSTALL_FLAGS)

install-prod: ## Первая production-установка в чистой копии (DNS и TLS готовы)
	@node $(SCRIPTS)/install-production.mjs $(INSTALL_FLAGS)

init: install ## Совместимый alias make install

admin-create: ## Создать администратора (пароль скрыт, передается через stdin)
	@node $(SCRIPTS)/operator.mjs create $(ADMIN_FLAGS)

admin-list: ## Список администраторов через штатный User Module
	@node $(SCRIPTS)/operator.mjs list $(ADMIN_FLAGS)

admin-password: ## Сменить/восстановить пароль без SMTP через Auth Module
	@node $(SCRIPTS)/operator.mjs password $(ADMIN_FLAGS)

admin-email: ## Безопасная замена учетной записи на новый email
	@node $(SCRIPTS)/operator.mjs email $(ADMIN_FLAGS)

admin-remove: ## Удалить администратора с подтверждением (кроме последнего)
	@node $(SCRIPTS)/operator.mjs remove $(ADMIN_FLAGS)

# ── Управление стеком ────────────────────────────────────────────────────────

up: ## Запустить все сервисы в фоне (после make init)
	@docker compose $(PROFILES) up -d --build --renew-anon-volumes --wait
	@bash $(SCRIPTS)/status.sh --wait

down: ## Остановить все сервисы (данные и volumes сохраняются)
	# Флаг профиля обязателен: без него docker compose down не останавливает
	# сервисы неактивного профиля (mailpit продолжал бы работать после down).
	@docker compose --profile mailpit down

dev: ## Запустить все сервисы в foreground с логами (hot reload)
	@docker compose $(PROFILES) up --build --renew-anon-volumes

build: ## Пересобрать Docker-образы backend и storefront
	@docker compose build medusa storefront

logs: ## Показать логи всех сервисов (Ctrl+C для выхода)
	@docker compose logs -f --tail=100

status: ## Проверить доступность всех сервисов
	@bash $(SCRIPTS)/status.sh

# ── Обслуживание данных ──────────────────────────────────────────────────────
# Миграции/seed/backup не удаляют volumes. Restore заменяет файлы только после подтверждения.

migrate: ## Применить миграции Medusa (включая поисковые индексы)
	@docker compose run --rm init sh /server/infrastructure/scripts/init.sh migrate

seed: ## Запустить seed-скрипт (магазин, регион, канал, ключ, демо-товары)
	@docker compose run --rm init sh /server/infrastructure/scripts/init.sh seed

backup: ## Создать зашифрованную резервную копию (см. docs/backup.md)
	@node $(SCRIPTS)/backup.mjs

restore: ## Восстановить бэкап в пустую БД (интерактивно; docs/backup.md)
	@node $(SCRIPTS)/restore.mjs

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

test: ## Полный набор unit + integration в новом изолированном demo-магазине
	@bash $(SCRIPTS)/test-isolated.sh

.PHONY: test-sdk test-unit notification-status notification-retry notification-retention-dry-run notification-retention-apply

test-unit: ## Unit-тесты без backend и интеграционных мутаций
	@docker compose run --rm --no-deps storefront pnpm test:unit

test-sdk: ## SDK integration в новом изолированном demo-магазине
	@bash $(SCRIPTS)/test-isolated.sh tests/integration/private-sdk.spec.ts tests/integration/public-sdk.spec.ts tests/integration/content-sdk.spec.ts

notification-retention-dry-run: ## Retention: безопасный расчет кандидатов без изменения БД
	@node $(SCRIPTS)/notifications.mjs retention-dry-run

notification-retention-apply: ## Retention: ручное применение с явным JSON acknowledgement через stdin
	@node $(SCRIPTS)/notifications.mjs retention-apply

notification-status: ## Безопасная сводка уведомлений без email/token/body
	@node $(SCRIPTS)/notifications.mjs status

notification-retry: ## Явный повтор выбранного failure после исправления SMTP (JSON stdin)
	@node $(SCRIPTS)/notifications.mjs retry

backup-admin: ## Запустить узкий host executor существующего backup CLI
	@node $(SCRIPTS)/backup-admin.mjs
