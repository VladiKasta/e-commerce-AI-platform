/**
 * Unit-тесты локального источника контента (этап 7.2).
 *
 * Проверяется собственный код: загрузка файлов, валидация, slug-защита,
 * черновики, дубликаты, пагинация/сортировка, расписание баннеров, обработка
 * некорректных файлов. Fixtures изолированы (временные каталоги),
 * демонстрационный контент витрины и данные коммерческого backend не затрагиваются.
 * Внутренности YAML-парсера (`yaml`) не тестируются — только контракт с ним.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import {
  createLocalContentSource,
  type LocalContentSource,
  type LocalContentSourceOptions,
} from "../../server/utils/content/local-content-source"

let root: string

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "content-local-source-spec-"))
})

afterAll(async () => {
  await rm(root, { recursive: true, force: true })
})

/** Пишет дерево файлов относительно свежего временного подкаталога. */
async function writeTree(files: Record<string, string>): Promise<string> {
  const base = await mkdtemp(join(root, "tree-"))
  for (const [relativePath, content] of Object.entries(files)) {
    const full = join(base, relativePath)
    await mkdir(dirname(full), { recursive: true })
    await writeFile(full, content, "utf8")
  }
  return base
}

/** Источник на указанном дереве с собирающим диагностики логгером. */
function sourceAt(contentDir: string, options: Omit<LocalContentSourceOptions, "contentDir"> = {}) {
  const messages: string[] = []
  const content: LocalContentSource = createLocalContentSource({
    contentDir,
    logger: { warn: (message) => messages.push(message) },
    ...options,
  })
  return { content, messages }
}

type FrontmatterValue = string | boolean

/** Markdown-страница: frontmatter (defaults + overrides) + тело. */
function pageFile(overrides: Record<string, FrontmatterValue> = {}): string {
  const frontmatter: Record<string, FrontmatterValue> = {
    slug: "test-page",
    title: "Тестовая страница",
    publishedAt: "2026-11-20",
    ...overrides,
  }
  const lines = Object.entries(frontmatter).map(([key, value]) => `${key}: ${value}`)
  return ["---", ...lines, "---", "", "## Заголовок тела", "", "Текст страницы."].join("\n")
}

/** Markdown-новость: frontmatter (defaults + overrides) + тело. */
function newsFile(overrides: Record<string, FrontmatterValue> = {}): string {
  const frontmatter: Record<string, FrontmatterValue> = {
    slug: "test-news",
    title: "Тестовая новость",
    publishedAt: "2026-11-15T10:00:00Z",
    ...overrides,
  }
  const lines = Object.entries(frontmatter).map(([key, value]) => `${key}: ${value}`)
  return ["---", ...lines, "---", "", "Текст новости."].join("\n")
}

