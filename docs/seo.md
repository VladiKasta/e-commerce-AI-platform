# SEO Content Management: аудит Medusa 2.23.0 и архитектура (этап 8.1)

## Проверка 10.10 · 14.12.2026

[Контракты Nitro](api.md) и [результаты приёмки](storefront-acceptance.md). Organization на главной, Product и BreadcrumbList на карточке. Для CMS и новостей сохранены существующие проекции. Карта сайта охватывает опубликованные страницы и публичный ассортимент независимо от доступного окна поиска. Источник origin — NUXT_PUBLIC_SITE_URL. Включение URL в sitemap не гарантирует его индексацию.

> Статус: **архитектурное решение этапа 8.1** (аудит + проектирование; реализация — 8.2+, без опережения). Дата живых проверок: 30.11.2026. Все факты ниже получены по исходникам **установленной** версии (`@medusajs/*@2.23.0`, pnpm-lock) и живыми HTTP-пробами на работающем окружении (Medusa 2.23.0 в Docker, `make status` — healthy); каждая проба выполнялась только на изолированных тестовых сущностях с префиксом `seo-probe-81-*`, созданных и удаленных в рамках аудита, с восстановлением baseline (финальная сверка поиска: 12 товаров / 30 документов, 0 расхождений).

Принципы этапа (без изменений): **Medusa First, Custom Last**; **Backend First, Frontend Last**; **Documentation First**; **Test Our Code, Not Dependencies**; KISS/YAGNI. Ядро Medusa не изменяется; отдельная SEO CMS не создается; Strapi не возвращается; 1С исключена.

---

## Содержание

