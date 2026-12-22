# Переменные окружения

## Отдельная поставка VPS

Для [production Compose](production.md) корневой .env принадлежит отдельному каталогу поставки. Не копировать dev-файл целиком. Внешние переменные shell имеют приоритет при интерполяции, поэтому использовать чистое окружение и docker compose config -q без вывода секретов.

`make install-prod` сам создает новый корневой `.env` в чистой копии: независимые случайные hex-секреты (32 байта), RUB/ru-RU, выбранные домены/имя/источник контента, уникальные Compose project и release. SMTP и demo выключены, publishable key заполняется из результата существующего seed CLI. Существующий `.env` без собственного production checkpoint не принимается. В subprocess установщика переменные приложения из `.env.example` и `COMPOSE_*` удаляются из наследуемого окружения, файл и project передаются Compose явно. После завершения обычные ручные команды Compose по-прежнему требуют чистого shell. Установщик не меняет действующую конфигурацию при повторном запуске завершенной установки. Пароль администратора — только скрытый ввод/JSON stdin; checkpoint `.starter-install-production.json` не содержит пароля и секретов окружения. Во время незавершенной установки изменение `.env`, Compose, доменов/релиза запрещает автоматическое продолжение; не удалять checkpoint или lock для обхода проверки.

| Параметр | Требование |
| --- | --- |
| RELEASE_ID | Обязательная только в production непубличная служебная метка образов API и web. Без секретов, уникальная, например git SHA с номером сборки. |
| COMPOSE_PROJECT_NAME | Стабильное уникальное имя Compose для изоляции сети и volumes, по умолчанию starter-production. |
| MEDUSA_PUBLIC_URL, NUXT_PUBLIC_SITE_URL | Два разных HTTPS origin с DNS-именами в нижнем регистре без порта, пути и завершающего слеша. Определяют host, CORS и ссылки. Внутренние порты Medusa и Nitro фиксированы на 9000 и 3000. |
| STORE_NAME, STORE_CURRENCY, STORE_LOCALE, CONTENT_SOURCE | Имя магазина, валюта и локаль обязательны. Для проверенной установки rub, ru-RU, local. Для medusa отдельно проверить опубликованный CMS. |
| POSTGRES_DB, POSTGRES_USER, POSTGRES_PASSWORD | Непустые. Для имени БД и логина использовать простые SQL-идентификаторы, пароль генерировать как случайный hex без URL-разделителей. |
| JWT_SECRET, COOKIE_SECRET, NUXT_SESSION_PASSWORD, MEILISEARCH_MASTER_KEY | Независимые случайные значения, например по 32 байта в hex. При восстановлении осознанно сохранить либо заменить с учётом сессий и доступа к индексу. |
| MEDUSA_PUBLISHABLE_KEY | Публичный ключ из seed либо соответствующий восстанавливаемой БД. Нужен до запуска web. |
| SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_FROM_EMAIL | До согласования SMTP_HOST пуст, NOTIFICATION_ENABLED=false. Для реального запуска нужен подтверждённый отправитель, обе части auth и implicit TLS, обычно 465. SMTP_SECURE закреплён в Compose. Убрать dev-значения mailpit и 1025. |

Production фиксирует NODE_ENV=production, MEDUSA_WORKER_MODE отдельно server/worker, SEED_DEMO_DATA=false, retention выключен, доверие к proxy включено только внутри изолированной сети. У ADMIN_PASSWORD нет роли в поставке. TLS-ключ хранится в закрытом каталоге tls отдельно от build context.

Инфраструктурная конфигурация — корневой `.env` (шаблон: `.env.example`). Compose подставляет значения в контейнеры; каждый сервис получает только нужные ему переменные (см. `docker-compose.yml`).

Обозначения в колонке «Доступ»:
- **private** — только серверная сторона; никогда не передается в браузер;
- **public** — доступна и серверу, и браузеру (по дизайну не является секретом);
- **—** — не попадает в приложения, используется скриптами/образами.

Обозначения в колонке «Заполнение»:
- **[auto]** — генерируется `make init`, если пусто; существующее значение не перезаписывается;
- **[seed]** — заполняется seed-скриптом автоматически;
- **вручную** — задает пользователь (значение по умолчанию подходит для локальной разработки).

