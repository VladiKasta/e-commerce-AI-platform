# Rich text: редактор, медиа и безопасный рендер Markdown

Практическое руководство подсистемы rich text Starter Kit (этап 7.6). Один визуальный редактор для Medusa Admin, один формат хранения (Markdown), один санитизирующий конвейер рендера, общие медиа-компоненты и серверная защита штатного Upload API. Используется контентом (этап 7.7 — административные разделы контента, [docs/content-admin.md](content-admin.md)), SEO-текстами товаров/категорий/коллекций (этап 8) и витриной (SSR, этапы 9–10).

Архитектурные рамки — решения №46–№47 в [PROGRESS.md](PROGRESS.md): единая административная панель Medusa Admin, Markdown как единственный формат rich text, медиа через штатный File Module, без изменения ядра Medusa.

---

## Содержание

- [Архитектура](#архитектура)
- [Зависимости и лицензии](#зависимости-и-лицензии)
- [Поддерживаемый Markdown-диалект](#поддерживаемый-markdown-диалект)
- [RichTextEditor: контракт](#richtexteditor-контракт)
- [Медиа-компоненты](#медиа-компоненты)
- [Серверная защита загрузок](#серверная-защита-загрузок)
- [Guard удаления используемых файлов](#guard-удаления-используемых-файлов)
- [Единый безопасный Markdown renderer](#единый-безопасный-markdown-renderer)
- [Ограничения и техдолг](#ограничения-и-техдолг)
- [Переиспользование на этапе 8 (SEO)](#переиспользование-на-этапе-8-seo)

---

## Архитектура

```text
Medusa Admin (React, vite-бандлер ядра)
  RichTextEditor (backend/src/admin/components/rich-text/)
    ├── extensions.ts      единый набор узлов Tiptap (диалект)
    ├── round-trip.ts      headless Markdown ⇄ Tiptap (контракт + тесты)
    └── rich-text-editor.tsx  React-компонент (@tiptap/react + @medusajs/ui)
  MediaField / RichTextImageUploadButton (…/components/media/)
    └── lib/uploads.ts      POST /admin/uploads (fetch, session cookie)

Backend (Medusa 2.23)
  POST /admin/uploads   ← middleware upload-protection.ts (размер/количество/magic bytes/SVG)
  DELETE /admin/uploads/:id ← middleware upload-delete-guard.ts (409 для используемых контентом)
  Серверная валидация 7.5  Markdown без HTML, безопасные URL (в т.ч. внутри Markdown)

Витрина (Nuxt SSR, этапы 9–10)
  storefront/server/utils/markdown/render-markdown.ts   marked 17 → sanitize-html (allowlist)
```

Принципы реализации:

- **Medusa First, Custom Last**: файлы — штатный File Module и штатные маршруты `POST /admin/uploads` / `GET|DELETE /admin/uploads/:id`; расширение — только middleware на этих маршрутах (тот же механизм, что 4.5/5.2.x/5.3.1), ядро не изменяется. Схемы URL/текста при записи уже валидирует серверная валидация 7.5.
- **Один редактор и один конвейер**: RichTextEditor — единственный визуальный редактор V1; renderer — единственный конвейер Markdown → HTML. Правила безопасности не дублируются несовместимыми копиями.
- **Единая точка диалекта**: `extensions.ts` — общий набор расширений Tiptap и конфигурация singleton-экземпляра `marked` движка `@tiptap/markdown` (отключение «голых» автоссылок; прямой импорт `marked` в backend невозможен — пакет ESM-only при CJS TypeScript-программе backend, поэтому конфигурация выполняется через `MarkdownManager.instance`, идемпотентно).
- **Test Our Code, Not Dependencies**: тестируются собственные контракты (round-trip диалекта, XSS-стойкость конвейера, поведение middleware на живой Medusa), а не внутренности Tiptap/marked/sanitize-html.

## Зависимости и лицензии

Зафиксированные версии (package.json, pnpm-lock.yaml):

| Пакет | Версия | Лицензия | Назначение |
|---|---|---|---|
| `@tiptap/react` | 3.35.1 | MIT | React-биндинг Tiptap (peer React ^17\|\|^18\|\|^19 — совместим с React 19.3.1 admin-бандла) |
| `@tiptap/starter-kit` | 3.35.1 | MIT | Базовый набор расширений (заголовки, списки, цитаты, код, разделитель, undo/redo, link) |
| `@tiptap/extension-table` | 3.35.1 | MIT | Простые таблицы (TableKit: table/row/cell/header) |
| `@tiptap/extension-image` | 3.35.1 | MIT | Изображения `![alt](src)` |
| `@tiptap/markdown` | 3.35.1 | MIT | Официальный Markdown-парсер/сериализатор Tiptap (движок — `marked` ^17) |
| `@tiptap/core`, `@tiptap/pm` | 3.35.1 | MIT | Ядро Tiptap и ProseMirror-обертки (core — прямая зависимость для типов; pm — транзитивная peer) |
| `marked` (storefront) | 17.0.6 | MIT | Markdown-парсер renderer'а — та же major-версия, что у `@tiptap/markdown` (backend использует marked транзитивно) |
| `sanitize-html` (storefront) | 2.18.2 | MIT | Серверная санитизация HTML allowlist-ом |

Платные Pro-расширения Tiptap не используются; все перечисленные пакеты — open source MIT. Нативных install-скриптов нет (pnpm `allowBuilds` не расширялся).

## Поддерживаемый Markdown-диалект

Диалект: **CommonMark + GFM-таблицы** (набор узлов одного формата с локальным источником 7.2 и Content Module 7.4–7.5), без расширений за пределами представимого в CommonMark.

Поддерживаемые элементы (все проходят round-trip без потерь — unit-тест `storefront/tests/unit/rich-text-roundtrip.spec.ts`):

- заголовки H1–H6;
- абзацы, многострочный текст;
- **жирный**, *курсив*, ~~зачеркнутый~~, `инлайн-код`;
- маркированные и нумерованные списки, вложенность;
- цитаты;
- ссылки `[текст](http(s)-URL или /путь)` (title сохраняется);
- изображения `![alt](URL)` (alt сохраняется);
- таблицы GFM;
- горизонтальный разделитель;
- блоки кода (fenced);
- отмена/повтор действия (undo/redo StarterKit);
- пустой документ.

Сознательно **не поддерживается** (серверная валидация 7.5 отвергает, редактор не создает):

- сырой HTML — сериализация Tiptap `getMarkdown()` не порождает тегов; входной HTML в Markdown сохраняется как текст, а не разметка;
- подчеркивание (`<u>`) — в StarterKit отключено: CommonMark-синтаксиса нет, сериализовалось бы сырым HTML;
- «голые» автоссылки marked (GFM url-токенайзер отключен): `info@example.com` в тексте НЕ превращается в `mailto:`-ссылку — иначе round-trip-контент не проходил бы серверную валидацию 7.5 (разрешены только http(s) и пути от корня). Ссылки вставляются явно; угловые автоссылки CommonMark `<https://…>` работают;
- task-списки, footnotes, цвет/шрифты, произвольные атрибуты, выравнивания таблиц.

Допускается нормализация форматирования (пробелы, кавычки списков), но не потеря содержимого; повторное открытие и сохранение идемпотентны (закреплено тестом).

## RichTextEditor: контракт

`backend/src/admin/components/rich-text/rich-text-editor.tsx` — переиспользуемый React-компонент для UI Routes/виджетов Medusa Admin (контент 7.7 — страницы, новости и текстовые блоки главной; SEO этапа 8):

```tsx
import { RichTextEditor } from "../../components/rich-text/rich-text-editor"
import type { RichTextEditorHandle } from "../../components/rich-text/rich-text-editor"

const [markdown, setMarkdown] = useState("## Заголовок\n\nТекст")

// Базовое использование
<RichTextEditor
  label="Текст страницы"
  value={markdown}                 // Markdown (контролируемое значение)
  onChange={setMarkdown}           // обновленный Markdown (сериализация @tiptap/markdown)
  placeholder="Начните писать…"
  disabled={false}                 // редактирование запрещено
  readOnly={false}                 // просмотр
  error={formError}                // строка ошибки (под полем)
  maxLength={20000}                // мягкий лимит: счетчик + предупреждение
/>
```

Расширенное использование — вставка изображений из медиа-компонентов:

```tsx
import { useRef } from "react"
import { RichTextImageUploadButton } from "../../components/media/rich-text-image-upload-button"

const editorRef = useRef<RichTextEditorHandle>(null)

<RichTextEditor ref={editorRef} value={markdown} onChange={setMarkdown} label="SEO-текст" />
<RichTextImageUploadButton editor={editorRef.current} />
// editorRef.current?.insertImage(url, alt) — доступен и напрямую
```

Возможности панели: undo/redo, заголовки H2–H4, жирный/курсив/зачеркнутый/код, списки, цитата, ссылки (http(s)/путь от корня — те же правила, что на сервере), таблица 3×3 с шапкой, разделитель, переключение **визуальный режим ↔ исходный Markdown** (исходник редактируется, при возврате разбирается тем же движком). UI — только `@medusajs/ui` и tailwind-классы Medusa Admin; iframe, inline styles и произвольные HTML-атрибуты не используются.

## Медиа-компоненты

`backend/src/admin/components/media/` — переиспользуемые для обложек новостей, баннеров (включая мобильные), hero главной, image-блоков главной, логотипа, favicon, OG-изображения SEO (все перечисленные поля включены в разделы контента 7.7) и будущих SEO-полей товаров/категорий (этап 8):

```tsx
import { MediaField } from "../../components/media/media-field"
import type { MediaValue } from "../../components/media/media-field"

const [cover, setCover] = useState<MediaValue | null>(null)

<MediaField
  label="Обложка новости"
  value={cover}                    // {fileId, url, alt} | null
  onChange={setCover}              // значение для серверной модели (file_id + alt)
  hint="Отображается в списке новостей"
/>
```

Составляет полный цикл: выбор файла → `POST /admin/uploads` (fetch, session cookie админки) → состояние загрузки → preview → редактирование **alt** → замена → удаление ссылки из формы → понятные ошибки (toast с сообщением сервера). Значение спроектировано под пары `file_id`+`alt` серверных моделей 7.4–7.5.

**«Удалить» очищает только поле формы**: физический файл File Module не удаляется — его можно повторно использовать, а случайные потери исключены. Осознанное физическое удаление — только через `DELETE /admin/uploads/:id` с guard-ом (ниже).

## Серверная защита загрузок

`backend/src/api/middlewares/upload-protection.ts` на `POST /admin/uploads` (после штатного multer-парсера ядра, до маршрута — **ничего не записывается** в File Module до прохождения проверки). Причина: ядро 2.23 не проверяет ни MIME, ни содержимое (TODO FileModuleService), тип берется из заявленного клиентом заголовка.

Правила (значения — переменные окружения, см. [configuration.md](configuration.md)):

| Правило | Значение по умолчанию |
|---|---|
| Размер одного файла | `UPLOAD_MAX_FILE_SIZE_MB` = 10 МБ |
| Количество файлов в запросе | `UPLOAD_MAX_FILES_PER_REQUEST` = 10 |
| Разрешенные форматы | JPEG, PNG, WebP — по **magic bytes**; расширение и заявленный MIME не учитываются |
| SVG | запрещен — активный формат без механизма безопасной обработки произвольного SVG в V1 |
| Исполняемые/активные форматы | запрещены (не проходят magic bytes форматов изображений) |
| Имя файла | без управляющих символов, ≤255 (path traversal закрывает сам локальный провайдер File Module) |
| Ошибки | единый контракт Medusa 400 `{type, message}` с понятным текстом |

Клиентская проверка расширения в медиа-компонентах — только быстрая UX-обратная связь; обязательная защита серверная.

Решение по SVG: **существующие доверенные демонстрационные SVG продолжают работать** (файлы уже в File Module; seed загружает их штатным `uploadFilesWorkflow` внутренне, не через HTTP), **произвольные SVG по HTTP не принимаются**. Безопасная обработка SVG (санитайзер + отдельный контент-тип) — отдельная задача после V1, если потребность подтвердится.

Затрагиваемые и незатрагиваемые потоки ядра: `POST /admin/uploads` используют медиатека товаров Medusa Admin и загрузка контента — оба продолжают работать с JPEG/PNG/WebP (проверено интеграционными тестами); CSV-импорт каталога идет отдельным маршрутом ядра (`POST /admin/products/import`) и защите не подлежит. Ограничение upstream: multer ядра буферизует тело запроса в память до middleware (полной границы «до буферизации» штатными средствами нет) — практический лимит размера запроса устанавливается reverse-proxy (этап 10).

## Guard удаления используемых файлов

`backend/src/api/middlewares/upload-delete-guard.ts` на `DELETE /admin/uploads/:id`: файл, используемый контентом Content Module, **не удаляется — 409** с перечнем мест использования.

Отслеживаемые ссылки:

- прямые `file_id`: обложки новостей, изображения баннеров (основные и мобильные), hero главной, image-блоки главной, логотип, favicon, OG-изображения SEO (страниц/новостей/настроек);
- **URL внутри Markdown** (в теле хранится URL, а не file_id): страницы, новости, text-блоки главной — ищется вхождение публичного URL файла.

Границы (зафиксированы): guard покрывает только Content Module Starter Kit; использование файла товарами и другими модулями ядра не отслеживается (изображения товаров управляются штатным разделом каталога); универсальный реестр использования файлов не создается (YAGNI). После удаления ссылки (материала) файл удаляется штатно.

## Единый безопасный Markdown renderer

`storefront/server/utils/markdown/render-markdown.ts` — общий конвейер для SSR Nuxt (этапы 9–10) и SEO-текстов этапа 8: `marked` 17 (CommonMark + GFM-таблицы; та же major-версия движка, что у редактора) → `sanitize-html` (allowlist). Витрина вызывает его на сервере; **несанифицированный HTML в `v-html` не передается никогда**.

```ts
import { renderMarkdown } from "../server/utils/markdown/render-markdown"
// server-only: Nitro/SSR (страницы и SEO-блоки витрины, этапы 9–10)
const html = renderMarkdown(page.body)
```

Правила конвейера:

- **сырой HTML запрещен**: allowlist тегов (h1–h6, p, br, hr, blockquote, ul, ol, li, a, img, table, thead, tbody, tr, th, td, code, pre, strong, em, del) — script/iframe/object/embed/style и неизвестные теги вырезаются, содержимое script/style удаляется целиком;
- **allowlist атрибутов**: `a[href,title]`, `img[src,alt,title]` — event handlers, inline styles и произвольные атрибуты невозможны;
- **безопасные URL**: только http(s) и относительные пути; `javascript:`/`data:`/`vbscript:` и protocol-relative `//…` вырезаются; обход через HTML-entities (`javascript&#58;`, hex-entities) невозможен — значения декодируются до проверки;
- **детерминированный SSR-результат** (закреплено тестом).

Согласованность контуров: серверная валидация 7.5 запрещает опасные ссылки **при записи** (первый контур), renderer вырезает их **при выводе** (второй контур — защита в глубину), редактор не создает запрещенного (третий). XSS-фикстуры и контракты — `storefront/tests/unit/markdown-render.spec.ts`; Markdown из Store API никогда не рендерится минуя этот конвейер.

## Ограничения и техдолг

1. **multer ядра буферизует тело в память до middleware** (upstream TODO в исходниках маршрута ядра): граница размера запроса до буферизации — reverse-proxy (этап 10).
2. **SVG**: загрузка запрещена; безопасная обработка произвольного SVG — отдельная задача после V1.
3. **Guard удаления** покрывает Content Module; изображения товаров и другие модули ядра не отслеживаются.
4. **Переиспользование загруженных файлов в админке** ограничено (штатного list-маршрута Upload API нет — №47): файлы выбираются повторной загрузкой; опциональный admin-маршрут `content/media` — после V1.
5. **Подчеркивание** и прочие не-CommonMark узлы не входят в диалект; расширение диалекта требует пересогласования: extensions.ts (редактор) + валидация 7.5 (сервер) + renderer (allowlist).
6. Renderer живет в `storefront/server/utils/markdown/`; Medusa-адаптер контента использует его с этапа 7.8 (совместимость с обоими источниками проверена интеграционно); подключение к страницам витрины и `useContent()` — этапы 9–10 (на этапе 7.8 страницы не создавались — Backend First, Frontend Last).
7. URL файлов локального провайдера содержат адрес `backend_url` (`http://localhost:9000/static/…`) — production-настройка провайдера и домена, этап 10. С 8.7.2.2 провайдер — `file-protected` (решение №54): публичные изображения по-прежнему `/static/<key>`, исходные CSV импорта и файлы экспортов — приватный каталог вне web-root со ссылкой `GET /admin/downloads/:fileKey` (штатная auth `/admin`; [api.md](api.md) №103, [catalog-import-export.md](catalog-import-export.md) §15); контентные медиа (изображения) поведением не затронуты.

## Переиспользование на этапе 8 (SEO)

Контракт использования (частично с этапа 7.6; **реализовано 8.3** — SEO-виджеты Medusa Admin, [docs/seo.md](seo.md) §17):

- **SEO-тексты товаров/категорий/коллекций** хранятся в `metadata.seo.seoText` как Markdown и редактируются в виджетах через `RichTextEditor` (тот же компонент, тот же диалект; лимит 20 000 символов — серверный контракт 8.2, счетчик редактора показывает текущую длину и ошибку превышения);
- **изображения SEO-блоков** — `MediaField` + штатный Upload API (та же защита), в `metadata` хранятся только ссылки и атрибуты файлов (Base64 не хранится);
- **единый формат и конвейер**: сохраненный Markdown валидируется серверными правилами 7.5-профиля (без HTML, безопасные URL), выводится витриной только через `renderMarkdown`;
- серверная санитизация при записи SEO-полей (8.1) использует те же правила allowlist — второй конвейер не создается.

**Дефект, найденный и исправленный приемкой 8.3**: правка в режиме исходного Markdown терялась при возврате в визуальный режим — `switchToWysiwyg` сравнивал `value` с `emittedRef`, которые синхронно обновляются при вводе в textarea, и пропускал `setContent`, оставляя визуальный редактор со старым документом (последующие правки перезаписывали набранный текст сериализацией старого содержимого). Исправление: возврат в визуальный режим сверяет фактический Markdown редактора с `value` и всегда синхронизирует при расхождении; повторное открытие/сохранение идемпотентны (проверено живой приемкой и API-сверкой).

Пример виджета этапа 8 (фактическая реализация — `backend/src/admin/components/commerce/commerce-seo-widget.tsx` и `components/content/seo-form.tsx`):

```tsx
// backend/src/admin/widgets/product-seo-widget.tsx (этап 8)
<RichTextEditor
  label="SEO-текст"
  value={seoText}
  onChange={setSeoText}
  maxLength={20000}
/>
<MediaField label="OG-изображение" value={ogImage} onChange={setOgImage} />
```
