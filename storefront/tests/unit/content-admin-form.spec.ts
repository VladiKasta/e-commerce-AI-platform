import { beforeAll, describe, expect, it } from "vitest"

/**
 * Unit-тесты чистых помощников Admin UI контента (этап 7.7).
 *
 * Тестируется собственный код (принцип Test Our Code, Not Dependencies):
 * преобразования данных форм, преобразования дат (локальное время ↔ UTC),
 * вычисляемое состояние баннеров, управление порядком (навигация, блоки),
 * сериализация значений форм в тела Admin API. Компоненты React,
 * @medusajs/ui и внутренности Medusa не тестируются.
 *
 * Модуль content-form-utils.ts — чистый TS без импортов: подтягивается из
 * исходников backend (read-only mount), как в rich-text-roundtrip.spec.ts.
 */

type BackendExports = Record<string, unknown>
async function importBackend(relPath: string): Promise<BackendExports> {
  const backendSrc = process.env.BACKEND_SRC_DIR ?? "/server/repo/backend/src"
  return (await import(`${backendSrc}/${relPath}`)) as BackendExports
}

interface FormUtilsModule extends BackendExports {
  slugify: (input: string) => string
  computeBannerState: (
    banner: { is_active: boolean; starts_at: string | null; ends_at: string | null },
    now?: Date
  ) => string
  utcToLocalInput: (iso: string | null | undefined) => string
  localInputToUtc: (value: string) => string | null
  formatDateTime: (iso: string | null | undefined) => string
  localTimeZoneLabel: () => string
  buildNavigationTree: (items: Array<Record<string, unknown>>) => Array<{
    item: Record<string, unknown>
    children: unknown[]
  }>
  planSiblingMove: (
    sortOrderList: number[],
    movedIndex: number,
    direction: "up" | "down"
  ) => Array<{ index: number; order: number }> | null
  moveArrayItem: <T>(list: T[], index: number, direction: "up" | "down") => T[]
  mediaPairPatch: (
    value: { fileId: string; url: string; alt: string } | null,
    keys: { fileKey: string; altKey: string },
    mode: "create" | "update"
  ) => Record<string, string | null>
  trimmedOrUndefined: (value: string) => string | undefined
  seoFromForm: (value: Record<string, unknown>) => Record<string, unknown>
  seoToForm: (
    seo: Record<string, unknown> | null | undefined,
    ogUrl?: string
  ) => Record<string, unknown>
  materialBaseBody: (
    form: Record<string, unknown>,
    isPublished: boolean
  ) => Record<string, unknown>
  pageBody: (
    form: Record<string, unknown>,
    isPublished: boolean,
    originalTemplate?: string
  ) => Record<string, unknown>
  isUnavailablePageTemplate: (
    template: string,
    registeredIds: ReadonlySet<string> | readonly string[]
  ) => boolean
  newsExtrasCreateBody: (form: Record<string, unknown>) => Record<string, unknown>
  newsExtrasUpdateBody: (form: Record<string, unknown>) => Record<string, unknown>
  bannerCreateBody: (form: Record<string, unknown>) => Record<string, unknown>
  bannerUpdateBody: (form: Record<string, unknown>) => Record<string, unknown>
  heroBody: (hero: Record<string, unknown>) => Record<string, unknown>
  blocksBody: (
    blocks: Array<Record<string, unknown>>
  ) => Array<Record<string, unknown>>
  siteSettingsBody: (form: Record<string, unknown>) => Record<string, unknown>
  EMPTY_SEO_FORM: Record<string, unknown>
  EMPTY_HERO: Record<string, unknown>
  EMPTY_SITE_SETTINGS: Record<string, unknown>
}

let utils: FormUtilsModule

beforeAll(async () => {
  utils = (await importBackend("admin/lib/content-form-utils.ts")) as FormUtilsModule
})

// ── slugify: предложение slug из названия ────────────────────────────────────

describe("slugify: транслитерация RU → kebab-case", () => {
  it("кириллица транслитерируется и собирается в kebab-case", () => {
    expect(utils.slugify("О компании")).toBe("o-kompanii")
    expect(utils.slugify("Чёрная пятница в Демо-магазине!")).toBe("chernaya-pyatnica-v-demo-magazine")
  })

  it("соответствует серверной маске kebab-case (7.5)", () => {
    for (const title of ["Доставка и оплата", "A B C", "Тест 42"]) {
      expect(utils.slugify(title)).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    }
  })

  it("пустой ввод и только символы → пустая строка", () => {
    expect(utils.slugify("")).toBe("")
    expect(utils.slugify("!!! ???")).toBe("")
  })
})

