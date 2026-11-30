import { readFile } from "node:fs/promises"
import path from "node:path"

import { uploadFilesWorkflow } from "@medusajs/medusa/core-flows"

import { CONTENT_MODULE } from "../modules/content"

/**
 * Идемпотентный seed информационного контента (этап 7.4, решение №47).
 *
 * Демо-набор соответствует локальному источнику 7.2 (storefront/content/**):
 * 5 страниц, 2 категории, 3 опубликованные новости + 1 черновик, 2 баннера,
 * главная + демонстрационные меню шапки/подвала и настройки сайта.
 *
 * Правила идемпотентности:
 * - запись ищется по slug (или singleton существует) → пропуск, правки
 *   редактора никогда не перезаписываются;
 * - медиа загружаются через штатный File Module (uploadFilesWorkflow) только
 *   при создании записей — существующий контент не тянет повторную загрузку;
 * - механизм синхронизации файлов и БД не создается (по условию этапа).
 *
 * Юридические тексты — демонстрационные шаблоны (не юридические документы).
 */

type Logger = { info: (message: string) => void; warn: (message: string) => void }

type UploadedFile = { id: string; url: string }

/** Минимальная типизация контейнера Medusa (резолв сервисов и workflow). */
interface Container {
  resolve: <T = unknown>(key: string) => T
}

interface SeedArgs {
  container: Container
}

/**
 * MedusaService.create* возвращает МАССИВ для массива входных записей
 * (контракт @medusajs/utils MedusaService, подтверрен живой пробой
 * этапа 7.9): у массива нет поля .id, и приведение `(x as {id}).id`
 * молча давало undefined — из-за этого seed-подпункты навигации
 * создавались БЕЗ parent_id (повторявшаяся «потеря» вложенности 7.7/7.8;
 * первопричина найдена и закрыта этапом 7.9 §15).
 */
function firstRecord<T>(value: unknown): T {
  return (Array.isArray(value) ? value[0] : value) as T
}

const MEDIA_DIR = path.join(__dirname, "seed-content-media")

async function uploadMedia(
  container: Container,
  fileName: string,
  cache: Map<string, UploadedFile>
): Promise<UploadedFile> {
  const cached = cache.get(fileName)
  if (cached) {
    return cached
  }
  const content = await readFile(path.join(MEDIA_DIR, fileName))
  const runUpload = uploadFilesWorkflow as unknown as (c: unknown) => {
    run: (input: unknown) => Promise<{ result: UploadedFile[] }>
  }
  const { result } = await runUpload(container).run({
    input: {
      files: [
        {
          filename: fileName,
          mimeType: "image/svg+xml",
          content: content.toString("base64"),
          access: "public",
        },
      ],
    },
  })
  const file = result[0]
  cache.set(fileName, file)
  return file
}

interface ContentService {
  listContentPages(filter: Record<string, unknown>): Promise<Array<{ id: string; slug: string }>>
  listNewsCategories(filter: Record<string, unknown>): Promise<Array<{ id: string; slug: string }>>
  listContentNews(filter: Record<string, unknown>): Promise<Array<{ id: string; slug: string }>>
  listBanners(filter: Record<string, unknown>): Promise<Array<{ id: string; slug: string }>>
  listNavigationItems(filter: Record<string, unknown>): Promise<Array<{ id: string }>>
  getHome(): Promise<unknown>
  getSiteSettings(): Promise<unknown>
  createPage(input: Record<string, unknown>): Promise<unknown>
  createNews(input: Record<string, unknown>): Promise<unknown>
  createNewsCategory(input: Record<string, unknown>): Promise<unknown>
  createBanner(input: Record<string, unknown>): Promise<unknown>
  createNavigationItem(input: Record<string, unknown>): Promise<unknown>
  upsertHome(input: Record<string, unknown>): Promise<unknown>
  upsertSiteSettings(input: Record<string, unknown>): Promise<unknown>
}