## Application

| Переменная | Значение по умолчанию | Обязательна | Заполнение | Доступ | Назначение |
|---|---|---|---|---|---|
| `NODE_ENV` | `development` | да | вручную | private | Режим окружения. Compose запускает dev-серверы с hot reload. |
| `STORE_NAME` | `"Demo Store"` | да | вручную | private/public | Название магазина: seed передает его в Medusa, витрина показывает на главной (публичная копия — `NUXT_PUBLIC_STORE_NAME`). |
| `STORE_LOCALE` | `ru-RU` | да | вручную | public | Локаль витрины (форматирование цен через `Intl.NumberFormat`). |
| `STORE_CURRENCY` | `rub` | да | вручную | public | Валюта магазина (ISO-код в нижнем регистре); seed использует ее для региона, цен и магазина. |

## PostgreSQL

| Переменная | Значение по умолчанию | Обязательна | Заполнение | Доступ | Назначение |
|---|---|---|---|---|---|
| `POSTGRES_HOST` | `postgres` | да | вручную | private | Хост **внутри Docker-сети** (с хоста недоступен). |
| `POSTGRES_PORT` | `5432` | да | вручную | private | Порт внутри Docker-сети. |
| `POSTGRES_DB` | `medusa` | да | вручную | private | Имя базы; создается автоматически при первом старте postgres. |
| `POSTGRES_USER` | `medusa` | да | вручную | private | Пользователь БД; создается автоматически. |
| `POSTGRES_PASSWORD` | — | да | [auto] | private | Пароль БД (hex, 32 символа). Compose собирает из этих переменных `DATABASE_URL` для Medusa. |

## Redis

| Переменная | Значение по умолчанию | Обязательна | Заполнение | Доступ | Назначение |
|---|---|---|---|---|---|
| `REDIS_URL` | `redis://redis:6379` | да | вручную | private | URL Redis внутри Docker-сети. Используется Medusa для сессий, кэша (`cache-redis`), событий (`event-bus-redis`) и workflows (`workflow-engine-redis`). |

## Medusa

| Переменная | Значение по умолчанию | Обязательна | Заполнение | Доступ | Назначение |
|---|---|---|---|---|---|
| `MEDUSA_PORT` | `9000` | да | вручную | private | Порт Medusa (API + Admin + `/health`). Если меняете — обновите также `MEDUSA_INTERNAL_URL`, `MEDUSA_PUBLIC_URL` и CORS. |
| `MEDUSA_INTERNAL_URL` | `http://medusa:9000` | да | вручную | private | Внутренний Docker-URL Medusa для серверной стороны Nuxt (`NUXT_MEDUSA_URL`). |
| `MEDUSA_PUBLIC_URL` | `http://localhost:9000` | да | вручную | — | Публичный URL Medusa для документации и curl-примеров. |
| `MEDUSA_PUBLISHABLE_KEY` | — | нет | [seed] | public | Publishable API key Store API. Создается seed-скриптом и записывается в `.env`; не секрет. Пустое значение допустимо только до первой инициализации. Seed привязывает ключ витрины **только** к каналу «Веб-витрина» (штатный `linkSalesChannelsToApiKeyWorkflow`, add/remove) — без этого Medusa требует явный `sales_channel_id` при создании корзины. Повторные запуски идемпотентны; новые ключи не создаются, publishable-ключи без привязки к витрине не изменяются. |
| `JWT_SECRET` | — | да | [auto] | private | Секрет JWT Medusa (hex, 64 символа). Значение `supersecret` отклоняется валидатором. |
| `COOKIE_SECRET` | — | да | [auto] | private | Секрет cookies Medusa (hex, 64 символа). |
| `NUXT_SESSION_PASSWORD` | — | для приватного BFF | [auto] | private | Отдельный секрет sealed HttpOnly-сессии Nitro (64 hex). Генерируется generate-secrets.sh; передается как приватный runtimeConfig.sessionPassword, никогда не в public. Отсутствие — 503 приватных маршрутов; смена сбрасывает сессии. |
| `STORE_CORS` | `http://localhost:3000` | да | вручную | private | Разрешенные origins для Store API (через запятую, без слэша в конце). |
| `ADMIN_CORS` | `http://localhost:9000,http://localhost:5173` | да | вручную | private | Разрешенные origins для Admin API. |
| `AUTH_CORS` | `http://localhost:3000,http://localhost:9000,http://localhost:5173` | да | вручную | private | Разрешенные origins для `/auth/*` (объединение store и admin origins). |