// ── Вычисляемое состояние баннера ───────────────────────────────────────────

describe("computeBannerState: представление состояния баннера", () => {
  const now = new Date("2026-11-30T12:00:00.000Z")
  const banner = (patch: Record<string, unknown>): Record<string, unknown> => ({
    is_active: true,
    starts_at: null,
    ends_at: null,
    ...patch,
  })

  it("выключенный баннер — disabled независимо от расписания", () => {
    expect(utils.computeBannerState(banner({ is_active: false }) as never, now)).toBe("disabled")
  })

  it("без расписания — active", () => {
    expect(utils.computeBannerState(banner({}) as never, now)).toBe("active")
  })

  it("будущее начало — scheduled", () => {
    expect(
      utils.computeBannerState(banner({ starts_at: "2026-12-01T00:00:00.000Z" }) as never, now)
    ).toBe("scheduled")
  })

  it("прошедшее окончание — finished", () => {
    expect(
      utils.computeBannerState(banner({ ends_at: "2026-11-29T23:59:59.999Z" }) as never, now)
    ).toBe("finished")
  })

  it("границы окна включительны (та же семантика, что у Store API 7.5)", () => {
    expect(
      utils.computeBannerState(banner({ starts_at: "2026-11-30T12:00:00.000Z" }) as never, now)
    ).toBe("active")
    expect(
      utils.computeBannerState(banner({ ends_at: "2026-11-30T12:00:00.000Z" }) as never, now)
    ).toBe("active")
  })
})

// ── Даты: локальное время формы ↔ UTC ───────────────────────────────────────

describe("преобразования дат формы", () => {
  it("localInputToUtc: пустая строка → null; валидная → ISO UTC", () => {
    expect(utils.localInputToUtc("")).toBeNull()
    expect(utils.localInputToUtc("2026-11-30T10:00")).toBe(
      new Date("2026-11-30T10:00").toISOString()
    )
  })

  it("utcToLocalInput: null/мусор → пустая строка; round-trip через localInputToUtc", () => {
    expect(utils.utcToLocalInput(null)).toBe("")
    expect(utils.utcToLocalInput("не дата")).toBe("")
    const local = "2026-12-01T09:30"
    expect(utils.utcToLocalInput(utils.localInputToUtc(local))).toBe(local)
  })

  it("formatDateTime: отсутствующая дата → прочерк", () => {
    expect(utils.formatDateTime(null)).toBe("—")
    expect(utils.formatDateTime("мусор")).toBe("—")
  })

  it("localTimeZoneLabel: непустая подпись с UTC-смещением", () => {
    expect(utils.localTimeZoneLabel()).toMatch(/^UTC[+−]\d{2}:\d{2} \(.+\)$/)
  })
})

// ── Навигация: дерево и порядок ──────────────────────────────────────────────

describe("buildNavigationTree", () => {
  it("строит дерево и сортирует уровни по (sort_order, id)", () => {
    const tree = utils.buildNavigationTree([
      { id: "b", parent_id: null, sort_order: 20, label: "Второй" },
      { id: "a", parent_id: null, sort_order: 10, label: "Первый" },
      { id: "c", parent_id: "a", sort_order: 2, label: "Подпункт 2" },
      { id: "d", parent_id: "a", sort_order: 1, label: "Подпункт 1" },
    ])
    expect(tree.map((node) => node.item.id)).toEqual(["a", "b"])
    expect(tree[0].children.map((node: { item: { id: string } }) => node.item.id)).toEqual(["d", "c"])
  })

  it("пункт с удаленным родителем не теряется — становится корневым", () => {
    const tree = utils.buildNavigationTree([
      { id: "x", parent_id: "missing", sort_order: 0 },
    ])
    expect(tree).toHaveLength(1)
  })
})

