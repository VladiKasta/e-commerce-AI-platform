# Тестирование: руководство разработчика

Практическое руководство по автотестам eCommerce Starter Kit. Постоянный принцип — **Test Our Code, Not Dependencies** ([AGENTS.md](../AGENTS.md), принцип 11): тестируем собственную бизнес-логику, расширения, безопасность, конфигурацию и интеграционные контракты; внутренние тесты Medusa/Nuxt не дублируем; для штатных возможностей достаточно критических пользовательских сценариев и совместимости.

---

При проверке витрины выполняйте `make lint`, `make typecheck` и `make test` последовательно. Nuxt prepare временно пересоздаёт .nuxt/tsconfig.json в рабочем каталоге. При одновременном запуске Vitest может прерваться до выполнения тестов. Подробности и результаты в [приёмке 10.10](storefront-acceptance.md).

Production installer: `node --test infrastructure/scripts/install-production.test.mjs infrastructure/scripts/operator.test.mjs` проверяет собственную валидацию, TLS, отсутствие credentials в argv/checkpoint, отказы на существующих данных и resume. Фактическая изолированная проверка — `node infrastructure/scripts/install-production-acceptance.mjs`: копирует исходники без env/media/секретов во временный каталог, использует уникальный Docker project/release, сертификат для `shop.localhost`/`api.localhost`, доверенный только тестовому curl, и loopback 80/443 (должны быть свободны). Проверяет build/миграции/seed, искусственный сбой до bootstrap, продолжение, native admin login, отсутствие demo и no-op повтор. В конце останавливает только свой проект; volumes и приватные диагностики сохраняются. Рабочий магазин не используется. Тест не заменяет публичную VPS-приемку.

## Содержание