### Rate limiting маршрутов аутентификации (этап 5.2.2)

Формат значения: `"<max>/<window_seconds>"` — максимум попыток за окно. Счетчики распределены (Redis через штатный Cache Module), инкремент атомарен (advisory-лок Locking Module), окно скользящее (TTL обновляется при каждой попытке — блокировка всегда истекает сама). Превышение — HTTP 429 + `Retry-After`. При недоступности Redis лимит пропускается (fail-open, задержка не более ~0,5 с на бакет). Ключи идентификаторов — HMAC-хеши: открытые email/пароли/токены в Redis и логи не попадают. Механизм и ограничения — решение №38 в [PROGRESS.md](PROGRESS.md).

| Переменная | Значение по умолчанию | Обязательна | Доступ | Назначение |
|---|---|---|---|---|
| `AUTH_RATE_LIMIT_LOGIN_IP` | `30/60` | нет | private | Вход покупателя (`POST /auth/customer/emailpass`) — лимит по IP. |
| `AUTH_RATE_LIMIT_LOGIN_ID` | `5/900` | нет | private | Вход — лимит по нормализованному email (антибрутфорс). |
| `AUTH_RATE_LIMIT_REGISTER_IP` | `30/60` | нет | private | Регистрация (`POST /auth/customer/emailpass/register`) — по IP. |
| `AUTH_RATE_LIMIT_REGISTER_ID` | `5/3600` | нет | private | Регистрация — по email. |
| `AUTH_RATE_LIMIT_RESET_IP` | `30/60` | нет | private | Запрос сброса пароля — по IP. |
| `AUTH_RATE_LIMIT_RESET_ID` | `3/3600` | нет | private | Запрос сброса пароля — по identifier (одинаково для существующих/несуществующих email). |
| `AUTH_RATE_LIMIT_UPDATE_IP` | `30/60` | нет | private | Смена пароля по reset-токену — по IP (идентификатор невозможен: токен непрозрачен). |
| `AUTH_RATE_LIMIT_TRANSFER_IP` | `30/60` | нет | private | Запрос переноса заказа (`POST /store/orders/:id/transfer/request`) — по IP. |
| `AUTH_RATE_LIMIT_TRANSFER_ID` | `10/3600` | нет | private | Перенос заказа — по авторизованному покупателю. |
| `AUTH_RATE_LIMIT_TRUST_PROXY` | `false` | нет | private | Доверять `X-Forwarded-For`. По умолчанию IP берется из TCP-сокета (заголовок не подделать: Medusa выставляет `trust proxy=1`, и при прямом доступе `req.ip` подделывается через заголовок). Включать ТОЛЬКО за reverse proxy, который ПЕРЕЗАПИСЫВАЕТ заголовок (этап 10). |

## Загрузка файлов (этап 7.6)

Серверная защита штатного `POST /admin/uploads` (middleware, ядро не изменяется): размер и количество файлов, фактический формат по magic bytes (JPEG/PNG/WebP — расширение и заявленный MIME не учитываются), запрет SVG и исполняемых/активных форматов, проверка имени файла. Граница размера запроса до буферизации (multer memoryStorage без limits — upstream TODO) устанавливается reverse proxy (этап 10). Подробности и правила удаления используемых файлов — [docs/rich-text.md](rich-text.md).

| Переменная | Значение по умолчанию | Обязательна | Доступ | Назначение |
|---|---|---|---|---|
| `UPLOAD_MAX_FILE_SIZE_MB` | `10` | нет | private | Максимальный размер одного загружаемого файла (МБ): изображений (JPEG/PNG/WebP) и CSV файлов штатного импорта товаров (8.7.2 — правила CSV: [catalog-import-export.md](catalog-import-export.md) §10). |
| `UPLOAD_MAX_FILES_PER_REQUEST` | `10` | нет | private | Максимальное количество файлов в одном запросе загрузки. |

## Файловое хранилище и защищенное скачивание (этап 8.7.2.2)