describe("страницы: чтение, slug-защита, пагинация", () => {
  it("getPage возвращает страницу с нормализованными UTC-датами", async () => {
    const base = await writeTree({
      "pages/about.md": pageFile({ slug: "about", title: "О магазине" }),
      "pages/extra.md": pageFile({
        slug: "extra",
        publishedAt: "2026-11-22T08:30:00Z",
        updatedAt: "2026-11-23T08:30:00Z",
      }),
      "pages/seo.md": [
        "---",
        "slug: seo",
        "title: С SEO",
        "publishedAt: 2026-11-18",
        "seo:",
        "  metaTitle: Мета-заголовок",
        "  metaDescription: Мета-описание",
        "  robotsIndex: false",
        "---",
        "",
        "Тело со SEO-блоком.",
      ].join("\n"),
    })
    const { content } = sourceAt(base)

    const page = await content.getPage("about")
    expect(page).not.toBeNull()
    expect(page?.title).toBe("О магазине")
    expect(page?.body).toContain("Текст страницы.")
    // Дата без времени парсится как UTC-полночь и нормализуется в ISO.
    expect(page?.publishedAt).toBe("2026-11-20T00:00:00.000Z")
    // updatedAt отсутствует — равна publishedAt.
    expect(page?.updatedAt).toBe("2026-11-20T00:00:00.000Z")

    const withDates = await content.getPage("extra")
    expect(withDates?.publishedAt).toBe("2026-11-22T08:30:00.000Z")
    expect(withDates?.updatedAt).toBe("2026-11-23T08:30:00.000Z")

    const withSeo = await content.getPage("seo")
    expect(withSeo?.seo?.metaTitle).toBe("Мета-заголовок")
    expect(withSeo?.seo?.robotsIndex).toBe(false)
  })

  it("шаблон страницы (7.9): отсутствие template → default, явное значение передается как есть", async () => {
    const base = await writeTree({
      "pages/plain.md": pageFile({ slug: "plain" }),
      "pages/with-template.md": pageFile({ slug: "with-template", template: "sidebar" }),
      "pages/unknown-template.md": pageFile({ slug: "unknown-template", template: "showrooms" }),
    })
    const { content, messages } = sourceAt(base)

    // Старые файлы без template — default (обратная совместимость).
    expect((await content.getPage("plain"))?.template).toBe("default")
    // Явное значение передается без сверки с реестром: удаленный из
    // реестра шаблон не теряет содержание — fallback на витрине (этап 10).
    expect((await content.getPage("with-template"))?.template).toBe("sidebar")
    expect((await content.getPage("unknown-template"))?.template).toBe("showrooms")
    expect(messages).toHaveLength(0)
  })

  it("шаблон страницы (7.9): некорректный template — файл некорректен (строгая схема)", async () => {
    const base = await writeTree({
      "pages/bad-format.md": pageFile({ slug: "bad-format", template: "Мой Шаблон!" }),
      "pages/empty-template.md": [
        "---",
        "slug: empty-template",
        "title: Пустой шаблон",
        'template: ""',
        "publishedAt: 2026-11-20",
        "---",
        "",
        "Текст страницы.",
      ].join("\n"),
      "pages/null-template.md": pageFile({ slug: "null-template", template: "" }),
      "pages/valid.md": pageFile({ slug: "valid" }),
    })
    const { content, messages } = sourceAt(base)

    expect(await content.getPage("bad-format")).toBeNull()
    expect(await content.getPage("empty-template")).toBeNull()
    // YAML-пустое значение (template: без кавычек → null) — тоже некорректно.
    expect(await content.getPage("null-template")).toBeNull()
    expect(messages.some((m) => m.includes("bad-format.md"))).toBe(true)
    expect(messages.some((m) => m.includes("empty-template.md"))).toBe(true)
    expect(messages.some((m) => m.includes("null-template.md"))).toBe(true)
    // Остальные страницы публикуются.
    expect((await content.getPage("valid"))?.template).toBe("default")
  })

  it("getPage отсутствующей страницы — null без диагностики", async () => {
    const base = await writeTree({ "pages/about.md": pageFile({ slug: "about" }) })
    const { content, messages } = sourceAt(base)

    expect(await content.getPage("missing")).toBeNull()
    expect(messages).toHaveLength(0)
  })

  it("getPage отсекает path traversal и некорректные slug", async () => {
    const base = await writeTree({
      "pages/about.md": pageFile({ slug: "about" }),
      "secret.md": "секрет вне каталогов коллекций",
    })
    const { content } = sourceAt(base)

    for (const slug of [
      "../secret",
      "../../etc/passwd",
      "..",
      "a/b",
      "a\\b",
      "%2e%2e",
      "About",
      "about ",
      "",
    ]) {
      expect(await content.getPage(slug)).toBeNull()
    }
    // Файл вне каталогов коллекций не становится контентом.
    expect(await content.getPage("secret")).toBeNull()
  })

  it("listPages: сортировка publishedAt DESC, пагинация, нормализация параметров", async () => {
    const base = await writeTree({
      "pages/b.md": pageFile({ slug: "b", publishedAt: "2026-11-02" }),
      "pages/a.md": pageFile({ slug: "a", publishedAt: "2026-11-10" }),
      "pages/c.md": pageFile({ slug: "c", publishedAt: "2026-11-10" }),
      "pages/d.md": pageFile({ slug: "d", publishedAt: "2026-11-30" }),
    })
    const { content } = sourceAt(base)

    const all = await content.listPages()
    // publishedAt DESC, при равенстве — slug ASC (a, c).
    expect(all.items.map((p) => p.slug)).toEqual(["d", "a", "c", "b"])
    expect(all.total).toBe(4)
    expect(all.limit).toBe(10)
    expect(all.offset).toBe(0)

    const page2 = await content.listPages({ limit: 2, offset: 2 })
    expect(page2.items.map((p) => p.slug)).toEqual(["c", "b"])
    expect(page2.total).toBe(4)

    // Некорректные параметры заменяются значениями по умолчанию…
    const defaults = await content.listPages({ limit: 0, offset: -5 })
    expect(defaults.limit).toBe(10)
    expect(defaults.offset).toBe(0)
    const fractional = await content.listPages({ limit: 2.5 })
    expect(fractional.limit).toBe(10)
    // …завышенный limit обрезается до 100.
    const capped = await content.listPages({ limit: 100000 })
    expect(capped.limit).toBe(100)
  })
})

