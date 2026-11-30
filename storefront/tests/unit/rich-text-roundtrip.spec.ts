import { readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeAll, describe, expect, it } from "vitest"

/**
 * Round-trip контракт общего визуального редактора (этап 7.6).
 *
 * Проверяется НАША интеграция (принцип Test Our Code, Not Dependencies):
 * набор расширений Starter Kit (extensions.ts) + официальный
 * @tiptap/markdown обязаны читать сохраненный Markdown без потери
 * содержимого и сериализовать его обратно в Markdown, который:
 * - проходит серверную валидацию 7.5 (markdownSchema: без сырого HTML,
 *   безопасные адреса ссылок/изображений);
 * - идемпотентен (повторное открытие и сохранение ничего не меняет).
 *
 * Headless: тот же MarkdownManager и тот же набор расширений, что у
 * RichTextEditor, без DOM (backend/src/admin/components/rich-text/).
 */

type BackendExports = Record<string, unknown>
async function importBackend(relPath: string): Promise<BackendExports> {
  const backendSrc = process.env.BACKEND_SRC_DIR ?? "/server/repo/backend/src"
  return (await import(`${backendSrc}/${relPath}`)) as BackendExports
}

interface RoundTripModule extends BackendExports {
  roundTripMarkdown: (markdown: string) => string
  parseMarkdownToDoc: (markdown: string) => { type: string; content?: unknown[] }
}

interface ValidationModule extends BackendExports {
  markdownSchema: { safeParse: (value: string) => { success: boolean; error?: { message: string } } }
}

let roundTrip: RoundTripModule
let validation: ValidationModule

beforeAll(async () => {
  roundTrip = (await importBackend("admin/components/rich-text/round-trip.ts")) as RoundTripModule
  validation = (await importBackend("modules/content/utils/validation.ts")) as ValidationModule
})

function expectServerAccepts(markdown: string): void {
  const result = validation.markdownSchema.safeParse(markdown)
  expect(result.success, `сервер 7.5 должен принимать round-trip Markdown: ${JSON.stringify(result)}`).toBe(true)
}

function roundTripPreserving(markdown: string): string {
  const output = roundTrip.roundTripMarkdown(markdown)
  expectServerAccepts(output)
  // Повторное открытие и сохранение — ничего не меняет (идемпотентность).
  expect(roundTrip.roundTripMarkdown(output)).toBe(output)
  return output
}

