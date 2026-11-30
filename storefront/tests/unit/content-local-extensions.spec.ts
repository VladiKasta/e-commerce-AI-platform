/**
 * Unit-тесты расширений локального источника (этап 7.8): навигация,
 * настройки сайта, мобильные изображения/текст/подпись баннеров и блоки
 * главной image/link — аддитивные поля, согласованные с Content Module
 * (решение №47). Fixtures изолированы во временных каталогах.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { createLocalContentSource } from "../../server/utils/content/local-content-source"

let root: string
const warnings: string[] = []

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "content-local-78-spec-"))
})

afterAll(async () => {
  await rm(root, { recursive: true, force: true })
})

const quietLogger = { warn: (message: string) => warnings.push(message) }

async function writeTree(files: Record<string, string>): Promise<string> {
  const base = await mkdtemp(join(root, "tree-"))
  for (const [relativePath, content] of Object.entries(files)) {
    const full = join(base, relativePath)
    await mkdir(dirname(full), { recursive: true })
    await writeFile(full, content, "utf8")
  }
  return base
}

function sourceFor(dir: string) {
  return createLocalContentSource({ contentDir: dir, logger: quietLogger })
}

const NAV_HEADER = {
  location: "header",
  items: [
    { label: "Каталог", url: "/catalog" },
    {
      label: "Доставка",
      url: "/delivery",
      children: [
        { label: "Оплата", url: "/payment" },
      ],
    },
  ],
}

describe("Локальный источник: навигация", () => {
  it("валидное меню → DTO SiteNavigation; порядок сохраняется", async () => {
    const dir = await writeTree({
      "navigation/header.json": JSON.stringify(NAV_HEADER),
    })
    const nav = await sourceFor(dir).getNavigation("header")
    expect(nav).toEqual(NAV_HEADER)
  })

  it("отсутствующий файл → null (меню не настроено)", async () => {
    const dir = await writeTree({ "pages/a.md": "---\nslug: a\ntitle: A\npublishedAt: 2026-01-01\n---\n\nТекст" })
    expect(await sourceFor(dir).getNavigation("header")).toBeNull()
    expect(await sourceFor(dir).getNavigation("footer")).toBeNull()
  })

  it("пустое меню — настроено, но без пунктов", async () => {
    const dir = await writeTree({
      "navigation/footer.json": JSON.stringify({ location: "footer", items: [] }),
    })
    expect(await sourceFor(dir).getNavigation("footer")).toEqual({ location: "footer", items: [] })
  })

  it("location в файле не совпадает с каталогом → некорректный файл → null с диагностикой", async () => {
    warnings.length = 0
    const dir = await writeTree({
      "navigation/footer.json": JSON.stringify({ location: "header", items: [] }),
    })
    expect(await sourceFor(dir).getNavigation("footer")).toBeNull()
    expect(warnings.some((w) => w.includes("location"))).toBe(true)
  })

  it("второй уровень вложенности запрещен (контракт одного уровня)", async () => {
    warnings.length = 0
    const dir = await writeTree({
      "navigation/header.json": JSON.stringify({
        location: "header",
        items: [
          {
            label: "А",
            url: "/a",
            children: [{ label: "Б", url: "/b", children: [{ label: "В", url: "/c" }] }],
          },
        ],
      }),
    })
    expect(await sourceFor(dir).getNavigation("header")).toBeNull()
    expect(warnings.some((w) => w.includes("уровень вложенности"))).toBe(true)
  })

  it("небезопасный URL пункта отклоняется; неизвестные поля — ошибка", async () => {
    warnings.length = 0
    const dir = await writeTree({
      "navigation/header.json": JSON.stringify({
        location: "header",
        items: [{ label: "JS", url: "javascript:alert(1)" }],
      }),
    })
    expect(await sourceFor(dir).getNavigation("header")).toBeNull()
    expect(warnings.some((w) => w.includes("url"))).toBe(true)

    warnings.length = 0
    const dir2 = await writeTree({
      "navigation/header.json": JSON.stringify({
        location: "header",
        items: [{ label: "А", url: "/a", sort: 1 }],
      }),
    })
    expect(await sourceFor(dir2).getNavigation("header")).toBeNull()
    expect(warnings.some((w) => w.includes("sort"))).toBe(true)
  })
})

describe("Локальный источник: настройки сайта", () => {
  it("полный файл → DTO SiteSettings", async () => {
    const settings = {
      logo: { url: "/content/hero-main.svg", alt: "Логотип" },
      contacts: { phone: "+7", email: "a@b.c", address: "Адрес" },
      hours: "10:00–20:00",
      socials: [{ platform: "telegram", url: "https://t.me/example" }],
      legal: { legalName: "ООО «Ромашка»" },
      seo: { metaTitleTemplate: "%s — Demo", metaDescription: "Описание" },
    }
    const dir = await writeTree({ "site-settings.json": JSON.stringify(settings) })
    expect(await sourceFor(dir).getSiteSettings()).toEqual(settings)
  })

  it("отсутствующий/пустой файл → null; пустой объект — валиден", async () => {
    const dir = await writeTree({})
    expect(await sourceFor(dir).getSiteSettings()).toBeNull()

    const dir2 = await writeTree({ "site-settings.json": "{}" })
    expect(await sourceFor(dir2).getSiteSettings()).toEqual({})
  })

  it("секретные/неизвестные ключи отвергаются схемой", async () => {
    warnings.length = 0
    const dir = await writeTree({
      "site-settings.json": JSON.stringify({ smtp_password: "xxx" }),
    })
    expect(await sourceFor(dir).getSiteSettings()).toBeNull()
    expect(warnings.some((w) => w.includes("smtp_password"))).toBe(true)
  })

  it("некорректный URL соцсети отвергается", async () => {
    warnings.length = 0
    const dir = await writeTree({
      "site-settings.json": JSON.stringify({
        socials: [{ platform: "x", url: "javascript:alert(1)" }],
      }),
    })
    expect(await sourceFor(dir).getSiteSettings()).toBeNull()
    expect(warnings.some((w) => w.includes("url"))).toBe(true)
  })
})

describe("Локальный источник: аддитивные поля баннеров", () => {
  it("mobileImage/text/linkLabel читаются и входят в DTO", async () => {
    const dir = await writeTree({
      "banners/b.json": JSON.stringify({
        slug: "b",
        image: { url: "/content/x.svg", alt: "Баннер" },
        mobileImage: { url: "/content/m.svg", alt: "Мобильный баннер" },
        text: "Текст поверх",
        linkUrl: "/catalog",
        linkLabel: "Перейти",
        placement: "home-top",
        sortOrder: 5,
      }),
    })
    const banners = await sourceFor(dir).getBanners({ placement: "home-top" })
    expect(banners).toHaveLength(1)
    expect(banners[0]).toMatchObject({
      slug: "b",
      mobileImage: { url: "/content/m.svg", alt: "Мобильный баннер" },
      text: "Текст поверх",
      linkLabel: "Перейти",
    })
  })

  it("неизвестное поле баннера — файл некорректен (строгая схема)", async () => {
    warnings.length = 0
    const dir = await writeTree({
      "banners/bad.json": JSON.stringify({
        slug: "bad",
        image: { url: "/content/x.svg", alt: "Баннер" },
        placement: "home-top",
        textColor: "red",
      }),
    })
    expect(await sourceFor(dir).getBanners({ placement: "home-top" })).toEqual([])
    expect(warnings.some((w) => w.includes("textColor"))).toBe(true)
  })
})

describe("Локальный источник: блоки главной image/link", () => {
  it("блоки text/image/link читаются в порядке файла", async () => {
    const dir = await writeTree({
      "home.json": JSON.stringify({
        blocks: [
          { type: "text", text: "Текст" },
          { type: "image", image: { url: "/content/x.svg", alt: "Картинка" }, caption: "Подпись" },
          { type: "link", label: "Новости", url: "/news", note: "Примечание" },
        ],
      }),
    })
    const home = await sourceFor(dir).getHomeContent()
    expect(home?.blocks).toEqual([
      { type: "text", text: "Текст" },
      { type: "image", image: { url: "/content/x.svg", alt: "Картинка" }, caption: "Подпись" },
      { type: "link", label: "Новости", url: "/news", note: "Примечание" },
    ])
  })

  it("блок image без обязательного медиа — файл некорректен", async () => {
    warnings.length = 0
    const dir = await writeTree({
      "home.json": JSON.stringify({ blocks: [{ type: "image", image: { url: "/x.svg" } }] }),
    })
    expect(await sourceFor(dir).getHomeContent()).toBeNull()
    expect(warnings.some((w) => w.includes("alt"))).toBe(true)
  })

  it("блок link без URL и неизвестный тип блока отвергаются", async () => {
    warnings.length = 0
    const dir = await writeTree({
      "home.json": JSON.stringify({ blocks: [{ type: "link", label: "Без URL" }] }),
    })
    expect(await sourceFor(dir).getHomeContent()).toBeNull()

    warnings.length = 0
    const dir2 = await writeTree({
      "home.json": JSON.stringify({ blocks: [{ type: "video", src: "x" }] }),
    })
    expect(await sourceFor(dir2).getHomeContent()).toBeNull()
    expect(warnings.some((w) => w.includes('"type"'))).toBe(true)
  })
})
