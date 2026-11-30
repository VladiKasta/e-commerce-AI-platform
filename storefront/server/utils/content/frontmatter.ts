/**
 * Разбор Markdown-файлов с YAML frontmatter (этап 7.2).
 *
 * Формат фиксирован и совпадает с общепринятым (Jekyll/Nuxt Content):
 *
 * ---
 * title: Заголовок
 * publishedAt: 2026-11-24
 * ---
 * тело в Markdown…
 *
 * YAML разбирает библиотека `yaml` (MIT, уже разрешена в lockfile как
 * транзитивная зависимость тулчейна; объявлена прямой зависимостью storefront).
 * Разделители — ровно три дефиса; закрывающий допускает концевые пробелы.
 */

import { parse as parseYaml } from "yaml"
import { ContentFileError } from "./validate"

const DELIMITER = "---"

export interface ParsedMarkdown {
  frontmatter: Record<string, unknown>
  /** Тело в Markdown (без frontmatter), обрезанное по краям. */
  body: string
}

/**
 * Выделяет frontmatter и тело Markdown-файла.
 * Бросает `ContentFileError` для предсказуемой обработки загрузчиком
 * (файл без frontmatter или с некорректным YAML пропускается с диагностикой).
 */
export function parseMarkdown(raw: string, relPath: string): ParsedMarkdown {
  // BOM и CRLF нормализуем: контент редактируется по-разному на разных ОС.
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n")

  if (!text.startsWith(`${DELIMITER}\n`)) {
    throw new ContentFileError(`${relPath}: файл должен начинаться с YAML frontmatter ("---" на первой строке)`)
  }

  const lines = text.split("\n")
  const closeIndex = lines.findIndex((line, index) => index > 0 && line.trim() === DELIMITER)
  if (closeIndex === -1) {
    throw new ContentFileError(`${relPath}: не найден закрывающий "---" frontmatter`)
  }

  const yamlSource = lines.slice(1, closeIndex).join("\n")
  const body = lines.slice(closeIndex + 1).join("\n").trim()

  let data: unknown
  try {
    data = parseYaml(yamlSource)
  } catch (error) {
    const reason = error instanceof Error ? error.message.split("\n")[0] : String(error)
    throw new ContentFileError(`${relPath}: некорректный YAML frontmatter (${reason})`)
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new ContentFileError(`${relPath}: YAML frontmatter должен быть объектом (список полей)`)
  }

  return { frontmatter: data as Record<string, unknown>, body }
}
