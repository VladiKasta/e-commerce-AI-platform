import type { Extensions } from "@tiptap/core"
import { Image } from "@tiptap/extension-image"
import { TableKit } from "@tiptap/extension-table/kit"
import { Markdown, MarkdownManager } from "@tiptap/markdown"
import { StarterKit } from "@tiptap/starter-kit"

/**
 * Единый набор расширений визуального редактора rich text (этап 7.6).
 *
 * Это единственная точка определения поддерживаемого Markdown-диалекта
 * Starter Kit: набор узлов ограничен CommonMark-представимыми (заголовки,
 * списки, ссылки, изображения, таблицы GFM, код, цитаты, разделитель) —
 * такой контент без потерь проходит round-trip Markdown → Tiptap → Markdown
 * и принимается серверной валидацией 7.5 (Markdown без сырого HTML).
 *
 * Файл не импортирует React и не импортирует `marked` напрямую (пакет
 * ESM-only, а backend-программа TypeScript — CommonJS): он переиспользуется
 * headless-ом round-trip (round-trip.ts) и unit-тестами контракта
 * (storefront/tests/unit) в тех же конфигурациях, что и редактор.
 */

/**
 * Настройки marked — общего Markdown-движка @tiptap/markdown.
 * gfm: таблицы; breaks: false — перенос строки не становится <br>
 * (поведение CommonMark; предсказуемый round-trip и SSR-рендер).
 */
export const RICH_TEXT_MARKED_OPTIONS = {
  gfm: true,
  breaks: false,
} as const

/**
 * Отключение «голых» автоссылок GFM (marked url-токенайзер).
 *
 * Штатный url-токенайзер превращает написанные текстом адреса в ссылки:
 * `info@example.com` → `[info@example.com](mailto:…)` — такой round-trip
 * НЕ проходит серверную валидацию 7.5 (разрешены только http(s)-ссылки и
 * пути от корня). @tiptap/markdown использует один singleton-экземпляр
 * marked по умолчанию (getter MarkdownManager.instance); отключение
 * токенайзера на нем действует и для редактора, и для headless round-trip.
 * Идемпотентно: вызывается при каждом получении набора расширений.
 */
let markedAutolinksDisabled = false

function disableBareAutolinks(): void {
  if (markedAutolinksDisabled) {
    return
  }
  markedAutolinksDisabled = true
  new MarkdownManager().instance.use({
    tokenizer: {
      // undefined ≠ false: без отката к штатному url-токенайзеру.
      url: () => undefined,
    },
  })
}

export function richTextExtensions(): Extensions {
  disableBareAutolinks()
  return [
    StarterKit.configure({
      // Underline не входит в поддерживаемый диалект: CommonMark-синтаксиса
      // для него нет, @tiptap сериализовал бы его как сырой <u>…</u>,
      // который отвергается серверной валидацией 7.5.
      underline: false,
      link: {
        // Ссылки открываются из готового HTML витрины, не из редактора.
        openOnClick: false,
        autolink: true,
        // Схемы ссылок — те же, что разрешает серверная валидация 7.5:
        // http(s) и пути от корня (относительные URL Tiptap пропускает).
        // javascript:/data:/vbscript: и пр. блокируются и редактором, и сервером.
        protocols: ["http", "https"],
      },
    }),
    // Изображения: allowBase64 = false по умолчанию — img с data:-src не
    // парсится; вставка выполняется только через штатный Upload API.
    Image,
    TableKit,
    Markdown.configure({
      markedOptions: RICH_TEXT_MARKED_OPTIONS,
    }),
  ]
}