describe("planSiblingMove: план перестановки порядка", () => {
  it("возвращает только изменившиеся назначения", () => {
    const plan = utils.planSiblingMove([10, 20, 30], 1, "up")
    expect(plan).toEqual([
      { index: 0, order: 20 },
      { index: 1, order: 10 },
    ])
  })

  it("равные порядки нормализуются в ровные позиции", () => {
    const plan = utils.planSiblingMove([0, 0, 0], 2, "up")
    expect(plan).toEqual([
      { index: 0, order: 10 },
      { index: 1, order: 30 },
      { index: 2, order: 20 },
    ])
  })

  it("выход за границы списка → null", () => {
    expect(utils.planSiblingMove([10, 20], 0, "up")).toBeNull()
    expect(utils.planSiblingMove([10, 20], 1, "down")).toBeNull()
    expect(utils.planSiblingMove([], 0, "up")).toBeNull()
  })
})

describe("moveArrayItem: блоки главной", () => {
  it("меняет элемент местами с соседом", () => {
    expect(utils.moveArrayItem(["a", "b", "c"], 1, "up")).toEqual(["b", "a", "c"])
    expect(utils.moveArrayItem(["a", "b", "c"], 1, "down")).toEqual(["a", "c", "b"])
    expect(utils.moveArrayItem(["a"], 0, "down")).toEqual(["a"])
  })
})

// ── Сериализация значений форм ───────────────────────────────────────────────

describe("mediaPairPatch", () => {
  const keys = { fileKey: "cover_file_id", altKey: "cover_alt" }

  it("значение задано → пара file_id+alt", () => {
    expect(
      utils.mediaPairPatch({ fileId: "f1", url: "http://x/y.png", alt: " Alt " }, keys, "update")
    ).toEqual({ cover_file_id: "f1", cover_alt: "Alt" })
  })

  it("очищено: обновление → явные null, создание — поля не включаются", () => {
    expect(utils.mediaPairPatch(null, keys, "update")).toEqual({
      cover_file_id: null,
      cover_alt: null,
    })
    expect(utils.mediaPairPatch(null, keys, "create")).toEqual({})
  })
})

describe("seoFromForm / seoToForm", () => {
  it("пустая форма → {} (SEO нет); robots-true не пишутся (значение по умолчанию)", () => {
    const body = utils.seoFromForm(utils.EMPTY_SEO_FORM)
    expect(body).toEqual({})
  })

  it("robots-false и заполненные поля сериализуются; og — парой", () => {
    const body = utils.seoFromForm({
      metaTitle: " Заголовок ",
      metaDescription: "Описание",
      h1: "",
      canonicalUrl: "/delivery",
      robotsIndex: false,
      robotsFollow: true,
      og: { fileId: "f1", url: "http://x/og.png", alt: "OG" },
    })
    expect(body).toEqual({
      metaTitle: "Заголовок",
      metaDescription: "Описание",
      canonicalUrl: "/delivery",
      robotsIndex: false,
      ogFileId: "f1",
      ogFileAlt: "OG",
    })
  })

  it("seoToForm восстанавливает форму, включая og URL из параметра", () => {
    const form = utils.seoToForm(
      { metaTitle: "T", ogFileId: "f1", ogFileAlt: "A" },
      "http://x/og.png"
    )
    expect(form.og).toEqual({ fileId: "f1", url: "http://x/og.png", alt: "A" })
    expect(form.robotsIndex).toBe(true)
    const withoutOg = utils.seoToForm({ robotsIndex: false })
    expect(withoutOg.og).toBeNull()
    expect(withoutOg.robotsIndex).toBe(false)
  })
})

describe("materialBaseBody: страницы/новости", () => {
  it("опубликованный материал: published_at не отправляется (семантика первой публикации)", () => {
    const body = utils.materialBaseBody(
      {
        title: " Доставка ",
        slug: " dostavka ",
        body: "## Текст",
        publishedAt: "2026-11-15T10:00",
        seo: utils.EMPTY_SEO_FORM,
      },
      true
    )
    expect(body.published_at).toBeUndefined()
    expect(body.slug).toBe("dostavka")
    expect(body.title).toBe("Доставка")
  })

  it("черновик с датой → UTC; без даты → поле не отправляется (снятие дату не сбрасывает)", () => {
    const form = {
      title: "Доставка",
      slug: "dostavka",
      body: "Т",
      publishedAt: "2026-11-15T10:00",
      seo: utils.EMPTY_SEO_FORM,
    }
    expect(utils.materialBaseBody(form, false).published_at).toBe(
      new Date("2026-11-15T10:00").toISOString()
    )
    expect(utils.materialBaseBody({ ...form, publishedAt: "" }, false).published_at).toBeUndefined()
  })
})