- [Стек и конфигурация](#стек-и-конфигурация)
- [Структура тестовых файлов](#структура-тестовых-файлов)
- [Запуск тестов](#запуск-тестов)
- [Подготовка окружения](#подготовка-окружения)
- [Fixtures и очистка данных](#fixtures-и-очистка-данных)
- [Написание unit-теста](#написание-unit-теста)
- [Написание интеграционного теста](#написание-интеграционного-теста)
- [Проверка собственного API-маршрута](#проверка-собственного-api-маршрута)
- [Проверка подписчика и провайдера](#проверка-подписчика-и-провайдера)
- [Диагностика упавших тестов](#диагностика-упавших-тестов)
- [Правила безопасного запуска](#правила-безопасного-запуска)

---

## Стек и конфигурация

| Компонент | Версия | Назначение |
|---|---|---|
| **Vitest** | 5.1.2 (devDependency `storefront`) | Единственный test runner проекта; unit- и интеграционные тесты в одном конфиге |
| TypeScript strict | 6.0.3 | Спеки типизируются как остальной код |
| Живая Medusa | 2.23.0 (отдельный demo-стек Docker Compose на прогон) | Интеграционные тесты ходят реальным HTTP в Store/Admin API |
| Mailpit | profile `mailpit` | Чтение фактически отправленных писем через REST API (`/api/v1/messages`) |

Тесты живут в пакете `storefront` (запуск всегда через контейнер — Node.js на хосте не нужен). Конфигурация — [storefront/vitest.config.ts](../storefront/vitest.config.ts):

- `environment: "node"`, `include: ["tests/**/*.spec.ts"]`;
- `fileParallelism: false` — файлы выполняются **последовательно**: интеграционные сценарии делят один живой индекс Meilisearch (сверка намеренно повреждает и ремонтирует его), а auth-файлы — общие IP-бакеты rate limiting;
- `sequence.sequencer` — штатный BaseSequencer Vitest5: точные demo catalog/reconcile проверки перед мутациями, auth notifications перед остальными auth-потребителями, rate-limit exhaustion последним. Не поддерживаемый sortTestsFiles больше не используется.

Helpers и fixtures централизованно НЕ вынесены: каждый спек самодостаточен (локальные `rawFetch/storeFetch/adminFetch`, типы только используемых полей, уникальные данные прогона). Это осознанно — спеки разных этапов независимы и читаются как документация сценария.

## Структура тестовых файлов

```text
storefront/tests/
├── unit/  (24 файла) — без Medusa: чистые функции, собственные модули
│   commerce-client / commerce-error / format-price / product-price — фасад витрины
│   payment-providers — контракты демо-провайдеров, HMAC-webhook, production-глушилка
│   search-documents / search-reconcile / search-meilisearch-unavailable — поисковый слой
│   content-local-source / content-demo — локальный источник контента и демо-набор (этап 7.2, расширен 7.8)
│   content-local-extensions — навигация/настройки/поля баннеров/блоки главной локального источника (7.8)
│   content-source-resolve — выбор источника CONTENT_SOURCE, контракт фабрики (7.8)
│   content-medusa-source — контракт MedusaContentSource на заглушке транспорта (7.8)
│   content-store-cache — обертка кеша Store API контента, fail-open, TTL расписания (7.8)
│   rich-text-roundtrip — round-trip контракт редактора: диалект, идемпотентность, серверная валидация 7.5 (этап 7.6)
│   markdown-render — единый безопасный конвейер Markdown → HTML: диалект + XSS fixtures (этап 7.6)
│   content-module-validation — серверная валидация Medusa Content Module (7.4, усилена 7.5)
│   content-page-templates — реестр шаблонов страниц: инварианты конфигурации, валидация template при записи, проекция Store API (7.9)
│   commerce-seo — серверный SEO-контракт metadata.seo: commerceSeoSchema + чистые функции middleware (8.2; реконструкция metadata категорий — 8.3); интеграционный файл расширен тестом реконструкции (чужие ключи, seo:"" и null на маршруте категорий)
│   commerce-seo-form — чистые преобразования SEO-виджетов Admin UI (8.3): разбор metadata.seo в форму (включая legacy: строка вместо объекта, неизвестные поля, неверные типы, битые OG-ссылки), payload сохранения и очистки, три состояния robots, seoTextPosition, канонические снимки конфликтов, dirty-определение
│   store-commerce-seo-projection — публичная allowlist-проекция metadata.seo маршрутов 8.4: состав полей, вырезание опасных legacy-URL, robots три состояния, seoTextPosition after по умолчанию, деградация OG при удаленном файле (фейк File Module), отсутствие утечки чужих ключей
│   content-admin-form — чистые помощники форм Admin UI контента: slug/даты/состояние баннеров/порядок/сериализация (этап 7.7, template — 7.9)
│   upload-csv-protection — контент-проверки CSV и связка «расширение + MIME-allowlist + содержимое» в защите загрузок (8.7.2): UTF-8/BOM, NUL/UTF-16/EXE, HTML/SVG/XML-документ, text/* вне allowlist, подмена MIME, лимит размера, регрессия magic bytes изображений и запрета SVG
│   file-protected — провайдер file-protected и маршрут скачивания (8.7.2.2, решение №54): fail-closed классификация public/private по точке создания, форматы ключей/URL (/static против /admin/downloads), декодирование содержимого localfs (base64 ↔ UTF-8 chunk-JSON), path traversal в ключах, резолверы конфигурации, classifyUploadAccess, containment маршрута + symlink escape, Content-Type whitelist, Content-Disposition RFC 5987
│   products-seo-hook — чистая функция productsSeoValidation workflow-hook-а SEO (8.7.2): валидный seo, javascript:-URL, строковые robots, неизвестные поля, не-объектный seo, пары ogFileId/ogFileAlt, семантика ""/null, сторонние ключи, идентификация проблемного товара
├── integration/  (23 файла) — живая Medusa: Store/Admin API, Mailpit
    store-api, store-cart-checkout, store-shipping, store-payment-providers,
    store-order-notifications, store-order-tracking, store-auth-customers,
    store-auth-security, store-auth-ratelimit, store-auth-notifications,
    catalog-search, search-reconcile, search-sync-events, admin-attributes,
    admin-content, store-content, admin-uploads-security,
    admin-content-ui-contract, admin-commerce-seo, admin-file-protection,
    content-medusa-adapter — приемочный сценарий этапа 7.8 через MedusaContentSource на живой Medusa,
    store-content-cache — кеш/инвалидация/расписание баннеров Store API контента (7.8),
    store-commerce-seo — публичный SEO API 8.4 (маршруты 100–102): allowlist-проекция, видимость publication/sales channel/категорий, идентичный 404, publishable key, отражение Admin-обновлений, очистка seo:"" без потери чужих ключей, guard OG-файлов, сверка поиска после очистки,
    admin-file-protection — приватное хранилище и защищенное скачивание (8.7.2.2): классификация изображений/CSV, аноним/customer JWT/publishable key → 401, cookie-сессия (механизм Admin UI) и Bearer → 200 с заголовками, traversal → 404, контракты GET/DELETE /admin/uploads/:id
```

| Файл | Тип | Что проверяет | Чей код |
|---|---|---|---|
| unit/commerce-client | unit | Фасад `useCommerce()` над js-sdk: регионы, рассчитанные цены, пагинация, таймауты | собственный |
| unit/commerce-error | unit | Нормализация ошибок в `CommerceError` (сеть/HTTP/Medusa) | собственный |
| unit/format-price | unit | `Intl.NumberFormat` ru-RU | собственный |
| unit/product-price | unit | Отображение рассчитанных цен/скидок витрины | собственный |
| unit/payment-providers | unit | Контракт `AbstractPaymentProvider` демо-онлайна (исходы, подпись, deferred), COD, production guard | собственный |
| unit/search-documents | unit | Трансформацию товаров/вариантов/характеристик/цен в поисковые документы (импорт реального кода индексатора) | собственный |
| unit/search-reconcile | unit | Каноническое сравнение сверки индекса | собственный |
| unit/search-meilisearch-unavailable | unit | Деградация каталог-сервера при недоступности Meilisearch | собственный |
| unit/content-local-source | unit | Локальный источник контента: валидация, черновики, дубликаты slug, пагинация/сортировки, расписание баннеров, path traversal, некорректные файлы (изолированные fixtures во временных каталогах) | собственный |
| unit/content-demo | unit | Поставляемый демо-набор контента: read-only проверка записей, черновика, медиа и согласованности с демо-способами backend | собственные данные |
| unit/content-module-validation | unit | Серверная валидация Content Module (этап 7.4, усилена 7.5): slug/зарезервированные имена, Markdown без HTML и с безопасными ссылками внутри, protocol-relative URL и управляющие символы, расписание баннеров, SEO-контракт (пары ogFileId+alt), блоки главной, навигация, публичные настройки (импорт реального кода модуля из backend) | собственный модуль |
| unit/content-admin-form | unit | Чистые помощники форм Admin UI контента (этап 7.7; template — 7.9): транслитерация slug, вычисляемое состояние баннеров, локальное время ↔ UTC, дерево/порядок навигации, сериализация форм в тела Admin API (null-очистка), SEO-форма; сериализация `pageBody` (template отправляется только при изменении — правка остальных полей при недоступном шаблоне сохраняется) и признак недоступного шаблона (импорт реального кода из backend) | собственный UI-слой |
| unit/content-local-extensions | unit | Расширения локального источника (7.8): меню навигации (location, один уровень, безопасные URL, отсутствие файла → null), настройки сайта (презентационные поля, секреты отвергаются), мобильные изображения/текст/подпись баннеров, блоки главной image/link (изолированные fixtures) | собственный источник |
| unit/content-source-resolve | unit | Выбор источника `CONTENT_SOURCE` (7.8): local/medusa, регистронезависимость, понятная ошибка конфигурации, требование publishable key, методная поверхность контракта | собственная фабрика |
| unit/content-medusa-source | unit | Контракт MedusaContentSource (7.8) на заглушке транспорта: DTO-отображение, 404 → null, сеть/таймаут/400/некорректное тело → типизированные ошибки, предвалидация slug, нормализация пагинации/фильтров | собственный адаптер |
| unit/content-store-cache | unit | Обертка кеша Store API контента (7.8, импорт реального кода backend): попадание/промах/запись конверта, fail-open при отказе Cache Module, TTL границ расписания баннеров, карта инвалидации | собственный кеш-слой |
| unit/content-page-templates | unit | Реестр шаблонов страниц (7.9, импорт реального кода backend): стартовые идентификаторы, инварианты конфигурации (дубликаты/отсутствие default/пустые поля/мусорный id), серверная валидация template (зарегистрированный принят; неизвестный/null/пустая строка/путь/URL отвергнуты; отсутствие = default/«не менять»), публичная проекция Store API передает значение БД как есть (включая удаленный из реестра) с защитным default | собственный модуль |
| unit/rich-text-roundtrip | unit | Round-trip контракт редактора (этап 7.6): поддерживаемые узлы Tiptap без потерь, идемпотентность повторного открытия, round-trip вывод валидируется серверными схемами 7.5, демо-контент, голые email не превращаются в mailto | собственная конфигурация |
| unit/markdown-render | unit | Единый безопасный конвейер Markdown → HTML (этап 7.6): рендер диалекта, XSS fixtures (javascript:/data:/vbscript:, entities, protocol-relative, event handlers, script/iframe, inline styles), детерминированность SSR | собственный конвейер |
| unit/commerce-seo | unit | Серверный SEO-контракт `metadata.seo` (этап 8.2, импорт реального кода backend): `commerceSeoSchema` (общие поля contentSeoSchema + seoText ≤20 000/seoTextPosition; strict, типы, URL, Markdown, парность ogFileId+ogFileAlt, false ≠ отсутствие), совместимость контентной схемы (коммерческие поля не приняты), чистые функции middleware (семантика undefined/""/null/объект/чужой тип, сбор metadata из batch-форм) | собственный контракт |
| unit/commerce-seo-form | unit | Чистые преобразования SEO-виджетов Admin UI (этап 8.3, импорт реального кода backend): `metadata.seo` → форма (валидная, отсутствующая, null, legacy-строка, неизвестные поля, неверные типы, неполные/битые OG-пары), форма → объект seo и патч `{metadata:{seo:…\|""}}` (очищенные поля исключаются, `metadata: null`/`{}` не порождаются), три состояния robots (undefined не пишется, true/false пишутся явно), seoTextPosition (after не пишется), канонические снимки для конкурентной проверки, dirty-детекция (наследование ↔ явные значения различаются), неизменность контентной сериализации seoFromForm | собственный UI-слой |
| unit/store-commerce-seo-projection | unit | Публичная allowlist-проекция `metadata.seo` маршрутов 8.4 (импорт реального кода backend, фейк File Module): полный SEO-блок и частичный, `seo: null` (отсутствие/null/не-объектные legacy-формы), пустые значения, robots три состояния (явный false сохраняется, строковое legacy вырезается), seoTextPosition материализуется (отсутствие/мусор → after), canonicalUrl по серверному allowlist (опасные legacy вырезаются), OG-пары (без пары вырезается, удаленный файл — деградация), неизвестные поля не выдаются, metadata целиком не возвращается | собственная проекция |
| unit/upload-csv-protection | unit | Контент-проверки CSV защиты загрузок (8.7.2, импорт реального кода backend): корректный UTF-8/кириллица/BOM; NUL-байты, некорректный UTF-8 (JPEG-байты), HTML/SVG/XML-документы, пустой файл → ошибки; MIME-allowlist (`text/csv`/`application/vnd.ms-excel` — как у штатного Admin UI), `text/plain`/`image/png` для `.csv` → 400; расширение `.csv` (регистр, двойное расширение); регрессия magic bytes изображений и запрета SVG; лимит `UPLOAD_MAX_FILE_SIZE_MB` для CSV | собственный middleware |
| unit/file-protected | unit | Провайдер `file-protected` и маршрут скачивания (8.7.2.2, решение №54, импорт реального кода backend): fail-closed классификация по точке создания (public → каталог public, private/undefined → приватный), форматы ключей `private-<ts>-` и URL (`${backend}/static/<key>` против `${backend}/admin/downloads/<key>`), декодирование содержимого localfs (base64 изображение, UTF-8 chunk-JSON импорта), `getPresignedDownloadUrl` (404 отсутствующего), delete (префикс private-, идемпотентность), path traversal в ключах, резолверы конфигурации (`MEDUSA_PUBLIC_URL`, `FILE_PRIVATE_DIR`), `classifyUploadAccess` (изображения → public, CSV/неизвестные → private), валидация ключей маршрута (префикс/слэши/управляющие символы/длина), containment маршрута + **symlink escape**, Content-Type whitelist, отображаемое имя и Content-Disposition RFC 5987 (кириллица) | собственный провайдер и маршрут |
| unit/products-seo-hook | unit | Чистая функция `productsSeoValidation` workflow-hook-а SEO (8.7.2, импорт реального кода backend): товары без metadata/без seo, валидный seo + сбор ogFileId, семантика `""`/null, `javascript:`-URL, строковые robots, неизвестные поля, не-объектный seo, парность ogFileId/ogFileAlt, сохранение сторонних ключей, идентификация проблемного товара, толерантность к не-массиву | собственный hook |
| integration/store-api | интегр. | Контракт штатного Store API (products/regions/categories/collections), на который опирается витрина | контракт зависимости |
| integration/store-cart-checkout | интегр. | Критический сценарий покупки: корзина→заказ, серверные цены/остатки, промокоды, защита от подмены, guards | сценарий + guards |
| integration/store-shipping | интегр. | Способы доставки (seed-конфигурация, порог бесплатной), полный COD checkout с отгрузкой | сценарий + seed |
| integration/store-payment-providers | интегр. | Жизненный цикл демо-платежей: COD, webhook-и, конкурентные доставки | собственный провайдер |
| integration/store-order-notifications | интегр. | Транзакционные письма: состав, семантика частичных операций, идемпотентность, race-сценарии | собственный контур |
| integration/store-order-tracking | интегр. | Маршрут `GET /store/orders/:id/tracking`: контракт + матрица доступа + санитизация Store API | собственный маршрут |
| integration/store-auth-customers | интегр. | Контракт Auth/Customer API: регистрация, вход, токены, профиль, transfer | контракт зависимости |
| integration/store-auth-security | интегр. | Guards 5.2.1/5.3.1: корзины/заказы/платежи — доступ только владельцу | собственные middleware |
| integration/store-auth-ratelimit | интегр. | Rate limiting входа/регистрации/сброса (429, Retry-After) | собственный middleware |
| integration/store-auth-notifications | интегр. | Письма с одноразовыми токенами (reset, transfer) | собственный контур |
| integration/catalog-search | интегр. | Каталог/поиск/фасеты: собственные маршруты `/store/catalog`, `/store/search` | собственный сервис |
| integration/search-reconcile | интегр. | Сверка и ремонт индекса (4 типа повреждений + полная потеря) | собственный job |
| integration/search-sync-events | интегр. | Событийная синхронизация характеристик с индексом | собственный подписчик |
| integration/admin-attributes | интегр. | Admin API модуля `catalog_attributes` (CRUD, каскады) | собственный модуль |
| integration/admin-content | интегр. | Admin API Content Module (этап 7.5; шаблоны — 7.9): жизненный цикл страниц, публикация (`published_at`), правила категорий/навигации, singleton, slug/зарезервированные имена, медиа (несуществующий file_id, повторное использование), серверная валидация вредоносных данных, матрица авторизации (аноним/invalid token/customer JWT → 401; admin JWT/session → 200); реестр шаблонов (маршрут 99: авторизация, стартовые записи), template страниц (default при создании, смена без изменения остальных полей, «не менять» при отсутствии, неизвестный/null/пустая строка/путь/URL → 400) | собственный модуль |
| integration/store-content | интегр. | Store API контента (этап 7.5; template — 7.9): только опубликованное, байт-в-байт одинаковый 404 (черновик/снятие/удаление), невозможность обхода фильтров, скрытая рубрика (доступ без раскрытия), расписание баннеров (границы UTC), DTO-проекция (медиа по URL, без `file_id` и служебных полей), publishable key обязателен; `template` в DTO страницы и списках, смена шаблона видна немедленно (страницы не кешируются) | собственный модуль |
| integration/admin-uploads-security | интегр. | Серверная защита Upload API (этап 7.6 + CSV 8.7.2): валидные JPEG/PNG/WebP (включая сценарий изображений товаров), поддельный MIME/EXE и SVG → 400, лимиты размера/количества, управляющие символы в имени, guard удаления — 409 для используемых контентом (file_id и URL в Markdown), физическое удаление свободного файла, демо-SVG seed остаются доступны; CSV (8.7.2): валидный `text/csv` и `application/vnd.ms-excel` принимаются, бинарный/NUL/UTF-16 файл с расширением `.csv` → 400, HTML/SVG/XML-содержимое → 400, `text/plain` и подмененный MIME → 400 (allowlist закрыт) | собственные middleware |
| integration/admin-file-protection | интегр. | Приватное хранилище и защищенное скачивание на живой Medusa (8.7.2.2, решение №54): изображение → прежний URL `/static/<key>`, анонимно доступен; CSV импорта → ключ `private-*`, URL `/admin/downloads/<key>`, физически отсутствует в static (404), анонимно → 401; скачивание админом (Bearer) и cookie-сессией (механизм `<a download>` штатного Admin UI) → 200 + `attachment`/`no-store`/`nosniff`/Content-Length/Content-Type + идентичность содержимого; customer JWT и publishable key → 401; несуществующий ключ, path traversal, ключ публичного файла → единый 404; контракты `GET/DELETE /admin/uploads/:id` (ссылка скачивания, удаление приватного файла) | собственный провайдер и маршрут |
| integration/admin-import-export | интегр. | Штатный CSV-импорт/экспорт на живой Medusa (8.7.2): полный цикл импорта (upload → `POST /admin/products/imports` 202+summary → confirm → фоновая обработка → товар создан, `metadata.seo` и сторонние ключи сохранены, feed-уведомление об успехе); невалидный `metadata.seo` (javascript:-URL) → транзакция failed на workflow-hook, **товары не сохранены (компенсация)**, feed-уведомление о провале; пред-валидация (неизвестная колонка → 400); экспорт → feed-уведомление с файлом → скачивание **с admin Bearer (8.7.2.2: файл экспорта приватный — анонимно 401, по статическому пути 404)**; Product Id/Variant Id, UTF-8/кириллица, отсутствие Product Metadata, файл удаляется в afterAll. Отмена до подтверления — upstream-баг 2.23.0 (500), задокументирован, тестом не покрывается | собственный hook + контракт интеграции |
| integration/admin-commerce-seo | интегр. | Серверный SEO-контракт `metadata.seo` на штатных Admin-маршрутах (этап 8.2; реконструкция категорий — 8.3): merge-семантика (seo целиком, чужие ключи сохраняются), `""`/null, batch-обновление, отрицательная матрица (строка/unknown/типы/javascript:/HTML/лимит/пары/несуществующий ogFileId → 400), категории и коллекции; **реконструкция на маршруте категорий** (SEO-запись сохраняет чужие ключи, `seo: ""` удаляет ключ, null сохраняется, payload-ы без seo не затрагиваются); guard удаления файлов — 409 для `ogFileId`/URL в seoText товара/категории/коллекции и 200 после очистки; изолированные сущности прогона удаляются набором | собственные middleware + контракт |
| integration/admin-content-ui-contract | интегр. | Контракт Admin UI контента (этап 7.7): null-очистка полей новости/баннера/настроек (null ≠ undefined, пары file_id+alt вместе), favicon_alt хранится и возвращается (дефект 7.5 исправлен), редакционная дата published_at фиксируется первой публикацией; singleton настроек восстанавливается в afterAll | собственный модуль + UI-контракт |
| integration/content-medusa-adapter | интегр. | Приемочный сценарий этапа 7 через MedusaContentSource на живой Medusa (7.8; template — 7.9): черновик → null, публикация → DTO, безопасный Markdown-рендер, правка отражается, снятие/удаление без устаревшего ответа, пагинация, фильтр рубрики, баннеры (mobile/linkLabel), меню/настройки/главная; баннеры — полингом (кеш + инвалидация); `template` через адаптер (default после создания, смена — мгновенно, паритет контракта) | собственный адаптер |
| integration/store-commerce-seo | интегр. | Публичный SEO API (этап 8.4, маршруты 100–102): allowlist-проекция (только ключ seo, без ogFileId/чужих ключей metadata), `seo: null` без индивидуального SEO, seoTextPosition after, robots true/false/отсутствие; видимость — draft → публикация → soft-deleted (одинаковый 404 байт-в-байт на одном handle), другой sales channel (невидим → привязка к каналу ключа открывает), неактивная/внутренняя категория, коллекция без скопинга; publishable key (без/невалидный → 400 not_allowed); отражение штатных Admin-обновлений без переиндексации, очистка `seo: ""` с сохранением чужих ключей; guard OG-файла (409/200/недопустимая повторная ссылка); изолированные сущности удаляются с контролем статусов, сверка поиска после очистки — 0 расхождений | собственные маршруты |
| integration/store-content-cache | интегр. | Кеш публичного контента Store API (7.8): событийная инвалидация навигации (создание/удаление пункта) и настроек (правка/восстановление), расписание баннеров через кеш (появление/исчезновение точно по границе без события модели), мгновенная публикация/снятие страницы (маршруты по slug не кешируются) | собственный кеш-слой |

Аудит 6.5 (все 22 файла): удалять/объединять нечего — каждый файл закрывает отдельную доменную область; дублирования внутренних тестов Medusa нет (штатные маршруты покрыты только как контракты/критические сценарии витрины). Обоснования — в [PROGRESS.md](PROGRESS.md), этап 6.5.

## Запуск тестов

Все команды — из корня репозитория, Docker Compose; Node.js на хосте не требуется:

```bash
make test       # unit + все integration, новый чистый demo-магазин на каждый вызов
make test-sdk   # три SDK integration-файла, такой же новый чистый магазин
make test-unit  # только unit, без backend/мутаций
make lint
make typecheck

# Один или несколько файлов (также свежий изолированный стек):
bash infrastructure/scripts/test-isolated.sh tests/integration/catalog-search.spec.ts tests/integration/search-reconcile.spec.ts tests/integration/content-sdk.spec.ts
# Один сценарий:
bash infrastructure/scripts/test-isolated.sh tests/integration/store-payment-providers.spec.ts -t "неверная подпись"
```

Прямой `vitest` integration внутри основного контейнера **запрещен общим setup guard до исполнения тестового файла**. Тестовый runner создает новый Compose-проект `ecommerce-integration-<UTC timestamp>-<random>` с собственной БД `starter_integration`, Redis, Meilisearch, Mailpit и файловыми volumes. Миграция → штатный demo seed → admin → фиксированные даты двух поколений demo-каталога → штатный search reindex swap → Medusa/Nuxt healthy → read-only preflight (12 товаров в Store API и каталоге, Content/SEO endpoints) → Vitest.

Каждый новый прогон получает исходные остатки/контент/покупателей, не завися от импортов и прошлых тестов. Исходные 10 товаров имеют fixture created_at 01.01.2026, longsliv-meduza/sumka-shopper-eko — 02.01.2026: это воспроизводит исходную проверку newest, не меняет production seed/бизнес-логику и не ослабляет assertions. Реальные идентификаторы выбираются по стабильному handle; старые ID dev-базы не используются.

Runner останавливает/удаляет **только свои контейнеры и сеть** при завершении, в том числе при ошибке; volumes сохраняются. Имя проекта печатается в начале лога. Старый SDK-проект и рабочий магазин не трогаются. Повторный запуск всегда новый; сохраненные volumes не переиспользуются как baseline. Не запускайте вручную down -v/volume prune. Сохраненные тестовые volumes расходуют место; удаление — отдельная явная операция владельца, runner этого не делает.

## Подготовка окружения

Нужны рабочий Docker/Compose и валидный корневой .env для сборки/credentials. Основной магазин может работать одновременно или быть остановлен. Новые секреты не дублируются в файлах: test init пишет **свой** publishable key и marker проекта в отдельный test-config volume; рабочий .env не монтируется для записи. Runner экспортирует полученный ключ Nuxt и Vitest из этого volume. Основные сервисные адреса/порты фиксированы override: Medusa `http://medusa:9000`, Meilisearch `http://meilisearch:7700`, Mailpit `http://mailpit:8025`, Nuxt `http://localhost:3000` (Vitest выполняется через exec **в работающем Nuxt контейнере**, а не в пустом one-off). SMTP — только локальный Mailpit, внешние SMTP credentials пусты.

Setup проверяет NODE_ENV=test, SDK_TEST_ENV=isolated, формат имени проекта, адреса, marker и соответствие publishable key тестовому bootstrap. Нет marker/key/правильного адреса — отказ, включая прямой запуск одного изменяющего файла. Это защита от случайной ошибки конфигурации, не sandbox против намеренного обхода test runner. Files выполняются последовательно, порядок задан штатным Vitest 5 sequence.sequencer: точные demo-проверки сначала, auth-notifications перед остальными auth-потребителями, auth-rate-limit последним; прочие файлы в стабильном лексическом порядке. Прежняя sequence.sortTestsFiles игнорировалась установленным Vitest. Таймауты тестов не увеличивались.

## Fixtures и очистка данных

Все интеграционные тесты работают в новом изолированном demo-магазине на каждый запуск. Дополнительно внутри прогона сценарии используют уникальные данные:

- **Уникальные идентификаторы на прогон**: email-ы вида `spec-<этап>-<Date.now()>-…@example.com`, номера треков с временным штампом. Письма фильтруются по адресу получателя — накопление ящика Mailpit между прогонами не ломает подсчеты.
- **Резервирования инвентаря** тестовых заказов удаляются в `afterAll` через Admin API (`DELETE /admin/reservations/:id`) — только свои (по `line_item_id` своих заказов).
- **Отгружаемые остатки**: shipment необратимо списывает `stocked_quantity`; спеки, отгружающие единицы (`store-shipping`, `store-order-notifications`, `store-order-tracking`), фиксируют остаток STICKER-PACK в `beforeAll` и восстанавливают его в `afterAll` тем же Admin API. Тесты воспроизводимы неограниченно.
- **Побочный эффект, не влияющий на воспроизводимость**: тестовые заказы и строки `notification` остаются навсегда (API удаления заказов в Medusa 2.23 нет); seed-данные и пользовательские заказы не затрагиваются.
- **Аварийное завершение прогона** (Ctrl+C, падение контейнера) оставляет активные резервирования тестовых корзин — следующий прогон не зависит от них (остатки списывает только shipment), но при необходимости зачистите вручную (см. «Диагностика»).
- **Порядок файлов фиксирован** через sequence.sequencer; каждый сценарий создает собственные корзины/заказы и не читает данные предыдущих прогонов.

## Написание unit-теста

Unit-тесты проверяют чистый собственный код: утилиты витрины, трансформации, контракты провайдеров. Живая Medusa не нужна. Свой backend-код импортируется напрямую — исходники репозитория примонтированы в контейнер read-only:

```ts
// tests/unit/my-feature.spec.ts
import { describe, expect, it } from "vitest"

type BackendExports = Record<string, unknown>
async function importBackend(relPath: string): Promise<BackendExports> {
  const backendSrc = process.env.BACKEND_SRC_DIR ?? "/server/repo/backend/src"
  return (await import(`${backendSrc}/${relPath}`)) as BackendExports
}

describe("моя функция", () => {
  it("делает то-то", async () => {
    const mod = await importBackend("utils/my-feature.ts")
    expect((mod.myFunction as (x: number) => number)(2)).toBe(4)
  })
})
```

Образцы: `tests/unit/payment-providers.spec.ts` (контракт провайдера: исходы, HMAC, production-глушилка через `static validateOptions`), `tests/unit/search-documents.spec.ts` (импорт реального индексатора). Кросс-граничные type-only импорты из backend не используются — объявляйте локальные минимальные типы.

Не тестируйте внутренности Medusa/Nuxt: если тестируемое поведение целиком в ядре, тесту нечего проверять (принцип 11 AGENTS.md); проверяйте только собственный слой и контракт совместимости.

## Написание интеграционного теста

Интеграционный тест ходит реальным HTTP в живую Medusa. Скелет (копируется из существующих спеков, см. `store-payment-providers.spec.ts`):

```ts
import { afterAll, beforeAll, describe, expect, it } from "vitest"

const baseUrl = process.env.NUXT_MEDUSA_URL ?? "http://localhost:9000"
const publishableKey = process.env.MEDUSA_PUBLISHABLE_KEY
const adminEmail = process.env.ADMIN_EMAIL
const adminPassword = process.env.ADMIN_PASSWORD

async function rawFetch<T>(path: string, init?: { method?: string; body?: unknown; headers?: Record<string, string> }) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: init?.method ?? "GET",
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    ...(init?.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  })
  return { status: res.status, body: (await res.json().catch(() => null)) as T | null }
}
function storeFetch<T>(path: string, init?: { method?: string; body?: unknown }) {
  return rawFetch<T>(path, {
    method: init?.method, body: init?.body,
    headers: { "x-publishable-api-key": publishableKey! },
  })
}

let adminToken = ""
function adminFetch<T>(path: string, init?: { method?: string; body?: unknown }) {
  return rawFetch<T>(path, {
    method: init?.method, body: init?.body,
    headers: { "x-publishable-api-key": publishableKey!, Authorization: `Bearer ${adminToken}` },
  })
}

beforeAll(async () => {
  // 1) вход администратора: POST /auth/user/emailpass (не лимитируется)
  // 2) идентификация окружения: регион, вариант, shipping option
  // 3) fail-fast проверки обязательных переменных: expect(env).toBeTruthy()
  // 4) фиксация изменяемых состояний (остатки) для восстановления
})
afterAll(async () => {
  // удаление своих резервирований; восстановление зафиксированных остатков
})
```

Ключевые приемы:

- **Гостевой доступ к заказу**: заголовок `x-cart-id` (proof модели 5.2.1); Store API заказа без proof — 404.
- **Полинг асинхронных операций** (webhook delay, письма, инвалидация кеша контента по событиям `content.*`): helper `waitForStatus`/`waitForLetters` с ограниченным числом попыток и явным таймаутом теста (`it(..., 60_000)`) — события доставляются асинхронно (Event Bus Redis), мгновенная инвалидация не проверяется и не обещается.
- **Уникальные данные прогона** — см. [Fixtures](#fixtures-и-очистка-данных).
- **Тайминги**: `webhook_delay` демо-провайдера — 1 с; после webhook-а ждите статус полингом, не фиксированной паузой.

## Проверка собственного API-маршрута

Собственные маршруты (пример — `GET /store/orders/:id/tracking`) проверяются интеграционно: контракт ответа (допустимые поля — allowlist), матрица доступа (владелец/посторонний/аноним/гость+proof/после transfer), изоляция данных и восстановление остатков. Образец — `tests/integration/store-order-tracking.spec.ts`. Если маршрут меняет состав полей — обновите `docs/api.md` и `docs/openapi.yaml` в том же изменении (правило 6 AGENTS.md).

## Проверка подписчика и провайдера

- **Провайдер** (payment/notification/fulfillment): unit-тест контракта (образец — `payment-providers.spec.ts`: подпись webhook, `validateOptions`, исходы) + интеграционный жизненный цикл через штатные маршруты (образец — `store-payment-providers.spec.ts`: complete → capture → refund → webhook → повторные доставки).
- **Подписчик событий**: интеграционный тест на фактическое поведение — выполните штатную операцию (capture/shipment) и проверьте письмо в Mailpit (образец — `store-order-notifications.spec.ts`, helpers `lettersTo/waitForLetters/letterText`); для идемпотентности повторите операцию и убедитесь, что дублей нет (idempotency_key).
- **Событийные payload'ы** резолвятся Query API и содержат минимум идентификаторов — новый подписчик сначала проверяет фактический payload живой пробой (не по документации; так в 5.2.3 найдено расхождение имени события, а в 6.4 — no-op эмиссия capture).

## Диагностика упавших тестов

1. **Читайте вывод failing-теста**: витест печатает ожидание/факт и HTTP-статусы; `beforeAll`-падение почти всегда = отсутствующая переменная окружения или поднятый не весь стек.
2. **ECONNREFUSED на `localhost:9000`/`medusa:9000`**: backend перезапускался во время прогона (`medusa develop` перезапускает сервер при каждой правке исходников в bind-mount) — **не правьте backend во время прогона тестов**; повторите после «Server is ready».
3. **`insufficient_inventory`**: остаток демо-варианта исчерпан (shipment списывает необратимо) или ниже числа одновременных резервирований прогона (TEE-BASIC-OS в `store-shipping.spec.ts` — см. «Подготовка окружения», п. 5) — пополните через Admin API (см. выше), либо прогон упал между `beforeAll` и `afterAll` и не восстановил остаток.
4. **429 на auth-маршрутах**: исчерпаны IP-бакеты rate limiting — окно скользящее (60 с), подождите; `store-auth-ratelimit` всегда выполняется последним именно поэтому.
5. **Письма не находятся**: Mailpit не поднят (`make test` поднимает сам) либо письмо осталось в `failure` (SMTP недоступен) — смотрите `docker compose logs medusa` (job `notification-retry` доставляет в свое окно).
6. **Логи backend**: `docker compose logs medusa --since 10m`; подписчики ошибок не бросают — их сбои видны в логе (`payment.captured(...)` / «Не удалось создать уведомление»).
7. **Прерывистые (flaky) проверки**: сначала проверьте изоляцию, readiness и состояние очереди. Для событий используйте ограниченный polling; не увеличивайте таймаут для маскировки ошибки окружения или регрессии.

## Правила безопасного запуска

1. **Все integration разрешены только в новом тестовом проекте runner**; одного NODE_ENV!=production недостаточно. Рабочий development-магазин тоже содержит пользовательские данные.
2. **Не очищайте общую рабочую БД, Redis, поисковые индексы или пользовательские данные** для «стабильности тестов» — изоляция строится на отдельном чистом Compose-проекте, уникальные fixture нужны для разделения сценариев внутри прогона (см. [Fixtures](#fixtures-и-очистка-данных)); восстановление общего seed-остатка не является механизмом изоляции.
3. **Не правьте исходники backend во время прогона** — `medusa develop` перезапускается на каждом изменении, интеграционные запросы падают.
4. **Полная изоляция реализована:** изменяющие integration запускаются только через make test / make test-sdk, новый demo-магазин на каждый запуск. Рабочий dev для таких тестов запрещен и блокируется guard.
5. Каждый новый сценарий: уникальные данные на прогон + очистка своих резервирований/восстановление остатков в `afterAll` + никаких зависимостей от данных предыдущих прогонов и порядка файлов.


## Изолированные проверки Frontend SDK

`make test-sdk` использует тот же runner, что make test: private-sdk.spec.ts, public-sdk.spec.ts, content-sdk.spec.ts. Предварительные test-sdk-up/status/down больше не нужны и удалены, чтобы сохраненный измененный магазин не становился baseline следующего прогона. Собственный unmanaged product удаляется afterAll; тестовые заказы/identity/уведомления остаются только в сохраненной тестовой БД.

Backend source монтируется read-only. `.medusa`, static и private имеют свои project-scoped volumes; static/private/test-config — nocopy, рабочие файлы из образа туда не копируются. Сгенерированный Nuxt buildDir — внутри контейнера `/tmp/starter-sdk-test-nuxt`, основная `.nuxt` не перезаписывается тестовым приложением. Корневой .env/рабочие volumes/индексы не очищаются. Реальный browser SSR/hydration SDK — отдельная fixture, команда в composables.md.


### ERR_EMPTY_RESPONSE и OOM в dev-окружении

Проверять docker inspect: OOMKilled/Health и наличие дочернего Medusa-процесса. medusa develop может оставить родительский процесс живым после OOM ребенка: контейнер Up, но API не слушает, curl дает Empty reply, браузер — ERR_EMPTY_RESPONSE. Это фактически подтверждено 02.12.2026. Не запускать одновременно полный набор тестов, сборку и холодную загрузку Admin нескольких стеков в ограниченной Docker VM. Последовательные проверки прошли без увеличения таймаутов. HTTP200 HTML не заменяет вход/действия/JS-приемку Admin. HMR ws://localhost:5173 в test overlay не опубликован; его предупреждение не является причиной смерти API.

## Уточнения стабилизации8.5 —09.12.2026

Runner test-isolated.sh теперь генерирует отдельные per-run PostgreSQL/Admin/Meilisearch/JWT/cookie/Nitro-session/demo-webhook secrets через openssl; не записывает их в рабочий .env и не выводит. Test Admin email связан с именем fresh project. Backup adapter принудительно выключен в test overlay, рабочие runner URL/token/allowlist не передаются. Секреты существуют только в process/container environment тестового проекта (доступные локальному Docker operator).

Перед каждым integration-файлом guard проверяет test project/marker/publishable key/адреса и test Admin identity; затем существующим ioredis из Medusa Cache dependency очищаются **только medusa:ratelimit:* тестового Redis**. Это fixture lifecycle между файлами, а не ослабление лимитов: внутри файла реальные лимиты/TTL/assertions сохраняются. Не очищаются Event Bus/workflow keys, CMS-cache, основные сервисы или volumes. File parallelism остается false из-за сценариев повреждения поискового индекса. Специальный порядок auth-notifications/form-files/rate-limit удален; catalog/reconcile остаются впереди изменяющих сценариев, так как проверяют исходные demo fixtures. Полная произвольная перестановка всех mutating файлов не заявляется принятой.

### Notification outage / Admin reset (8.5, 09.12.2026)

`NOTIFICATION_OUTAGE_ACCEPTANCE=true bash infrastructure/scripts/test-isolated.sh` запускает отдельный fresh demo project с `docker-compose.notifications-test.yml`. Существующий test storefront содержит fixture `tests/fixtures/notification-smtp.mjs` (только NODE_ENV=test + isolated project), без нового production-сервиса. `backend/src/scripts/notification-acceptance.ts` проверяет фактические TCP connect/greeting timeout, разрыв соединения, SMTP AUTH535, восстановление и native retry job, бюджет3, параллельные события, ambiguous acceptance (возможен дубль), сохранение native order/FormSubmission и customer/Admin reset/single-use. Основные volumes/очереди не монтируются, main failures не воспроизводятся.

Регрессия Mailpit Admin email находится в `storefront/tests/integration/admin-accounts.spec.ts`: native invite/register → auth.password_reset/user → Mailpit письмо с Admin URL/TTL900 → native update → replay401/старый пароль401/новый200 → удаление user и отказ старого JWT401. Собственная логика классификации, пагинации retry, бюджета, логирования/шаблона и Admin guard — `tests/unit/notification-delivery.spec.ts`, `notification-error.spec.ts`, `active-admin.spec.ts`. Операторские инструменты — `node --test infrastructure/scripts/operator.test.mjs`.

Отдельная фактическая UI-приемка9декабря: временный Chrome с отдельным профилем, copied acceptance checkout, порты19090/19300/18125/15173. Native Admin reset request → письмо в Mailpit → настоящая ссылка → установка нового пароля → вход в /app/orders. HTTP200 не использовался вместо проверки DOM/видимой формы. Безопасные screenshots: [запрос](screenshots/admin-password-reset/requested.png), [Mailpit](screenshots/admin-password-reset/mailpit.png), [сброс](screenshots/admin-password-reset/success.png), [вход](screenshots/admin-password-reset/login.png). Секреты в screenshots отсутствуют. Фактический reset JWT проверен на отсутствие в backend logs без печати JWT. Временный UI project остановлен без удаления volumes.

### Notification retention8.5

`NOTIFICATION_RETENTION_ACCEPTANCE=true bash infrastructure/scripts/test-isolated.sh`: новый проект/DB/Redis/Meili/files и SMTP fixture; сначала ранее принятые outage/recovery/order/form/Admin reset, затем `backend/src/scripts/notification-retention-acceptance.ts`. Guard проверяет NODE_ENV/test project/SDK marker и фактические current_database/current_user=starter_integration до изменяющих операций. SQL используется только для дат/массовых fixtures/снимков в тестовой БД; production cleanup — native Notification methods. Проверяются2000+строк, physical delete (включая soft-deleted), dry-run полного состояния строк, строгие даты, каналы, recent attempt/pending/in_progress, native JSON token=null, повтор, реальные advisory locks, stale retry и hash/count реально существующих order/customer/payment/form_submission/store_form/provider до/после. Unit: `tests/unit/notification-retention.spec.ts`. Автоматическая очистка test overlay принудительно выключена независимо от основной .env. Volumes runner не удаляет.

Операторское восстановление: `node --test infrastructure/scripts/restore.test.mjs` проверяет параметры, отказ при непустых БД/Redis, layout и безопасную валидацию архивов (traversal, links, дубли, checksums). Реальный restore выполнять только в отдельном Compose-проекте с новыми volumes, credentials и портами, matching source/images, server-mode и отключенными уведомлениями. Повторный запуск должен отказать до остановки непустого магазина. Основная среда для такого теста не используется.