Провайдер `file-protected` штатного File Module (решение №54 в [PROGRESS.md](PROGRESS.md); ADR — [catalog-import-export.md](catalog-import-export.md) §15): публичные изображения (`access:"public"`) — `backend/static` с прежними URL и `file_id`; все прочие файлы (исходные CSV импорта, экспорты товаров/заказов/покупателей/остатков, chunk-файлы импорта — `access` не передан или `private`) — приватный каталог ВНЕ web-root, анонимно недоступный даже при знании имени. Ссылки на приватные файлы — авторизованный маршрут `GET /admin/downloads/:fileKey` (штатная auth `/admin`: Bearer/cookie-сессия/админский API key; customer JWT и publishable API key → 401).

Конфигурация передается backend-контейнерам (`medusa`, `init`); читается и провайдером, и маршрутом скачивания из одного резолвера (`backend/src/modules/file-protected/providers/protected/paths.ts`) — значения между ними разойтись не могут.

| Переменная | Значение по умолчанию | Обязательна | Доступ | Назначение |
|---|---|---|---|---|
| `MEDUSA_PUBLIC_URL` | `http://localhost:9000` | да | — (публичен по определению) | База ссылок File Module: публичные файлы `${MEDUSA_PUBLIC_URL}/static/<key>` (формат прежних URL изображений не меняется), приватные — `${MEDUSA_PUBLIC_URL}/admin/downloads/<key>` (тот же адрес, по которому открыт Medusa Admin). При смене домена/порта обновляется здесь — ссылки в уведомлениях экспортов и БД остаются корректными. |
| `FILE_PRIVATE_DIR` | пусто → `<cwd>/private` (= `backend/private`) | нет | private | Каталог приватных файлов вне web-root (`backend/static` ядром раздается без авторизации — приватные файлы туда не попадают). Пустое значение — каталог внутри bind-mount `./backend`, переживает пересоздание контейнера; имя `private` по умолчанию совпадает с ignore-списком dev-watcher'а `medusa develop` (иначе dev-сервер перезапускался бы на каждой записи файла, замораживая workflows импорта/экспорта). Пользовательский путь обязан быть volume/bind-mount и доступен ВСЕМ backend-контейнерам (иначе файлы останутся в слое контейнера и потеряются при пересоздании). |

Существующая защита загрузок 7.6/8.7.2 (`UPLOAD_*`) не изменяется; миграция существующих файлов и безопасный откат — [catalog-import-export.md](catalog-import-export.md) §15.6.

## Контент (этап 7.8)

Источник информационного контента витрины и TTL кеша публичных DTO Store API. Архитектура двух равноправных источников (решение №47), единый контракт `ContentSource`, кеш и инвалидация — [docs/content.md](content.md); переменные передаются: `CONTENT_SOURCE` → compose `NUXT_CONTENT_SOURCE` → приватный `runtimeConfig.contentSource` Nuxt (server-only), `CONTENT_CACHE_TTL_SECONDS` — backend-контейнерам.

| Переменная | Значение по умолчанию | Обязательна | Доступ | Назначение |
|---|---|---|---|---|
| `CONTENT_SOURCE` | `local` | нет | private | Источник контента: `local` — Markdown/JSON в `storefront/content/` (7.2; работает без Medusa, демо-контент «из коробки»); `medusa` — Store API Content Module (7.4–7.8; рекомендуется готовому магазину). Недопустимое значение останавливает инициализацию понятной ошибкой; `medusa` требует непустой `MEDUSA_PUBLISHABLE_KEY`. Автоматического fallback medusa→local при сбоях нет. |
| `CONTENT_CACHE_TTL_SECONDS` | `60` | нет | private | TTL кеша публичных DTO Store API контента (штатный Cache Module Medusa: навигация, настройки, главная, рубрикатор, баннеры; инвалидация — события `content.*`). `0` — кеш выключен. У баннеров TTL дополнительно ограничен временем до ближайшей границы расписания. |

### Штатные настройки JWT и сессий (аудит 5.2.2, изменения не требуются)

