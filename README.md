# eCommerce Starter Kit

В колокольчике Medusa Admin можно удалить одно личное уведомление или очистить личную ленту. Файлы экспорта остаются в хранилище до плановой очистки CSV старше 30 дней. [Контракт удаления](docs/api.md#удаление-личных-уведомлений-admin).

**Storefront Feature Freeze · 14.12.2026.** [Матрица приёмки и блокеры V1](docs/storefront-acceptance.md) · [Примеры всех 32 composables](docs/composables.md). Публичные [маршруты Nitro](docs/api.md) `/robots.txt` и `/sitemap.xml` используют origin витрины. Перед развёртыванием проверьте NUXT_PUBLIC_SITE_URL. Эксплуатационная приёмка 8.5 открыта.

Переиспользуемый технический фундамент для быстрого создания и развертывания интернет-магазинов: готовый коммерческий бэкенд на **Medusa v2**, SSR-витрина на **Nuxt 4** и вся необходимая инфраструктура в Docker.

В каталоге и поиске числовые характеристики фильтруются по полям «От» и «До». Пример для демоданных — `/catalog?filter[rating]=4.1..4.3`. [Правила фильтрации](docs/filters.md).

Проект позволяет frontend-разработчику за несколько минут получить рабочий бэкенд с документированным API, демо-каталогом и админкой — и сосредоточиться на дизайне storefront.

Корзина использует прежний защищенный Nitro BFF: суммы позиций запрашиваются у Medusa, cart id остается в HttpOnly session. Каталог/поиск различают полное `pagination.total` и доступное окно `pagination.accessibleTotal`; страницы строятся по доступному окну без изменения лимитов индекса. Текущая приемка — [docs/storefront.md](docs/storefront.md).

## Технологический стек

Авторизация витрины: `/login`, `/register`, `/reset-password`, защищённый `/account`; только существующий Nitro BFF и HttpOnly session. Восстановление пароля читает пустой ответ Medusa HTTP201 как text/plain по штатному SDK-контракту. Checkout доступен до оплаты/создания заказа; подробные результаты приёмки — [docs/storefront.md](docs/storefront.md).

| Технология | Версия (зафиксирована) | Назначение |
|---|---|---|
| Medusa | 2.23.0 | Коммерческий бэкенд: Store API, Admin API, Medusa Admin |
| Nuxt | 4.7.0 | SSR-витрина (Vue 3.5, TypeScript strict) |
| PostgreSQL | 17.12 (alpine) | База данных |
| Redis | 8.8.4 (alpine) | Сессии, кэш, шина событий, движок workflows |
| Meilisearch | 1.58.0 | Полнотекстовый поиск и фасетная фильтрация (официальный Search Module Medusa) |
| Mailpit | 1.27.1 | Локальный SMTP-ящик: email-уведомления в разработке и тестах (UI только на 127.0.0.1) |
| Node.js (Docker) | 24.22.3 (alpine3.24) | Среда выполнения backend и storefront |
| Tailwind CSS | 4.3.5 | Стили витрины |
| pnpm | 12.23.0 | Менеджер пакетов (monorepo workspace) |

## Системные требования

На хост-машине нужны только:

- **Docker** (с `docker compose` v2) — [установка](https://docs.docker.com/get-docker/)
- **GNU make**
- **openssl**, **curl**

PostgreSQL, Redis, Meilisearch и pnpm на хосте не требуются. Для безопасных install/admin команд требуется Node.js≥22.23.4; приложения работают в Docker.

## Быстрый старт

Для первой production-установки в отдельной чистой копии: `make install-prod`. Заранее подготовьте DNS двух доменов, сертификат `tls/fullchain.pem` и приватный ключ `tls/privkey.pem` (0600). Команда создаёт новый корневой `.env`, устанавливает standalone production Compose, собирает приложения и продолжает прерванные шаги. Это отдельный сценарий от dev-установки ниже. Подготовка VPS, ограничения и обслуживание — [production.md](docs/production.md#установка-одной-командой).

```bash
make install
```

Команда сама: проверит окружение, сгенерирует отсутствующие секреты, запустит инфраструктуру, применит миграции Medusa, выполнит идемпотентный seed (магазин, регион «Россия», RUB, канал продаж, склад, способы доставки, publishable API key; без демо-товаров по умолчанию), создаст администратора и запустит бэкенд с витриной.

Без Makefile: `node infrastructure/scripts/operator.mjs install`. Пароль вводится скрыто и не сохраняется в .env. Подробности/автоматизация — [docs/INSTALL.md](docs/INSTALL.md).

## Адреса сервисов

| Сервис | URL | Доступность |
|---|---|---|
| Storefront (Nuxt, SSR) | <http://localhost:3000> | публичный |
| Medusa API | <http://localhost:9000> | публичный |
| Medusa Admin | <http://localhost:9000/app> | публичный (вход по учетной записи, созданной при установке) |
| Health check | <http://localhost:9000/health> | публичный |
| Mailpit (email-тестирование) | <http://localhost:8025> | только 127.0.0.1 хоста (`MAILPIT_ENABLED=false` в production) |
| PostgreSQL, Redis, Meilisearch | только внутри Docker-сети | наружу не публикуются |

## Доступ к Medusa Admin

1. Откройте <http://localhost:9000/app>.
2. Используйте email и пароль, введенные в `make install`. Пароль не хранится в `.env`.
3. Управление и восстановление без SMTP: `make admin-list`, `make admin-password`; [инструкция](docs/admin-accounts.md).

## Команды управления

```bash
make install   # интерактивная resumable установка без Admin password в .env
make up        # запустить все сервисы в фоне
make down      # остановить (данные и volumes сохраняются)
make dev       # запуск в foreground с логами (hot reload backend + storefront)
make build     # пересобрать Docker-образы
make logs      # логи всех сервисов
make status    # проверить доступность всех сервисов
make migrate   # применить миграции Medusa
make seed      # повторно выполнить seed (идемпотентен)
make lint      # линтинг backend (medusa lint) и storefront (eslint)
make typecheck  # проверка типов backend (tsc) и storefront (vue-tsc)
make test      # unit + integration в новом изолированном demo-магазине
make search-init      # инициализация поиска: индексы, настройки, первичная индексация
make search-reindex   # полная переиндексация (новая версия индекса + атомарное переключение)
make search-status    # здоровье поиска, версии индекса, счетчики документов
make search-reconcile # сверка индекса с PostgreSQL, точечный ремонт расхождений
```

`lint`, `typecheck` и `test` выполняются внутри Docker — Node.js на хосте не нужен. Повторный запуск любой команды не удаляет данные и не создает дубликаты.

## Что уже работает

- Автоматическая инициализация всего стека одной командой, включая publishable API key и администратора.
- Идемпотентный seed: магазин «Demo Store», регион «Россия» (валюта RUB), канал продаж, склад, три демонстрационных способа доставки (самовывоз 0 ₽ для Москвы, курьерская 500 ₽ — бесплатная при заказе от 5000 ₽, экспресс 990 ₽), демонстрационные способы оплаты (`pp_cod_cash`, `pp_demo_online`; служебный `pp_system_default` покупателю не предлагается).
- Демо-каталог: 3 категории, 10 товаров (28 вариантов) с ценами в рублях и остатками, включая товары без наличия; 6 характеристик с 51 допустимым значением и привязками к категориям.
- **Поиск и фасетная фильтрация (этап 3)**: Meilisearch через официальный Search Module Medusa — версионированные индексы с атомарным переключением, автоматическая индексация по событиям (товары/варианты/цены/остатки/характеристики, ~1–2 с), периодическая сверка с PostgreSQL и точечный ремонт (scheduled job + `make search-reconcile`).
- **Store API каталога/поиска**: `GET /store/catalog` (товары + фасеты с точными счетчиками уникальных товаров + точная пагинация одним запросом), `GET /store/search` (полнотекстовый поиск с опечатками и поиском по артикулу), `GET /store/search/suggestions` (typeahead). Вариант-ориентированная фильтрация, OR внутри фильтра / AND между фильтрами, disjunctive-пересчет фасетов.
- **Характеристики товаров (модуль catalog_attributes)**: Admin API (CRUD, допустимые значения, привязки к категориям с наследованием в подкатегориях, значения товаров) и Medusa Admin UI — раздел «Характеристики», настройки фильтрации, виджет на карточке товара.
- **Типизированный Commerce Client** (этап 2): `useCommerce()` поверх официального Medusa JS SDK — товары, категории, коллекции, регионы; региональные рассчитанные цены, пагинация, таймаут, отмена запросов, единая обработка ошибок.
- **Информационный контент: два источника через единый контракт (этапы 7.2–7.9, этап 7 завершен)**: CMS-независимые DTO и server-only контракт `ContentSource` (9 методов) с двумя равноправными источниками — **локальный** (Markdown/JSON в `storefront/content/`: страницы, новости с рубриками, баннеры с расписанием, главная, меню, настройки; черновики не публикуются, некорректные файлы пропускаются с диагностикой) и **Medusa Content Module** (модуль `content`, 7 моделей, Admin `/admin/content/*` + Store `/store/content/*` — маршруты 65–99 [docs/api.md](docs/api.md)); выбор — `CONTENT_SOURCE=local|medusa`. Внешняя CMS (Strapi) отменена решением №46 — единая административная панель. **Визуальный редактор и медиа (7.6)**: общий RichTextEditor (Tiptap 3 MIT) и MediaField для Medusa Admin, серверная защита Upload API (magic bytes, guard удаления используемых файлов 409), единый безопасный конвейер Markdown → HTML (marked + sanitize-html) для обоих источников. **Административные разделы (7.7)**: семь разделов Medusa Admin под пунктом «Контент» — [docs/content-admin.md](docs/content-admin.md). **Кеш (7.8)**: один уровень — штатный Cache Module Medusa (TTL `CONTENT_CACHE_TTL_SECONDS`, инвалидация по событиям `content.*`, TTL баннеров ограничен границами расписания, fail-open при отказе Redis); маршруты по slug не кешируются — публикация/снятие/удаление видны мгновенно. **Шаблоны страниц (7.9)**: поле `template` у страниц обоих источников, единый реестр идентификаторов (`default`/`sidebar`/`full-width`/`landing`, расширяется разработчиком без миграций), выбор шаблона в Medusa Admin, read-only реестр Admin API, безопасный fallback на `default` — [docs/page-templates.md](docs/page-templates.md). Руководство — [docs/content.md](content.md).
- **Composables**: `useStore()` — регионы, валюта, форматирование цен; обе SSR-совместимы. Контракты контент-composable-ов этапа 9 (`useContent` и др.) зафиксированы — [docs/composables.md](composables.md).
- **Корзина, checkout и заказы (этап 4)**: полный гостевой цикл работает на штатном Store API Medusa без собственных маршрутов — корзина, позиции, серверные цены и итоги, промокоды, доставка, платежные коллекции/сессии (демо-провайдеры этапа 6.2), завершение → заказ, чтение заказа; завершение корзины сериализовано на backend (два одновременных запроса не создают дубликатов заказов); практическое руководство — [docs/checkout.md](docs/checkout.md).
- **Авторизация и покупатели (этап 5 — завершен)**: регистрация/вход/JWT/сессии, профиль, адреса, claim корзины, история заказов и перенос гостевого заказа — штатные механизмы Medusa; серверная защита корзин/заказов/платежных коллекций и сессий + распределенный rate limiting маршрутов аутентификации (Redis + PostgreSQL, middleware); email-доставка одноразовых токенов (Notification Module + SMTP). Практическое руководство — [docs/auth.md](docs/auth.md).
- **Платежи (этап 6 — завершен)**: два демонстрационных способа на штатном Payment Module по контракту `AbstractPaymentProvider` — оплата при получении `pp_cod_cash` (production-доступна: техническая авторизация ≠ получение денег, подтверждение — штатный Capture администратором) и тестовая онлайн-оплата `pp_demo_online` (только dev/test: исходы success/decline/pending, отложенная авторизация, подписанный HMAC-webhook; фиктивная онлайн-оплата в production запрещена тройной защитой). Руководство и чек-лист подключения реального провайдера — [docs/payments.md](docs/payments.md).
- **Email-уведомления (этапы 5.2.3 и 6.4)**: доставка одноразовых токенов (сброс пароля, подтверждение переноса заказа) и **транзакционные письма заказа** (заказ оформлен, оплата получена, заказ отменен, возврат средств, заказ отправлен с трек-номером, заказ доставлен) — штатный Notification Module Medusa с SMTP-провайдером, тонкие подписчики на события ядра, идемпотентная доставка (`idempotency_key` по конкретной операции) и повтор при сбое SMTP (окна: 15 минут для auth-токенов, 24 часа для транзакционных); письма на русском (HTML + plain text), получатель — email заказа; локально — Mailpit (`http://localhost:8025`). Каталог, семантика и шаблоны — [docs/notifications.md](docs/notifications.md).
- **Доставка и fulfillment (этапы 6.3 и 6.4.1)**: три демонстрационных способа на штатном Fulfillment Module Medusa без кастомного кода — «Самовывоз из магазина» 0 ₽ (доступен для адресов в Москве), «Стандартная доставка» 500 ₽ (бесплатная при сумме заказа от 5000 ₽ — штатные условные цены) и «Экспресс-доставка» 990 ₽; суммы доставки рассчитываются только сервером, порог и тарифы редактируются в Medusa Admin; отгрузки после оформления (частичная/полная, трек-номера, отмена, отметка о доставке) — штатный Admin API; отслеживание отгрузок покупателем — read-only маршрут `GET /store/orders/:id/tracking` (трек-номера/ссылки, товары конкретных отгрузок, статусы; доступ — те же права, что у чтения заказа). Руководство и подключение собственных провайдеров (СДЭК, Яндекс Доставка и др. — после V1) — [docs/shipping.md](docs/shipping.md).
- **SEO коммерческих сущностей (этап 8.2)**: серверный контракт `metadata.seo` товаров/категорий/коллекций — единая строгая схема (метаполя, H1, canonical URL, robots, OG-изображение, SEO-текст Markdown ≤20 000 с положением до/после контента) через middleware на штатных Admin-маршрутах записи (create/update/batch), проверка существования OG-файла в File Module, guard удаления файлов расширен на SEO-ссылки (409). Архитектура и аудит — [docs/seo.md](docs/seo.md).
- **SEO-виджеты Medusa Admin (этап 8.3)**: управление SEO прямо в карточках товара/категории/коллекции — компактная сводка + Drawer с полной формой (SeoForm в коммерческом режиме: три состояния robots, OG-изображение, SEO-текст в общем RichTextEditor); сохранение — только `metadata.seo` на штатных Admin API; конфликт-защита снимками; обработка устаревших данных; на категориях middleware серверно восстанавливает полный metadata (штатный маршрут заменяет его целиком). Практическое руководство — [docs/seo.md](docs/seo.md) §17.
- **Публичный SEO API (этап 8.4)**: read-only allowlist-маршруты `GET /store/{products|product-categories|collections}/:handle/seo` — витрина получает SEO-поля (DTO `CommerceSeo`: метаполя, H1, canonical, robots, OG-изображение по URL, SEO-текст Markdown с положением) без раскрытия остального metadata; видимость — штатные правила Store API (publication, sales channel ключа, активность категории; недоступная и несуществующая сущность — одинаковый 404). Контракты composables этапа 9 (`useStoreSeo`, `useSeoContent`) зафиксированы — [docs/composables.md](docs/composables.md); маршруты 100–102 — [docs/api.md](docs/api.md) + OpenAPI.
- **Импорт/экспорт каталога и приватное файловое хранилище (этапы 8.7.2–8.7.2.2, решения №53–№54)**: штатный CSV-импорт/экспорт товаров Medusa Admin работает полностью (загрузка → сводка → подтверждение → фон → «колокольчик» → скачивание; канал уведомлений — штатный `notification-local`, SEO-валидация — штатные workflow hooks); файловое хранилище разделено по классу — публичные изображения в `static/` (URL неизменны), исходные CSV импорта и все файлы экспортов (товары/заказы/покупатели/остатки) в приватном каталоге вне web-root (анонимно недоступны даже при знании имени), скачивание — авторизованный маршрут `GET /admin/downloads/:fileKey` (штатная auth `/admin`; стриминг, `attachment`, `no-store`, `nosniff`, защита от path traversal/symlink); `POST /admin/uploads` назначает `access` по типу (защита загрузок 7.6 сохранена). Провайдер `file-protected` — штатный контракт `AbstractFileProviderService`, без S3/MinIO и новых зависимостей; конфигурация — `MEDUSA_PUBLIC_URL`/`FILE_PRIVATE_DIR` ([docs/configuration.md](docs/configuration.md)); миграция и безопасный откат — [docs/catalog-import-export.md](docs/catalog-import-export.md) §15.6, маршрут — [docs/api.md](docs/api.md) №103.
- Демо-страницы витрины (SSR): главная, `/catalog` (пагинация), `/product/:handle` (варианты, характеристики, 404 для отсутствующего товара).
- Автотесты: 709 (unit + интеграционные на живых Medusa/Meilisearch/Mailpit, `make test`); принцип **Test Our Code, Not Dependencies**, структура и правила прогонов — [docs/testing.md](docs/testing.md).
- **Руководство по расширению (этап 8.6)**: полный аудит штатных механизмов расширения Medusa 2.23 (модули/DML/MedusaService/Module Links/Query API/workflows/hooks/subscribers/Event Bus/scheduled jobs/API routes/middleware/провайдеры платежей-доставки-уведомлений-файлов-поиска/виджеты и разделы Admin UI/DI/Cache/Locking), карта точек расширения проекта (17 рецептов), практические сценарии (реакция на заказ, проверка checkout через hook `validate`, собственные данные товара, расширение админки, интеграция с внешней системой, фоновая задача) и правила безопасности расширений — [docs/customization.md](docs/customization.md). Каталог подтвержденных событий Medusa 2.23 и модулей Starter Kit (payload, эмитенты, идемпотентность) — [docs/events.md](docs/events.md). Обновление Medusa, проверки совместимости и работа с Git — [docs/upgrading.md](docs/upgrading.md).
- Документированные API-маршруты: [docs/api.md](docs/api.md) + OpenAPI-спецификация собственных маршрутов: [docs/openapi.yaml](docs/openapi.yaml); поиск: [docs/search.md](docs/search.md); фильтры: [docs/filters.md](docs/filters.md); индексация: [docs/indexing.md](docs/indexing.md).

## Документация

- [Установка и диагностика](docs/installation.md)
- [Чистая машина и production: порядок развертывания](docs/deployment.md) ([PDF](docs/deployment-guide.pdf))
- [Резервное копирование и восстановление одной командой](docs/backup.md)
- [Переменные окружения](docs/configuration.md)
- [Архитектура](docs/ARCHITECTURE.md)
- [API-справочник](docs/api.md) · [OpenAPI (поиск и характеристики)](docs/openapi.yaml)
- [Поиск (Meilisearch)](docs/search.md)
- [Кастомизация: механизмы расширения Medusa 2.23](docs/customization.md)
- [Импорт/экспорт каталога: аудит Medusa 2.23 и архитектура](docs/catalog-import-export.md)
- [Каталог событий](docs/events.md)
- [Обновление и сопровождение](docs/upgrading.md)
- [Email-уведомления](docs/notifications.md)
- [Фасетная фильтрация и характеристики](docs/filters.md)
- [Индексация каталога](docs/indexing.md)
- [Commerce Client](docs/commerce-client.md)
- [Composables](docs/composables.md)
- [Информационный контент](docs/content.md)
- [SEO: аудит Medusa 2.23 и архитектура SEO Management](docs/seo.md)
- [Шаблоны информационных страниц](docs/page-templates.md)
- [Контент: административные интерфейсы Medusa Admin](docs/content-admin.md)
- [Rich text: редактор, медиа и безопасный рендер](docs/rich-text.md)
- [Checkout: практическое руководство](docs/checkout.md)
- [Авторизация и покупатели: практическое руководство](docs/auth.md)
- [Платежи: демо-провайдеры и подключение собственных](docs/payments.md)
- [Доставка: демо-способы, fulfillment и подключение собственных](docs/shipping.md)
- [Тестирование: руководство разработчика](docs/testing.md)
- [Дорожная карта](docs/ROADMAP.md)
- [Прогресс проекта](docs/PROGRESS.md)

## Известные ограничения

- Конфигурация Docker-стека ориентирована на **разработку** (development): `medusa develop` и `nuxt dev` с hot reload. Production-сборка и развертывание — этап 10.
- Цены в поисковом индексе — минимальная цена варианта в валюте (прайс-листы исключены): фильтрация/сортировка корректны, точная рассчитанная цена — через `/store/products` (полный список ограничений — [docs/search.md](docs/search.md)).
- Композаблы каталога/поиска/фильтров витрины — этап 9; демо-страницы этапа 2 используют Commerce Client без фасетов.
- Контент витрины: **единый контракт ContentSource с двумя источниками реализован (этапы 7.2–7.9 ✅ — [docs/content.md](docs/content.md))** — локальный источник (Markdown/JSON в репозитории витрины) и Medusa Content Module (модели/API/безопасность 7.4–7.5, редактор/медиа/рендер 7.6, разделы Medusa Admin 7.7, Medusa-адаптер/кеш/выбор источника 7.8, шаблоны страниц 7.9); выбор — `CONTENT_SOURCE=local|medusa` (для готового магазина рекомендуется `medusa`). Внешняя CMS (Strapi) была реализована в 7.3–7.4 и **отменена решением №46** ([docs/PROGRESS.md](PROGRESS.md)) — единая административная панель; реализация сохранена в ветке-архиве `archive/strapi-experiment`. Шаблоны информационных страниц реализованы этапом 7.9 (решение №48): реестр идентификаторов, поле `template` в DTO обоих источников, выбор в Medusa Admin — [docs/page-templates.md](docs/page-templates.md); Vue-компоненты шаблонов — этап 10. Composables `useContent()` — этап 9 (контракты зафиксированы — [docs/composables.md](docs/composables.md)), страницы витрины (информационные, корзина/checkout/личный кабинет) и SEO — этапы 8–10 по принципу Backend First, Frontend Last (см. ROADMAP); авторизация и покупатели — **этап 5 завершен** ([docs/auth.md](docs/auth.md)); платежи, доставка и транзакционные уведомления — **этап 6 завершен** (см. пункты ниже).
- **Платежи**: реальные интеграции (ЮKassa, Т-Банк и др.) исключены из базовой версии — подключаются разработчиком самостоятельно после завершения Starter Kit (решение №40 в [docs/PROGRESS.md](docs/PROGRESS.md), руководство — [docs/payments.md](docs/payments.md)). **Этап 6 завершен (29.11.2026)**: 6.1 аудит Payment Module ✅, 6.2 демо-способы ✅ — оплата при получении (`pp_cod_cash`, production-доступна; техническая авторизация ≠ получение денег, подтверждение — штатный Capture администратором) и тестовая онлайн-оплата (`pp_demo_online`, только dev/test: исходы success/decline/pending + подписанный webhook; фиктивная онлайн-оплата в production запрещена тройной защитой), 6.4–6.5 транзакционные письма и стабилизация ✅, 6.6 финальная приемка ✅ (сверка документации, контракты composables этапа 9, единый реестр техдолга этапов 4–6 — [docs/PROGRESS.md](docs/PROGRESS.md)).
- **Доставка**: внешние службы (СДЭК, Яндекс Доставка, Почта России) исключены из базовой версии — базовая доставка реализована на штатном Fulfillment Module (этап 6.3 ✅, 29.11.2026, решение №42: самовывоз/курьерская/бесплатная от 5000 ₽ — условные цены; отгрузки — штатный Admin API), собственные провайдеры подключаются после завершения Starter Kit (руководство — [docs/shipping.md](docs/shipping.md)). Отслеживание отгрузок покупателем — этап 6.4.1 ✅ (29.11.2026, решение №44: `GET /store/orders/:id/tracking`, повторно использованный guard заказов 5.2.1). **Этап 6 (платежи, доставка, уведомления) закрыт приемкой 6.6** — следующий этап 7, план в [docs/ROADMAP.md](ROADMAP.md).
- ~~Два одновременных запроса complete одной корзины могут создать два заказа~~ — устранено этапом 4.5: завершение корзины сериализовано на backend (транзакционный advisory-лок PostgreSQL по cart_id); повторный/одновременный complete возвращает тот же заказ.
- ~~**Маршруты платежных коллекций не проверяют владельца корзины (upstream Medusa 2.23, зафиксировано этапом 5.3):** `POST /store/payment-collections` и payment-sessions принимают любой `cart_id` без проверки принадлежности (guard корзин 5.2.1 стоит только на `/store/carts/:id*`). Знающий `cart_id` чужой авторизованной корзины видит её сумму; суммы пересчитываются ядром, checkout владельца не ломается.~~ — **устранено этапом 5.3.1**: право на платежную коллекцию наследуется от права на её корзину (middleware `payment-access.ts` на штатных маршрутах, link `cart_payment_collection`); гостевая модель Medusa сохранена, авторизованные корзины — только владелец, отказы — 404 без раскрытия суммы ([docs/api.md](docs/api.md), маршрут 37).
- Демо-данные (товары, изображения) предназначены только для тестирования.
- Русские названия в seed-данных чувствительны к кодировке UTF-8 (убедитесь, что терминал и git настроены корректно).


### Frontend SDK (этап 9)

Доступны 28 composables: публичный каталог/поиск/URL-пагинация, корзина/checkout/доставка/оплата, auth/customer/orders/tracking и ContentSource/SEO. Интерфейсы, ошибки и рабочие примеры каждого — [docs/composables.md](docs/composables.md). Формы/отзывы ожидают backend 8.9/8.10.

Приватные операции выполняются через Nitro BFF (`/api/commerce/*`), JWT/cart proof — только HttpOnly cookie; требуется корневой `NUXT_SESSION_PASSWORD` (добавляется генератором секретов). Контент/санитизированное SEO доступны через `/api/content/*` и `/api/commerce-seo/*`. Полные контракты — [API №104–106](docs/api.md#104-commerce-bff--текущая-сессия-покупателя-этап-9). Новые параметры — [configuration.md](docs/configuration.md).

`make test` (полный набор) и `make test-sdk` (три SDK-файла) каждый раз создают новый изолированный demo-магазин с отдельными PostgreSQL/Redis/Meilisearch/Mailpit/файлами. По завершении останавливают свои контейнеры, сохраняют volumes; рабочий магазин не изменяется. `make test-unit` не требует backend. Для одного integration-файла используйте `bash infrastructure/scripts/test-isolated.sh <file>`. Прямой запуск integration на основном магазине блокируется. Подробнее — [testing.md](docs/testing.md).


## Формы и отзывы V1

Forms Module хранит динамические определения и исторические ответы в PostgreSQL, предоставляет Admin CRUD/фильтры/CSV/статистику и публичную безопасную отправку с идемпотентностью. CMS ссылается на зарегистрированные формы по slug. Product Reviews — отдельный модуль с подтверждением покупки через штатные данные Medusa, модерацией/ответом магазина, Admin widget и публичным рейтингом только опубликованных отзывов.

Контракты: [forms.md](docs/forms.md), [product-reviews.md](docs/product-reviews.md), [API №107–109](docs/api.md#107-forms--submissions-89). SDK: `useForm`, `useFormSubmission`, `useProductReviews`, `useProductReviewSubmission` — [примеры и ошибки](docs/composables.md#формы-и-отзывы-публичные-интерфейсы-и-примеры). Отправка через защищенный Nitro BFF, без JWT/PII в localStorage. Дизайн форм/отзывов и JSON-LD относятся к этапу 10.

Для активации новых схем после отдельного подтверждения используйте [проверенную ограниченную процедуру](docs/forms.md#активация-forms--reviews-в-основном-окружении--только-после-подтверждения), включая переиндексацию после исправления фасетов. При разработке этого изменения миграции и изменяющие тесты выполнялись только в изолированном окружении; основной магазин не мигрировался. Фактическая приемка и оставшиеся ограничения — [PROGRESS.md](docs/PROGRESS.md).

Файловые поля форм: 5 MiB по умолчанию, настройка до20 MiB, приватные вложения документов/фото/аудио, отправка вместе с ответом и скачивание менеджером. Контракты и размещение на странице — [docs/forms.md](docs/forms.md), [docs/composables.md](docs/composables.md).

Для отображения зарегистрированной формы на любой Nuxt-странице используйте `<StoreForm slug="contact" />`: все типы полей, приватные вложения, согласие и состояния отправки. [Пропсы, события и примеры](docs/forms.md#storeform-готовый-компонент-по-slug-03122026).

Для владельца магазина и контент-менеджера: [PDF «Как наполнить магазин товарами»](docs/store-catalog-admin-guide.pdf) - карта разделов Medusa Admin, характеристики и опции, iPhone/одежда/простой товар/под заказ, остатки, CSV, публикация и частые ошибки; 6 скриншотов текущего Admin с указателями (18 страниц, 03.12.2026).

CMS-страницы этапа10: `/news`, `/news/:slug`, `/:slug` используют существующий ContentSource (local/medusa), серверный Markdown, SEO и зарегистрированные StoreForm. CMS-редакторы опубликованных материалов содержат ссылку «Открыть на сайте» через настроенный NUXT_PUBLIC_SITE_URL. [Контракт и ограничения](docs/content.md#интеграция-cms-с-nuxt-этап10-03122026--реализацияприемка); фактическая приемка и подключение URL Redirects — [PROGRESS.md](docs/PROGRESS.md).

Backup из Medusa Admin: opt-in раздел «Резервные копии» запускает существующий host CLI через закрытый loopback runner, с allowlist операторов, статусом и скачиванием только encrypted `.age`. Формат и `make backup` сохранены. Настройка/границы — [docs/backup.md](docs/backup.md), [docs/configuration.md](docs/configuration.md); фактическая приемка — PROGRESS.md.

Управление постоянными администраторами, замена bootstrap-аккаунта и границы восстановления доступа: [docs/admin-users.md](docs/admin-users.md). Тестовый runner использует отдельные per-run credentials; правила изоляции — [docs/testing.md](docs/testing.md).


Email-восстановление Admin использует штатный reset flow и Mailpit/SMTP, отдельно от аварийного `make admin-password`. Настройка, срок900с, ограничения отзыва JWT — [docs/admin-accounts.md](docs/admin-accounts.md). Диагностика `make notification-status`, явный повтор выбранного failure `make notification-retry` (JSON stdin) и полный реестр писем — [docs/notifications.md](docs/notifications.md). Автоматическая очистка notification не включена.

Retention Notification по умолчанию выключен; `make notification-retention-dry-run` безопасно считает кандидатов. Политика30/90/90 и отдельное согласование активации — [docs/notifications.md](docs/notifications.md).

Восстановление backup: `make restore` - интерактивно, только в пустую локальную БД и пустой Redis; с проверкой архива, файлов и штатной перестройкой поиска. После операции workers/SMTP отключены до ручной приемки. Инструкция и возврат к обычному режиму: [docs/backup.md](docs/backup.md#восстановление-одной-командой).

Главная витрины подключена к существующим CMS hero/blocks и баннерам home-top, использует6новых товаров через готовый SDK. Markdown блоков обрабатывается прежним server-only sanitizer в Nitro без изменения backend/SDK. Контракт frontend HTML-проекции — [API](docs/api.md), реализация/ограничения/приемка10.2 — [Storefront](docs/storefront.md).


## Заполненные коллекции каталога

GET /store/available-collections требует publishable API key. Возвращает { collections, count, limit, offset } для коллекций с опубликованными товарами в каналах ключа. limit от 1 до 100, по умолчанию 50, offset от 0. Сортировка по title и id. Наличие на складе не требуется. Пустые и недоступные каналу коллекции исключены до пагинации. Используются два общих запроса Medusa Query API, чтение не зависит от поискового индекса. Текущая реализация читает связи опубликованных товаров на сервере, поэтому при росте каталога следует замерить объём и время запроса.

В фильтре каталога используется `useCollections({ has_products: true, limit: 50 })`. Параметр has_products необязательный boolean. Без него прежний список коллекций остаётся доступен. Для этого режима передавайте только limit и offset. Ответ сохраняет форму StoreCollectionListResponse.