// ── Шаблоны страниц (этап 7.9) ──────────────────────────────────────────────

describe("pageBody: сериализация template в тело страницы (7.9)", () => {
  const makePageForm = () => ({
    title: "Доставка",
    slug: "dostavka",
    body: "## Текст",
    publishedAt: "",
    template: "sidebar",
    seo: { ...utils.EMPTY_SEO_FORM },
  })

  it("создание: явный выбор template отправляется; пустая строка — нет (сервер даст default)", () => {
    expect(utils.pageBody(makePageForm(), false).template).toBe("sidebar")
    expect(utils.pageBody({ ...makePageForm(), template: "" }, false).template).toBeUndefined()
  })

  it("обновление: template отправляется только при изменении от исходного значения", () => {
    // Не изменился — не отправляется (в том числе недоступный шаблон:
    // правка остальных полей страницы остается возможной).
    expect(utils.pageBody(makePageForm(), false, "sidebar").template).toBeUndefined()
    expect(
      utils.pageBody({ ...makePageForm(), template: "showrooms" }, false, "showrooms").template
    ).toBeUndefined()
    // Изменился — отправляется.
    expect(utils.pageBody(makePageForm(), false, "default").template).toBe("sidebar")
    expect(utils.pageBody({ ...makePageForm(), template: "landing" }, false, "sidebar").template).toBe(
      "landing"
    )
  })

  it("isUnavailablePageTemplate: недоступен только непустой идентификатор вне реестра", () => {
    expect(utils.isUnavailablePageTemplate("showrooms", ["default", "sidebar"])).toBe(true)
    expect(utils.isUnavailablePageTemplate("sidebar", ["default", "sidebar"])).toBe(false)
    expect(utils.isUnavailablePageTemplate("", ["default"])).toBe(false)
    expect(utils.isUnavailablePageTemplate("default", new Set(["default"]))).toBe(false)
    expect(utils.isUnavailablePageTemplate("x", new Set(["default"]))).toBe(true)
  })
})

describe("newsExtras: анонс, рубрика, обложка", () => {
  const base = {
    excerpt: " Анонс ",
    categoryId: "cat-1",
    cover: { fileId: "f1", url: "http://x/c.png", alt: "Обложка" },
  }

  it("создание: пустые поля не включаются", () => {
    const body = utils.newsExtrasCreateBody({
      ...base,
      excerpt: "",
      categoryId: "",
      cover: null,
    })
    expect(body).toEqual({})
  })

  it("обновление: пустые анонс/рубрика/обложка — явный null («очистить»)", () => {
    const body = utils.newsExtrasUpdateBody({
      ...base,
      excerpt: "",
      categoryId: "",
      cover: null,
    })
    expect(body).toEqual({ excerpt: null, category_id: null, cover_file_id: null, cover_alt: null })
  })

  it("обновление с обложкой — пара file_id+alt", () => {
    const body = utils.newsExtrasUpdateBody(base)
    expect(body.cover_file_id).toBe("f1")
    expect(body.cover_alt).toBe("Обложка")
  })
})

describe("bannerCreateBody / bannerUpdateBody", () => {
  const form = {
    title: "Акция",
    slug: "akciya",
    image: { fileId: "f1", url: "http://x/i.png", alt: "Баннер" },
    mobileImage: null,
    text: "Текст",
    linkUrl: "/catalog",
    linkLabel: "Вперед",
    placement: "home-top",
    sortOrder: "5",
    startsAt: "2026-12-01T00:00",
    endsAt: "",
    isActive: true,
  }

  it("создание: расписание без окончания — только starts_at, порядок числом", () => {
    const body = utils.bannerCreateBody(form)
    expect(body.starts_at).toBe(new Date("2026-12-01T00:00").toISOString())
    expect(body.ends_at).toBeUndefined()
    expect(body.sort_order).toBe(5)
    expect(body.image_file_id).toBe("f1")
    expect(body.mobile_image_file_id).toBeUndefined()
  })

  it("обновление: очищенные текст/ссылка/расписание — явный null", () => {
    const body = utils.bannerUpdateBody({
      ...form,
      title: "",
      text: "",
      linkUrl: "",
      linkLabel: "",
      startsAt: "",
      endsAt: "",
    })
    expect(body.title).toBeNull()
    expect(body.text).toBeNull()
    expect(body.link_url).toBeNull()
    expect(body.link_label).toBeNull()
    expect(body.starts_at).toBeNull()
    expect(body.ends_at).toBeNull()
    expect(body.image_file_id).toBe("f1")
  })
})