- **JWT**: срок действия 24 ч (штатный `jwtExpiresIn` Medusa; настраивается в `medusa-config.ts` → `projectConfig.http.jwtExpiresIn`). Обновление — штатный `POST /auth/token/refresh`. JWT stateless: выход из сессии его не отзывает.
- **Сессия**: cookie `connect.sid`, **HttpOnly**, store — Redis (`redisUrl`); **Secure + SameSite=lax автоматически при `NODE_ENV=production|staging`** (решение фреймворка — CSRF-защита), в dev — без Secure (http). TTL сессии — 10 ч (штатный `sessionOptions.ttl`).
- **Выход**: `DELETE /auth/session` отзывает сессию (cookie перестает действовать), JWT живет до истечения своего срока.
- Production-развертывание (этап 10): за HTTPS reverse proxy убедиться, что `NODE_ENV=production` (cookie Secure) и прокси перезаписывает `X-Forwarded-For` перед включением `AUTH_RATE_LIMIT_TRUST_PROXY`.

## Administrator

| Переменная | Значение по умолчанию | Обязательна | Заполнение | Доступ | Назначение |
|---|---|---|---|---|---|
| Admin email | — | при установке | интерактивно/stdin | private | Передается make install/admin-*; обязательного demo email нет. Не параметр Compose. |
| Admin password | — | при создании/смене | скрытый ввод/stdin | private | 12–256 символов; не хранится в .env, Compose configuration, argv или image. Старый ADMIN_PASSWORD необходимо удалить оператору после проверки доступа. |

## Email-уведомления (этапы 5.2.3 и 6.4)

Доставка одноразовых токенов (сброс пароля, перенос заказа) и транзакционных писем заказа (оформлен, оплата получена, отменен, возврат, отправлен, доставлен) через штатный Notification Module Medusa с провайдером `notification-smtp`. Полная архитектура, каталог событий и шаблонов, обработка ошибок — [docs/notifications.md](notifications.md). SMTP-credentials передаются только backend-контейнерам и никогда не попадают в storefront.

| Переменная | Значение по умолчанию | Обязательна | Заполнение | Доступ | Назначение |
|---|---|---|---|---|---|
| `NOTIFICATION_ENABLED` | `true` | да | вручную | private | `false` — подписчики и job повторной доставки полностью выключены (события ядра эмитятся, уведомления не создаются). |
| `SMTP_HOST` | `mailpit` (в `.env.example`) | да (при `NOTIFICATION_ENABLED=true`) | вручную | private | Хост SMTP-сервера. Локальная разработка — Mailpit. |
| `SMTP_PORT` | `587` | нет | вручную | private | Порт SMTP (Mailpit — 1025). |
| `SMTP_SECURE` | `false` | нет | вручную | private | `true` — TLS с момента соединения (порт 465); `false` — STARTTLS. |
| `SMTP_USER` | пусто | нет | вручную | private | Логин SMTP (Mailpit — без аутентификации). |
| `SMTP_PASSWORD` | пусто | нет | вручную | private | Пароль SMTP. |
| `SMTP_FROM_EMAIL` | `no-reply@localhost` | да (при `NOTIFICATION_ENABLED=true`) | вручную | private | Адрес отправителя писем. |
| `SMTP_FROM_NAME` | `STORE_NAME` | нет | вручную | private | Имя отправителя. |
| `NOTIFICATION_RETRY_CRON` | `*/5 * * * *` | нет | вручную | private | Расписание scheduled job-а повторной доставки неудачных писем (cron). |
| `NOTIFICATION_RETRY_WINDOW_MINUTES` | `15` | нет | вручную | private | Окно повторов писем с одноразовыми auth-токенами в минутах (≈ TTL reset-токена 15 мин — мертвые ссылки не рассылаются; срок повторной доставки auth-токенов не увеличивается). |
| `NOTIFICATION_RETRY_TRANSACTIONAL_WINDOW_MINUTES` | `1440` | нет | вручную | private | Окно повторов транзакционных писем (заказ/оплата/возврат/отправка/доставка) в минутах; 1440 = 24 ч (этап 6.4). |
| `MAILPIT_ENABLED` | `true` | да | вручную | — | Запуск Mailpit в локальном окружении (make init/up/dev; compose profile). **`false` в production** (валидатор запрещает `true` при `NODE_ENV=production`). |
| `MAILPIT_UI_PORT` | `8025` | нет | вручную | — | Порт Web UI Mailpit на хосте (только `127.0.0.1`). |

