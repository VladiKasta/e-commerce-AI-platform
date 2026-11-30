import { MedusaError, MedusaService } from "@medusajs/framework/utils"
import type { ZodType } from "@medusajs/framework/zod"

import {
  Banner,
  ContentHome,
  ContentNews,
  ContentPage,
  NavigationItem,
  NewsCategory,
  SiteSettings,
} from "./models"
import {
  CONTENT_HOME_ID,
  SITE_SETTINGS_ID,
} from "./models"
import {
  assertNavigationParent,
  createBannerSchema,
  createContentNewsSchema,
  createContentPageSchema,
  contentHomeSchema,
  navigationItemSchema,
  newsCategorySchema,
  siteSettingsSchema,
  updateBannerSchema,
  updateContentNewsSchema,
  updateContentPageSchema,
} from "./utils/validation"

/**
 * Сервис Content Module (этап 7.4, решение №47).
 *
 * MedusaService генерирует CRUD для каждой модели (createContentPages,
 * updateContentNews, deleteBanners, retrieveBanner, listNavigationItems, ...)
 * — они НЕ дублируются. Ниже — только бизнес-операции:
 *
 * - валидируемые обертки создания/обновления (zod-схемы utils/validation —
 *   те же переиспользуются Admin API этапа 7.5): slug (kebab-case, без
 *   зарезервированных), безопасные URL, Markdown без сырого HTML, типизированные
 *   JSON-контракты, расписание баннеров;
 * - публикация/снятие с публикации: published_at фиксируется ПЕРВОЙ публикацией,
 *   не сбрасывается снятием и не меняется при повторной публикации/правках
 *   (обновляется только updated_at);
 * - singleton-сущности (главная, настройки сайта): фиксированный первичный
 *   ключ — единственность гарантирует БД, upsert идемпотентен;
 * - навигация: максимум один уровень вложенности, родитель из того же меню,
 *   удаление родителя с детьми запрещено;
 * - удаление непустой категории новостей запрещено (черновики тоже считаются).
 *
 * Правка опубликованного материала применяется сразу (продуктовое решение
 * этапа 7.4; предупреждение в Admin UI — 7.7).
 */