- [1. Подтвержденные SEO-возможности Medusa 2.23.0](#1-подтвержденные-seo-возможности-medusa-2230)
- [2. Результаты живого аудита API](#2-результаты-живого-аудита-api)
- [3. Сравнение вариантов хранения](#3-сравнение-вариантов-хранения)
- [4. Рекомендуемая архитектура](#4-рекомендуемая-архитектура)
- [5. Единый SEO-контракт (DTO)](#5-единый-seo-контракт-dto)
- [6. Admin Widget Zones (точные идентификаторы)](#6-admin-widget-zones-точные-идентификаторы)
- [7. Переиспользование компонентов Content Management](#7-переиспользование-компонентов-content-management)
- [8. Публичная выдача SEO](#8-публичная-выдача-seo)
- [9. Правила SEO по умолчанию (fallback)](#9-правила-seo-по-умолчанию-fallback)
- [10. Безопасность: защита metadata и файлов](#10-безопасность-защита-metadata-и-файлов)
- [11. События и кеширование](#11-события-и-кеширование)
- [12. Изменение URL и редиректы](#12-изменение-url-и-редиректы)
- [13. Совместимость с массовым импортом/экспортом (8.7)](#13-совместимость-с-массовым-импортомэкспортом-87)
- [14. Ограничения и риски](#14-ограничения-и-риски)
- [15. Открытые вопросы](#15-открытые-вопросы)
- [16. Уточненный план 8.2–8.7](#16-уточненный-план-82-87)

---

## 1. Подтвержденные SEO-возможности Medusa 2.23.0

### 1.1. Поля моделей

Источники: `node_modules/@medusajs/product/dist/models/{product,product-category,product-collection}.js` (установленный пакет `@medusajs/product@2.23.0`).

| Поле | Product | ProductCategory | ProductCollection | Примечание для SEO |
|---|---|---|---|---|
| Название | `title` (searchable, translatable) | `name` (searchable, translatable) | `title` | Источник fallback meta title/H1 |
| Описание | `description` (nullable, translatable) | `description` (default `""`) | **отсутствует** | Fallback meta description (у коллекции поля нет) |
| `subtitle` | есть (nullable, translatable) | — | — | Дополнительный fallback title |
| `handle` | есть, **уникальный** (`IDX_product_handle_unique`) | есть, уникальный (`IDX_category_handle_unique`) | есть, уникальный (`IDX_collection_handle_unique`) | Основа канонического URL |
| `thumbnail` | есть (nullable) | — | — | Fallback OG-изображения |
| `images` | relation `ProductImage` (url, rank) | — | — | Fallback OG-изображения |
| `metadata` | **`model.json().nullable()`** | **`model.json().nullable()`** | **`model.json().nullable()`** | Место хранения `metadata.seo` |
| Штатные SEO-поля (meta_title и т.п.) | **нет** | **нет** | **нет** | В Medusa 2.23 нет специализированных SEO-полей — подтверждено составом моделей |
| Публичный статус | `status` (`draft`/`published`/…), `sales_channels` | `is_active` (default `false`), `is_internal` (default `false`) | — (всегда «видима», скопинга нет) | Определяет доступность через Store API (см. §2) |

### 1.2. Доступность metadata через API

Источники: `@medusajs/medusa/dist/api/store/{products,product-categories,collections}/query-config.js`, `.../api/admin/{products,product-categories,collections}/query-config.js`; живые пробы §2.

| API | metadata в ответе по умолчанию | Получение metadata |
|---|---|---|
| **Store `GET /store/products`** | **нет** (нет в `defaultStoreProductFields`) | opt-in: `fields=+metadata` (`metadata` — в `allowedStoreProductExtraFields`; также вложенно `collection.metadata`) |
| **Store `GET /store/product-categories`** | **да** (в `defaults` списка/retrieve) | возвращается всегда |
| **Store `GET /store/collections`** | **нет** | opt-in: `fields=+metadata` |
| **Admin products/categories/collections** | **да** (в defaults всех трех) | — |

Следствие (безопасность, §10): штатный Store API при `fields=+metadata` возвращает **весь** объект metadata со всеми ключами (проверено живьем: служебные `legacy`/`internal_note` видны полностью) — произвольные внутренние ключи раскрываются публично по одному query-параметру.

### 1.3. Возможности `fields`

- Store products: строгий allowlist (`allowedStoreProductExtraFields`): `metadata`, `categories`, `status`, `external_id`, `deleted_at`, `variants.calculated_price`, `variants.inventory_quantity`, цены/остатки и др. — полный список в `query-config.js`. `+` добавляет к дефолтам, без `+` — заменяет набор.
- Store categories: вложенная выборка `*parent_category.*`/`*category_children.*` с лимитом глубины 3 (`storeRelationsLimit`).
- Store collections: `products.*` (вложенные товары со всеми их allowed-полями).
- **`metadata` запрашивается только целиком** — серверной проекции «только seo-ключ» штатные `fields` не дают (подтверждено исходниками Query API и живой пробой: `fields=+metadata` возвращает все ключи).

### 1.4. Штатные workflows обновления

- `updateProductsWorkflow` / `updateProductCategoriesWorkflow` / `updateProductCollectionsWorkflow` (`@medusajs/medusa/core-flows`) — принимают `metadata` (валидатор `z.record(z.string(), z.unknown()).nullish()` в `api/admin/products/validators.js`; аналогично категориям/коллекциям).
- Batch-маршруты (`POST /admin/products/batch` и варианты) — те же валидаторы, `metadata` принимается.
- Служебный маршрут `POST /admin/products/:id/sales-channels` в 2.23 **отсутствует** (проверено по дереву маршрутов `dist/api/admin/products/[id]/`); привязка канала — полем `sales_channels: [{id}]` в create/update товара (проверено живьем: без привязки к каналу publishable key товар в Store API не виден).
- **Семантика обновления metadata** (решающая для хранения SEO; исходники `@medusajs/utils/dist/common/merge-metadata.js` + `medusa-internal-service.js`, подтверждено живьем §2): merge на верхнем уровне — ключи, отсутствующие в payload, **сохраняются**; присутствующие — перезаписываются; **вложенные объекты (`seo`) заменяются целиком** (глубокого merge нет); спец-значение `""` **удаляет ключ**; `metadata: null` и `metadata: {}` **не игнорируются, а стирают всю колонку**.

### 1.5. События

Источник: собственный индексатор этапа 3 (`backend/src/search/products.ts`, события подтверждены живым окружением в 3.6), эмиттер — `MedusaInternalService`/`AbstractService_` (`@medusajs/utils`), имена `<module>.<model-kebab>.<action>`, payload минимальный (`{id}` — решение №19 в [PROGRESS.md](PROGRESS.md)):

- `product.product.created` / `product.product.updated` / `product.product.deleted` / `.attached` / `.detached`;
- `product.product-variant.created` / `.updated` / `.deleted`;
- `product.product-category.updated` (аналогично `.created`/`.deleted` — тот же эмиттер моделей);
- `product.product-collection.updated` (аналогично).

Обновление **только metadata** эмитирует `product.product.updated` (живая проба: документ пробного товара появлялся/обновлялся/удалялся в индексе только через событийный конвейер; сверка `POST /admin/search/reconcile` — 0 расхождений).

### 1.6. Admin Widgets и штатный UI

- **Widget-зоны** — точный список `INJECTION_ZONES` в `@medusajs/admin-shared@2.23.0/dist/index.js` (см. §6).
- **Штатный редактор metadata** в Medusa Admin (`@medusajs/dashboard`: `product-metadata`, `collection-metadata`, `categories-metadata` + общий `MetadataForm`, `chunk-KUA2TO5K.mjs`): объектные значения (`typeof value` вне `["string","number","boolean"]`) отображаются как **залоченные строки** — редактирование и удаление такой строки в UI недоступны (`hidden: isDisabled`); при сохранении объектные ключи передаются как есть; строки, удаленные пользователем, отправляются как `""` (удаление ключа через merge); полностью очищенная форма отправляет `metadata: null` (стирает всё). Вывод: штатный редактор **не портит `metadata.seo` при обычном использовании**, но технически способен удалить ключ seo как «удаленную строку» только в сценариях, когда seo уже стал строкой (не объектом). Риск фиксирования и эвакуации — §14.
- Штатных SEO-полей/виджетов в Admin нет.

### 1.7. CSV Import/Export (для 8.7)

- `@medusajs/core-flows/dist/product/helpers/normalize-for-export.js` (строка ~70, комментарий ядра: «We can decide if we want the metadata in the export…») — **metadata в CSV-экспорт товаров не входит**.
- `normalize-for-import.js` — **metadata из CSV не импортируется**.
- Batch API и workflows `metadata` принимают (§1.4) — массовое управление SEO возможно через batch-обновления, но не через штатный CSV-поток.

---

## 2. Результаты живого аудита API

Все пробы выполнены 30.11.2026 на живом окружении; тестовые сущности `seo-probe-81-*` (product/category/collection/sales channel) создавались Admin API и удалялись после проб; пользовательские (seed) данные не изменялись; после аудита сверка индекса подтвердила baseline (12/30, 0 расхождений).

| # | Проверка | Фактический результат |
|---|---|---|
| 1 | Товар по handle, Store API | работает (`?handle=…`); в дефолтном ответе `metadata` **отсутствует** |
| 2 | Категория по handle, Store API | работает; **`metadata` возвращается по умолчанию** (в т.ч. `null`) |
| 3 | Коллекция по handle, Store API | работает (`/store/collections?handle=…`); metadata только через `fields=+metadata`; **у коллекции нет поля description** |
| 4 | metadata через Admin API | возвращается по умолчанию у всех трех сущностей |
| 5 | metadata через Store API (`fields=+metadata`) | возвращается **целиком, все ключи** (включая служебные `legacy`, `internal_note`) |
| 6 | Обновление metadata (`{seo:{…}}`) | merge: чужие ключи сохранены, `seo` записан |
| 7 | Частичное обновление `seo` (`{seo:{metaDescription}}` после `{seo:{metaTitle}}`) | `seo` **заменен целиком** — прежних вложенных полей нет (глубокого merge нет) |
| 8 | `null` внутри seo (`{seo:{h1:null}}`) | сохраняется как JSON `null` внутри seo |
| 9 | `metadata: null` | **вся колонка metadata стерта** (GET → `null`) — не no-op! |
| 10 | `metadata: {}` | колонка перезаписана пустым объектом — тоже стирание |
| 11 | Обновление других полей (`{}` / `{title:…}`) | metadata не затронут |
| 12 | `metadata: {ключ: ""}` | ключ **удален** (спец-семантика merge), остальные сохранены |
| 13 | `metadata: {seo: ""}` | ключ `seo` удален, чужие ключи сохранены |
| 14 | `metadata: {seo: "строка"}` | **принято штатным API без валидации** (произвольная форма seo) |
| 15 | XSS/URL в seo (`<script>`, `javascript:`) | **принято как есть** (штатной валидации содержимого metadata нет) |
| 16 | Размер: 40 000 символов в `metadata.seo.bigPadding` | принято (лимита нет) |
| 17 | Обновление handle (product) | работает, metadata сохраняется; **повтор прежнего handle после переименования — разрешен** (уникальность соблюдена) |
| 18 | Дубликат handle | 400 `invalid_data` («already exists») — уникальность server-side у всех трех сущностей |
| 19 | Неопубликованный товар (`status: draft`) | Store API — не виден (0 товаров) |
| 20 | Товар published, но без привязки к каналу ключа | Store API — не виден; виден после `sales_channels: [{id}]` в update (маршрута `/sales-channels` у продукта в 2.23 нет — §1.4) |
| 21 | Скрытая категория (`is_active: false`) | Store API — не видна (и metadata её недоступна); после `is_active: true` видна с metadata |
| 22 | Коллекция | видна в Store API без привязки к каналу/товарам (скопинга каналом нет), metadata через `fields` |
| 23 | Влияние publishable key/sales channel | обязательный заголовок для Store API; каталог фильтруется по каналу ключа (соблюдается и для metadata, т.к. metadata едет в составе сущности) |
| 24 | metadata-only обновление → поисковый индекс | документ тестового товара синхронизировался через штатной event-конвейер; сверка `POST /admin/search/reconcile`: 0 missing/stale/orphan; **SEO-поля в поисковый документ не попадают** (схема индекса — title/description/sku/attributes, `backend/src/search/products.ts`) |

Артефакты прогона (зафиксированы честно): (а) скрипты проб печатали результат DELETE без проверки HTTP-статуса — один тестовый товар пережил «удаление» и был доделен финальной очисткой с проверкой статуса (обнаружен через сверку `checkedProducts: 13`); (б) поиск по латинской транслитерации (`hudi`, `probe`) не находит кириллические названия — `handle` не входит в `searchableAttributes` (поиск по title/description/sku/attributes); это ограничение поисковой подсистемы этапа 3, не SEO и не дефект. Оба пункта учтены как методические для 8.2 (проверка статусов в тестах).

---

## 3. Сравнение вариантов хранения

| Критерий | A. Штатные `metadata.seo` | B. Отдельная модель SEO + Module Links | C. Прочие штатные механизмы |
|---|---|---|---|
| Простота | **максимум**: нет миграций, таблиц, link-резолвинга; тот же Admin CRUD | +модель, +миграция, +link, +join на каждом чтении | settings-модуль/плоские поля ядра — **отсутствуют** в 2.23 (нет штатных SEO-полей, §1.1); других механизмов аудитом не обнаружено |
| Типизация | shared-тип + zod-схема (уже есть — `contentSeoSchema`, §5); JSON без серверного контракта — закрывается middleware 8.2 | полная типизация DML | — |
| Серверная валидация | **нет штатной** → нужен middleware на 3 маршрута обновления (паттерн 4.5/5.2.x/7.6) | валидация в сервисе своего модуля | — |
| Целостность данных | merge сохраняет чужие ключи; seo атомарно заменяется целиком (хорошо для виджета); риск: `metadata: null`/`{}` стирает всё (§14) | FK-целостность своей таблицы; чужие ключи не затрагиваются в принципе | — |
| Конкурентные обновления | merge-семантика: два одновременных обновления разных ключей не конфликтуют; два обновления seo — last-write-wins (допустимо для SEO) | last-write-wins по строке | — |
| Публичная выдача | opt-in через `fields`, но раскрывает ВСЕ ключи → нужен allowlist-проекция (8.4) | свой Store API-контракт по своей модели (легче проектировать, но это уже отдельный API) | — |
| Импорт/экспорт (8.7) | CSV не переносит metadata (§1.7) — переносить batch/workflow-ами; стабильный внешний ключ = id/handle сущности | своя таблица — свой экспорт, но синхронизация с CSV-потоком ядра сложнее (две сущности на товар) | — |
| Расширяемость | аддитивные поля внутри `seo` без миграций | поля модели = миграции | — |
| Совместимость с обновлениями Medusa | `metadata` — стабильное штатное поле всех commerce-моделей (v1→v2) | Module Links — штатный механизм, но каждое обновление ядра требует перепроверки link-конфигурации | — |
| Защита файлов (guard 7.6) | расширение guard: читать `metadata.seo.ogFileId` + URL в seoText у трех сущностей | то же самое по своей таблице (проще запрос, но дублирование SEO-таблицы ради этого не нужно) | — |
| События/инвалидация | штатные `product.*` события уже покрывают изменения | отдельные события своего модуля — второй контур синхронизации | — |

**Решение (предлагается, соответствует зафиксированной рамке этапа 8 в [ROADMAP.md](ROADMAP.md))**: вариант **A — `metadata.seo`**. Отдельная таблица ради 8–10 полей не создается (KISS/YAGNI); живой аудит подтвердил достаточность: merge-семантика безопасна для чужих ключей, вложенный объект заменяется атомарно, публикация/каналы/видимость применяются к metadata автоматически вместе с сущностью. Слабые места (нет штатной валидации формы, раскрытие всех ключей через `fields=+metadata`, стирание `null`/`{}`) закрываются серверным middleware (8.2) и allowlist-проекцией публичного API (8.4) — оба механизма уже опробованы в проекте.

---

## 4. Рекомендуемая архитектура

```text
Medusa Admin (штатный, не форк)
  Виджеты SEO (8.3): product.details.side.before · product_category.details.side.before · product_collection.details.after
    └── SeoForm (7.7, расширено seoText+position) · RichTextEditor (7.6) · MediaField (7.6) · React Query · Admin HTTP
          ↓ POST /admin/products|product-categories|collections/:id   { metadata: { seo: {…} } }
  Серверная валидация (8.2): middleware на штатных update-маршрутах трех сущностей
    · seo-ключ (если присутствует) — строгая zod-схема (reuse contentSeoSchema + seoText)
    · чужие ключи metadata и отсутствие seo — не затрагиваются
          ↓ mergeMetadata (ядро): seo заменяется целиком, чужие ключи сохраняются
PostgreSQL: product.metadata.seo · product_category.metadata.seo · product_collection.metadata.seo (jsonb)
          ↓ события product.product.* / product.product-category.* / product.product-collection.* (штатные)
Поисковый индекс: SEO не индексируется (схема этапа 3 не меняется); metadata-only обновление дешево для конвейера
          ↓
Публичная выдача (8.4): минимальный read-only Store-маршрут с allowlist — только разрешенные SEO-поля
    · канонический URL строит витрина; ogImage резолвится из ogFileId штатным File Module
Витрина (9–10): useSeoContent/useStoreSeo + useHead/useSeoMeta; sitemap/robots/JSON-LD — этап 10
```

Ключевые решения:

1. **Хранение** — `metadata.seo` в существующих сущностях (§3). Единственное типизированное пространство; чужие ключи не перезаписываются (подтверждено merge-семантикой ядра + живьем).
2. **Валидация на запись** — ✅ реализовано в 8.2 (решение №49): middleware `seo-metadata.ts` на штатных Admin-маршрутах записи (`POST /admin/products`, `POST /admin/products/:id`, `POST /admin/products/batch` — create[]+update[], `POST /admin/product-categories`, `POST /admin/product-categories/:id`, `POST /admin/collections`, `POST /admin/collections/:id`): если в payload есть `metadata.seo`, он обязан пройти строгую схему; формы `seo: "строка"`/неизвестные поля/опасные URL/XSS → 400; `ogFileId` проверяется на существование в File Module. Payload без `seo` и чужие ключи проходят без изменений (валидация не мешает другим расширениям). Механизм — тот же, что 4.5/5.2.1/5.3.1/7.6 (middleware на маршрутах ядра, ядро не трогается); выполняется после штатной авторизации и zod-валидации.
3. **Публичная выдача** — read-only маршрут(ы) с allowlist-проекцией (8.4), потому что штатный `fields=+metadata` раскрывает все ключи (§1.2). Витрина не запрашивает сырой metadata.
4. **SEO-текст коммерческих сущностей** — Markdown в `metadata.seo.seoText` (единый формат rich text проекта, решение №47; серверный лимит 20 000 символов — реализовано 8.2), рендер — единственный конвейер `renderMarkdown` (7.6); положение — `seoTextPosition: "before" | "after"` (default `"after"`); очистка — удалением поля из объекта seo или ключа seo целиком (`{seo: ""}`/`{seo: null}`).
5. **Изображения** — только штатный File Module: в metadata хранится `ogFileId`+`ogFileAlt` (пары, как в контенте); Base64 не хранится; guard удаления файлов расширен на SEO-ссылки трех сущностей (✅ 8.2: `ogFileId` + URL внутри `seoText`, целевые jsonb-запросы через PG_CONNECTION, soft-deleted строки не учитываются).
6. **Виджеты** — штатные injection zones (§6); переиспользование компонентов 7.6–7.7 (§7); контент-менеджер JSON не редактирует.
7. **События/кеш** — отдельных SEO-событий и SEO-кеша не создается (§11).

---

## 5. Единый SEO-контракт (DTO)

> **Реализовано в 8.2**: контракт закреплен кодом — `commerceSeoSchema` в
> `backend/src/modules/content/utils/validation.ts` (общие поля выделены из
> `contentSeoSchema` 7.5 без изменения её поведения), применяется middleware
> `backend/src/api/middlewares/seo-metadata.ts` на штатных маршрутах записи.

### 5.1. Хранение (`metadata.seo`, серверная форма)

Переиспользуется **`contentSeoSchema`** из Content Module (`backend/src/modules/content/utils/validation.ts`, этап 7.5; поле за полем совпадает с согласованным DTO этапа 7) + аддитивные поля расширенного SEO-контента:

```ts
metadata.seo = {
  metaTitle?:        string   // ≤255, single-line
  metaDescription?:  string   // ≤512, single-line
  h1?:               string   // ≤255
  canonicalUrl?:     string   // http(s) или путь от корня (optionalSafeUrl 7.5)
  robotsIndex?:       boolean  // отсутствует = наследовать правило; false ≠ отсутствует
  robotsFollow?:      boolean
  ogFileId?:          string   // file штатного File Module; пары:
  ogFileAlt?:         string   // ogFileId и ogFileAlt задаются вместе
  seoText?:           string   // Markdown (dialect 7.6, ≤20 000 символов — серверный лимит 8.2)
  seoTextPosition?:   "before" | "after"  // default "after"
}
```

- `strict()`: неизвестные поля → 400 (реализовано middleware 8.2; до него штатный Admin API принимал любую форму — пробы 8.1 §2 №14–15).
- **meta keywords не добавляются** (доказанной необходимости нет).
- Второй несовместимый формат SEO-метаданных не создается: поля 1–8 идентичны контентному контракту 7.5, `seoText`/`seoTextPosition` — аддитивные расширения для коммерческих сущностей (у контента их нет; контентный SEO-текст — это `body` самого материала).
- **Семантика значений ключа `seo`** (merge-семантика ядра, живые пробы 8.1; закреплена middleware 8.2): объект — атомарная замена (вложенные объекты не мержатся); `""` — удаление ключа; `null` — допустимая явная очистка (штатный MetadataForm админки передает null-значения ключей как есть — блокировка сломала бы штатный UI); отсутствие поля — не SEO-операция. Любой другой тип значения → 400.
- Очистка: удаление отдельного поля — виджет отправляет новый объект seo без него (вложенный объект заменяется целиком — §2 №7); удаление всего SEO-блока — `{ metadata: { seo: "" } }` (проверено живьем, §2 №13). Обе операции затрагивают только ключ `seo`.
- **Существование `ogFileId`** проверяется при записи через File Module (переиспользуемый `assertFilesExist` 7.5) — ссылка на удаленный файл не сохраняется.

### 5.2. Витринный DTO (публичная проекция, 8.4)

> **Реализовано в 8.4**: маршруты §8 возвращают `{ seo: CommerceSeo | null }`
> этого контракта (`StoreCommerceSeo` в `backend/src/types/content-api.ts`,
> зеркало `CommerceSeo` в `storefront/shared/types/content.ts` — аддитивное
> расширение `ContentSeo`); `seoTextPosition` материализуется серверно
> (отсутствие = `after`).

```ts
// storefront/shared/types — расширение существующего ContentSeo (аддитивно)
interface ContentSeo {
  metaTitle?: string
  metaDescription?: string
  h1?: string
  ogImage?: ContentMedia        // резолвится из ogFileId+ogFileAlt сервером (URL+alt+width/height)
  canonicalUrl?: string
  robotsIndex?: boolean
  robotsFollow?: boolean
  seoText?: string              // аддитивно для коммерческих сущностей (этап 8)
  seoTextPosition?: "before" | "after"
}
```

- `ogImage` — резолв URL из `ogFileId` штатным File Module в серверной проекции (тот же `resolveMedia`, что в `/store/content/*` — `backend/src/api/store/content/utils.ts`); file_id наружу не отдаётся.
- Витрина получает **только** перечисленные поля — никаких прочих ключей metadata (allowlist на сервере, §8).

---

## 6. Admin Widget Zones (точные идентификаторы)

Источник: `@medusajs/admin-shared@2.23.0/dist/index.js`, массив `INJECTION_ZONES` (полный, без домысливания).

| Сущность | Подтвержденные зоны details | Примечание |
|---|---|---|
| Product | `product.details.before`, `product.details.after`, `product.details.side.before`, `product.details.side.after` (+ `product.list.before/after`) | существующий виджет характеристик (3.5.3) занимает `product.details.after` (`backend/src/admin/widgets/product-attributes.tsx`) |
| ProductCategory | `product_category.details.before`, `product_category.details.after`, `product_category.details.side.before`, `product_category.details.side.after` (+ list-зоны) | |
| ProductCollection | `product_collection.details.before`, `product_collection.details.after` (+ list-зоны) | **side-зон у коллекции нет** — у страницы коллекции в 2.23 нет боковой колонки; виджет размещается в теле страницы |

Предлагаемое размещение (8.3): товар — `product.details.side.before` (боковая колонка, рядом со штатным «Metadata», не конфликтует с `product.details.after` характеристик 3.5.3); категория — `product_category.details.side.before`; коллекция — `product_collection.details.after` (единственный осмысленный вариант — широкий блок в теле страницы). Все три зоны существуют в 2.23 и не «придуманы»; если для витрины конкретного проекта понадобится другое место — зоны `.before/.after` остаются доступными без изменений серверной части.

Совместимость с 3.5.3: разные зоны одного экрана; виджет SEO не использует ни данные, ни состояние виджета характеристик; общий — только Admin HTTP-клиент/React Query (раздельные ключи кеша).

---

## 7. Переиспользование компонентов Content Management

| Компонент (этап 7) | Переиспользование в 8.3 | Изменения |
|---|---|---|
| `SeoForm` (`backend/src/admin/components/content/seo-form.tsx`, 7.7) | форма Meta Title/Description/H1/Canonical/Robots/OG | аддитивно: секция «SEO-текст» (RichTextEditor + Select положения before/after); сериализация `SeoFormValue` ↔ `metadata.seo` — расширение `lib/content-form-utils.ts` (unit-тесты) |
| `RichTextEditor` (7.6) | редактор `seoText` (Markdown, общий диалект) | без изменений |
| `RichTextImageUploadButton` (7.6) | изображения в seoText | без изменений |
| `MediaField` (7.6) | OG-изображение (`ogFileId`+`ogFileAlt`) | без изменений |
| Admin HTTP-клиент + React Query (7.7) | чтение сущности/сохранение `metadata.seo` через штатные Admin API | новые ключи кеша; инвалидация по обновлению сущности |
| `@medusajs/ui` | все контролы | без изменений |
| `contentSeoSchema` (7.5) | серверная валидация `metadata.seo` | расширение `seoText`/`seoTextPosition` (markdown-схема 7.5 reuse) |
| `renderMarkdown` (7.6, storefront) | рендер seoText на витрине (9–10) | без изменений |
| Upload guard (7.6) | расширение на SEO-ссылки коммерческих сущностей | 8.2, см. §10 |

Не переиспользуются (не нужны): DTO-проекции контентного Store API, сущности/маршруты Content Module, `page-templates` (реестр шаблонов страниц не связан с SEO коммерческих сущностей).

---

## 8. Публичная выдача SEO

**Вывод аудита (§1.2, §2 №5): штатных Store API недостаточно для безопасного типизированного SEO** — `fields=+metadata` раскрывает все ключи metadata, а серверной проекции «только seo» штатные fields не дают. **Реализовано в 8.4** — read-only allowlist-маршруты (по образцу 6.4.1 `GET /store/orders/:id/tracking`; реальные JSON-ответы, curl, ошибки — [docs/api.md](api.md) №№ 100–102 + OpenAPI):

```
GET /store/products/:handle/seo
GET /store/product-categories/:handle/seo
GET /store/collections/:handle/seo
```

- Возвращает `{ seo: CommerceSeo | null }` — **только** поля DTO §5.2 (`metadata.seo` после allowlist-проекции; при отсутствии/невалидности seo — `seo: null`, не ошибка). `seoTextPosition` материализуется серверно (отсутствие = `after`); `ogImage` резолвится из `ogFileId`+`ogFileAlt` штатным File Module (переиспользован `resolveMedia` 7.5), `file_id` наружу не отдается; legacy-значения (§2 №14–15, до 8.2) вырезаются из выдачи (небезопасный `canonicalUrl`, строковые robots, битые медиа-пары) — API не падает, БД не меняется.
- **Не обходит штатные правила доступности** (реплицированы серверно Query API, байт-в-байт как штатные маршруты): товар — `status=published` + принадлежность к sales channel-ам publishable key; категория — `is_active=true`, `is_internal=false`; коллекция — без скопинга, как в штатном Store API. Товар вне канала ключа/черновик/soft-deleted, неактивная/внутренняя категория → 404, неотличимый от несуществующей сущности. Publishable key — глобальный middleware фреймворка на всем `/store/*`.
- Не параллельный каталог: маршрут отдает только SEO-поля, товар/категория/коллекция для витрины читаются штатными Store API как раньше.
- SSR: тонкий серверный вызов (внутренний `NUXT_MEDUSA_URL`) внутри composables (9); для списков/листингов отдельного SEO-маршрута нет — мета листингов строится из штатных полей (title/description) по правилам §9.
- robotsIndex=false — директива для поисковых систем, а не запрет доступа: маршрут возвращает поля как есть (никакого отдельного сокрытия SEO у «скрытых» сущностей, кроме штатной недоступности самой сущности).
- Производительность: 1 запрос Query API (поля `id`, `metadata`) + ≤1 вызов File Module (только при наличии OG-пары); каталог не загружается; собственного SEO-кеша нет (§11); обновление через Admin Widget видно сразу (маршрут читает сущность, а не индекс — проверено интеграционным тестом).
- **Граница canonical (8.4)**: backend не строит canonical из `Host`/`X-Forwarded-Host`; Nuxt SSR формирует его из известного пути витрины (`seo.canonicalUrl` как есть, иначе self-canonical; query-параметры/пагинация — политика этапа 10).

Контракты composables 9 (`useStoreSeo` + расширение `useSeoContent`) зафиксированы — [docs/composables.md](composables.md).

---

## 9. Правила SEO по умолчанию (fallback)

Окончательная генерация URL и SEO-тегов — Nuxt (этапы 9–10); backend хранит только данные. Правила resolve-цепочки (реализуются в `useSeoContent`/`useProductSeo`…, §«витрина»):

| Поле | Товар | Категория | Коллекция |
|---|---|---|---|
| metaTitle / h1 | `seo.metaTitle` → `seo.h1` (для h1) → `product.title` (+ `subtitle` опционально, по решению витрины) | `seo.metaTitle` → `seo.h1` → `category.name` | `seo.metaTitle` → `seo.h1` → `collection.title` |
| metaDescription | `seo.metaDescription` → `product.description` | `seo.metaDescription` → `category.description` | `seo.metaDescription` → **штатного описания нет** (§1.1) → глобальный шаблон → пусто |
| OG-изображение | `seo.ogImage` → `product.thumbnail` → первое `images[0].url` | `seo.ogImage` → — | `seo.ogImage` |
| canonicalUrl | `seo.canonicalUrl` → `/product/:handle` (штатный URL витрины) | `seo.canonicalUrl` → `/catalog?category=…`/`/categories/:handle` (схема URL витрины — этап 9) | аналогично по handle |
| robots | отсутствует `seo.robotsIndex/robotsFollow` → **наследует глобальное правило сайта** (sitemap-политика этапа 10; для скрытых/неактивных сущностей Store API их просто не отдает) | то же | то же |
| seoText | `seo.seoText` (renderMarkdown) в позиции `seoTextPosition` | то же | то же |

Глобальный fallback — настройки сайта Content Module (`SiteSettings.seo`: `metaTitleTemplate` (`%s`), `metaDescription`, `ogImage`; `useSiteSettings()`), работающие в обоих источниках `CONTENT_SOURCE` (7.8).

Семантика флагов: **отсутствие поля ≠ `false`** — `robotsIndex: false` это явное «не индексировать», отсутствие — «наследовать глобальное правило»; витрина различает `undefined` и `false` строгой типизацией DTO. Рекомендации по длине (title ≤ 60, description ≤ 160) — счетчики-подсказки в SeoForm (как в 7.7), **не** серверные ограничения; сервер ограничивает только 255/512 (защита от мусора, как в контенте).

---

## 10. Безопасность: защита metadata и файлов

### 10.1. metadata

- **Раскрытие через публичный API**: главный вектор — `fields=+metadata` (все ключи, §2 №5). Закрытие: SEO выдается только через allowlist-маршрут (§8); витрине запрещено запрашивать сырой metadata (контракт composables 9; SEO-поля идут в Nuxt payload отдельным DTO, без остального metadata).
- **Обход SEO-валидации через штатный Admin API**: подтвержден живьем до 8.2 (§2 №14–16: строка вместо объекта, XSS-текст, `javascript:`-URL, 40 КБ — всё принято). **Закрыто в 8.2**: middleware `seo-metadata.ts` на семи штатных маршрутах записи трех сущностей (§4) — при наличии `metadata.seo` в payload строгая схема (типы, длины, URL-allowlist http(s)/путь, Markdown без сырого HTML, запрет control-символов, лимит seoText 20 000, парность ogFileId+ogFileAlt, существование файла — все правила переиспользованы из `contentSeoSchema`/`markdownSchema`/`optionalSafeUrl` 7.5, второй конвейер не писался); `metadata: null`/`{}` и прочие ключи не блокируются (чужие расширения и штатный MetadataForm не ломаются) — SEO-данные при полном обнулении metadata теряются, это задокументированное поведение администратора (§14-Р1). Внутренние программные workflows (мимо HTTP) обязаны использовать `commerceSeoSchema` напрямую (решение №49 п. 5).
- **XSS в выдаваемом SEO**: валидация при записи (первый контур) + `renderMarkdown`/sanitize-html при выводе seoText (второй контур — защита в глубине, 7.6); `metaTitle`/`metaDescription`/`h1` выводятся как текст (useHead не интерпретирует HTML).
- **Небезопасные URL**: `canonicalUrl` и ссылки внутри seoText — серверный allowlist (http(s)/путь от корня; `javascript:`/`data:`/protocol-relative/управляющие символы → 400 при записи, вырезаются при выводе — конвейер 7.5/7.6).
- **OG-изображение**: `ogFileId` обязан существовать в File Module на момент записи (проверка при сохранении — как у контента 7.5); в выдаче — только резолвнутый URL+alt.
- **Размер SEO-контента**: серверные лимиты по образцу контента (поле ≤ 512/20000 символов; общий размер `metadata.seo` — ограничение на уровне схемы в 8.2; живьем подтверждено, что ядро 40 КБ пропускает — лимит ставит наш middleware).
- **Доступ к SEO скрытых/неопубликованных сущностей**: SEO едет только вместе с доступностью сущности по штатным правилам (draft-товар/неактивная категория не видны — §2 №19/21); отдельного «SEO-бэкдора» маршрут §8 не открывает (те же фильтры серверно).

### 10.2. Файлы (расширение guard 7.6 на 8.2)

Guard `DELETE /admin/uploads/:id` (`backend/src/api/middlewares/upload-delete-guard.ts`) расширяется проверкой:

- `metadata.seo.ogFileId` у **товаров, категорий, коллекций** (прямые ссылки);
- **URL внутри `metadata.seo.seoText`** (Markdown хранит URL — ищется вхождение публичного URL файла, как у страниц/новостей).

Ограничения загрузок не ослабляются (magic bytes/размер/количество — 7.6). Отдельная медиатека не создается. Производительность: список всех товаров ради guard недопустим на больших каталогах (YAGNI → целевой запрос по JSON-содержимому: `metadata -> 'seo' ->> 'ogFileId' = :fileId` (jsonb-оператор, без seqscan-гарантий — при 100k каталоге 8.7 добавит GIN-индекс по мере необходимости; на V1-объемах достаточно фильтрованного запроса — решение фиксируется в 8.2).

---

## 11. События и кеширование

- **Собственные SEO-события не нужны**: изменения `metadata.seo` едут в штатных `product.product.updated` / `product.product-category.updated` / `product.product-collection.updated` (§1.5; живая проба — синхронизация индекса прошла штатным конвейером). Подписчики проекта (поиск 3.6.1, уведомления 6.4) semantics не меняют.
- **Поисковый индекс**: SEO-поля в индекс не добавляются (схема документа — `backend/src/search/products.ts`: title/description/sku/attributes; расширенный SEO-текст не ищется — продуктовая необходимость не доказана, задача этапа прямо запрещает автоматическую индексацию). Цена metadata-only обновления — стандартный точечный ресинк одного товара (~1–2 с, 3.6.1), полной переиндексации не происходит.
- **Инвалидация SEO-кеша не требуется**: витрина (9) читает SEO в том же запросе, что и сущность, через `useAsyncData` — кешировать SEO отдельно не для чего; контентный кеш 7.8 (Cache Module) к коммерческим сущностям не относится и не расширяется.
- `docs/events.md` (сквозное требование V1) пополнится фактическими событиями продуктов/категорий/коллекций в 8.6 (раздел документации этапа 8).

---

## 12. Изменение URL и редиректы

Факты (живые пробы §2 №17–18): смена handle товара/категории/коллекции — штатная операция, metadata сохраняется, старый handle освобождается (повторное занятие возможно), 404 по старому URL не контролируется ядром. Изменение slug информационных страниц/новостей (Content Module) — та же семантика (slug уникален, история не хранится).

Предложение (минимальная архитектура, реализация — отдельный подэтап, кандидат — **8.7**, рядом с массовым импортом, где переименования происходят сериями; в 8.1–8.4 не реализуется):

- карта редиректов `from-path → to-entity(handle|slug)` — одна таблица-модуль (по образцу `catalog_attributes`: DML-модель + миграция), ведется подписчиком на `product.updated`/`category.updated`/`collection.updated`/`content.*` при обнаруженной смене handle/slug (старое значение резолвится из payload перед обновлением), либо заполняется вручную/импортом;
- витрина (10): серверная обработка 301 на Nuxt по префиксам путей витрины (`/product/:handle`, `/catalog`, `/news/:slug`, информационные) — lookup по карте до рендера; политики каноникалов (self-canonical) снижает цену отсутствия записи;
- внутри 8.2–8.4 — только UX-предупреждение в виджетах: «смена handle меняет URL; настройте 301 после публикации» (без серверной логики).

301-подсистема не создается в рамках 8.1 (задача этапа — предложение и этапность). Отдельный вопрос «посадочные фильтр-страницы» — V1.1 (ROADMAP), не пересекается.

---

## 13. Совместимость с массовым импортом/экспортом (8.7)

- **Уточнение 8.7.1/8.7.2**: штатный CSV-импорт **принимает** `Product Metadata` (JSON в ячейке), экспорт metadata вырезает (upstream TODO). Аудит 8.7.1 (находка №5) показал, что CSV-путь писал `metadata.seo` мимо middleware 8.2; **8.7.2 закрыл обход**: серверная валидация на всех путях записи через штатные workflow hooks `productsCreated`/`productsUpdated` (`backend/src/workflows/hooks/products-seo-validation.ts`) — исключение фейлит транзакцию, компенсации откатывают запись (доказано живой пробой: после отклонения невалидного `seo` товаров в БД нет). Обновление коммерческих полей через CSV **не затрагивает** metadata (merge не вызывается — поле не передается): существующий SEO при массовых обновлениях сохраняется.
- **Batch API/workflows** принимают `metadata` (§1.4) → массовое управление SEO возможно штатными batch-обновлениями с той же merge-семантикой (seo целиком, чужие ключи целы); валидация 8.2 распространяется на batch-маршруты и (с 8.7.2) на все workflow-пути.
- **Стабильные внешние идентификаторы** для повторяемых обменов — id/handle сущности (уникальность handle server-side, §2 №18); собственный внешний ключ не нужен.
- Объемы (1k/10k/100k), батч-диагностика, согласованность с Meilisearch (лавина `product.updated` → точечная переиндексация in-place по образцу 3.6.2, без swap) — аудит 8.7; JSONB-запросы для guard §10.2 учитывают объем.
- 1С — исключена (не реализуется).

---

## 14. Ограничения и риски

| # | Риск/ограничение | Классификация |
|---|---|---|
| Р1 | `metadata: null`/`{}` в update стирает **всю** колонку metadata, включая seo и чужие ключи (штатное поведение ядра 2.23, живая проба §2 №9–10) | допустимое V1 с ограничением: middleware 8.2 не блокирует (иначе ломается штатный MetadataForm и сторонние расширения); риск сознательного обнуления администратором задокументирован; SEO-виджет показывает данные и позволяет быстро восстановить |
| Р2 | Штатный MetadataForm показывает `seo` как залоченную строку (объект не редактируем) — UX-шум для контент-менеджера, зато случайная порча исключена (§1.6) | свойство штатного UI (не баг); форк дашборда не делается |
| Р3 | `metadata.seo` может быть записан в обход виджета | ✅ **закрыто в 8.2** (middleware строгой схемы на всех штатных HTTP-путях записи, решение №49): произвольная форма `metadata.seo` через Admin API более невозможна; **✅ закрыт и CSV-обход в 8.7.2** — workflow hooks `productsCreated`/`productsUpdated` валидируют хранимый seo на всех путях записи (HTTP, batch, CSV-импорт, прямые запуски) с компенсационным откатом (решение №53; [catalog-import-export.md §14.2](catalog-import-export.md)); прямые вызовы product-модуля мимо workflow не покрываются (в коде Starter Kit их нет) |
| Р4 | CSV import/export каталога не переносит metadata (upstream TODO) | ограничение ядра 2.23: **импорт** `Product Metadata` поддерживается (с валидацией 8.7.2), **экспорт** вырезает metadata (колонка `Product Metadata` отсутствует; отклонение: `Variant Metadata` в заголовке присутствует — [catalog-import-export.md §14.5](catalog-import-export.md)); перенос SEO — собственный JSON-формат 8.7.3+ |
| Р5 | У коллекций нет side-зон виджетов и штатного поля description | ограничение ядра; виджет в `product_collection.details.after`, fallback описания — глобальный шаблон (§9) |
| Р6 | JSONB-метаданные не типизируются на уровне БД (constraint по структуре seo нет) | принимается: контроль на gateway-уровне (8.2), БД хранит совместимое историческое значение без ломки |
| Р7 | Store `fields=+metadata` раскрывает все ключи — любой клиент Store API может запросить metadata сущностей (у категорий metadata и так в дефолтном ответе) | ✅ **закрыто в 8.4 для витрины** (allowlist-маршруты §8 — SEO выдается только через них; контракт composables 9 запрещает витрине запрашивать сырой metadata); полностью закрыть чтение сырого metadata для сторонних API-клиентов нельзя (штатный Store API — свойство платформы, задокументировано в api.md/§10.1); новые внутренние ключи в metadata не пишутся (документация) |
| Р8 | Методика живых проб: контроль HTTP-статусов обязателен (инцидент §2 с «проглоченным» 4xx) | процессный урок зафиксирован для 8.2+ тестов |

---

## 15. Открытые вопросы

1. ~~**Форма SEO-маршрута** (один маршрут на сущность vs единый `/store/seo/:entity/:handle`)~~ — **решено в 8.4**: три маршрута на сущность (§8; файлы в деревьях `store/products|product-categories|collections`, как `orders/[id]/tracking` 6.4.1 — единый вариант не дал бы выигрыша при общей проекции).
2. **`subtitle` товара в fallback title** — решение витрины (9–10): использовать `title`+`subtitle` или только `title`. Не блокирует 8.2.
3. **GIN-индекс по `metadata` для guard/массовых запросов** — нужен ли на целевых объемах 8.7 (100k), решение по результатам нагрузочной проверки 8.7.
4. **301-редиректы**: подтверждение этапности (предложено — 8.7) и источник карты (автосбор через события vs ручной ввод) — на согласование с владельцем до 8.7.
5. **`docs/events.md`** — наполняется в 8.6 (все события этапа 8 уже известны, §1.5).
6. **Нужно ли расширять SeoForm счетчиком длины seoText** — UX-деталь 8.3 (рекомендация ~10–20k символов, мягкая).

---

## 16. Уточненный план 8.2–8.7

Последовательность (согласована с задачей этапа; приемка 8.5 — строго после всех остальных подэтапов):

| Подэтап | Содержание | Ключевое |
|---|---|---|
| **8.2 ✅** (30.11.2026) | Хранение и серверная валидация | **Реализовано (решение №49)**: `commerceSeoSchema` (общие поля `contentSeoSchema` 7.5 + `seoText` ≤20 000 Markdown 7.6 + `seoTextPosition`) в `backend/src/modules/content/utils/validation.ts`; middleware `backend/src/api/middlewares/seo-metadata.ts` на 7 штатных маршрутах записи (create/update/batch товара, create/update категории и коллекции); существование `ogFileId` (`assertFilesExist` 7.5); расширение `upload-delete-guard.ts` на SEO-ссылки трех сущностей (jsonb-запросы через PG_CONNECTION). Тесты: +46 (17 unit `commerce-seo.spec.ts` + 29 интеграционных `admin-commerce-seo.spec.ts`), `make test` **585/585, 41 файл** |
| **8.3 ✅** (30.11.2026) | Admin Widgets | Реализовано: три виджета в подтвержденных зонах §6 (товар `product.details.side.before`, категория `product_category.details.side.before`, коллекция `product_collection.details.after`) — компактная сводка + кнопка редактирования → штатный Drawer Medusa UI с полной формой; SeoForm 7.7 расширен коммерческим режимом (три состояния robots Select-ом, секция SEO-текста RichTextEditor 7.6 + положение before/after, `lib/commerce-seo.ts` — чистые преобразования); сохранение — только `metadata.seo` через штатные update-маршруты; конфликт-защита сравнением канонических снимков seo; full-clear через `{seo: ""}` с подтверждением; наследование robots (отсутствие ≠ false); legacy-данные не ломают форму (предупреждения, исправление при сохранении). **Найдено и закрыто приемкой**: (а) Drawer.Body не скроллится без `overflow-y-auto` (длинная форма переполняла диалог); (б) дефект 7.6 — правка в режиме Markdown-исходника терялась при возврате в визуальный режим (уставший editor-content); (в) **штатный маршрут обновления категорий заменяет metadata целиком** (шаг ядра `updateProductCategoriesStep` не мержит — товары/коллекции мержат): для SEO-записей middleware 8.2 реконструирует полный metadata из текущего состояния категории (чужие ключи сохраняются, `seo: ""` удаляет ключ) — единая семантика трех сущностей. Тесты: +26 (24 unit `commerce-seo-form.spec.ts` + 1 unit реконструкция + 1 интеграционный), `make test` **611/611, 42 файла**; живая браузерная приемка 21 сценарий §16 — скриншоты [docs/screenshots/commerce-seo/](screenshots/commerce-seo/) |
| **8.4 ✅** (30.11.2026) | Публичные API и контракты | **Реализовано**: три read-only allowlist-маршрута §8 (`GET /store/{products|product-categories|collections}/:handle/seo` — файлы маршрутов в соответствующих деревьях ядра; проекция `projectCommerceSeo` в `backend/src/api/store/content/utils.ts` поверх `resolveMedia` 7.5 и `isSafeUrl` 7.5; видимость — Query API с фильтрами штатных middleware ядра); документация api.md (№№ 100–102, реальные JSON) + OpenAPI (тег `Store Commerce SEO`, схема `CommerceSeo`); контракты composables 9 зафиксированы ([docs/composables.md](composables.md): единый `useStoreSeo` — DTO всех трех сущностей идентичен, отдельные обертки не создаются; `useSeoContent` расширен входом коммерческой страницы; граница canonical — Nuxt SSR). Тесты: +33 (12 unit `store-commerce-seo-projection.spec.ts` + 21 интеграционных `store-commerce-seo.spec.ts`) |
| **8.6** | Документация по кастомизации | `docs/customization.md` (эталонные образцы №№39–43 + middleware 8.2), `docs/events.md` (сквозное требование V1), актуализация seo.md/README |
| **8.7** | Массовый импорт/экспорт и масштабирование | аудит CSV/batch (§13), механизм переноса metadata, стабильные id/handle, диагностика, Meilisearch-согласованность, нагрузочные проверки 1k/10k/100k; **включая решение по 301-редиректам (§12)** |
| **8.5** | Финальная приемка backend | **после 8.2/8.3/8.4/8.6/8.7**: изолированная тестовая БД, регрессия маршрутов этапов 1–8, реестр техдолга 4–6 + пополнения этапа 8, нагрузка/конкурентность |

Комментируемые границы: реализация SEO-моделей/виджетов до согласования этой архитектуры не начиналась; новые зависимости на 8.1 не добавлялись; к 8.2 переходим только после согласования итогов 8.1.

---

## 17. Реализация 8.3: SEO-виджеты Medusa Admin — практическое руководство

> Реализовано 30.11.2026. Управление SEO — прямо в штатных карточках товара, категории и коллекции Medusa Admin; отдельной SEO-панели нет, JSON вручную контент-менеджер не редактирует. Серверный контракт — §5 (решение №49).

### 17.1. Расположение виджетов (подтвержденные зоны 2.23)

| Сущность | Зона | Вид | Файл виджета |
|---|---|---|---|
| Товар | `product.details.side.before` | боковая колонка карточки (рядом со штатным Metadata) | `backend/src/admin/widgets/product-seo.tsx` |
| Категория | `product_category.details.side.before` | боковая колонка карточки | `backend/src/admin/widgets/product-category-seo.tsx` |
| Коллекция | `product_collection.details.after` | тело страницы (side-зон у коллекции нет — §6) | `backend/src/admin/widgets/product-collection-seo.tsx` |

Три виджета — тонкие обертки над общим компонентом `components/commerce/commerce-seo-widget.tsx` (отличаются только зоной и путями штатных API). Совместимость: виджет характеристик 3.5.3 занимает `product.details.after` — экраны не пересекаются, общие только Admin HTTP и React Query (раздельные ключи `["commerce-seo", "<сущность>"]`).

### 17.2. Карточка-сводка и редактирование

Компактный блок «SEO …» показывает фактические значения: Meta Title, Meta Description, наличие индивидуального H1, состояние robots, наличие OG-изображения и SEO-текста. Отсутствующие значения показаны «—», robots — «наследуется»/«разрешено»/«запрещено»; вычисляемых frontend-fallback значений (будущие этапы 8.4/9) карточка не показывает. Кнопка «Редактировать» открывает штатный Drawer Medusa UI с полной формой (SeoForm 7.7 в коммерческом режиме): metaTitle/metaDescription со счетчиками рекомендаций (60/160 — не ограничения), H1, Canonical URL, два Select robots, OG-изображение (MediaField) и SEO-текст (RichTextEditor + расположение).

### 17.3. Robots — три состояния (§9)

Каждый флаг — «Наследуется» / «Разрешено» / «Запрещено»: отсутствие ≠ `false`. «Наследуется» — поле не пишется в JSON (действует глобальное правило сайта), явные «Разрешено»/«Запрещено» пишутся как `true`/`false` и различимы при повторном открытии. Возврат к «Наследуется» удаляет поле (объект seo заменяется целиком).

### 17.4. Сохранение и очистка (merge-семантика ядра)

Виджет отправляет ТОЛЬКО ключ `seo` внутри metadata на штатной update-маршруте (`POST /admin/products/:id`, `/admin/product-categories/:id`, `/admin/collections/:id`; чтение — штатные GET, metadata в defaults). Очищенное поле исключается из нового объекта seo (а не пишется пустым); полная очистка — кнопка «Очистить весь SEO-блок» с подтверждением → `{ metadata: { seo: "" } }` (удаление ключа); `metadata: null`/`{}` виджет не отправляет никогда (Р1).

**Особенность категорий (найдена приемкой 8.3)**: штатный шаг ядра `updateProductCategoriesStep` не мержит metadata — маршрут заменяет его целиком (товары и коллекции мержат). Для SEO-записей на `/admin/product-categories/:id` middleware 8.2 (`seo-metadata.ts`) реконструирует полный metadata серверно из текущего состояния категории: чужие ключи сохраняются, `seo: ""` работает как удаление ключа — семантика всех трех сущностей единая. Окно гонки — только между серверным чтением и записью в одном запросе; любые другие клиенты этого маршрута не затрагиваются (реконструкция — только для payload-ов с `metadata.seo`).

### 17.5. Конкурентное редактирование (минимальная защита)

Перед каждым сохранением виджет сравнивает канонический снимок `metadata.seo` (ключи отсортированы; отсутствие ключа ≡ null) на момент открытия формы с актуальным значением с сервера. Расхождение → предупреждение «SEO был изменен независимо» с выбором: «Сохранить поверх» (осознанный last-write-wins) или «Отмена». Это НЕ атомарный optimistic locking — окно гонки закрывается только на время запроса (риск для реестра 8.5). Правки других полей сущности (название, handle) виджет не перезаписывает (payload содержит только metadata.seo); смена handle меняет публичный URL сущности — до реализации 301-редиректов (8.8) учитывайте риск старых URL.

### 17.6. Изображения и SEO-текст

OG-изображение — MediaField 7.6 поверх штатного Upload API (JPEG/PNG/WebP, magic bytes — защита 7.6): загрузка, preview (URL резолвится штатным `GET /admin/uploads/:id` при открытии формы), alt, замена, удаление ссылки. «Удалить» не удаляет физический файл — используемый файл защищен guard-ом (`DELETE /admin/uploads/:id` → 409 с перечнем мест, включая `ogFileId` и URL внутри seoText). Пара `ogFileId`+`ogFileAlt` задается вместе; файл, удаленный из File Module мимо админки, деградирует в пустое поле с предупреждением (битая ссылка уберется при сохранении).

SEO-текст — общий RichTextEditor (Markdown-диалект 7.6): визуальный режим, режим исходного Markdown, заголовки/списки/таблицы/ссылки/цитаты/код, undo/redo, вставка изображений кнопкой; серверный лимит 20 000 символов — счетчик редактора, ошибка и блокировка сохранения при превышении. Расположение: «После основного содержимого» (по умолчанию, в JSON не пишется) / «До основного содержимого» (`seoTextPosition: "before"`). Отображение SEO-текста на витрине — этапы 9–10; пока значение только хранится.

### 17.7. Устаревшие данные (до 8.2)

Произвольные формы `metadata.seo` (строка, неизвестные поля, неверные типы, битые OG-ссылки), сохраненные до серверной валидации, не ломают интерфейс: карточка показывает предупреждение «SEO-данные содержат некорректные элементы», форма открывается с понятным списком проблем и НЕ удаляет данные автоматически — исправление происходит только при явном сохранении (весь seo-блок заменяется валидным объектом; на категориях при этом сохраняются чужие ключи — §17.4). `seo: null` — валидное состояние «явная очистка», форма читает его как пустое SEO без предупреждений.

### 17.8. Ограничения реализации

- Три состояния robots и очистка полей работают через атомарную замену seo-объекта — частичных обновлений нет (глубокий merge у ядра отсутствует, §2 №7).
- Конфликт-защита — сравнение снимков, не locking (§17.5).
- Витринные fallback-значения (§9) и публичный SEO API (§8) — этапы 8.4/9; карточка показывает только фактические данные.
- Кнопка «Очистить весь SEO-блок» неактивна, когда блок уже пуст; подтверждение — штатный usePrompt.
- Несохраненные изменения: штатный вопрос браузера при закрытии/перезагрузке вкладки и подтверждение при закрытии Drawer; навигация внутри SPA админки предупреждением не блокируется (ограничение хост-роутера, как в 7.7).

---

**Связанные документы**: [ROADMAP.md](ROADMAP.md) (этап 8), [ARCHITECTURE.md](ARCHITECTURE.md) (раздел SEO Content Management), [PROGRESS.md](PROGRESS.md) (итог 8.1, решение №49 — в 8.2), [content.md](content.md)/[content-admin.md](content-admin.md)/[rich-text.md](rich-text.md) (переиспользуемые компоненты), [composables.md](composables.md) (контракты 9), [api.md](api.md) (маршруты 8.4 — на этапе 8.4).

## CMS SSR SEO этапа10 (03.12.2026)

Информационные страницы/новости используют существующее наследование useSeoContent: индивидуальный metaTitle напрямую задает title с titleTemplate=null, иначе применяется глобальный metaTitleTemplate из useSiteSettings. app.vue использует динамические настройки и имя магазина из runtime config вместо статического Demo Store fallback. H1, description, canonical, robots и OG серверные. Новость дополняет Article и BreadcrumbList, информационная страница — BreadcrumbList; JSON-LD экранирует '<' для защиты script-контекста. Отдельных author/seoText в CMS-контракте нет: не выдумываются; Markdown body индексируется в SSR, коммерческий seoText/useStoreSeo сохранен. /news с category/page>1/limit!=10 — noindex,follow с self-canonical; основная /news — index,follow. Ненайденные/неопубликованные записи возвращают HTTP404, источник недоступен —503. Статус подключения 301-модуля и реальные прогоны — PROGRESS.md.

## 20. URL Redirects — контракт 8.8 (02.12.2026)

Аудит установленной Medusa2.23.0: SEO history/301 registry нет; имеющиеся HTTP redirect/auth/payment не являются историей URL. Native workflow hooks productsCreated/productsUpdated, categoriesCreated/categoriesUpdated, collectionsCreated/collectionsUpdated доступны после записи, payload содержит новое состояние/ID, не предыдущий handle. Один hook допускает только одного обработчика (workflows-sdk create-hook); поэтому URL-sync расширяет существующий product SEO hook, а не переопределяет его. Native Module/DML/MedusaService, Locking, loaders, hooks, Subscribers, API Routes, Admin Routes/UI переиспользуются; новых зависимостей/сервисов нет.

Минимальные модели модуля url_redirects: UrlSnapshot(entity_type,entity_id,path) — последний известный URL; UrlRedirect(from_path unique,target_type,target_id,active,origin manual/automatic,comment). Snapshot нужен для старого URL, отсутствующего в событиях. Штатный CLI `pnpm url-redirects:init` при активации регистрирует baseline текущих URL существующих сущностей без создания фиктивной истории; src/loaders не загружается Medusa2.23.0. Только последующие изменения создают alias. Цель хранится по стабильному ID, текущий URL/видимость разрешаются сервером: A→B→C возвращает A→C и B→C без цепочек. URL-reuse другим объектом запрещается после native workflow записи с компенсацией; возврат сущности к собственному alias разрешен и поглощает self-alias. Записи serialized существующим PostgreSQL Locking Module. События — страховка для rollback/delete; старые значения не угадываются из payload.

URL V1: product /product/:handle; category /catalog?category=:handle; collection /catalog?collection=:handle; page /:slug; news /news/:slug. Корневые страницы/новости и фактический HTTP301 — этап10. Для catalog допустим ровно один identity query category/collection; комбинированные фильтры/произвольные query не являются ключом редиректа. Политика trailing slash — нормализация к пути без завершающего /; canonical percent encoding сегментов, case сохраняется. Absolute/protocol-relative URL, backslash, controls/CRLF, encoded slash/double-encoding, dot segments и fragment отвергаются. Системные/приватные endpoints нельзя назначить source. metadata.seo.canonicalUrl не используется как Location. Цель только существующая сущность, не произвольный URL.

Admin GET/POST /admin/url-redirects; GET/POST/DELETE /admin/url-redirects/:id. List q,target_type,active,origin,limit/offset. Store GET /store/url-redirects/resolve?path=... → {redirect:null|{from_path,location,status_code:301}}. Publishable key обязателен. Live URL имеет приоритет; скрытая/удаленная/недоступная Sales Channel цель дает null, служебные ID не раскрываются. Ошибки unsafe input400, Admin auth401, conflict409. Typed DTO — backend/src/types/url-redirects.ts. Собственные события моделей url_redirects.url-redirect.*, url_redirects.url-snapshot.*; внешняя доставка/отдельная очередь не требуются.

Контракт Nitro этап10: только GET/HEAD, lookup до рендера, относительный Location через штатный sendRedirect(event,location,301); не использовать клиентскую router navigation вместо HTTP301. Проверять status_code/Location по данному allowlist, не брать destination из query браузера. lookup null → обычный рендер/404, ошибка API → штатная503, не бесконечный retry. Для canonical catalog identity извлекать category ИЛИ collection, не менять page/filter query молча; составной фильтр не редиректится в V1. Private/API/_nuxt paths исключены. Runtime Nitro реализован 03.12.2026 в рамках CMS-интеграции этапа10.

Реализация из commit c0f39bc перенесена по подтверждению владельца 03.12.2026. По умолчанию URL_REDIRECTS_ENABLED=false: модуль и синхронизация не запускаются до согласованной активации. Основные миграции/reindex запрещены этой задачей. STOP8.7 сохраняется. Принятие — после изолированных API/конкурентных/безопасностных проверок, Admin UI, lint/typecheck/build и регрессии.

### 20.1. Миграция и безопасная активация

`Migration20261202200000` добавляет только url_redirect/url_snapshot и их ограничения/индексы; коммерческие/CMS строки и Meilisearch не меняет. Исторических URL до активации восстановить нельзя: команда `pnpm url-redirects:init` создает baseline текущих адресов; повторный запуск добавляет только отсутствующие snapshots. Snapshots и aliases сохраняются в PostgreSQL между перезапусками. Down удаляет историю — автоматически не выполнять. Если цель удалена, public resolver сразу возвращает null; subscriber удаляет автоматические aliases, ручные остаются в Admin. Отключенный alias не резервирует адрес, но его запись сохраняет уникальность from_path; для повторного создания редактировать/удалить старую запись.

Основное окружение этой задачей **не активируется**. После отдельного подтверждения, свежего проверенного backup и переноса принятого кода в deployment checkout остановить API/воркеры на время миграции. Проверенная CLI-команда для ограниченного schema-only применения: `docker compose run --rm --no-deps init pnpm exec medusa db:migrate --skip-scripts --skip-links --skip-search`. Она применяет **все** pending schema migrations зарегистрированных модулей (включая ранее не активированные Forms/Reviews), а не только8.8; сначала сверить общий список. Перед migration включить `URL_REDIRECTS_ENABLED=true` в корневом .env; после migration выполнить `docker compose run --rm --no-deps init pnpm url-redirects:init`. Затем пересобрать/запустить обычным deployment-процессом API/воркеры и проверить health, Admin и resolver. Переиндексация для8.8 **не требуется**; STOP8.7 не меняется. Не запускать seed, rollback, удаление БД/volumes или основной full integration suite.

### 20.2. Пример API и контракт Nuxt

Admin создает `{ "from_path": "/product/old", "target_type": "product", "target_id": "prod_…", "comment": "Исторический адрес" }` через POST `/admin/url-redirects`. Store lookup — GET `/store/url-redirects/resolve?path=%2Fproduct%2Fold`, заголовок `x-publishable-api-key`; пример ответа `{ "redirect": { "from_path": "/product/old", "location": "/product/current", "status_code": 301 } }`. После дальнейшего переименования та же запись возвращает новый Location без ручного изменения.

Для10 серверный middleware использует тип `UrlRedirectResolution`, штатный Medusa transport и `sendRedirect` H3; GET/HEAD обрабатываются **до** SSR. Приватный BFF не требуется для публичного lookup, ключ publishable. API401/400 — ошибка конфигурации/нормализации, а не повод отправить пользователя на произвольный URL. Не кешировать permanently null/Location: активность, публикация и Sales Channel могут измениться. История не зависит от SEO canonicalUrl и не индексируется в Meilisearch.

Native CMS live-slug validation keeps its existing400 contract; the URL module adds409 for a collision with stored history/manual alias. Public lookup is read-only and uncached, so publication/channel changes are reflected without a new alias write. Module targets are polymorphic stable IDs rather than cross-module foreign keys; native Query/content services establish existence and visibility at lookup time.


03.12.2026 — по отдельному подтверждению владельца основной локальный магазин активирован: свежий encrypted backup проверен, применена только Migration20261202200000, baseline11232/0missing, runtime URL_REDIRECTS_ENABLED=true. GET/HEAD301 без цепочек и unpublish404 проверены на временном материале, затем он удален. Переиндексации/изменения рабочих материалов не было. Предыдущие запреты на основную активацию описывают границу первоначальной реализации, не текущий runtime; повторное применение миграции/baseline не требуется. Журнал — PROGRESS.md.