## Платежи (этап 6.2)

Демонстрационные способы оплаты — штатный Payment Module Medusa с провайдерами по контракту `AbstractPaymentProvider` (решение №41 в [docs/PROGRESS.md](PROGRESS.md)): `pp_cod_cash` (оплата при получении — доступен во всех окружениях) и `pp_demo_online` (тестовая фиктивная онлайн-оплата — только development/test). Полная архитектура, статусы, тестовые сценарии и подключение собственных провайдеров — [docs/payments.md](payments.md).

| Переменная | Значение по умолчанию | Обязательна | Заполнение | Доступ | Назначение |
|---|---|---|---|---|---|
| `PAYMENT_DEMO_WEBHOOK_SECRET` | — | да (вне production) | [auto] | private | Секрет HMAC webhook-а демо-провайдера онлайн-оплаты (`POST /hooks/payment/pp_demo_online`, заголовок `x-demo-signature`). Генерируется `make init` (hex, 32 символа; минимум 16); передается только backend-контейнерам и тест-раннеру. В production не используется: провайдер там не регистрируется (условная регистрация в `medusa-config.ts` + `validateOptions`), а выбор фиктивных провайдеров блокирует серверный guard `payment-access.ts`. |

Production: доступный покупателю способ — только `pp_cod_cash` (и реальные провайдеры, подключенные разработчиком); `pp_system_default` — служебный (mark-as-paid) и с регионом не связывается.

## Nuxt (storefront)

| Переменная | Значение по умолчанию | Обязательна | Заполнение | Доступ | Назначение |
|---|---|---|---|---|---|
| `NUXT_PORT` | `3000` | да | вручную | private | Порт витрины (внутри и снаружи Docker). |
| `NUXT_PUBLIC_SITE_URL` | `http://localhost:3000` | да | вручную | public | Публичный URL витрины. Используется как `storefrontUrl` в admin-ссылках. |
| `NUXT_PUBLIC_MEDUSA_TIMEOUT_MS` | `15000` | нет | вручную | public | Таймаут запросов Commerce Client к Medusa (мс). Передается витрине compose-ом; `0` отключает. |

Дополнительные переменные для витрины собираются из других секций:

- `NUXT_MEDUSA_URL` ← `MEDUSA_INTERNAL_URL` — приватный (SSR) адрес Medusa;
- `NUXT_PUBLIC_MEDUSA_URL` ← `MEDUSA_PUBLIC_URL` — публичный адрес Medusa для запросов из браузера (Commerce Client);
- `NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY` ← `MEDUSA_PUBLISHABLE_KEY` — publishable API key (публичен по определению).

Роль переменной `MEDUSA_PUBLISHABLE_KEY` для витрины выполняет `NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY` — compose транслирует значение `MEDUSA_PUBLISHABLE_KEY` в публичный runtimeConfig Nuxt.

## Meilisearch

| Переменная | Значение по умолчанию | Обязательна | Заполнение | Доступ | Назначение |
|---|---|---|---|---|---|
| `MEILISEARCH_HOST` | `http://meilisearch:7700` | да | вручную | private | Внутренний Docker-URL Meilisearch (наружу не публикуется). Используется провайдером поиска и сверкой индекса. |
| `MEILISEARCH_MASTER_KEY` | — | да | [auto] | private | Master key Meilisearch (hex, 32 символа; минимум 16). Используется только внутри backend-контейнеров: провижинирование API-ключей с минимальными правами (search/индексация) и чтение сырых документов сверкой индекса. |
| `MEILISEARCH_INDEX_PREFIX` | `store` | да | вручную | private | Префикс физических поисковых индексов (`store_products_vN`). |
| `MEILISEARCH_STOP_WORDS` | — (встроенный набор `["и","в","с","для","на"]`) | нет | вручную | private | Стоп-слова полнотекстового поиска: JSON-массив строк (`MEILISEARCH_STOP_WORDS=["и","в","с","the"]`). Читается при загрузке определения индекса; применяется к физическому индексу при создании/миграции версии (`make search-init` / `make search-reindex`). Некорректный JSON не роняет backend — значение по умолчанию + предупреждение в логах. |
| `MEILISEARCH_SYNONYMS` | — (пусто) | нет | вручную | private | Синонимы полнотекстового поиска: JSON-объект `{"слово":["синоним1","синоним2"]}` (двунаправленные синонимы Meilisearch). Способ применения — как у стоп-слов. Формат и примеры — [docs/search.md](search.md). |
| `SEARCH_RECONCILE_CRON` | `0 * * * *` | нет | вручную | private | Расписание (cron) scheduled job сверки индекса с PostgreSQL (этап 3.6.2): обнаруживает отсутствующие/устаревшие/лишние документы и точечно ремонтирует затронутые товары через Search Module. Ручной запуск — `make search-reconcile`. |