export async function seedContent(args: SeedArgs & { container: unknown; logger: Logger }): Promise<void> {
  const { logger } = args
  const container = args.container as Container
  const contentService = container.resolve(CONTENT_MODULE) as ContentService
  const media = new Map<string, UploadedFile>()
  const created: string[] = []

  const exists = async (
    list: (filter: Record<string, unknown>) => Promise<Array<{ slug: string }>>,
    slug: string
  ): Promise<boolean> => (await list({ slug })).length > 0

  // ── Категории новостей ──────────────────────────────────────────────────
  const categories: Array<Record<string, unknown>> = [
    { slug: "company", title: "Компания", rank: 1 },
    { slug: "promotions", title: "Акции и события", rank: 2 },
  ]
  for (const category of categories) {
    if (await exists((f) => contentService.listNewsCategories(f), category.slug as string)) continue
    await contentService.createNewsCategory(category)
    created.push(`категория ${String(category.slug)}`)
  }

  // ── Информационные страницы (Markdown из демо-набора 7.2) ────────────────
  const pages: Array<Record<string, unknown>> = [
    {
      slug: "about",
      title: "О компании",
      published_at: "2026-11-01T00:00:00.000Z",
      status: "published",
      seo: {
        metaTitle: "О компании — Demo Store",
        metaDescription:
          "Demo Store — демонстрационный интернет-магазин на Medusa v2 и Nuxt 4. История магазина, команда и принципы работы.",
      },
      body: "## О магазине\n\n**Demo Store** — демонстрационный интернет-магазин, собранный на eCommerce Starter Kit: коммерческий бэкенд Medusa v2, SSR-витрина Nuxt 4 и вся инфраструктура в Docker.\n\nЭтот сайт — витрина типового старта: здесь работают каталог с характеристиками, полнотекстовый поиск, корзина, оформление заказа, авторизация покупателя и email-уведомления.\n\n## Принципы работы\n\n- **Быстрая доставка** — три способа, включая экспресс по Москве.\n- **Прозрачные цены** — стоимость доставки рассчитывается сервером до оформления.\n- **Удобный возврат** — заявку можно оформить из личного кабинета.\n\n## Контакты\n\nНаписать нам, позвонить или приехать — все способы связи собраны на странице [«Контакты»](/contacts).",
    },
    {
      slug: "contacts",
      title: "Контакты",
      published_at: "2026-11-01T00:00:00.000Z",
      status: "published",
      seo: {
        metaTitle: "Контакты — Demo Store",
        metaDescription: "Адрес, телефон, email и график работы демонстрационного магазина Demo Store.",
      },
      body: "## Как с нами связаться\n\n- **Адрес магазина:** г. Москва, демонстрационный адрес, ул. Примерная, 1\n- **Телефон:** +7 (000) 000-00-00\n- **Email:** info@example.com\n- **График работы:** ежедневно с 10:00 до 20:00\n\n## Самовывоз\n\nЗаказ можно забрать самостоятельно из демонстрационной точки в Москве — способ доставки «Самовывоз из магазина» доступен при оформлении и стоит 0 ₽. Условия — на странице [«Доставка»](/delivery).",
    },
    {
      slug: "delivery",
      title: "Доставка",
      published_at: "2026-11-05T00:00:00.000Z",
      status: "published",
      // Демонстрация шаблонов страниц (7.9): зеркалирует frontmatter
      // локального демо-набора (storefront/content/pages/delivery.md).
      template: "sidebar",
      seo: {
        metaTitle: "Доставка и самовывоз — Demo Store",
        metaDescription:
          "Способы доставки Demo Store: самовывоз из Москвы, курьерская доставка, экспресс. Бесплатная доставка от 5000 ₽.",
      },
      body: "## Способы доставки\n\n| Способ | Срок | Стоимость |\n|---|---|---|\n| Самовывоз из магазина | сегодня | 0 ₽ |\n| Стандартная доставка | 2–3 дня | 500 ₽, бесплатно от 5000 ₽ |\n| Экспресс-доставка | в день заказа | 990 ₽ |\n\n## Самовывоз\n\nДоступен для адресов в Москве. Заказ можно забрать из демонстрационной точки после подтверждения готовности — мы отправим email со статусом заказа.\n\n## Стандартная и экспресс-доставка\n\nКурьерская доставка работает по России, экспресс — по Москве. Стоимость рассчитывается автоматически при оформлении.\n\n**Бесплатно от 5000 ₽** — при сумме заказа от 5000 ₽ стандартная доставка стоит 0 ₽.\n\n## Отслеживание\n\nПосле отгрузки заказа мы отправим email с трек-номером, а статус доставки будет виден в [личном кабинете](/account).",
    },
    {
      slug: "payment",
      title: "Оплата",
      published_at: "2026-11-05T00:00:00.000Z",
      status: "published",
      seo: {
        metaTitle: "Способы оплаты — Demo Store",
        metaDescription:
          "Оплата при получении наличными или картой, а также онлайн-оплата в демо-режиме Starter Kit.",
      },
      body: "## Оплата при получении\n\nОсновной способ оплаты в Starter Kit — наличными или картой курьеру при получении заказа. Платеж фиксируется администратором магазина после передачи товара, до этого заказ находится в статусе «ожидает оплаты».\n\n## Онлайн-оплата (демо-режим)\n\nВ демонстрационном окружении доступна тестовая онлайн-оплата: она имитирует платежный шлюз и позволяет проверить полный цикл — от выбора способа на странице оформления до подтверждения заказа.\n\n> Тестовый онлайн-платеж работает только в dev-окружении и не подключается к реальным платежным системам. Прием реальных онлайн-платежей появляется после интеграции провайдера по документации Starter Kit.\n\n## Возврат средств\n\nЕсли товар не подошел, оформите возврат из личного кабинета или по телефону. Деньги возвращаются тем же способом, которым была произведена оплата.",
    },
    {
      slug: "privacy",
      title: "Политика конфиденциальности",
      published_at: "2026-11-01T00:00:00.000Z",
      status: "published",
      template: "full-width",
      seo: {
        metaTitle: "Политика конфиденциальности — Demo Store",
        metaDescription: "Демонстрационный шаблон политики обработки персональных данных интернет-магазина.",
      },
      body: "> **Демонстрационный шаблон.** Этот текст — образец информационной страницы Starter Kit, а не юридический документ. Перед запуском магазина замените его политикой, подготовленной юристом с учетом требований применимого законодательства.\n\n## 1. Общие положения\n\nНастоящая Политика описывает, как демонстрационный магазин обрабатывает персональные данные посетителей. В демонстрационном окружении данные не передаются третьим лицам.\n\n## 2. Какие данные обрабатываются\n\n- имя и контактные данные, указанные при оформлении заказа;\n- адрес доставки;\n- email, указанный при регистрации.\n\n## 3. Хранение и защита\n\nДанные хранятся в базе данных магазина; доступ имеют только администраторы. Реальные платежные данные не обрабатываются и не хранятся.",
    },
  ]
  for (const page of pages) {
    if (await exists((f) => contentService.listContentPages(f), page.slug as string)) continue
    await contentService.createPage(page)
    created.push(`страница ${String(page.slug)}`)
  }

  // ── Новости ──────────────────────────────────────────────────────────────
  const categoryIdBySlug = new Map<string, string>()
  for (const category of await contentService.listNewsCategories({})) {
    categoryIdBySlug.set(category.slug, category.id)
  }

  const coverFile = await uploadMedia(container, "news-black-friday-cover.svg", media)
  const news: Array<Record<string, unknown>> = [
    {
      slug: "zapustili-ekspress-dostavku",
      title: "Запустили экспресс-доставку по Москве",
      excerpt: "Новый способ доставки: заказ привозим в течение дня за 990 ₽.",
      category_id: categoryIdBySlug.get("company"),
      published_at: "2026-11-12T10:00:00.000Z",
      status: "published",
      body: "Мы добавили в оформление заказа третий способ доставки — **экспресс по Москве за 990 ₽**.\n\n## Что нужно знать\n\n- заказы, оформленные до 15:00, доставляем в тот же день;\n- экспресс доступен для адресов в Москве;\n- сумма доставки рассчитывается автоматически при оформлении.\n\n## Другие способы\n\nВ магазине также работают самовывоз за 0 ₽ и стандартная курьерская доставка за 500 ₽ — она бесплатна при заказе от 5000 ₽.",
    },
    {
      slug: "obnovlenie-demo-kataloga-zimney-kollekcii",
      title: "Обновление демо-каталога: зимняя коллекция",
      excerpt: "В демонстрационном каталоге появились новые товары зимней коллекции.",
      category_id: categoryIdBySlug.get("promotions"),
      published_at: "2026-11-04T10:00:00.000Z",
      status: "published",
      body: "В демо-каталоге Demo Store появились обновленные товары: hoodie, футболки и стикеры с новыми характеристиками — цветами и размерами.\n\n## Каталог и поиск\n\n- товары [каталога](/catalog) поддерживают фильтрацию по характеристикам;\n- полнотекстовый поиск ищет по названиям и артикулам, включая опечатки;\n- карточка товара показывает рассчитанную цену региона и наличие по вариантам.",
    },
    {
      slug: "chernaya-pyatnitsa-v-demo-store",
      title: "Черная пятница в Demo Store",
      excerpt: "Скидки до 40% на весь демо-каталог, бесплатная доставка от 5000 ₽ и экспресс по Москве.",
      category_id: categoryIdBySlug.get("promotions"),
      cover_file_id: coverFile.id,
      cover_alt: "Обложка новости про акцию Черная пятница в Demo Store",
      published_at: "2026-11-24T09:00:00.000Z",
      status: "published",
      seo: {
        metaTitle: "Черная пятница в Demo Store — скидки до 40%",
        metaDescription:
          "Акция Черная пятница в демонстрационном магазине: скидки до 40%, бесплатная стандартная доставка от 5000 ₽.",
      },
      body: "С 24 по 30 ноября в Demo Store проходит акция **«Черная пятница»**: скидки до 40% на весь демонстрационный каталог.\n\n## Что действует в акции\n\n- скидки до 40% на демо-товары каталога;\n- бесплатная стандартная доставка при заказе от 5000 ₽;\n- экспресс-доставка по Москве за 990 ₽ — в день заказа.\n\n## Как заказать\n\nВыберите товары в [каталоге](/catalog), добавьте их в корзину и оформите заказ с доставкой или самовывозом. Скидки применяются автоматически.",
    },
    {
      slug: "gastrofestival-v-magazine",
      title: "Гастрофестиваль в магазине",
      excerpt: "Пример черновика: новость не опубликована, витрина ее не показывает.",
      category_id: categoryIdBySlug.get("promotions"),
      published_at: "2026-12-20T09:00:00.000Z",
      status: "draft",
      body: "Этот документ — пример черновика. Витрина его не показывает: ни в списке новостей, ни по прямой ссылке.\n\nКогда черновик готов к публикации, опубликуйте его (статус `published`).",
    },
  ]
  for (const item of news) {
    if (await exists((f) => contentService.listContentNews(f), item.slug as string)) continue
    await contentService.createNews(item)
    created.push(`новость ${String(item.slug)}`)
  }

  // ── Баннеры ──────────────────────────────────────────────────────────────
  const bannerBlackFriday = await uploadMedia(container, "banner-black-friday.svg", media)
  const bannerExpress = await uploadMedia(container, "banner-express.svg", media)
  const banners: Array<Record<string, unknown>> = [
    {
      slug: "black-friday",
      title: "Черная пятница: скидки до 40%",
      image_file_id: bannerBlackFriday.id,
      image_alt: "Баннер акции Черная пятница в Demo Store",
      link_url: "/news/chernaya-pyatnitsa-v-demo-store",
      link_label: "Смотреть акцию",
      placement: "home-top",
      sort_order: 1,
      starts_at: "2026-11-24T00:00:00.000Z",
      ends_at: "2026-12-01T00:00:00.000Z",
    },
    {
      slug: "express-delivery",
      title: "Экспресс-доставка по Москве за 990 ₽",
      image_file_id: bannerExpress.id,
      image_alt: "Баннер экспресс-доставки Demo Store",
      link_url: "/delivery",
      link_label: "Условия доставки",
      placement: "home-top",
      sort_order: 2,
    },
  ]
  for (const banner of banners) {
    if (await exists((f) => contentService.listBanners(f), banner.slug as string)) continue
    await contentService.createBanner(banner)
    created.push(`баннер ${String(banner.slug)}`)
  }

  // ── Главная страница (singleton: создается один раз) ─────────────────────
  if ((await contentService.getHome()) === null) {
    const heroImage = await uploadMedia(container, "hero-main.svg", media)
    await contentService.upsertHome({
      hero: {
        title: "Demo Store",
        subtitle: "Демонстрационный интернет-магазин на Medusa v2 и Nuxt 4",
        imageFileId: heroImage.id,
        imageAlt: "Баннер главной страницы Demo Store",
        ctaUrl: "/catalog",
        ctaLabel: "Перейти в каталог",
      },
      blocks: [
        {
          type: "text",
          heading: "О магазине",
          text: "Starter Kit с готовым коммерческим бэкендом, SSR-витриной и инфраструктурой в Docker. [Подробнее о проекте](/about).",
        },
        {
          type: "text",
          heading: "Доставка и оплата",
          text: "Самовывоз, курьерская и экспресс-доставка; оплата при получении. [Условия доставки](/delivery), [способы оплаты](/payment).",
        },
        {
          type: "link",
          label: "Новости магазина",
          url: "/news",
          note: "Акции, обновления и события",
        },
      ],
    })
    created.push("главная страница")
  }

  // ── Настройки сайта (singleton: создаются один раз) ──────────────────────
  if ((await contentService.getSiteSettings()) === null) {
    const logo = await uploadMedia(container, "hero-main.svg", media)
    await contentService.upsertSiteSettings({
      logo_file_id: logo.id,
      logo_alt: "Логотип Demo Store",
      contacts: {
        phone: "+7 (000) 000-00-00",
        email: "info@example.com",
        address: "г. Москва, ул. Примерная, 1",
      },
      hours: "Ежедневно с 10:00 до 20:00",
      socials: [{ platform: "telegram", url: "https://t.me/example" }],
      legal: {
        legalName: "ООО «Ромашка» (демо)",
        legalAddress: "г. Москва, ул. Примерная, 1 (демонстрационный адрес)",
        inn: "0000000000 (демо)",
        note: "Демонстрационные реквизиты Starter Kit — замените данными вашего магазина.",
      },
      seo: {
        metaTitleTemplate: "%s — Demo Store",
        metaDescription: "Демонстрационный интернет-магазин на eCommerce Starter Kit.",
      },
    })
    created.push("настройки сайта")
  }

  // ── Навигация (демонстрационные меню; только если меню пустое) ────────────
  if ((await contentService.listNavigationItems({ location: "header" })).length === 0) {
    const deliveryPayment = firstRecord<{ id: string }>(
      await contentService.createNavigationItem({
        location: "header",
        label: "Доставка и оплата",
        url: "/delivery",
        sort_order: 20,
      })
    )
    await contentService.createNavigationItem({
      location: "header",
      label: "Доставка",
      url: "/delivery",
      sort_order: 21,
      parent_id: deliveryPayment.id,
    })
    await contentService.createNavigationItem({
      location: "header",
      label: "Оплата",
      url: "/payment",
      sort_order: 22,
      parent_id: deliveryPayment.id,
    })
    await contentService.createNavigationItem({ location: "header", label: "Каталог", url: "/catalog", sort_order: 10 })
    await contentService.createNavigationItem({ location: "header", label: "Новости", url: "/news", sort_order: 30 })
    await contentService.createNavigationItem({ location: "header", label: "Контакты", url: "/contacts", sort_order: 40 })
    created.push("меню шапки")
  }

  if ((await contentService.listNavigationItems({ location: "footer" })).length === 0) {
    const info = firstRecord<{ id: string }>(
      await contentService.createNavigationItem({
        location: "footer",
        label: "Информация",
        url: "/about",
        sort_order: 10,
      })
    )
    await contentService.createNavigationItem({
      location: "footer",
      label: "О компании",
      url: "/about",
      sort_order: 11,
      parent_id: info.id,
    })
    await contentService.createNavigationItem({
      location: "footer",
      label: "Политика конфиденциальности",
      url: "/privacy",
      sort_order: 12,
      parent_id: info.id,
    })
    await contentService.createNavigationItem({ location: "footer", label: "Каталог", url: "/catalog", sort_order: 20 })
    created.push("меню подвала")
  }

  if (created.length > 0) {
    logger.info(`[seed] Демо-контент создан: ${created.join(", ")}`)
  } else {
    logger.info("[seed] Демо-контент уже существует — seed контента пропущен (идемпотентно)")
  }
}
