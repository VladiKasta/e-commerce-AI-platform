# Информационный контент витрины

Практическое руководство по подсистеме информационного контента (этап 7; реализован подэтап 7.2). Архитектурное решение — №45 в [PROGRESS.md](PROGRESS.md): **Medusa остается единственным источником коммерческих данных**, информационный контент живет отдельно от commerce-backend; CMS опциональна.

Два режима получения контента витриной:

| Режим | Источник | Статус |
|---|---|---|
| `CMS_ENABLED=false` (по умолчанию) | Локальные файлы в репозитории витрины: Markdown с YAML frontmatter + JSON | **Реализован (7.2)** — эта страница |
| `CMS_ENABLED=true` | Strapi 5 CE в Docker Compose profile `cms` | Этапы 7.3–7.5 |

Витрина будет получать контент через единый типизированный контракт поверх обоих режимов (`ContentSource`, этап 7.5; composable `useContent()` — этап 9; страницы — этап 10). DTO не зависят от источника: локальные файлы и Strapi заполняют одни и те же типы.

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
- [Дальнейшее подключение Strapi](#дальнейшее-подключение-strapi)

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

`ContentSeo`: `metaTitle?`, `metaDescription?`, `ogImage?: ContentMedia`, `canonicalUrl?`, `robotsIndex?`, `robotsFollow?` (булевы). `ContentMedia`: `url` (обязателен), `alt` (обязателен, непустой), `width?`, `height?` (целые > 0).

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

- Файлы кладутся в `storefront/public/content/**` и открываются витриной по пути `/content/**` (статика Nuxt). В режиме CMS медиа будут отдаваться медиатекой Strapi (7.4–7.5).
- `alt` обязателен и непуст — доступность и SEO.
- `url` — путь от корня сайта (`/content/…`) либо внешний `http(s)://…`; `javascript:` и прочие схемы отклоняются валидацией.
- `width`/`height` опциональны (целые > 0) — помогают витрине зарезервировать место (CLS).
- Оптимизация/адаптивные размеры — этапы 9–10; сейчас поставляются файлы как есть.

## Контракт rich text (Markdown)

Формат зафиксирован: **тело (`body`, `text` блоков главной) хранится в Markdown** — его порождают оба источника: локальные файлы — напрямую, Strapi — richtext-полем в формате Markdown (выбирается при проектировании контент-модели 7.4).

Рендер — **один общий конвейер** Markdown → HTML, без второго независимого конвейера:

- Реализация конвейера — этап 7.5 (по плану решения №45), использование витриной — этап 9.
- **Санитизация перед выводом HTML обязательна** (белый список тегов/атрибутов, по образцу этапа 8). В 7.2 санитизация и рендер **не реализованы** — источник отдает исходный Markdown; выводить его как HTML без санитизатора запрещено контрактом.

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

## Ограничения

- **Санитизация и рендер Markdown → HTML не реализованы** (7.5/9) — см. [контракт rich text](#контракт-rich-text-markdown).
- Черновики не имеют preview; опубликовать — убрать `draft: true`.
- Slug-и только `a-z0-9-` (латиница); вложенные slug-и (`a/b`) не поддерживаются.
- Категории новостей не имеют описания и черновиков (минимальная модель; расширение — по обоснованной необходимости через PROGRESS.md).
- Формат фиксирован жестко (строгие схемы): свободные поля при сохранении отбраковываются.
- Локальный источник перечитывает файлы на каждый вызов — целесообразно только для разработки/небольших объемов; для редакторов и медиатеки включается Strapi (7.3–7.4).
- `process.cwd()` как база каталога рассчитан на dev-режим (Nuxt/Nitro, тесты Vitest); упаковка контента в production-сборку — этап 10.

## Дальнейшее подключение Strapi

- **7.3 ✅ (30.11.2026)** — Strapi 5.63.0 CE подключена опционально через Docker Compose **profile `cms`** (`CMS_ENABLED`, по умолчанию `false` — магазин и витрина работают без CMS): сервис `strapi` (Node 24, порт 1337, health check `/_health`, persistent volume медиа `strapi_uploads`), идемпотентный провижининг изолированной БД и отдельного пользователя в существующем PostgreSQL (one-shot `cms-init`), секреты Strapi в корневом `.env` ([docs/configuration.md](configuration.md)), идемпотентное создание первого администратора (`CMS_ADMIN_EMAIL`/`CMS_ADMIN_PASSWORD`), изоляция БД в обе стороны, русский интерфейс админки. Включение/отключение — [docs/installation.md](installation.md), раздел 5; архитектура — [ARCHITECTURE.md](ARCHITECTURE.md).
- **7.4** — контент-модель (content types `page`, `article`, `news-category`, `banner`, single type `home`; SEO-компонент, выровненный с `ContentSeo`; Draft & Publish; Media Library; Public role — только find/findOne на опубликованное).
- **7.5** — общий контракт `ContentSource`, Strapi-адаптер + локальный адаптер поверх этого источника, нормализация ошибок `ContentError`, TTL-кеш и деградация, единый конвейер рендера с санитизацией; эквивалентность DTO обоих источников.
- Коммерческие данные (товары, цены, остатки, заказы) в CMS не создаются и не синхронизируются — принцип решения №45.
