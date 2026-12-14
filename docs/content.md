# Информационный контент витрины

Практическое руководство по подсистеме информационного контента (этап 7). Архитектурные решения — №45, №46, №47 и №48 в [PROGRESS.md](PROGRESS.md): **Medusa остается единственным источником коммерческих данных**; внешняя CMS (Strapi) отменена (№46); контент дает собственный минимальный Content Module внутри Medusa (№47, реализован 7.4–7.8); шаблоны информационных страниц — этап 7.9 (№48, плановое решение). Витрина получает контент через **единый серверный контракт ContentSource** с двумя равноправными источниками; выбор — переменная `CONTENT_SOURCE`.

| Источник | Статус |
|---|---|
| Локальные файлы в репозитории витрины (`storefront/content/`) | **Действующий** (7.2, расширен 7.8) |
| Medusa Content Module (`CONTENT_SOURCE=medusa`, Store API `/store/content/*`) | **Реализован полностью**: модели/API (7.4–7.5), редактор/медиа (7.6), Admin UI (7.7), адаптер витрины и кеш (7.8) |

Оба источника дают **одинаковые DTO через один контракт** `ContentSource` (7.8): composable `useContent()` — этап 9, страницы — этап 10; шаблоны информационных страниц (поле `template`, этап 7.9) реализованы в обоих источниках — [docs/page-templates.md](page-templates.md). Формат rich text — Markdown в обоих источниках (единый конвейер рендера с санитизацией).

---

## Содержание

