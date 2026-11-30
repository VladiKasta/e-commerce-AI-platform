import type { JSONContent } from "@tiptap/core"
import { MarkdownManager } from "@tiptap/markdown"

import { RICH_TEXT_MARKED_OPTIONS, richTextExtensions } from "./extensions"

/**
 * Headless round-trip Markdown ⇄ Tiptap (этап 7.6).
 *
 * Использует тот же официальный MarkdownManager (@tiptap/markdown, marked)
 * и тот же набор расширений (extensions.ts), что и React-компонент
 * RichTextEditor — без экземпляра Editor и без DOM (Node/тесты).
 * Управляющий контракт: сохраненный Markdown обязан читаться редактором
 * без потерь и сериализоваться обратно в валидируемый сервером Markdown.
 */

function createManager(): MarkdownManager {
  // richTextExtensions() идемпотентно конфигурирует общий singleton marked
  // (отключение «голых» автоссылок) — менеджер наследует эту конфигурацию.
  const extensions = richTextExtensions()
  return new MarkdownManager({
    extensions,
    markedOptions: RICH_TEXT_MARKED_OPTIONS,
  })
}

/** Markdown → документ Tiptap (JSONContent). */
export function parseMarkdownToDoc(markdown: string): JSONContent {
  return createManager().parse(markdown)
}

/** Документ Tiptap → Markdown. */
export function serializeDocToMarkdown(doc: JSONContent): string {
  return createManager().serialize(doc)
}

/** Полный round-trip Markdown → Tiptap → Markdown (контракт сохранения). */
export function roundTripMarkdown(markdown: string): string {
  return serializeDocToMarkdown(parseMarkdownToDoc(markdown))
}
