import { Marked } from "marked"
import sanitizeHtml from "sanitize-html"

/**
 * Единый безопасный конвейер Markdown → HTML (этап 7.6).
 *
 * Один конвейер для всего rich text Starter Kit: страницы/новости/блоки
 * Content Module (этапы 7–9), SEO-тексты этапа 8, локальный источник 7.2.
 *
 * Диалект согласован с:
 * - серверной валидацией 7.5 (Markdown без сырого HTML; URL — только
 *   http(s) или путь от корня; renderer — второй контур защиты);
 * - сериализацией редактора Tiptap 3 (@tiptap/markdown использует тот же
 *   Markdown-движок marked 17 —(CommonMark + GFM-таблицы)).
 *
 * Требования безопасности:
 * - сырой HTML в Markdown не отображается: allowlist тегов/атрибутов;
 * - разрешены только презентационные теги; script/iframe/object/embed,
 *   event handlers, inline styles и неизвестные атрибуты вырезаются;
 * - схемы URL — только http(s) (+ относительные пути от корня сайта);
 *   javascript:/data:/vbscript: и protocol-relative //… запрещены,
 *   обход через HTML entities невозможен (санитайзер декодирует значения
 *   до проверки);
 * - результат детерминирован (одинаковый вход → одинаковый выход, SSR).
 *
 * Использование — только на сервере (SSR/Nitro): несанифицированный HTML
 * в v-html не передается никогда. Собственный парсер/санитайзер не пишем
 * (принцип Test Our Code, Not Dependencies + KISS).
 */

/** Тот же движок, что у @tiptap/markdown (major-версия marked зафиксирована). */
const marked = new Marked({ gfm: true, breaks: false, async: false })

const ALLOWED_TAGS = [
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "br",
  "hr",
  "blockquote",
  "ul",
  "ol",
  "li",
  "a",
  "img",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "code",
  "pre",
  "strong",
  "em",
  "del",
] as const

const ALLOWED_ATTRIBUTES: Record<string, string[]> = {
  a: ["href", "title"],
  img: ["src", "alt", "title"],
}

const ALLOWED_SCHEMES = ["http", "https"] as const

const SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [...ALLOWED_TAGS],
  allowedAttributes: ALLOWED_ATTRIBUTES,
  allowedSchemes: [...ALLOWED_SCHEMES],
  // Protocol-relative URL (//example.com) запрещен явно.
  allowProtocolRelative: false,
  // Содержимое неразрешенных тегов (script/style) удаляется целиком.
  disallowedTagsMode: "discard",
}

/** Разбор Markdown в HTML (marked 17: CommonMark + GFM-таблицы). */
export function markdownToHtml(markdown: string): string {
  const html = marked.parse(markdown ?? "")
  return typeof html === "string" ? html : ""
}

/**
 * Безопасный HTML: Markdown → marked → санитизация allowlist-ом.
 * Вывод пригоден для v-html витрины (SSR) без дополнительной обработки.
 */
export function renderMarkdown(markdown: string): string {
  const raw = markdownToHtml(markdown)
  return sanitizeHtml(raw, SANITIZE_OPTIONS)
}

export { ALLOWED_TAGS, ALLOWED_ATTRIBUTES, ALLOWED_SCHEMES }