describe("новости: рубрикация, сортировка, UTC", () => {
  async function newsTree(): Promise<string> {
    return writeTree({
      "news-categories/company.json": '{ "slug": "company", "title": "Компания" }\n',
      "news-categories/promotions.json": '{ "slug": "promotions", "title": "Акции" }\n',
      "news/n1.md": newsFile({ slug: "n1", publishedAt: "2026-11-24T09:00:00Z", category: "company" }),
      "news/n2.md": newsFile({
        slug: "n2",
        title: "Вторая",
        publishedAt: "2026-11-24T09:00:00Z",
        category: "promotions",
      }),
      "news/n3.md": newsFile({
        slug: "n3",
        title: "Третья",
        publishedAt: "2026-11-25T09:00:00Z",
        category: "promotions",
        excerpt: "Краткий анонс",
      }),
      "news/no-category.md": newsFile({
        slug: "no-category",
        title: "Без рубрики",
        publishedAt: "2026-11-26T09:00:00Z",
      }),
    })
  }

  it("listNews сортирует по publishedAt DESC с tie-break по slug; нерубрицированные в общем списке", async () => {
    const { content } = sourceAt(await newsTree())

    const list = await content.listNews()
    expect(list.items.map((n) => n.slug)).toEqual(["no-category", "n3", "n1", "n2"])
    expect(list.total).toBe(4)
  })

  it("listNews фильтрует по slug категории; total считается по фильтру", async () => {
    const { content } = sourceAt(await newsTree())

    const promotions = await content.listNews({ category: "promotions" })
    expect(promotions.items.map((n) => n.slug)).toEqual(["n3", "n2"])
    expect(promotions.total).toBe(2)

    const beyond = await content.listNews({ category: "company", limit: 1, offset: 1 })
    expect(beyond.items).toHaveLength(0)
    expect(beyond.total).toBe(1)
    expect(beyond.offset).toBe(1)
  })

  it("listNews с несуществующей/некорректной категорией — пустой результат", async () => {
    const { content } = sourceAt(await newsTree())

    const unknown = await content.listNews({ category: "no-such-category" })
    expect(unknown.items).toHaveLength(0)
    expect(unknown.total).toBe(0)

    expect((await content.listNews({ category: "../etc" })).total).toBe(0)
  })

  it("getNewsArticle разрешает рубрику; отсутствие и traversal — null; даты в UTC", async () => {
    const { content } = sourceAt(await newsTree())

    const article = await content.getNewsArticle("n3")
    expect(article?.title).toBe("Третья")
    expect(article?.excerpt).toBe("Краткий анонс")
    expect(article?.category).toEqual({ slug: "promotions", title: "Акции" })
    expect(article?.publishedAt).toBe("2026-11-25T09:00:00.000Z")

    const uncategorized = await content.getNewsArticle("no-category")
    expect(uncategorized?.category).toBeUndefined()

    expect(await content.getNewsArticle("missing")).toBeNull()
    expect(await content.getNewsArticle("../../news-categories/company")).toBeNull()
  })

  it("listNewsCategories возвращает категории, отсортированные по slug", async () => {
    const { content } = sourceAt(await newsTree())

    expect(await content.listNewsCategories()).toEqual([
      { slug: "company", title: "Компания" },
      { slug: "promotions", title: "Акции" },
    ])
  })
})