describe("heroBody / blocksBody: главная страница", () => {
  it("пустой hero → {}", () => {
    expect(utils.heroBody(utils.EMPTY_HERO)).toEqual({})
  })

  it("hero сериализует только заполненные поля, изображение — парой", () => {
    expect(
      utils.heroBody({
        title: "Demo",
        subtitle: "",
        image: { fileId: "f1", url: "http://x/h.png", alt: "Hero" },
        ctaUrl: "/catalog",
        ctaLabel: " В каталог ",
      })
    ).toEqual({
      title: "Demo",
      imageFileId: "f1",
      imageAlt: "Hero",
      ctaUrl: "/catalog",
      ctaLabel: "В каталог",
    })
  })

  it("блоки трех типов сериализуются в закрытый контракт", () => {
    const blocks = utils.blocksBody([
      { uid: "1", type: "text", heading: "Заголовок", text: "Текст", image: null, url: "", caption: "", label: "", note: "" },
      { uid: "2", type: "image", heading: "", text: "", image: { fileId: "f1", url: "http://x/i.png", alt: "Img" }, url: "/catalog", caption: "Подпись", label: "", note: "" },
      { uid: "3", type: "link", heading: "", text: "", image: null, url: "/news", caption: "", label: "Новости", note: "Примечание" },
    ])
    expect(blocks).toEqual([
      { type: "text", heading: "Заголовок", text: "Текст" },
      { type: "image", imageFileId: "f1", imageAlt: "Img", url: "/catalog", caption: "Подпись" },
      { type: "link", label: "Новости", url: "/news", note: "Примечание" },
    ])
  })
})

describe("siteSettingsBody: настройки сайта", () => {
  it("пустая форма — очистка: медиа null, hours null, контакты/legal/seo пустые объекты", () => {
    const body = utils.siteSettingsBody(utils.EMPTY_SITE_SETTINGS)
    expect(body).toEqual({
      logo_file_id: null,
      logo_alt: null,
      favicon_file_id: null,
      favicon_alt: null,
      contacts: {},
      hours: null,
      socials: [],
      legal: {},
      seo: {},
    })
  })

  it("заполненные поля сериализуются; соцсети без пары platform+url отфильтровываются", () => {
    const body = utils.siteSettingsBody({
      logo: { fileId: "l1", url: "http://x/l.png", alt: "Логотип" },
      favicon: null,
      phone: "+7 000",
      email: "info@example.com",
      address: "Адрес",
      hours: "10:00–20:00",
      socials: [
        { platform: "telegram", url: "https://t.me/example" },
        { platform: "", url: "https://t.me/empty-platform" },
        { platform: "vk", url: "" },
      ],
      legalName: "ООО «Ромашка»",
      legalAddress: "",
      inn: "00000",
      legalNote: "",
      seoTitleTemplate: "%s — Demo Store",
      seoDescription: "Описание",
      seoOg: { fileId: "og1", url: "http://x/og.png", alt: "OG" },
    })
    expect(body.logo_file_id).toBe("l1")
    expect(body.logo_alt).toBe("Логотип")
    expect(body.favicon_file_id).toBeNull()
    expect(body.contacts).toEqual({ phone: "+7 000", email: "info@example.com", address: "Адрес" })
    expect(body.hours).toBe("10:00–20:00")
    expect(body.socials).toEqual([{ platform: "telegram", url: "https://t.me/example" }])
    expect(body.legal).toEqual({ legalName: "ООО «Ромашка»", inn: "00000" })
    expect(body.seo).toEqual({
      metaTitleTemplate: "%s — Demo Store",
      metaDescription: "Описание",
      ogFileId: "og1",
      ogFileAlt: "OG",
    })
  })
})