class ContentModuleService extends MedusaService({
  ContentPage,
  ContentNews,
  NewsCategory,
  Banner,
  ContentHome,
  NavigationItem,
  SiteSettings,
}) {
  /** Дружелюбная проверка уникальности slug (БД дублирует ограничением). */
  private async assertSlugFree(
    list: (filter: Record<string, unknown>) => Promise<Array<{ id: string; slug: string }>>,
    slug: string,
    exceptId?: string
  ): Promise<void> {
    const existing = await list({ slug } as Record<string, unknown>)
    if (existing.some((row) => row.id !== exceptId)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `slug "${slug}" уже занят`)
    }
  }

  private parseOrThrow<T>(schema: ZodType<T>, input: unknown, entity: string): T {
    const result = schema.safeParse(input)
    if (!result.success) {
      const first = result.error.issues[0]
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `${entity}: ${first?.path?.join(".") ?? ""} ${first?.message ?? "некорректные данные"}`
      )
    }
    return result.data
  }

  // ── Информационные страницы ────────────────────────────────────────────────

  async createPage(input: Record<string, unknown>): Promise<unknown> {
    const data = this.parseOrThrow(createContentPageSchema, input, "Страница")
    await this.assertSlugFree(
      (filter) => this.listContentPages(filter as never),
      data.slug
    )
    return this.createContentPages([data] as never)
  }

  async updatePage(id: string, input: Record<string, unknown>): Promise<unknown> {
    const data = this.parseOrThrow(updateContentPageSchema, input, "Страница")
    if (data.slug !== undefined) {
      await this.assertSlugFree((filter) => this.listContentPages(filter as never), data.slug, id)
    }
    return this.updateContentPages({ id, ...data } as never)
  }

  // ── Новости ────────────────────────────────────────────────────────────────

  async createNews(input: Record<string, unknown>): Promise<unknown> {
    const data = this.parseOrThrow(createContentNewsSchema, input, "Новость")
    await this.assertSlugFree((filter) => this.listContentNews(filter as never), data.slug)
    if (data.category_id !== undefined) {
      await this.retrieveNewsCategory(data.category_id)
    }
    return this.createContentNews([data] as never)
  }

  async updateNews(id: string, input: Record<string, unknown>): Promise<unknown> {
    const data = this.parseOrThrow(updateContentNewsSchema, input, "Новость")
    if (data.slug !== undefined) {
      await this.assertSlugFree((filter) => this.listContentNews(filter as never), data.slug, id)
    }
    if (data.category_id !== undefined && data.category_id !== null) {
      await this.retrieveNewsCategory(data.category_id)
    }
    return this.updateContentNews({ id, ...data } as never)
  }

  // ── Категории новостей ─────────────────────────────────────────────────────

  async createNewsCategory(input: Record<string, unknown>): Promise<unknown> {
    const data = this.parseOrThrow(newsCategorySchema, input, "Категория новостей")
    if (data.slug !== undefined) {
      await this.assertSlugFree((filter) => this.listNewsCategories(filter as never), data.slug)
    }
    return this.createNewsCategories([data] as never)
  }

  async updateNewsCategory(id: string, input: Record<string, unknown>): Promise<unknown> {
    const data = this.parseOrThrow(newsCategorySchema, input, "Категория новостей")
    if (data.slug !== undefined) {
      await this.assertSlugFree((filter) => this.listNewsCategories(filter as never), data.slug, id)
    }
    return this.updateNewsCategories({ id, ...data } as never)
  }

  /** Удаление категории запрещено, пока в ней есть новости (в любом статусе). */
  async deleteNewsCategory(id: string): Promise<void> {
    const news = await this.listContentNews({ category_id: id } as never)
    if (news.length > 0) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Категория содержит новости (${news.length}) — сначала удалите или перенесите их`
      )
    }
    await this.deleteNewsCategories(id)
  }

  // ── Публикация (страницы и новости) ────────────────────────────────────────

  /**
   * Опубликовать материал. published_at фиксируется первой публикацией и
   * дальше не меняется (редактирование опубликованного меняет только
   * updated_at; повторная публикация после снятия сохраняет исходную дату).
   */
  private async publishEntity(
    retrieve: (id: string) => Promise<Record<string, unknown>>,
    update: (data: Record<string, unknown>) => Promise<unknown>,
    id: string
  ): Promise<unknown> {
    const current = await retrieve(id)
    if (current.status === "published") {
      return current
    }
    return update({
      id,
      status: "published",
      published_at: current.published_at ?? new Date(),
    })
  }

  async publishContentPage(id: string): Promise<unknown> {
    return this.publishEntity(
      (entityId) => this.retrieveContentPage(entityId) as Promise<Record<string, unknown>>,
      (data) => this.updateContentPages(data as never),
      id
    )
  }

  async unpublishContentPage(id: string): Promise<unknown> {
    await this.retrieveContentPage(id)
    return this.updateContentPages({ id, status: "draft" } as never)
  }

  async publishContentNews(id: string): Promise<unknown> {
    return this.publishEntity(
      (entityId) => this.retrieveContentNews(entityId) as Promise<Record<string, unknown>>,
      (data) => this.updateContentNews(data as never),
      id
    )
  }

  async unpublishContentNews(id: string): Promise<unknown> {
    await this.retrieveContentNews(id)
    return this.updateContentNews({ id, status: "draft" } as never)
  }

  // ── Баннеры ───────────────────────────────────────────────────────────────

  async createBanner(input: Record<string, unknown>): Promise<unknown> {
    const data = this.parseOrThrow(createBannerSchema, input, "Баннер")
    await this.assertSlugFree((filter) => this.listBanners(filter as never), data.slug)
    return this.createBanners([data] as never)
  }

  async updateBanner(id: string, input: Record<string, unknown>): Promise<unknown> {
    const data = this.parseOrThrow(updateBannerSchema, input, "Баннер")
    if (data.slug !== undefined) {
      await this.assertSlugFree((filter) => this.listBanners(filter as never), data.slug, id)
    }
    return this.updateBanners({ id, ...data } as never)
  }

  // ── Главная страница (singleton) ──────────────────────────────────────────

  async getHome(): Promise<unknown> {
    const [home] = await this.listContentHomes({ id: CONTENT_HOME_ID } as never)
    return home ?? null
  }

  async upsertHome(input: Record<string, unknown>): Promise<unknown> {
    const data = this.parseOrThrow(contentHomeSchema, input, "Главная страница")
    const existing = await this.getHome()
    if (existing === null) {
      return this.createContentHomes([{ id: CONTENT_HOME_ID, ...data }] as never)
    }
    return this.updateContentHomes({ id: CONTENT_HOME_ID, ...data } as never)
  }

  // ── Настройки сайта (singleton) ────────────────────────────────────────────

  async getSiteSettings(): Promise<unknown> {
    const [settings] = await this.listSiteSettings({ id: SITE_SETTINGS_ID } as never)
    return settings ?? null
  }

  async upsertSiteSettings(input: Record<string, unknown>): Promise<unknown> {
    const data = this.parseOrThrow(siteSettingsSchema, input, "Настройки сайта")
    const existing = await this.getSiteSettings()
    if (existing === null) {
      return this.createSiteSettings([{ id: SITE_SETTINGS_ID, ...data }] as never)
    }
    return this.updateSiteSettings({ id: SITE_SETTINGS_ID, ...data } as never)
  }

  // ── Навигация ──────────────────────────────────────────────────────────────

  async createNavigationItem(input: Record<string, unknown>): Promise<unknown> {
    const data = this.parseOrThrow(navigationItemSchema, input, "Пункт навигации")
    if (data.parent_id !== undefined) {
      const parent = await this.retrieveNavigationItem(data.parent_id)
      const problem = assertNavigationParent(
        { location: parent.location as string, parent_id: (parent.parent_id as string | null) ?? null },
        data.location
      )
      if (problem !== null) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, `Пункт навигации: ${problem}`)
      }
    }
    return this.createNavigationItems([data] as never)
  }

  async updateNavigationItem(id: string, input: Record<string, unknown>): Promise<unknown> {
    const data = this.parseOrThrow(navigationItemSchema, input, "Пункт навигации")
    if (data.parent_id !== undefined) {
      if (data.parent_id === id) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, "Пункт навигации не может быть родителем себя")
      }
      const parent = await this.retrieveNavigationItem(data.parent_id)
      const problem = assertNavigationParent(
        { location: parent.location as string, parent_id: (parent.parent_id as string | null) ?? null },
        data.location
      )
      if (problem !== null) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, `Пункт навигации: ${problem}`)
      }
    }
    return this.updateNavigationItems({ id, ...data } as never)
  }

  /** Удаление пункта с подпунктами запрещено (сначала удалите/перенесите их). */
  async deleteNavigationItem(id: string): Promise<void> {
    const children = await this.listNavigationItems({ parent_id: id } as never)
    if (children.length > 0) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Пункт навигации содержит подпункты (${children.length})`
      )
    }
    await this.deleteNavigationItems(id)
  }

  /**
   * Дерево навигации меню (детерминированно: sort_order ASC, id ASC);
   * visibleOnly=true — только видимые пункты (публичная выборка 7.5).
   */
  async listNavigation(
    location: string,
    options?: { visibleOnly?: boolean }
  ): Promise<Array<Record<string, unknown>>> {
    const filter: Record<string, unknown> = { location }
    if (options?.visibleOnly === true) {
      filter.is_visible = true
    }
    const rows = (await this.listNavigationItems({
      ...filter,
      order: { sort_order: "ASC", id: "ASC" },
    } as never)) as Array<Record<string, unknown>>

    const byId = new Map<string, Record<string, unknown>>()
    for (const row of rows) {
      byId.set(row.id as string, { ...row, children: [] })
    }
    const roots: Array<Record<string, unknown>> = []
    for (const node of byId.values()) {
      const parentId = node.parent_id as string | null
      const parent = parentId !== null ? byId.get(parentId) : undefined
      if (parent !== undefined && parent !== node) {
        ;(parent.children as Array<Record<string, unknown>>).push(node)
      } else {
        roots.push(node)
      }
    }
    return roots
  }
}

export default ContentModuleService