describe("черновики и уникальность slug", () => {
  it("черновики исключаются целиком: из списков и по прямому slug; диагностики не пишутся", async () => {
    const base = await writeTree({
      "pages/published.md": pageFile({ slug: "published" }),
      "pages/draft-page.md": pageFile({ slug: "draft-page", draft: true }),
      "news-categories/c.json": '{ "slug": "c", "title": "Категория" }\n',
      "news/draft-news.md": newsFile({ slug: "draft-news", draft: true, category: "c" }),
      "news/live.md": newsFile({ slug: "live", category: "c" }),
    })
    const { content, messages } = sourceAt(base)

    const pages = await content.listPages()
    expect(pages.items.map((p) => p.slug)).toEqual(["published"])
    expect(await content.getPage("draft-page")).toBeNull()

    const news = await content.listNews()
    expect(news.items.map((n) => n.slug)).toEqual(["live"])
    expect(await content.getNewsArticle("draft-news")).toBeNull()

    expect(messages).toHaveLength(0)
  })

  it("дублирующийся slug: первый файл по имени побеждает, дубликат пропущен с диагностикой", async () => {
    const base = await writeTree({
      "pages/dup-a.md": pageFile({ slug: "same-slug", title: "Первый" }),
      "pages/dup-b.md": pageFile({ slug: "same-slug", title: "Второй" }),
    })
    const { content, messages } = sourceAt(base)

    const pages = await content.listPages()
    expect(pages.items).toHaveLength(1)
    expect(pages.items[0]?.title).toBe("Первый")

    expect(messages).toHaveLength(1)
    expect(messages[0]).toContain("pages/dup-b.md")
    expect(messages[0]).toContain("same-slug")
    expect(messages[0]).toContain("dup-a.md")
  })

  it("дубликат с черновиком не конфликтует: публикуется единственный не-черновик", async () => {
    const base = await writeTree({
      "pages/dup-a.md": pageFile({ slug: "same-slug", draft: true, title: "Черновик" }),
      "pages/dup-b.md": pageFile({ slug: "same-slug", title: "Опубликован" }),
    })
    const { content, messages } = sourceAt(base)

    const pages = await content.listPages()
    expect(pages.items).toHaveLength(1)
    expect(pages.items[0]?.title).toBe("Опубликован")
    expect(messages).toHaveLength(0)
  })
})

describe("некорректные файлы: предсказуемый пропуск с диагностикой", () => {
  it("битые страницы пропускаются, валидные продолжают публиковаться", async () => {
    const base = await writeTree({
      "pages/valid.md": pageFile({ slug: "valid" }),
      "pages/no-frontmatter.md": "Просто текст без frontmatter.",
      "pages/broken-yaml.md": [
        "---",
        'title: "незакрытая кавычка',
        "publishedAt: 2026-11-01",
        "---",
        "",
        "Тело.",
      ].join("\n"),
      "pages/no-title.md": ["---", "slug: no-title", "publishedAt: 2026-11-01", "---", "", "Тело."].join("\n"),
      "pages/no-published-at.md": ["---", "slug: no-date", "title: Без даты", "---", "", "Тело."].join("\n"),
      "pages/empty-body.md": [
        "---",
        "slug: empty",
        "title: Пустое тело",
        "publishedAt: 2026-11-01",
        "---",
        "",
      ].join("\n"),
      "pages/unknown-key.md": pageFile({ slug: "unknown", rating: "5" }),
      "pages/string-draft.md": [
        "---",
        'slug: string-draft',
        "title: Черновик строкой",
        "publishedAt: 2026-11-01",
        'draft: "true"',
        "---",
        "",
        "Тело.",
      ].join("\n"),
      "pages/bad-date.md": pageFile({ slug: "bad-date", publishedAt: "32 ноября" }),
      "pages/cyrillic-slug.md": pageFile({ slug: "о-компании" }),
    })
    const { content, messages } = sourceAt(base)

    const pages = await content.listPages()
    expect(pages.items.map((p) => p.slug)).toEqual(["valid"])
    // 9 некорректных файлов — по диагностике на каждый.
    expect(messages).toHaveLength(9)
    for (const message of messages) {
      expect(message).toMatch(/^\[content\] pages\/.*: .* — файл пропущен$/)
    }
    expect(messages.some((m) => m.includes("string-draft") && m.includes("draft"))).toBe(true)
    expect(messages.some((m) => m.includes("cyrillic-slug") && m.includes("kebab-case"))).toBe(true)
    expect(messages.some((m) => m.includes("unknown-key") && m.includes("неизвестное поле"))).toBe(true)
  })

  it("новость с несуществующей категорией и битые категории пропускаются", async () => {
    const base = await writeTree({
      "news-categories/company.json": '{ "slug": "company", "title": "Компания" }\n',
      "news-categories/broken.json": '{ "slug": "broken", "title": "Лишнее поле", "description": "…"\n',
      "news-categories/unknown-key.json":
        '{ "slug": "unknown", "title": "Категория", "description": "Не по схеме" }\n',
      "news/dangling.md": newsFile({ slug: "dangling", category: "ghost" }),
      "news/valid.md": newsFile({ slug: "valid", category: "company" }),
    })
    const { content, messages } = sourceAt(base)

    const list = await content.listNews()
    expect(list.items.map((n) => n.slug)).toEqual(["valid"])
    expect(messages.some((m) => m.includes("dangling") && m.includes("ghost"))).toBe(true)
    expect(messages.some((m) => m.includes("news-categories/broken.json"))).toBe(true)
    expect(messages.some((m) => m.includes("unknown-key.json") && m.includes("неизвестное поле"))).toBe(true)
  })

  it("отсутствующие каталоги коллекций — пустые списки с диагностикой", async () => {
    const base = await writeTree({ "pages/only.md": pageFile({ slug: "only" }) })
    const { content, messages } = sourceAt(base)

    const news = await content.listNews()
    expect(news.items).toHaveLength(0)
    expect(news.total).toBe(0)
    // loadNews читает сначала news-categories/, затем news/ — диагностика на оба.
    expect(messages).toHaveLength(2)
    expect(messages.some((m) => m.includes("news-categories/"))).toBe(true)
    expect(messages.some((m) => m.includes("news/") && !m.includes("categories"))).toBe(true)
  })

  it("служебные файлы с префиксом _ и чужие расширения игнорируются", async () => {
    const base = await writeTree({
      "pages/valid.md": pageFile({ slug: "valid" }),
      "pages/._valid.md": "\u0000AppleDouble",
      "pages/_notes.md": pageFile({ slug: "notes" }),
      "pages/readme.txt": "не markdown",
    })
    const { content, messages } = sourceAt(base)

    const pages = await content.listPages()
    expect(pages.items.map((p) => p.slug)).toEqual(["valid"])
    expect(messages).toHaveLength(0)
  })
})