- [Структура каталогов](#структура-каталогов)
- [Форматы файлов](#форматы-файлов)
- [DTO контракта](#dto-контракта)
- [Единый контракт ContentSource (7.8)](#единый-контракт-contentsource-78)
- [Как добавить контент](#как-добавить-контент)
- [Правила публикации и обработки](#правила-публикации-и-обработки)
- [Медиа](#медиа)
- [Контракт rich text (Markdown)](#контракт-rich-text-markdown)
- [Выбор источника: CONTENT_SOURCE](#выбор-источника-content_source)
- [Кеш публичного контента (7.8)](#кеш-публичного-контента-78)
- [Отказоустойчивость](#отказоустойчивость)
- [Medusa Content Module](#medusa-content-module-этап-74--модели-этап-75--adminstore-api-этап-77--admin-ui)
- [Шаблоны страниц (этап 7.9 — реализовано)](#шаблоны-страниц-этап-79--реализовано-решение-48)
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
│   ├── navigation/           меню шапки и подвала (header.json, footer.json; 7.8)
│   ├── site-settings.json    глобальные настройки сайта (7.8)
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
| `template` | string — идентификатор шаблона отображения (7.9); отсутствие в frontmatter = `default` | frontmatter |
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
| `mobileImage`✱ | `ContentMedia` — мобильное изображение (7.8) |
| `text`✱ | string — текст поверх баннера (7.8) |
| `linkUrl`✱ | http(s)-URL или путь от корня сайта |
| `linkLabel`✱ | string — подпись кнопки-ссылки (7.8) |
| `placement` | string, kebab-case — слот витрины (например, `home-top`) |
| `sortOrder`✱ | integer (по возрастанию; по умолчанию 0) |
| `activeFrom`✱ / `activeTo`✱ | ISO UTC, границы включительны |
| `draft`✱ (не входит в DTO) | boolean |

| `HomeContent` (`home.json`) | Тип |
|---|---|
| `hero`✱ | `{ title?, subtitle?, image?: ContentMedia, ctaUrl?, ctaLabel? }` |
| `blocks` | массив блоков `{ type: "text", heading?, text }` \| `{ type: "image", image: ContentMedia, url?, caption? }` \| `{ type: "link", label, url, note? }` — **обязателен, может быть пустым** |

| `navigation/header.json`, `navigation/footer.json` (7.8) | Тип |
|---|---|
| `location` | `"header"` \| `"footer"` — обязан совпадать с каталогом файла |
| `items` | массив `{ label, url, children? }`; вложенность максимум один уровень |

| `site-settings.json` (7.8) | Тип |
|---|---|
| `logo`✱ / `favicon`✱ | `ContentMedia` |
| `contacts`✱ | `{ phone?, email?, address? }` |
| `hours`✱ | string |
| `socials`✱ | массив `{ platform, url }` |
| `legal`✱ | `{ legalName?, legalAddress?, inn?, note? }` |
| `seo`✱ | `{ metaTitleTemplate?, metaDescription?, ogImage?: ContentMedia }` |

`ContentSeo`: `metaTitle?`, `metaDescription?`, `h1?` (пользовательский H1; Content Module 7.4/7.5, локальный источник — 7.5), `ogImage?: ContentMedia`, `canonicalUrl?`, `robotsIndex?`, `robotsFollow?` (булевы). `ContentMedia`: `url` (обязателен), `alt` (обязателен, непустой), `width?`, `height?` (целые > 0).

## Как добавить контент

### Страницу (например, `/pages/returns.md`)

1. Создайте `storefront/content/pages/returns.md`.
2. Frontmatter: `slug: returns`, `title`, `publishedAt`; опционально `template` (идентификатор шаблона отображения, 7.9 — по умолчанию `default`), `seo`, `updatedAt`.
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

Отредактируйте `storefront/content/home.json`: `hero` (заголовок/подзаголовок/изображение/кнопка) и `blocks` — упорядоченный список блоков трех фиксированных типов: `text` (заголовок + Markdown), `image` (изображение + опциональные ссылка и подпись), `link` (название + URL + примечание). Визуальный конструктор исключен (решение №45).

### Меню навигации

Создайте `storefront/content/navigation/header.json` (и/или `footer.json`) — зеркально демо-файлам. Файл обязателен в формате `{ "location": "header", "items": [...] }`; подпункты — через `children`, максимум один уровень. Отсутствие файла — легальное состояние «меню не настроено» (источник возвращает `null`).

### Настройки сайта

Создайте `storefront/content/site-settings.json` — презентационные поля (логотип, favicon, контакты, график, соцсети, реквизиты, глобальные SEO-шаблоны); секреты схемой отвергаются. Отсутствие файла — «настройки не заданы» (`null`).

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

Формат зафиксирован: **тело (`body`, `text` блоков главной) хранится в Markdown** — оба источника (локальные файлы и Content Module) хранят его напрямую, редактор Tiptap пишет его же.

Рендер — **один общий конвейер** Markdown → HTML, без второго независимого конвейера:

- Реализация конвейера — **этап 7.6**: [storefront/server/utils/markdown/render-markdown.ts](../storefront/server/utils/markdown/render-markdown.ts) (marked 17 + sanitize-html, allowlist тегов/атрибутов, http(s)-URL и пути от корня, детерминированный SSR); визуальный редактор контента — RichTextEditor на Tiptap 3 + `@tiptap/markdown` ([docs/rich-text.md](rich-text.md)). Использование витриной — этапы 9–10 (страницы); Medusa-адаптер использует конвейер с этапа 7.8 (совместимость с обоими источниками проверена интеграционно: контент Store API рендерится тем же конвейером, несанифицированный HTML не появляется).
- **Санитизация перед выводом HTML обязательна** и реализована во встроенном конвейере: несанифицированный Markdown в `v-html` не передается никогда; собственный парсер/санитайзер не пишется.

## Единый контракт ContentSource (7.8)

Контракт — server-only модуль [storefront/server/utils/content/content-source.ts](../storefront/server/utils/content/content-source.ts): интерфейс `ContentSource` + типизированные ошибки `ContentSourceError`. Оба источника реализуют его в точности:

```ts
export interface ContentSource {
  readonly kind: "local" | "medusa"
  getPage(slug: string): Promise<ContentPage | null>
  listPages(params?: ContentListParams): Promise<PaginatedContent<ContentPage>>
  getNewsArticle(slug: string): Promise<NewsArticle | null>
  listNews(params?: NewsListParams): Promise<PaginatedContent<NewsArticle>>
  listNewsCategories(): Promise<NewsCategory[]>
  getBanners(params?: BannerListParams): Promise<Banner[]>
  getHomeContent(): Promise<HomeContent | null>
  getNavigation(location: "header" | "footer"): Promise<SiteNavigation | null>
  getSiteSettings(): Promise<SiteSettings | null>
}
```

Согласованная семантика обоих источников:

| Ситуация | Результат |
|---|---|
| Материала нет / черновик / снят с публикации / удален | `null` (404-семантика этапа 9); у Medusa все три состояния отвечают байт-в-байт одинаковым 404 |
| Пустой список (публикаций нет, фильтр без совпадений) | Легальное состояние: `items: []` с корректным `total` |
| Некорректный slug/placement/category в аргументах | Без обращения к источнику: `null` / `[]` / пустой результат (маска kebab-case — защита от path traversal) |
| Навигация/настройки не настроены | `null` (локальный — файла нет; Medusa — 404 singleton-а до первого сохранения) |
| Настроенное меню без видимых пунктов | `{ location, items: [] }` — не `null` |
| Пагинация | `limit` 1–100 (по умолчанию 10), `offset ≥ 0`; некорректные значения заменяются умолчаниями (нормализация до запроса — в обоих источниках) |
| **Ошибка источника** | `ContentSourceError` — никогда не `null` и не ложный 404: `unavailable` (сеть/5xx), `timeout`, `invalid_response` (тело нарушает контракт), `invalid_request` (400 — ошибка на нашей стороне), `configuration` (`CONTENT_SOURCE`, ключи) |

Реализации:

- **LocalContentSource** — [local-content-source.ts](../storefront/server/utils/content/local-content-source.ts): файлы репозитория витрины, кеша нет (каждый вызов перечитывает файлы — режим разработки), «всегда доступен», некорректные файлы пропускаются с диагностикой.
- **MedusaContentSource** — [medusa-content-source.ts](../storefront/server/utils/content/medusa-content-source.ts): Store API `/store/content/*` через общий с Commerce Client транспорт (`shared/utils/medusa-transport.ts` поверх официального `@medusajs/js-sdk`: publishable key, таймаут/отмена, нормализация ошибок). Серверные запросы идут по внутреннему адресу `NUXT_MEDUSA_URL` (Docker-сеть); admin JWT и секреты не используются; собственного кеша у адаптера нет (единственный уровень — Cache Module Medusa, см. ниже).
- Выбор и создание — [resolve-content-source.ts](../storefront/server/utils/content/resolve-content-source.ts): чистая фабрика `createContentSource(config)` и `getContentSource()` для Nitro-контекста (кеш инстанса на процесс) — инфраструктура для `useContent()` этапа 9.

```ts
// серверный код витрины (этап 9 — внутри composables)
import { getContentSource } from "../server/utils/content/resolve-content-source"

const content = getContentSource()
const page = await content.getPage("delivery") // ContentPage | null
try {
  const banners = await content.getBanners({ placement: "home-top" })
} catch (error) {
  // error.kind: "unavailable" | "timeout" | ... → 503 content_unavailable
}
```

## Выбор источника: CONTENT_SOURCE

Переменная корневого `.env` (раздел «Контент»): `CONTENT_SOURCE=local|medusa`, по умолчанию `local`. Схема доставки: `.env` → compose `NUXT_CONTENT_SOURCE` → приватный `runtimeConfig.contentSource` Nuxt → `getContentSource()`.

- **`local`** — Markdown/JSON в `storefront/content/`: работает без Medusa и БД, демо-контент «из коробки». Адресат по умолчанию и основа изолированной разработки.
- **`medusa`** — Store API Content Module: контент редактируется в Medusa Admin ([docs/content-admin.md](content-admin.md)), кеш и инвалидация — штатный Cache Module. **Рекомендуется для готового магазина.**

Правила:

- недопустимое значение — понятная ошибка конфигурации: валидатор `validate-env.mjs` останавливает инициализацию (`CONTENT_SOURCE должен быть "local" или "medusa"`), а фабрика источника дублирует проверку в рантайме;
- `CONTENT_SOURCE=medusa` требует publishable API key (валидатор и фабрика проверяют, что `MEDUSA_PUBLISHABLE_KEY` не пуст);
- **автоматического fallback с Medusa на локальный контент нет**: при сбоях Medusa витрина получает `ContentSourceError` (→ 503/деградация), а не демонстрационные материалы — production не должен молча показывать демо-контент.

## Кеш публичного контента (7.8)

Аудит этапа 7.8 подтвердил достаточность **одного уровня кеширования** — штатного **Cache Module Medusa** (провайдер `cache-redis` из `medusa-config.ts`): кеш находится рядом с источником истины, инвалидация может использовать штатные события `content.*` через существующий подписчик. Второй, витринный кеш не создается (два независимых кеша без доказанной необходимости запрещены заданием и принципом KISS); revision-stamp на основе `max(updated_at)` не используется (не требуется при событийной инвалидации + TTL).

Что кешируется (только публичные DTO Store API; ключей — единицы):

| Маршрут | Ключ | TTL |
|---|---|---|
| `GET /store/content/navigation/:location` | `content:store:v1:navigation:{location}` | `CONTENT_CACHE_TTL_SECONDS` |
| `GET /store/content/site-settings` | `content:store:v1:site-settings` | `CONTENT_CACHE_TTL_SECONDS` |
| `GET /store/content/home` | `content:store:v1:home` | `CONTENT_CACHE_TTL_SECONDS` |
| `GET /store/content/news-categories` | `content:store:v1:news-categories` | `CONTENT_CACHE_TTL_SECONDS` |
| `GET /store/content/banners` | `content:store:v1:banners:{placement\|all}` | `min(TTL, время до ближайшей границы расписания)` |

**Не кешируются сознательно**: страницы и новости по slug (мгновенная видимость публикации/снятия/удаления/переименования, отсутствие негативного кеша 404 — только что опубликованный материал виден сразу) и списки страниц/новостей (неограниченное пространство ключей limit/offset). Административные ответы, черновики и приватные данные кешем не покрываются.

**Инвалидация** — подписчик [backend/src/subscribers/content-events.ts](../backend/src/subscribers/content-events.ts) на штатные события `content.*` (Event Bus Redis), карты ключей — [cache.ts](../backend/src/api/store/content/cache.ts):

| Событие | Инвалидация |
|---|---|
| `content.content-page.*`, `content.content-news.*` | ничего (маршруты по slug не кешируются) |
| `content.news-category.*` | рубрикатор |
| `content.banner.*` | все баннерные ключи (глоб `banners:*` через SCAN — штатный механизм Cache Module, не `KEYS *`) |
| `content.content-home.*` | главная |
| `content.navigation-item.*` | оба меню (payload события не содержит расположение) |
| `content.site-settings.*` | настройки сайта |

Изменения медиа, влияющие на кешированные DTO, покрываются косвенно: guard удаления файлов (7.6) запрещает удалять используемые контентом файлы (409), а замена файла сопровождается событием изменения материала.

**Модель согласованности — eventual** (задокументирована честно):

- доставка события асинхронна (Event Bus Redis) — мгновенной инвалидации не существует;
- гонка «чтение → изменение → запись устаревшего значения в кеш» возможна в окно миллисекунд; окно устаревания ограничено **сверху TTL записи** (`CONTENT_CACHE_TTL_SECONDS`, по умолчанию 60 с) — устаревание самолечится;
- расписание баннеров не порождает событий: TTL баннеров не превышает времени до ближайшей границы показа **любого** баннера слота, включая будущие (которых еще нет в ответе) — запись кеша истекает ровно к границе, появление/исчезновение баннера происходит по расписанию без события модели (проверено интеграционным тестом с окном 3 с/9 с);
- `CONTENT_CACHE_TTL_SECONDS=0` полностью выключает кеш (контент читается из PostgreSQL на каждом запросе) — штатный аварийный переключатель.

## Отказоустойчивость

| Отказ | Поведение |
|---|---|
| Cache Module/Redis недоступен | **fail-open**: маршруты читают источник и отвечают без кеша (диагностика в лог Medusa; проверено unit-тестами обертки кеша) |
| Medusa недоступна (для витрины с `CONTENT_SOURCE=medusa`) | `ContentSourceError` `unavailable`; обязательный контент страниц — 503 `content_unavailable` (этап 9), необязательные блоки (баннеры, меню) — контролируемая деградация |
| HTTP timeout | `ContentSourceError` `timeout` (штатный таймаут транспорта `NUXT_PUBLIC_MEDUSA_TIMEOUT_MS`) |
| HTTP 404 | `null` — «материала нет», не ошибка |
| HTTP 400 | `ContentSourceError` `invalid_request` — ошибка на нашей стороне (баг/некорректные параметры), не «нет материала» |
| Некорректное тело ответа | `ContentSourceError` `invalid_response` (контракт DTO проверяется адаптером) |
| Восстановление после сбоя | Без состояния: следующий успешный запрос наполняет кеш заново; источники не «залипают» в ошибке |
| Ошибка конфигурации (`CONTENT_SOURCE`, пустой ключ) | Понятная ошибка с текстом решения; не маскируется |

## Medusa Content Module (этап 7.4 — модели; этап 7.5 — Admin/Store API; этап 7.7 — Admin UI)
Второй источник контента (решение №47) реализован как штатный Medusa Module `content` (`backend/src/modules/content/`, та же PostgreSQL, без новых сервисов и изменения ядра; эталон расширения — модуль catalog-attributes). **HTTP API реализован на этапе 7.5** (маршруты 65–99 в [docs/api.md](api.md) — 99-й, реестр шаблонов, добавлен 7.9; OpenAPI — [docs/openapi.yaml](openapi.yaml)); **административные интерфейсы — этап 7.7**: семь разделов внутри Medusa Admin (пункт «Контент» в сайдбаре; руководство — [docs/content-admin.md](content-admin.md)); **Medusa-адаптер `ContentSource`, выбор источника `CONTENT_SOURCE=local|medusa` и кеш публичных DTO — этап 7.8** (разделы выше).

### Модели и ограничения

| Модель | Поля | Ограничения |
|---|---|---|
| `ContentPage` | slug, title, body (Markdown), status (`draft\|published`), template (строка, default), published_at, seo (JSON) | slug уникален среди неудаленных (частичный индекс), kebab-case, не из зарезервированных имен витрины; сырой HTML в body отвергается; template — идентификатор из реестра page-templates.ts (не DB enum), валидируется при записи, удаленный из реестра сохраняется в БД (7.9) |
| `ContentNews` | slug, title, excerpt, body (Markdown), cover_file_id + cover_alt, category_id, status, published_at, seo | cover: file_id и alt только вместе; категория проверяется при записи |
| `NewsCategory` | slug, title, description, rank, is_visible | удаление непустой категории запрещено (черновики считаются); скрытая категория не выводится в публичном рубрикаторе, её новости остаются опубликованными |
| `Banner` | slug, title, image_file_id + image_alt, mobile_image_*, text, link_url, link_label, placement (`home-top`), sort_order, starts_at/ends_at, is_active | alt обязателен; окно `starts_at ≤ ends_at` (UTC, включительно); публичная выборка (7.5) — серверный фильтр активности и окна |
| `ContentHome` (singleton) | hero (JSON), blocks (JSON: `text\|image\|link`) | единственная строка — фиксированный первичный ключ `home`; блоки — закрытый набор типов |
| `NavigationItem` | location (`header\|footer`), label, url, sort_order, is_visible, parent_id | максимум один уровень вложенности; родитель того же меню; запрет удаления родителя с детьми; сортировка `(sort_order, id)` |
| `SiteSettings` (singleton) | logo/favicon (file_id + alt), contacts, hours, socials, legal, seo | только презентационные поля, без секретов; отображаемое имя магазина — из штатного Store Module (не дублируется) |

### Правила данных

- **Публикация**: `published_at` фиксируется первой публикацией и не меняется при правках и повторных публикациях; снятие с публикации статус не затирает дату; правка опубликованного применяется сразу (Admin UI предупреждает — 7.7). Store API возвращает **только опубликованное**; черновик, снятый с публикации, удаленный и несуществующий материал по одному slug отвечают **байт-в-байт одинаковым 404** (проверено живыми пробами). Фильтр публикации серверный и не параметризуется (`?status=draft` → 400, strict-схемы query).
- **Slug**: kebab-case (маска локального источника 7.2), ≤128, 22 зарезервированных имени системных маршрутов витрины (список — `backend/src/modules/content/utils/validation.ts`, синхронизируется с роутингом этапов 9–10). Конкурентное создание с одинаковым slug — одноименная 400 «slug занят» (нарушение уникального индекса переводится в контролируемую ошибку). Удаление — hard delete MedusaService: slug освобождается сразу, восстановление удаленного невозможно (частичные slug-индексы `WHERE deleted_at IS NULL` остаются страховкой уникальности). В админке slug предлагается из названия (транслитерация RU → kebab-case, 7.7); уникальность и зарезервированные имена проверяет сервер.
- **Очистка полей при обновлении** (контракт Admin UI 7.7): `null` = «очистить значение», отсутствие поля = «не менять». Разрешены null у обложки/анонса/рубрики новости, опциональных полей и расписания баннера, описания категории, медиа и графика настроек сайта. Пары file_id+alt задаются и очищаются вместе; JSON-поля (SEO, hero, блоки, контакты, legal) заменяются целиком — очистка = не включать ключ.
- **Скрытая категория** (`is_visible=false`): не выводится в публичном рубрикаторе `GET /store/content/news-categories`; её новости **остаются опубликованными и доступными** — по slug и в списках (включая фильтр `?category=<slug скрытой>`: возвращаются её новости, но `category` в DTO опускается — данные скрытой рубрики не раскрываются). Несуществующая рубрика в фильтре — пустой результат (`total: 0`), как в контракте 7.2.
- **Rich text**: Markdown; хранение Markdown само по себе не защищает от XSS — итоговый санитизирующий конвейер Markdown → HTML реализуется на 7.6/7.8. **Серверная валидация при записи (7.5)**: сырой HTML в теле отвергается; адреса ссылок и изображений **внутри Markdown** проверяются теми же правилами безопасного URL (http(s)/путь от корня; `javascript:`/`data:`/`vbscript:` и protocol-relative `//…`, управляющие символы и пробелы запрещены — обход `jav\tascript:` невозможен). В Store API возвращается исходный Markdown; готовый HTML из Store API не отдается.
- **Медиа**: ссылки на штатный File Module (id + alt на моделях; пары file_id+alt обязательны, существование файла проверяется при записи — несуществующий id → 400), без собственной медиатеки; прямые URL контентных медиа публичны независимо от статуса материала (изображения — публичный класс хранения; с 8.7.2.2 исходные CSV импорта и файлы экспортов — приватный класс со ссылкой `GET /admin/downloads/:fileKey`, решение №54 — [catalog-import-export.md](catalog-import-export.md) §15). **Защита 7.6**: загрузка через `POST /admin/uploads` проверяется серверным middleware (magic bytes JPEG/PNG/WebP, размер/количество, SVG запрещен), а удаление используемого контентом файла блокируется guard-ом (409 с перечнем мест; физическое удаление — только осознанное, «удаление из формы» файл не удаляет). Store API деградирует корректно при отсутствии файла — медиа опускается, баннер без изображения/блок image пропускаются. Файлы переживают пересоздание backend-контейнера: провайдер `file-protected` пишет публичные в bind-mounted `backend/static`, приватные в `backend/private` (оба gitignored; production-хранилище — этап 10). Полные правила — [docs/rich-text.md](rich-text.md).
- **События**: `content.<объект>.<created|updated|deleted>` с payload `{id}` (подтверждено живой пробой; подписка — явными перечнями имен, wildcards не работают). Кеш Cache Module и инвалидация — **реализованы этапом 7.8** (см. [Кеш публичного контента](#кеш-публичного-контента-78)); логирование событий не раскрывает содержимое материалов (payload — только идентификаторы).
- **Конкурентность (закрыто на 7.5)**: singleton upsert конкурентостоук (первичный ключ; проигравший дообновляет строку победителя — оба запроса 200); удаление категории ↔ создание/перенос новости сериализованы advisory-локом Locking Module `content:news-category:<id>`; структурные изменения навигации — `content:navigation-structure` (гонки воспроизведены живыми пробами до фикса — [PROGRESS.md](PROGRESS.md), итог 7.5).
- **Seed** (`make seed`, идемпотентен): демо-набор 7.2 (5 страниц, 2 категории, 3 новости + черновик, 2 баннера, главная) + меню шапки/подвала и настройки сайта; медиа — 4 SVG через штатный `uploadFilesWorkflow`; существующие записи и правки редактора не перезаписываются; удаленная seed-запись воссоздается повторным `make seed` (проверено живой пробой 30.11.2026).

## Шаблоны страниц (этап 7.9 — реализовано, решение №48)

Поддержка шаблонов информационных страниц реализована этапом 7.9: разработчик регистрирует шаблоны в **едином реестре** (`backend/src/modules/content/page-templates.ts`, записи `{id, label, description}` — без кода/путей/URL; расширяется без миграций), контент-менеджер выбирает шаблон в Medusa Admin (Select «Шаблон страницы» в формах страниц; список — read-only маршрут `GET /admin/content/page-templates`). Содержание и представление независимы:

- `ContentPage.template` — аддитивное поле DTO **обоих источников** (всегда заполнено; `default` по умолчанию, без DB enum); серверная валидация Medusa принимает только зарегистрированные идентификаторы (неизвестный/null/путь/URL → 400); смена шаблона не изменяет остальные поля страницы;
- локальные Markdown-файлы получают шаблон из frontmatter (`template: sidebar`); старые файлы без поля → `default`; идентификатор передается как есть без сверки с реестром — семантика обоих источников одинакова;
- страницы не кешируются (7.8) — смена шаблона видна в Store API немедленно, без ожидания TTL;
- шаблон, удаленный из реестра, не ломает ничего: страницы сохраняют исходный идентификатор (не перезаписывается), Admin UI показывает предупреждение, правка остальных полей остается возможной; витрина (этап 10) отображает такую страницу шаблоном `default` (fallback без изменения данных);
- сами Vue-компоненты (`DefaultPage`/`SidebarPage`/`FullWidthPage`/`LandingPage.vue`), composables и страницы витрины — этапы 9–10 (Backend First, Frontend Last): до их реализации готовые визуальные шаблоны не заявляются; визуальный конструктор не создается (решение №45 сохраняется), landing в V1 — вариант представления существующего контента.

Полное руководство — [docs/page-templates.md](page-templates.md).

## Ограничения

- **Санитизация и рендер Markdown → HTML реализованы на 7.6** (marked 17 + sanitize-html) — см. [контракт rich text](#контракт-rich-text-markdown) и [docs/rich-text.md](rich-text.md); Medusa-адаптер использует его (7.8), подключение к страницам витрины — этапы 9–10.
- Черновики не имеют preview; опубликовать — убрать `draft: true` (локальный источник) или кнопка «Опубликовать» (Medusa Admin).
- Slug-и только `a-z0-9-` (латиница); вложенные slug-и (`a/b`) не поддерживаются.
- Категории новостей не имеют описания для витрины и черновиков (минимальная модель; расширение — по обоснованной необходимости через PROGRESS.md).
- Формат фиксирован жестко (строгие схемы): свободные поля при сохранении отбраковываются.
- Локальный источник перечитывает файлы на каждый вызов — режим разработки/небольших объемов; внешняя CMS для редакторов и медиатеки исключена из V1 решением №46.
- `process.cwd()` как база каталога рассчитан на dev-режим (Nuxt/Nitro, тесты Vitest); упаковка контента в production-сборку — этап 10.
- Кеш публичного контента — eventual: окно устаревания после правок ограничено TTL (`CONTENT_CACHE_TTL_SECONDS`, 60 с по умолчанию); мгновенная видимость публикации/снятия/удаления гарантирована только для некешируемых маршрутов (страницы/новости по slug и списки).
- У адаптера Medusa нет собственного кеша и нет автоматического fallback на локальный контент при сбоях Medusa — сознательные решения этапа 7.8.

## Отмена Strapi и дальнейшие шаги

- **Решение №46 (30.11.2026)** отменило подключение Strapi (реализация 7.3 «Strapi в Docker» и 7.4 «контент-модели Strapi» выполнены и откачены; код — в ветке-архиве `archive/strapi-experiment`, полная история — в [PROGRESS.md](PROGRESS.md)). Причины: единая административная панель, минимальная инфраструктура, снижение сложности эксплуатации.
- **Решение №47 (30.11.2026, подэтап 7.3)** спроектировало **собственный минимальный Content Module внутри Medusa** (единая админ-панель, та же PostgreSQL, без новых сервисов и изменения ядра; только штатные механизмы Medusa 2.23): типизированные модели (страницы, новости, категории, баннеры, главная, навигация, настройки сайта), Markdown как формат rich text, редактор Tiptap 3 (MIT) с официальным markdown-расширением, медиа через штатный File Module, Admin API `/admin/content/*` и Store API `/store/content/*` (только опубликованное; кеш Cache Module с инвалидацией по событиям `content.*`). Локальный источник 7.2 **сохраняется** как равноправный второй источник; выбор — переменная `CONTENT_SOURCE=local|medusa` (реализована 7.8); DTO расширяются аддитивно без ломки существующего контента. Архитектура — решение №47 в [PROGRESS.md](PROGRESS.md), план — [ROADMAP.md](ROADMAP.md) (7.4–7.9).
- **Этап 7.8 завершен (30.11.2026)**: единый контракт `ContentSource` (9 методов, согласованная семантика null/списков/ошибок), MedusaContentSource на общем транспорте, расширение локального источника (навигация, настройки, аддитивные поля баннеров, блоки главной image/link — паритет с seed Content Module), выбор `CONTENT_SOURCE=local|medusa`, кеш публичных DTO на штатном Cache Module с инвалидацией по событиям и TTL по границам расписания баннеров. Документация: [configuration.md](configuration.md) (переменные), [composables.md](composables.md) (контракты `useContent()` этапа 9).
- **Решение №48 (30.11.2026)** — плановый этап 7.9 «Page Templates» (см. раздел выше); к реализации не переходил — после согласования итогов 7.8.
- Редактирование контента: `CONTENT_SOURCE=medusa` — Medusa Admin ([docs/content-admin.md](content-admin.md)); `CONTENT_SOURCE=local` — файлы репозитория (`storefront/content/`), черновики — `draft: true`, публикация — коммит/PR. Автосинхронизации источников нет (решение №47).
- Единый конвейер рендера Markdown → HTML с обязательной санитизацией **реализован этапом 7.6** (marked 17 + sanitize-html — общий с этапом 8; [docs/rich-text.md](rich-text.md)); витрина подключает его на этапах 9–10, Medusa-адаптер — использует с 7.8.
- Коммерческие данные (товары, цены, остатки, заказы) в контентной подсистеме не создаются и не синхронизируются — принцип решений №45/№46/№47.

## Интеграция CMS с Nuxt (этап10, 03.12.2026 — реализация/приемка)

Добавляются SSR-маршруты /news (рубрика category, page/limit), /news/:slug и /:slug. Статические маршруты магазина имеют приоритет, зарезервированные slug не отдаются как CMS. Страницы работают только через существующие useContent/useNews и ContentSource, без нового API-клиента/кеша. HTML тела формируется только серверным renderMarkdown; формы — ContentForms → существующий StoreForm по formSlugs. Шаблоны default/sidebar/full-width/landing выбирают нейтральное представление, неизвестный шаблон fallback default. Изменения файлов local читаются сервером; в production content/ должен быть доступен runtime. Материалы medusa публикуются/меняются через Admin без пересборки Nuxt. Дизайн существующих страниц не изменяется.

SEO использует useSeoContent/useSiteSettings, overrides titleTemplate=null для индивидуального title и материализованного глобального шаблона, SSR canonical/robots/OG. Markdown CMS body — основной индексируемый текст; отдельного seoText у CMS DTO нет (поле коммерческих сущностей остается в useStoreSeo). JSON-LD Article/BreadcrumbList сериализуется с экранированием '<'. Новости с рубриками/пагинацией/измененным limit получают noindex,follow и self-canonical; основная /news — index,follow. Ненайденный/неопубликованный материал — HTTP404, ошибка источника —503. Backend и его публикационные правила остаются источником истины.

В редакторах опубликованных pages/news добавляется «Открыть на сайте»: используется штатный admin.storefrontUrl Medusa (NUXT_PUBLIC_SITE_URL), без fallback localhost. Compose передает существующую переменную в backend; после смены URL Admin необходимо пересобрать. Если URL не настроен, кнопка disabled. Статус реализации редиректов/приемки — PROGRESS.md; до подтвержденного прогона этап10 целиком не завершен.

Пример: в Admin → «Информационные страницы» создайте материал со slug `delivery`, заполните Markdown, выберите зарегистрированную форму и опубликуйте. Он появится на `/delivery`; редактирование опубликованного материала обновит страницу при следующем запросе. Статический Vue-маршрут с тем же путем имеет приоритет — зарезервированные пути магазина нельзя использовать как информационные slug. Для новости задайте slug `new-collection` и рубрику, опубликуйте: `/news/new-collection`, список `/news?category=<slug-рубрики>&page=2`. Номер страницы начинается с1, размер по умолчанию10, максимальный100.

Минимальная собственная CMS-страница в Nuxt может переиспользовать те же блоки:

```vue
<script setup lang="ts">
const content = await useContent().getPage('delivery')
</script>
<template>
  <ContentLayout v-if="content.data.value?.page">
    <ContentHeading :title="content.data.value.page.title" />
    <ContentMarkdown :html="content.data.value.bodyHtml ?? ''" />
    <ContentForms :slugs="content.data.value.page.formSlugs" />
  </ContentLayout>
</template>
```

Для полноценной страницы учитывайте 404/ошибку источника и подключите useSeoContent, как в `app/pages/[slug].vue`. ContentPagination принимает `path`, `page`, `pages` и текущий `query`, сохраняет фильтры в ссылках. ContentMarkdown принимает только `bodyHtml` существующего ContentSource API, никогда не передавайте ему сырой пользовательский HTML.

Браузерная приемка на изолированном окружении (03.12.2026):

![Опубликованная новость](screenshots/cms-integration/news.jpg)

![CMS-страница с зарегистрированной формой и динамическим title](screenshots/cms-integration/page-form.jpg)

### Главная витрины — 10.2

Nuxt '/' отображает существующие CMS hero, blocks(text/image/link), опубликованные/активные баннеры размещения home-top и6новых товаров через готовые composables. Источник local/medusa выбирается прежней конфигурацией. Новых моделей/полей Admin нет; формы остаются зарегистрированными ссылками на pages/news, HomeContent ими не расширяется.

Frontend GET /api/content/home добавляет text blocks.bodyHtml существующим renderMarkdown, сохраняя исходный blocks.text. Этот derived HTML используется только HomeBlocks/ContentMarkdown; типы SDK и backend Store API не менялись. Hero задает H1, для текста блоков рекомендуется ## и ниже. Индивидуальный Home SEO не придумывается: глобальные настройки/канонический '/' через useSeoContent. Без rebuild применяются изменения данных существующего источника; outage основной CMS —503, отсутствие home — безопасная базовая главная. Подробности и приемка — storefront.md/PROGRESS.md.