## Initialization

| Переменная | Значение по умолчанию | Обязательна | Заполнение | Доступ | Назначение |
|---|---|---|---|---|---|
| `SEED_DEMO_DATA` | `true` | да | вручную | private | `true` — seed создает демо-каталог (3 категории, 10 товаров, остатки). `false` — только базовая конфигурация магазина. |
| `STATUS_TIMEOUT` | `180` | нет | вручную | — | Таймаут ожидания готовности сервисов в `status.sh --wait` (секунды). Используется только `make init`/`make up`. |

## Правила безопасности

1. `.env` никогда не коммитится (`.gitignore`) и не копируется в Docker-образы (`.dockerignore`).
2. В браузер попадают только `NUXT_PUBLIC_*` и publishable API key — серверные секреты (`JWT_SECRET`, `COOKIE_SECRET`, `ADMIN_PASSWORD`, пароли БД) в клиентский код не передаются.
3. Compose-конфигурация использует синтаксис `${VAR:?error}` — запуск с незаполненной обязательной переменной падает с понятным сообщением до старта контейнеров.
4. При добавлении новой переменной: обновите `.env.example`, этот файл и при необходимости `validate-env.mjs` и `docker-compose.yml`.


### Переменные изолированного test runner (02.12.2026)

Оператор не добавляет их в рабочий .env: runner/Compose задают только в тестовых контейнерах `INTEGRATION_TEST_PROJECT=ecommerce-integration-<timestamp>-<random>`, `SDK_TEST_ENV=isolated`, `TEST_STOREFRONT_URL=http://localhost:3000`, NODE_ENV=test. Имя проекта сверяется с bootstrap marker в test-config volume, publishable key читается оттуда же. DB — starter_integration в собственной PostgreSQL; сервисные URL фиксированы тестовым override, внешняя SMTP-авторизация выключена. NUXT_CONTENT_SOURCE=medusa для фактической приемки Nitro CMS SSR; LocalContentSource дополнительно проверяется unit/read-only сценариями. Корневые адреса основного магазина и ключ не переписываются. Команды — [testing.md](testing.md).

Этап10: изолированный Compose теперь запускает Nitro с NUXT_CONTENT_SOURCE=medusa, чтобы реальный SSR и публикация CMS проходили приемку на тестовой БД; локальный источник сохраняется в unit/read-only сценариях. NUXT_PUBLIC_SITE_URL также передается backend через общий environment и используется штатным admin.storefrontUrl для «Открыть на сайте». Новых переменных/секретов не добавлено; изменение deployment checkout не применяет миграции и не пересоздает основной магазин автоматически.

### URL Redirects: безопасная активация (03.12.2026)

`URL_REDIRECTS_ENABLED=false` по умолчанию в корневом .env.example. Compose передает флаг Medusa (условная регистрация модуля) и Nitro как `NUXT_URL_REDIRECTS_ENABLED` (приватный runtimeConfig). В изолированном тестовом окружении включен. Пока выключен, URL hooks/subscriber/CMS wrappers не обращаются к новым таблицам; storefront middleware не выполняет resolver lookup. API resolver возвращает null, Admin операции недоступны. Это позволяет перенести код без применения миграций основного магазина. Включение — только согласованная активация с backup, schema migration и `pnpm url-redirects:init` до допуска URL-изменений, см. seo.md §20.1. Установить флаг только в одном процессе недостаточно: API/воркеры и Nitro должны иметь согласованную конфигурацию. Отключение не удаляет историю из PostgreSQL. Первый baseline не восстанавливает адреса, измененные до активации.