describe("баннеры: расписание, слоты, сортировка", () => {
  function bannerJson(overrides: Record<string, unknown>): string {
    return `${JSON.stringify(
      {
        slug: "banner",
        image: { url: "/content/banner.svg", alt: "Баннер" },
        placement: "home-top",
        ...overrides,
      },
      null,
      1
    )}\n`
  }

  it("только баннеры в активном окне; границы включительны; часы инъектируемы", async () => {
    const base = await writeTree({
      "banners/always.json": bannerJson({ slug: "always" }),
      "banners/expired.json": bannerJson({
        slug: "expired",
        activeFrom: "2026-11-01T00:00:00Z",
        activeTo: "2026-11-20T00:00:00Z",
      }),
      "banners/scheduled.json": bannerJson({
        slug: "scheduled",
        activeFrom: "2026-12-01T00:00:00Z",
        activeTo: "2026-12-31T00:00:00Z",
      }),
      "banners/live-window.json": bannerJson({
        slug: "live-window",
        activeFrom: "2026-11-25T12:00:00Z",
        activeTo: "2026-11-25T12:00:00Z",
      }),
    })

    const at = (iso: string) => sourceAt(base, { now: () => new Date(iso) }).content

    expect((await at("2026-11-25T12:00:00Z").getBanners()).map((b) => b.slug)).toEqual([
      "always",
      "live-window",
    ])
    expect((await at("2026-11-25T11:59:59Z").getBanners()).map((b) => b.slug)).toEqual(["always"])
    expect((await at("2026-11-25T12:00:01Z").getBanners()).map((b) => b.slug)).toEqual(["always"])
  })

  it("черновые баннеры не возвращаются", async () => {
    const base = await writeTree({
      "banners/live.json": bannerJson({ slug: "live" }),
      "banners/hidden.json": bannerJson({ slug: "hidden", draft: true }),
    })
    const { content, messages } = sourceAt(base)

    expect((await content.getBanners()).map((b) => b.slug)).toEqual(["live"])
    expect(messages).toHaveLength(0)
  })

  it("фильтрация по placement и защита от некорректных значений", async () => {
    const base = await writeTree({
      "banners/top-1.json": bannerJson({ slug: "top-1", placement: "home-top" }),
      "banners/top-2.json": bannerJson({ slug: "top-2", placement: "home-top" }),
      "banners/side.json": bannerJson({ slug: "side", placement: "sidebar" }),
    })
    const { content } = sourceAt(base)

    expect((await content.getBanners({ placement: "home-top" })).map((b) => b.slug)).toEqual([
      "top-1",
      "top-2",
    ])
    expect(await content.getBanners({ placement: "sidebar" })).toHaveLength(1)
    expect(await content.getBanners({ placement: "../etc" })).toEqual([])
  })

  it("сортировка: sortOrder по возрастанию (0 по умолчанию), затем slug", async () => {
    const base = await writeTree({
      "banners/b.json": bannerJson({ slug: "b", sortOrder: 5 }),
      "banners/z.json": bannerJson({ slug: "z" }),
      "banners/a.json": bannerJson({ slug: "a", sortOrder: 5 }),
      "banners/neg.json": bannerJson({ slug: "neg", sortOrder: -3 }),
    })
    const { content } = sourceAt(base)

    expect((await content.getBanners()).map((b) => b.slug)).toEqual(["neg", "z", "a", "b"])
  })

  it("некорректные баннеры пропускаются: опасный linkUrl, пустой alt, обратное окно", async () => {
    const base = await writeTree({
      "banners/valid.json": bannerJson({ slug: "valid" }),
      "banners/js-url.json": bannerJson({ slug: "js-url", linkUrl: "javascript:alert(1)" }),
      "banners/bad-image.json": bannerJson({
        slug: "bad-image",
        image: { url: "/content/x.svg", alt: "", width: 1200, height: 300 },
      }),
      "banners/inverted-window.json": bannerJson({
        slug: "inverted-window",
        activeFrom: "2026-12-01T00:00:00Z",
        activeTo: "2026-11-01T00:00:00Z",
      }),
    })
    const { content, messages } = sourceAt(base)

    expect((await content.getBanners()).map((b) => b.slug)).toEqual(["valid"])
    expect(messages.length).toBe(3)
    expect(messages.some((m) => m.includes("js-url"))).toBe(true)
    expect(messages.some((m) => m.includes("bad-image"))).toBe(true)
    expect(messages.some((m) => m.includes("inverted-window"))).toBe(true)
  })
})

