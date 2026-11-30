# Информационный контент витрины

Практическое руководство по подсистеме информационного контента (этап 7). Архитектурные решения — №45, №46 и №47 в [PROGRESS.md](PROGRESS.md): **Medusa остается единственным источником коммерческих данных**; внешняя CMS (Strapi) отменена (№46); спроектирован собственный минимальный Content Module внутри Medusa (№47, реализация — подэтапы 7.4–7.8). До его реализации **действующий источник — локальные файлы в репозитории витрины** (Markdown с YAML frontmatter + JSON).

| Источник | Статус |
|---|---|
| Локальные файлы в репозитории витрины (`storefront/content/`) | **Действующий** (7.2) |
| Medusa Content Module (`CONTENT_SOURCE=medusa`, Store API `/store/content/*`) | **HTTP API реализован** (7.5: Admin `/admin/content/*`, Store `/store/content/*`); адаптер витрины — 7.8 |

Оба источника будут давать согласованные DTO через тонкий серверный слой (контракт ContentSource; composable `useContent()` — этап 9; страницы — этап 10). Формат rich text — Markdown в обоих источниках (единый конвейер рендера с санитизацией).

---

## Содержание

- [Структура каталогов](#структура-каталогов)
- [Форматы файлов](#форматы-файлов)
- [DTO контракта](#dto-контракта)
- [Как добавить контент](#как-добавить-контент)
- [Правила публикации и обработки](#правила-публикации-и-обработки)
- [Медиа](#медиа)
- [Контракт rich text (Markdown)](#контракт-rich-text-markdown)
- [API локального источника](#api-локального-источника)
- [Ограничения](#ограничения)
- [Отмена Strapi и дальнейшие шаги](#отмена-strapi-и-дальнейшие-шаги)

---

## Структура каталогов

```text
storefront/
├── content/                  ← исходники контента (в репозитории)
│   ├── pages/                информационные страницы (*.md)
│   ├── news/                 новости/статьи (*.md)
│   ├── news-categories/      категории новостей (*.json)
│   ├── banners/              баннеры (*.json)
│   └── home.json             контент главной страницы (единый файл)
└── public/content/           ← медиа локального режима (статика, `/content/**`)
    ├── hero-main.svg
    ├── banner-black-friday.svg
    ├── banner-express.svg
    └── news-black-friday-cover.svg
```

- Каждый файл — одна запись; **slug задается в самом файле** (frontmatter/JSON), имя файла рекомендуется совпадающим со slug (`about.md`, `company.json`) — для читаемости; загрузчик slug из имени не берет.
- Файлы, начинающиеся с `_`, игнорируются (служебные заметки). Вложенные подкаталоги и slug-и вида `help/returns` не поддерживаются.
- Отсутствие каталога коллекции — пустая коллекция (с диагностикой в лог сервера). Отсутствие `home.json` — легальное «нет контента главной».

## Форматы файлов

### Markdown + YAML frontmatter (страницы, новости)

```markdown
---
slug: delivery
title: Доставка
publishedAt: 2026-11-05
seo:
  metaTitle: Доставка — Demo Store
  metaDescription: "Способы доставки: самовывоз, курьерская, экспресс."
---

## Способы доставки

Текст страницы в Markdown…
```

Правила frontmatter:

1. **Разделители** — строка `---` первой строкой файла и закрывающая `---` (допускаются концевые пробелы).
2. **Схема строгая**: неизвестные поля делают файл некорректным — защита от опечаток (например, `drafts: true` не молчит, а публикуется как ошибка).
3. **Двоеточие внутри значения** — берите значение в кавычки: `title: "Обновление каталога: зимняя коллекция"` (иначе YAML считает его вложенным полем и файл отбраковывается).
4. **Булевы** — настоящие `true`/`false` без кавычек: `draft: true`. Строка `"true"` — ошибка валидации.
5. **Даты** — ISO 8601; дата без времени интерпретируется как UTC-полночь: `2026-11-24` → `2026-11-24T00:00:00.000Z`. В DTO любая дата нормализуется в UTC ISO.
6. **Тело** — Markdown после закрывающего разделителя, не может быть пустым.

### JSON (категории, баннеры, главная)

Обычный JSON-объект со строгой схемой (те же правила: неизвестные ключи, типы, даты UTC). Примеры — в разделах ниже.

## DTO контракта

Типы — [storefront/shared/types/content.ts](../storefront/shared/types/content.ts), strict TypeScript, без CMS-специфики и форматов ответов конкретного API. `ContentSeo` выровнен с `metadata.seo` Medusa (этап 8).

| DTO | Назначение |
|---|---|
| `ContentPage` | Информационная страница |
| `NewsArticle` | Новость/статья |
| `NewsCategory` | Категория (рубрика) новостей |
| `Banner` | Баннер со слотом и расписанием |
| `HomeContent` (+ `HomeHero`, `HomeTextBlock`, `HomeBlockType`) | Контент главной: hero + фиксированные блоки |
| `ContentMedia` | Медиа записи (url, alt, размеры) |
| `ContentSeo` | SEO-метаданные записи |
| `PaginatedContent<T>` | Страница списка: `items`, `total`, `limit`, `offset` |

Поля по сущностям (✱ — необязательное):

| `ContentPage` | Тип | Источник |
|---|---|---|
| `slug` | string, kebab-case, уникальный | frontmatter |
| `title` | string | frontmatter |
| `body` | string (Markdown) | тело файла |
| `seo`✱ | `ContentSeo` | frontmatter |
| `publishedAt` | ISO UTC | frontmatter |
| `updatedAt` | ISO UTC; по умолчанию = `publishedAt` | frontmatter |
| `draft`✱ (не входит в DTO) | boolean; `true` = не публиковать | frontmatter |

| `NewsArticle` | Тип | Источник |
|---|---|---|
| `slug`, `title`, `body`, `seo`✱, `publishedAt`, `updatedAt`, `draft`✱ | как у страницы | frontmatter |
| `excerpt`✱ | string | frontmatter |
| `cover`✱ | `ContentMedia` | frontmatter |
| `category`✱ | `NewsCategory` — **разрешается загрузчиком** по slug из frontmatter-поля `category` | frontmatter |

| `NewsCategory` (JSON) | Тип |
|---|---|
| `slug` | string, kebab-case, уникальный |
| `title` | string |

| `Banner` (JSON) | Тип |
|---|---|
| `slug` | string, kebab-case, уникальный |
| `title`✱ | string |
| `image` | `ContentMedia` (обязателен) |
| `linkUrl`✱ | http(s)-URL или путь от корня сайта |
| `placement` | string, kebab-case — слот витрины (например, `home-top`) |
| `sortOrder`✱ | integer (по возрастанию; по умолчанию 0) |
| `activeFrom`✱ / `activeTo`✱ | ISO UTC, границы включительны |
| `draft`✱ (не входит в DTO) | boolean |

| `HomeContent` (`home.json`) | Тип |
|---|---|
| `hero`✱ | `{ title?, subtitle?, image?: ContentMedia, ctaUrl?, ctaLabel? }` |
| `blocks` | массив `{ type: "text", heading?, text }` — **обязателен, может быть пустым** |

`ContentSeo`: `metaTitle?`, `metaDescription?`, `h1?` (пользовательский H1; Content Module 7.4/7.5, локальный источник — 7.5), `ogImage?: ContentMedia`, `canonicalUrl?`, `robotsIndex?`, `robotsFollow?` (булевы). `ContentMedia`: `url` (обязателен), `alt` (обязателен, непустой), `width?`, `height?` (целые > 0).

## Как добавить контент

### Страницу (например, `/pages/returns.md`)

1. Создайте `storefront/content/pages/returns.md`.
2. Frontmatter: `slug: returns`, `title`, `publishedAt`; опционально `seo`, `updatedAt`.
3. Напишите тело в Markdown.
4. Готово — страница доступна источнику по slug `returns` (маршруты витрины — этап 10).

### Новость

1. Создайте `storefront/content/news/<slug>.md`.
2. Frontmatter: `slug`, `title`, `publishedAt`; опционально `excerpt`, `cover`, `category`, `seo`, `updatedAt`.
3. `category` — slug существующей категории из `news-categories/` (несуществующая рубрика = некорректный файл).
4. Свежие новости — первыми (`publishedAt` DESC).

### Категорию новостей

Создайте `storefront/content/news-categories/<slug>.json`:

```json
{ "slug": "company", "title": "Компания" }
```

### Баннер

Создайте `storefront/content/banners/<slug>.json`:

```json
{
  "slug": "black-friday",
  "title": "Черная пятница",
  "image": { "url": "/content/banner-black-friday.svg", "alt": "Баннер акции", "width": 1200, "height": 300 },
  "linkUrl": "/news/chernaya-pyatnitsa-v-demo-store",
  "placement": "home-top",
  "sortOrder": 1,
  "activeFrom": "2026-11-24T00:00:00Z",
  "activeTo": "2026-12-01T00:00:00Z"
}
```

Расписание опционально: без `activeFrom`/`activeTo` баннер показывается всегда; обе границы включительны. Набор `placement`-слотов фиксирует витрина (этапы 9–10).

### Контент главной

Отредактируйте `storefront/content/home.json`: `hero` (заголовок/подзаголовок/изображение/кнопка) и `blocks` — упорядоченный список текстовых блоков. Тип блока только `"text"`; произвольные блоки/конструктор исключены (решение №45).

## Правила публикации и обработки

Все правила применяются источником при каждом чтении и зафиксированы unit-тестами (`tests/unit/content-local-source.spec.ts`, `tests/unit/content-demo.spec.ts`):

- **Черновики**: `draft: true` исключает запись целиком — и из списков, и по прямому slug (→ `null`). Preview черновиков вне V1.
- **Уникальность slug**: slug уникален в пределах коллекции; при дубликате побеждает файл, идущий первым по имени, дубликат пропускается с диагностикой `[content] …` в логе сервера.
- **Отсутствие записи**: страница/новость/главная по отсутствующему slug → `null` (404-семантика этапа 9).
- **Некорректный файл** (нет frontmatter, битый YAML, отсутствуют обязательные поля, неверные типы, неизвестные поля, пустое тело, несуществующая рубрика) — пропускается с диагностикой в лог; остальные записи публикуются, витрина не падает.
- **Пагинация**: `limit` по умолчанию 10, максимум 100 (больше — обрезается), `offset` от 0; некорректные значения заменяются значениями по умолчанию. `total` считается с учетом фильтра.
- **Сортировка**: новости и страницы — `publishedAt` DESC, при равенстве slug ASC; баннеры — `sortOrder` ASC, затем slug; категории — slug ASC. Порядок всегда детерминирован.
- **Фильтрация новостей**: `category` — slug рубрики; несуществующая/некорректная категория → пустой результат (`total: 0`).
- **Расписание баннеров**: активны баннеры, у которых текущий момент ∈ [`activeFrom`, `activeTo`] (включительно, UTC).
- **Даты** — только UTC: в DTO все даты нормализованы в ISO 8601 (`…Z`).
- **Защита от path traversal**: slug и `placement` API-вызова проверяются по маске `^[a-z0-9]+(-[a-z0-9]+)*$` (до 128 символов) до каких-либо обращений к файловой системе; пути к файлам строятся только из результатов чтения каталога, а не из пользовательского ввода.

## Медиа

- Файлы кладутся в `storefront/public/content/**` и открываются витриной по пути `/content/**` (статика Nuxt).
- `alt` обязателен и непуст — доступность и SEO.
- `url` — путь от корня сайта (`/content/…`) либо внешний `http(s)://…`; `javascript:` и прочие схемы отклоняются валидацией.
- `width`/`height` опциональны (целые > 0) — помогают витрине зарезервировать место (CLS).
- Оптимизация/адаптивные размеры — этапы 9–10; сейчас поставляются файлы как есть.

## Контракт rich text (Markdown)

Формат зафиксирован: **тело (`body`, `text` блоков главной) хранится в Markdown** — единственный источник V1 порождает его напрямую.

Рендер — **один общий конвейер** Markdown → HTML, без второго независимого конвейера:

- Реализация конвейера — **этап 7.6**: [storefront/server/utils/markdown/render-markdown.ts](../storefront/server/utils/markdown/render-markdown.ts) (marked 17 + sanitize-html, allowlist тегов/атрибутов, http(s)-URL и пути от корня, детерминированный SSR); визуальный редактор контента — RichTextEditor на Tiptap 3 + `@tiptap/markdown` ([docs/rich-text.md](rich-text.md)). Использование витриной — этапы 9–10 (страницы), Medusa-адаптер — 7.8.
- **Санитизация перед выводом HTML обязательна** и реализована во встроенном конвейере: несанифицированный Markdown в `v-html` не передается никогда; собственный парсер/санитайзер не пишется.

## API локального источника

Server-only модуль [storefront/server/utils/content/local-content-source.ts](../storefront/server/utils/content/local-content-source.ts) — фабрика `createLocalContentSource(options)`:

```ts
const content = createLocalContentSource() // contentDir = <cwd витрины>/content

await content.getPage("delivery")                 // ContentPage | null
await content.listPages({ limit, offset })         // PaginatedContent<ContentPage>
await content.getNewsArticle(slug)                 // NewsArticle | null
await content.listNews({ limit, offset, category })// PaginatedContent<NewsArticle>
await content.listNewsCategories()                 // NewsCategory[]
await content.getBanners({ placement })            // Banner[] (активные по расписанию)
await content.getHomeContent()                     // HomeContent | null
```

- Методы совпадают с проектом контракта `ContentSource` этапа 7.5 (`listNewsCategories` будет внесено в контракт 7.5 для рубрикатора витрины).
- Опции: `contentDir` (по умолчанию `<cwd>/content`), `now` (часы расписания баннеров — для тестов), `logger` (диагностики, по умолчанию `console.warn`).
- Кеширования в 7.2 нет (каждый вызов перечитывает файлы — режим разработки); TTL-кеш и stale-on-error появятся в 7.5 поверх контракта.
- Nitro HTTP-маршруты, composable `useContent()`, Vue-компоненты и страницы витрины в 7.2 **не реализуются** (Backend First, Frontend Last).

## Medusa Content Module (этап 7.4 — модели; этап 7.5 — Admin/Store API)

Второй источник контента (решение №47) реализован как штатный Medusa Module `content` (`backend/src/modules/content/`, та же PostgreSQL, без новых сервисов и изменения ядра; эталон расширения — модуль catalog-attributes). **HTTP API реализован на этапе 7.5** (маршруты 65–98 в [docs/api.md](api.md), OpenAPI — [docs/openapi.yaml](openapi.yaml)); Admin UI — 7.7, Medusa-адаптер `ContentSource` и выбор источника `CONTENT_SOURCE=local|medusa` — 7.8.

### Модели и ограничения

| Модель | Поля | Ограничения |
|---|---|---|
| `ContentPage` | slug, title, body (Markdown), status (`draft\|published`), published_at, seo (JSON) | slug уникален среди неудаленных (частичный индекс), kebab-case, не из зарезервированных имен витрины; сырой HTML в body отвергается |
| `ContentNews` | slug, title, excerpt, body (Markdown), cover_file_id + cover_alt, category_id, status, published_at, seo | cover: file_id и alt только вместе; категория проверяется при записи |
| `NewsCategory` | slug, title, description, rank, is_visible | удаление непустой категории запрещено (черновики считаются); скрытая категория не выводится в публичном рубрикаторе, её новости остаются опубликованными |
| `Banner` | slug, title, image_file_id + image_alt, mobile_image_*, text, link_url, link_label, placement (`home-top`), sort_order, starts_at/ends_at, is_active | alt обязателен; окно `starts_at ≤ ends_at` (UTC, включительно); публичная выборка (7.5) — серверный фильтр активности и окна |
| `ContentHome` (singleton) | hero (JSON), blocks (JSON: `text\|image\|link`) | единственная строка — фиксированный первичный ключ `home`; блоки — закрытый набор типов |
| `NavigationItem` | location (`header\|footer`), label, url, sort_order, is_visible, parent_id | максимум один уровень вложенности; родитель того же меню; запрет удаления родителя с детьми; сортировка `(sort_order, id)` |
| `SiteSettings` (singleton) | logo/favicon (file_id + alt), contacts, hours, socials, legal, seo | только презентационные поля, без секретов; отображаемое имя магазина — из штатного Store Module (не дублируется) |

### Правила данных

- **Публикация**: `published_at` фиксируется первой публикацией и не меняется при правках и повторных публикациях; снятие с публикации статус не затирает дату; правка опубликованного применяется сразу (Admin UI предупреждает — 7.7). Store API возвращает **только опубликованное**; черновик, снятый с публикации, удаленный и несуществующий материал по одному slug отвечают **байт-в-байт одинаковым 404** (проверено живыми пробами). Фильтр публикации серверный и не параметризуется (`?status=draft` → 400, strict-схемы query).
- **Slug**: kebab-case (маска локального источника 7.2), ≤128, 22 зарезервированных имени системных маршрутов витрины (список — `backend/src/modules/content/utils/validation.ts`, синхронизируется с роутингом этапов 9–10). Конкурентное создание с одинаковым slug — одноименная 400 «slug занят» (нарушение уникального индекса переводится в контролируемую ошибку). Удаление — hard delete MedusaService: slug освобождается сразу, восстановление удаленного невозможно (частичные slug-индексы `WHERE deleted_at IS NULL` остаются страховкой уникальности).
- **Скрытая категория** (`is_visible=false`): не выводится в публичном рубрикаторе `GET /store/content/news-categories`; её новости **остаются опубликованными и доступными** — по slug и в списках (включая фильтр `?category=<slug скрытой>`: возвращаются её новости, но `category` в DTO опускается — данные скрытой рубрики не раскрываются). Несуществующая рубрика в фильтре — пустой результат (`total: 0`), как в контракте 7.2.
- **Rich text**: Markdown; хранение Markdown само по себе не защищает от XSS — итоговый санитизирующий конвейер Markdown → HTML реализуется на 7.6/7.8. **Серверная валидация при записи (7.5)**: сырой HTML в теле отвергается; адреса ссылок и изображений **внутри Markdown** проверяются теми же правилами безопасного URL (http(s)/путь от корня; `javascript:`/`data:`/`vbscript:` и protocol-relative `//…`, управляющие символы и пробелы запрещены — обход `jav\tascript:` невозможен). В Store API возвращается исходный Markdown; готовый HTML из Store API не отдается.
- **Медиа**: ссылки на штатный File Module (id + alt на моделях; пары file_id+alt обязательны, существование файла проверяется при записи — несуществующий id → 400), без собственной медиатеки; прямые URL файлов публичны независимо от статуса материала. **Защита 7.6**: загрузка через `POST /admin/uploads` проверяется серверным middleware (magic bytes JPEG/PNG/WebP, размер/количество, SVG запрещен), а удаление используемого контентом файла блокируется guard-ом (409 с перечнем мест; физическое удаление — только осознанное, «удаление из формы» файл не удаляет). Store API деградирует корректно при отсутствии файла — медиа опускается, баннер без изображения/блок image пропускаются. Файлы переживают пересоздание backend-контейнера: локальный провайдер пишет в bind-mounted `backend/static` (gitignored; production-хранилище — этап 10). Полные правила — [docs/rich-text.md](rich-text.md).
- **События**: `content.<объект>.<created|updated|deleted>` с payload `{id}` (подтверждено живой пробой; подписка — явными перечнями имен, wildcards не работают). Кеш Cache Module и инвалидация — 7.8 (по решению этапа 7.5 кеширование пока не реализуется).
- **Конкурентность (закрыто на 7.5)**: singleton upsert конкурентостоук (первичный ключ; проигравший дообновляет строку победителя — оба запроса 200); удаление категории ↔ создание/перенос новости сериализованы advisory-локом Locking Module `content:news-category:<id>`; структурные изменения навигации — `content:navigation-structure` (гонки воспроизведены живыми пробами до фикса — [PROGRESS.md](PROGRESS.md), итог 7.5).
- **Seed** (`make seed`, идемпотентен): демо-набор 7.2 (5 страниц, 2 категории, 3 новости + черновик, 2 баннера, главная) + меню шапки/подвала и настройки сайта; медиа — 4 SVG через штатный `uploadFilesWorkflow`; существующие записи и правки редактора не перезаписываются; удаленная seed-запись воссоздается повторным `make seed` (проверено живой пробой 30.11.2026).

## Ограничения


- **Санитизация и рендер Markdown → HTML реализованы на 7.6** (marked 17 + sanitize-html) — см. [контракт rich text](#контракт-rich-text-markdown) и [docs/rich-text.md](rich-text.md); подключение к страницам витрины — этапы 9–10.
- Черновики не имеют preview; опубликовать — убрать `draft: true`.
- Slug-и только `a-z0-9-` (латиница); вложенные slug-и (`a/b`) не поддерживаются.
- Категории новостей не имеют описания и черновиков (минимальная модель; расширение — по обоснованной необходимости через PROGRESS.md).
- Формат фиксирован жестко (строгие схемы): свободные поля при сохранении отбраковываются.
- Локальный источник перечитывает файлы на каждый вызов — режим разработки/небольших объемов; внешняя CMS для редакторов и медиатеки исключена из V1 решением №46.
- `process.cwd()` как база каталога рассчитан на dev-режим (Nuxt/Nitro, тесты Vitest); упаковка контента в production-сборку — этап 10.

## Отмена Strapi и дальнейшие шаги

- **Решение №46 (30.11.2026)** отменило подключение Strapi (реализация 7.3 «Strapi в Docker» и 7.4 «контент-модели Strapi» выполнены и откачены; код — в ветке-архиве `archive/strapi-experiment`, полная история — в [PROGRESS.md](PROGRESS.md)). Причины: единая административная панель, минимальная инфраструктура, снижение сложности эксплуатации.
- **Решение №47 (30.11.2026, подэтап 7.3)** спроектировало **собственный минимальный Content Module внутри Medusa** (единая админ-панель, та же PostgreSQL, без новых сервисов и изменения ядра; только штатные механизмы Medusa 2.23): типизированные модели (страницы, новости, категории, баннеры, главная, навигация, настройки сайта), Markdown как формат rich text, редактор Tiptap 3 (MIT) с официальным markdown-расширением, медиа через штатный File Module, Admin API `/admin/content/*` и Store API `/store/content/*` (только опубликованное; кеш Cache Module с инвалидацией по событиям `content.*`). Локальный источник 7.2 **сохраняется** как равноправный второй источник; выбор — переменная `CONTENT_SOURCE=local|medusa` (появится в 7.8); DTO расширяются аддитивно без ломки существующего контента. Архитектура — решение №47 в [PROGRESS.md](PROGRESS.md), план — [ROADMAP.md](ROADMAP.md) (7.4–7.8).
- **Что остается актуальным до реализации модуля**: локальный источник 7.2 — действующий источник информационного контента; редактирование — через файлы репозитория (`storefront/content/`); черновики — `draft: true`; публикация — коммит/PR.
- Единый конвейер рендера Markdown → HTML с обязательной санитизацией **реализован этапом 7.6** (marked 17 + sanitize-html — общий с этапом 8; [docs/rich-text.md](rich-text.md)); витрина подключает его на этапах 9–10, Medusa-адаптер — 7.8.
- Коммерческие данные (товары, цены, остатки, заказы) в контентной подсистеме не создаются и не синхронизируются — принцип решений №45/№46/№47.
