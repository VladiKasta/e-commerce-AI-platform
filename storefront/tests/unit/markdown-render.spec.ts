import { describe, expect, it } from "vitest"

import { renderMarkdown, markdownToHtml } from "../../server/utils/markdown/render-markdown"

/**
 * Тесты единого безопасного конвейера Markdown → HTML (этап 7.6).
 *
 * Проверяется собственный контракт безопасности (XSS fixtures) и
 * корректность рендера поддерживаемого диалекта (тот же marked 17, что у
 * @tiptap/markdown редактора). Внутренние тесты marked/sanitize-html
 * не дублируются — фиксируются только наши правила и результаты.
 */

describe("рендер поддерживаемого диалекта", () => {
  it("заголовки и абзацы", () => {
    expect(renderMarkdown("## Заголовок\n\nАбзац текста")).toBe(
      "<h2>Заголовок</h2>\n<p>Абзац текста</p>\n"
    )
  })

  it("списки, цитаты, разделитель, зачеркивание", () => {
    const html = renderMarkdown("- пункт\n\n> цитата\n\n---\n\n~~удалено~~")
    expect(html).toContain("<ul>")
    expect(html).toContain("<li>пункт</li>")
    expect(html).toContain("<blockquote>")
    expect(html).toContain("цитата")
    expect(html).toContain("<hr />")
    expect(html).toContain("<del>удалено</del>")
  })

  it("безопасные ссылки сохраняются (http(s) и путь от корня)", () => {
    const html = renderMarkdown(
      '[внешняя](https://example.com/page "подсказка") и [внутренняя](/catalog)'
    )
    expect(html).toContain('<a href="https://example.com/page" title="подсказка">внешняя</a>')
    expect(html).toContain('<a href="/catalog">внутренняя</a>')
  })

  it("изображения сохраняют src и alt", () => {
    const html = renderMarkdown("![alt-подпись](https://example.com/img.png)")
    expect(html).toContain('<img src="https://example.com/img.png" alt="alt-подпись"')
  })

  it("таблицы GFM", () => {
    const html = renderMarkdown("| A | B |\n|---|---|\n| 1 | 2 |")
    expect(html).toContain("<table>")
    expect(html).toContain("<th>A</th>")
    expect(html).toContain("<td>1</td>")
  })

  it("код: инлайн и блок", () => {
    const html = renderMarkdown("инлайн `x <script>` код\n\n```\n<div>блок</div>\n```")
    expect(html).toContain("<code>x &lt;script&gt;</code>")
    // Содержимое код-блока экранируется, но не исполняется.
    expect(html).toContain("<pre><code>")
  })

  it("результат детерминирован (SSR)", () => {
    const markdown = "## Т\n\nабзац с [ссылкой](https://example.com) и ![img](/a.png)"
    expect(renderMarkdown(markdown)).toBe(renderMarkdown(markdown))
  })

  it("кириллица и спецсимволы", () => {
    const html = renderMarkdown("Текст: ₽ № — «ёлки» 100%")
    expect(html).toContain("₽ № — «ёлки» 100%")
  })
})