describe("контент главной страницы", () => {
  const validHome = JSON.stringify(
    {
      hero: {
        title: "Магазин",
        image: { url: "/content/hero.svg", alt: "Hero" },
        ctaUrl: "/catalog",
        ctaLabel: "В каталог",
      },
      blocks: [
        { type: "text", heading: "Блок 1", text: "Текст блока." },
        { type: "text", text: "Без заголовка." },
      ],
    },
    null,
    1
  )

  it("getHomeContent возвращает hero и блоки", async () => {
    const base = await writeTree({ "home.json": validHome })
    const { content } = sourceAt(base)

    const home = await content.getHomeContent()
    expect(home?.hero?.title).toBe("Магазин")
    expect(home?.hero?.ctaUrl).toBe("/catalog")
    expect(home?.blocks).toHaveLength(2)
    expect(home?.blocks[0]).toEqual({ type: "text", heading: "Блок 1", text: "Текст блока." })
    expect(home?.blocks[1]?.heading).toBeUndefined()
  })

  it("отсутствие home.json — легальное null без диагностики", async () => {
    const base = await writeTree({ "pages/only.md": pageFile({ slug: "only" }) })
    const { content, messages } = sourceAt(base)

    expect(await content.getHomeContent()).toBeNull()
    expect(messages).toHaveLength(0)
  })

  it("неизвестное поле в home.json — null с диагностикой", async () => {
    const base = await writeTree({
      "home.json": JSON.stringify({ hero: { title: "Магазин" }, blocks: [], unknown: "поле" }),
    })
    const { content, messages } = sourceAt(base)

    expect(await content.getHomeContent()).toBeNull()
    expect(messages).toHaveLength(1)
    expect(messages[0]).toContain("неизвестное поле")
  })

  it("недопустимый тип блока — null с диагностикой", async () => {
    const base = await writeTree({
      "home.json": JSON.stringify({
        blocks: [{ type: "constructor", text: "визуальный конструктор исключен" }],
      }),
    })
    const { content, messages } = sourceAt(base)

    expect(await content.getHomeContent()).toBeNull()
    expect(messages).toHaveLength(1)
    expect(messages[0]).toContain('"text"')
  })

  it("home.json с пустыми blocks, но без hero — валиден", async () => {
    const base = await writeTree({ "home.json": '{ "blocks": [] }\n' })
    const { content } = sourceAt(base)

    const home = await content.getHomeContent()
    expect(home?.hero).toBeUndefined()
    expect(home?.blocks).toEqual([])
  })
})