### Backup Admin runner (opt-in)

Root .env only: BACKUP_ADMIN_ENABLED=false by default; BACKUP_ADMIN_USER_IDS comma-separated native Medusa user IDs (deny by default); BACKUP_RUNNER_URL=http://host.docker.internal:9871 for the current Docker Desktop layout; BACKUP_RUNNER_TOKEN random base64url secret >=43characters (server-only); BACKUP_RECIPIENT existing public age1 recipient. Never configure a private age key. Compose passes only feature/operator IDs/runner URL/token to Medusa; recipient is read by host runner from root .env. `make backup-admin` starts a loopback-only host executor of the same CLI. No Docker Socket is mounted into backend. Current runner supports only the existing local Docker Desktop/local-files layout; Linux host-gateway/listener/firewall/supervisor requires explicit deployment adaptation. Listener never binds0.0.0.0. Changing runner settings requires runner restart; changing backend settings requires Medusa recreation. Existing CLI backups remain downloadable, without plaintext extraction. No migrations/seed/reindex needed. In a runner crash, unknown jobs/CLI lock require operator inspection, not automatic retry or lock deletion.

Admin passwords — явное исключение по требованиям8.5: только скрытый ввод/JSON stdin операторских команд, не постоянные env-параметры. `INSTALL_FLAGS`/`ADMIN_FLAGS` принимают только `--non-interactive`, не секреты; `.starter-install.json` — локальные не секретные checkpoints.

### Диагностика SMTP (8.5, 09.12.2026)

| Переменная | По умолчанию | Назначение |
|---|---|---|
| SMTP_CONNECTION_TIMEOUT_MS | 10000 | Установление TCP-соединения |
| SMTP_GREETING_TIMEOUT_MS | 10000 | Ожидание greeting SMTP |
| SMTP_SOCKET_TIMEOUT_MS | 30000 | Простой SMTP-сокета |
| NOTIFICATION_RETRY_MAX_ATTEMPTS | 3 | Общее число попыток, включая первую; допустимо1–10 |

Таймауты — положительные целые до600000мс. Это настройки транспорта, не повышение таймаутов тестов. Admin reset использует публичный MEDUSA_PUBLIC_URL с `/app`, customer reset — NUXT_PUBLIC_SITE_URL. В production Mailpit выключен; нужны рабочий SMTP и NOTIFICATION_ENABLED=true. Retention не активирован.

### Notification retention (8.5)

Backend-only: NOTIFICATION_RETENTION_ENABLED=false, NOTIFICATION_RETENTION_DRY_RUN=true, NOTIFICATION_RETENTION_CRON='0 3 * * *', NOTIFICATION_RETENTION_SUCCESS_DAYS=30, NOTIFICATION_RETENTION_FAILURE_DAYS=90, NOTIFICATION_RETENTION_FEED_DAYS=90, NOTIFICATION_RETENTION_BATCH_SIZE=200. Сроки — целые1–36500дней, batch1–1000; некорректные значения отклоняются до записи. Автоочистка не связана с NOTIFICATION_ENABLED. Dry-run доступен при выключенной автоматике; manual apply требует JSON acknowledgement. Main .env/автоматика текущей задачей не меняются. Точные команды и ограничения — [notifications.md](notifications.md#настройки-и-безопасная-активация-в-существующем-магазине).

### Хранение CSV экспорта

Задание `export-retention` ежедневно в 03:30 по часовому поясу процесса удаляет приватные CSV штатного экспорта старше 30 дней. Новые переменные окружения не нужны. Проверяются обе временные метки ключа и время изменения файла. Поддерживаются product, order, inventory-item и customer exports. JSON, изображения, публичный каталог, подкаталоги и символические ссылки пропускаются. Удаление выполняет штатный File Module. Новая ссылка на удалённый CSV работать не будет, уведомление может оставаться в ленте.

Формат `private-<13 цифр>-<13 цифр>-<тип>-exports.csv` зарезервирован для экспортов. Штатные потоковые экспорты не имеют отдельного признака происхождения, поэтому определение опирается на этот строгий формат. Не загружать вручную другие приватные CSV с таким именем. Для нескольких серверов приватное хранилище должно быть общим. Срок и расписание заданы в `backend/src/jobs/export-retention.ts`.