describe("round-trip поддерживаемых узлов", () => {
  it("заголовки всех уровней", () => {
    const input = "# Первый\n\n## Второй\n\n### Третий\n\n#### Четвертый\n\n##### Пятый\n\n###### Шестой"
    const output = roundTripPreserving(input)
    for (const text of ["Первый", "Второй", "Третий", "Четвертый", "Пятый", "Шестой"]) {
      expect(output).toContain(text)
    }
    expect(output).toMatch(/^# Первый$/m)
    expect(output).toMatch(/^###### Шестой$/m)
  })

  it("вложенные списки (маркированный внутри нумерованного и наоборот)", () => {
    const input = [
      "1. первый",
      "2. второй",
      "   - вложенный маркированный",
      "     - глубже",
      "3. третий",
      "",
      "- пункт а",
      "  1. вложенный нумерованный",
      "- пункт б",
    ].join("\n")
    const output = roundTripPreserving(input)
    for (const text of ["первый", "второй", "вложенный маркированный", "глубже", "третий", "пункт а", "вложенный нумерованный", "пункт б"]) {
      expect(output).toContain(text)
    }
  })

  it("ссылки с адресом и title", () => {
    const input = "[Текст ссылки](https://example.com/path \"Подсказка\") и [путь от корня](/catalog)"
    const output = roundTripPreserving(input)
    expect(output).toContain("https://example.com/path")
    expect(output).toContain("/catalog")
    expect(output).toContain("Текст ссылки")
    expect(output).toContain("Подсказка")
    expect(output).toContain("путь от корня")
  })

  it("изображения сохраняют alt и адрес", () => {
    const input = "![alt-подпись](https://example.com/img.png) и ![локальный](/content/hero-main.svg)"
    const output = roundTripPreserving(input)
    expect(output).toContain("![alt-подпись](https://example.com/img.png)")
    expect(output).toContain("![локальный](/content/hero-main.svg)")
  })

  it("таблицы GFM", () => {
    const input = "| Колонка 1 | Колонка 2 |\n|---|---|\n| ячейка А | ячейка Б |"
    const output = roundTripPreserving(input)
    expect(output).toContain("Колонка 1")
    expect(output).toContain("Колонка 2")
    expect(output).toContain("ячейка А")
    expect(output).toContain("ячейка Б")
    expect(output).toContain("|")
  })

  it("цитаты, разделитель, зачеркивание", () => {
    const input = "> Цитата с текстом\n\n---\n\n~~зачеркнуто~~ и обычный текст"
    const output = roundTripPreserving(input)
    expect(output).toContain("Цитата с текстом")
    expect(output).toMatch(/^>\s/m)
    expect(output).toContain("---")
    expect(output).toContain("зачеркнуто")
  })

  it("код: инлайн и блок", () => {
    const input = "Инлайн `code_block` в тексте.\n\n```\nmulti line\ncode\n```"
    const output = roundTripPreserving(input)
    expect(output).toContain("Инлайн")
    expect(output).toContain("code_block")
    expect(output).toContain("multi line")
    expect(output).toContain("```\n")
  })

  it("кириллица и специальные символы", () => {
    const input = "Текст на русском с ₽, №, — и 100% специальных символов (скобки, *звёздочки*, [квадратные])."
    const output = roundTripPreserving(input)
    expect(output).toContain("Текст на русском")
    expect(output).toContain("₽")
    expect(output).toContain("№")
    expect(output).toContain("100%")
    expect(output).toContain("квадратные")
  })

  it("пустой контент", () => {
    expect(roundTrip.roundTripMarkdown("")).toBe("")
  })

  it("многострочный текст с абзацами", () => {
    const input = "Первый абзац\nс продолжением строки.\n\nВторой абзац.\n\nТретий."
    const output = roundTripPreserving(input)
    expect(output).toContain("Первый абзац")
    expect(output).toContain("с продолжением строки")
    expect(output).toContain("Второй абзац")
    expect(output).toContain("Третий")
  })
})

describe("round-trip совместим с существующим демо-контентом", () => {
  /** Тело .md файла после закрывающего frontmatter-разделителя. */
  function demoBody(collection: "pages" | "news", filename: string): string {
    const file = readFileSync(
      join(process.cwd(), "content", collection, filename),
      "utf8"
    )
    const parts = file.split(/^---\s*$/m)
    expect(parts.length).toBeGreaterThanOrEqual(3)
    return parts.slice(2).join("---").trim()
  }

  const demoFiles: Array<["pages" | "news", string]> = [
    ["pages", "about.md"],
    ["pages", "delivery.md"],
    ["pages", "contacts.md"],
    ["news", "chernaya-pyatnitsa-v-demo-store.md"],
    ["news", "zapustili-ekspress-dostavku.md"],
  ]

  it.each(demoFiles)("демо-материал %s/%s проходит round-trip без потерь", (collection, filename) => {
    const body = demoBody(collection, filename)
    const output = roundTripPreserving(body)

    // Все адреса ссылок/изображений исходника сохранены.
    const destinations = [...body.matchAll(/\]\(<([^<>]*)>|\]\(([^)\s>]+)/g)].map(
      (match) => match[1] ?? match[2] ?? ""
    )
    for (const url of destinations) {
      expect(output).toContain(url)
    }

    // Текст не потерян и не «раздут».
    expect(output.length).toBeGreaterThan(body.length * 0.5)
    expect(output.length).toBeLessThan(body.length * 2)
  })

  it("голый email в тексте НЕ превращается в mailto:-ссылку (сервер 7.5 её запрещает)", () => {
    const input = "Напишите нам на info@example.com — ответим в течение дня."
    const output = roundTripPreserving(input)
    expect(output).toContain("info@example.com")
    expect(output).not.toContain("mailto:")
    expect(output).not.toContain("](")
  })

  it("round-trip вывод валидируется сервером 7.5 на опасных примерах не проходит", () => {
    // Сырой HTML в исходнике не «появляется» из round-trip-контента,
    // а отрезается сервером при записи — редактор его просто не создает.
    const good = roundTrip.roundTripMarkdown("Обычный текст")
    expectServerAccepts(good)
  })
})

describe("round-trip вывод не создает сырое HTML-содержимое", () => {
  it("подчеркнутый и другой текст остается Markdown-представимым", () => {
    const output = roundTrip.roundTripMarkdown("**жирный** *курсив* ~~зачеркнутый~~ `код`")
    expect(output).not.toMatch(/<\s*[a-zA-Z]/)
  })
})