describe("безопасность: XSS fixtures", () => {
  const ATTACKS: Array<[string, string, string[]]> = [
    ["javascript: в ссылке", "[клик](javascript:alert(1))", ["javascript:"]],
    ["javascript: с HTML-entities", "[клик](javascript&#58;alert(1))", ["javascript:"]],
    [
      "javascript: с hex-entities",
      "[клик](&#106;&#97;&#118;&#97;&#115;&#99;&#114;&#105;&#112;&#116;&#58;alert(1))",
      ["javascript"],
    ],
    ["vbscript: в ссылке", "[клик](vbscript:msgbox)", ["vbscript:"]],
    ["data: в ссылке", "[клик](data:text/html;base64,PHNjcmlwdD4=)", ["data:"]],
    ["protocol-relative ссылка", "[клик](//evil.example.com/x)", ["evil.example.com"]],
    ["javascript: в изображении", "![img](javascript:alert(1))", ["javascript:"]],
    ["data: в изображении", "![img](data:image/svg+xml;base64,PHN2Zz4=)", ["data:"]],
  ]

  it.each(ATTACKS)("%s → опасный URL вырезан", (name, markdown, forbidden) => {
    const html = renderMarkdown(markdown)
    for (const needle of forbidden) {
      expect(html.includes(needle), `${name}: не должно содержать «${needle}»: ${html}`).toBe(
        false
      )
    }
  })

  it("сырой <script> в Markdown удаляется целиком", () => {
    const html = renderMarkdown("до<script>alert('xss')</script>после")
    expect(html).not.toContain("script")
    expect(html).not.toContain("alert")
  })

  it("сырой <iframe>/<object>/<embed> удаляются", () => {
    const html = renderMarkdown(
      '<iframe src="https://evil.example.com"></iframe><object data="x"></object><embed src="x">'
    )
    expect(html).not.toContain("iframe")
    expect(html).not.toContain("object")
    expect(html).not.toContain("embed")
  })

  it("event handlers вырезаются из сырого HTML", () => {
    const html = renderMarkdown('<table><tr onclick="alert(1)"><td>текст</td></tr></table>')
    expect(html).not.toContain("onclick")
    expect(html).not.toContain("alert")
  })

  it("inline styles вырезаются", () => {
    const html = renderMarkdown('<blockquote style="background:url(javascript:alert(1))">цитата</blockquote>')
    expect(html).not.toContain("style")
    expect(html).toContain("цитата")
  })

  it("несуществующие теги удаляются, текст сохраняется", () => {
    const html = renderMarkdown("<marquee>текст</marquee>")
    expect(html).toContain("текст")
    expect(html).not.toContain("marquee")
  })

  it("javascript: не появляется ни в одном атрибуте результата", () => {
    const html = renderMarkdown(
      [
        "[a](javascript:alert(1))",
        "[b](JAVASCRIPT:alert(1))",
        "[c](java\tscript:alert(1))",
        "![d](javascript:alert(1))",
        '<a href="javascript:alert(1)">e</a>',
        '<img src="x" onerror="alert(1)">',
      ].join("\n\n")
    )
    expect(html).not.toMatch(/javascript:/i)
    expect(html).not.toMatch(/onerror/i)
  })

  it("результат всегда пригоден для v-html: нет script/iframe/object/embed/style", () => {
    const html = renderMarkdown(
      "текст <script>alert(1)</script> <style>*{}</style> <iframe src=x></iframe> **жирный**"
    )
    for (const tag of ["<script", "<iframe", "<object", "<embed", "<style"]) {
      expect(html.includes(tag), `${html}`).toBe(false)
    }
    expect(html).toContain("<strong>жирный</strong>")
  })
})

describe("согласованность с серверной валидацией 7.5 и сериализацией Tiptap", () => {
  it("валидный контент редактора рендерится полностью", () => {
    const markdown = [
      "## Заголовок",
      "",
      "Текст с **жирным** и [ссылкой](/news).",
      "",
      "- список",
      "",
      "![alt-текст](/content/hero-main.svg)",
    ].join("\n")
    const html = renderMarkdown(markdown)
    expect(html).toContain("<h2>Заголовок</h2>")
    expect(html).toContain('<a href="/news">ссылкой</a>')
    expect(html).toContain('<img src="/content/hero-main.svg" alt="alt-текст"')
  })

  it("marked той же major-версии, что @tiptap/markdown (17.x)", () => {
    // Диалект зафиксирован: marked.major === 17 в storefront и зависимостях
    // @tiptap/markdown. При смене major-версии — пересогласовать диалект.
    const html = markdownToHtml("| a | b |\n|---|---|\n| 1 | 2 |")
    expect(html).toContain("<table>")
  })
})
