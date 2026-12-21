import { ensureActiveAdmin } from "./middlewares/active-admin"
import { limitFormSubmission, limitReviewSubmission } from "./middlewares/auth-rate-limit"
import {
  authenticate,
  defineMiddlewares,
  validateAndTransformBody,
  validateAndTransformQuery,
} from "@medusajs/framework/http"
import {
  AdminAddAttributeOptions,
  AdminCreateCatalogAttribute,
  AdminDeleteProductAttributeValuesParams,
  AdminListCatalogAttributesParams,
  AdminSetAttributeCategories,
  AdminSetProductAttributeValues,
  AdminUpdateAttributeOption,
  AdminUpdateCatalogAttribute,
} from "./admin/catalog-attributes/validators"
import {
  AdminCreateBanner,
  AdminCreateContentNews,
  AdminCreateContentPage,
  AdminCreateNavigationItem,
  AdminListBannersParams,
  AdminListContentNewsParams,
  AdminListContentPagesParams,
  AdminListNavigationItemsParams,
  AdminListNewsCategoriesParams,
  AdminUpdateBanner,
  AdminUpdateContentNews,
  AdminUpdateContentPage,
  AdminUpdateNavigationItem,
  AdminUpsertHome,
  AdminUpsertNewsCategory,
  AdminUpsertSiteSettings,
} from "./admin/content/validators"
import {
  StoreListBannersParams,
  StoreListContentNewsParams,
  StoreListContentPagesParams,
} from "./store/content/validators"
import { serializeCartCompletion } from "./middlewares/cart-completion"
import { guardCartAccess, guardCartClaim } from "./middlewares/cart-access"
import {
  ensureOrderAccess,
  ensureTransferInitiator,
} from "./middlewares/order-access"
import {
  guardPaymentCollectionCreate,
  guardPaymentProviderPolicy,
  guardPaymentSessionsAccess,
} from "./middlewares/payment-access"
import { sanitizeStoreOrderFulfillments } from "./middlewares/order-fulfillment-sanitize"
import {
  limitLogin,
  limitRegister,
  limitReset,
  limitUpdate,
  limitTransferRequest,
} from "./middlewares/auth-rate-limit"
import { protectUploads } from "./middlewares/upload-protection"
import { guardUploadDelete } from "./middlewares/upload-delete-guard"
import { validateSeoMetadata } from "./middlewares/seo-metadata"

/**
 * Валидация Admin API характеристик каталога — штатные middleware
 * Medusa (те же, что использует ядро для /admin/*): zod-схемы из
 * src/api/admin/catalog-attributes/validators.ts.
 *
 * Авторизация на эти маршруты НЕ настраивается отдельно: Medusa применяет
 * authenticate("user") ко всем путям /admin/* автоматически.
 */
export default defineMiddlewares({
  routes: [
    { matcher: "/admin/{*splat}", middlewares: [authenticate("user", ["session", "bearer", "api-key"], { allowUnauthenticated: true, allowUnregistered: true }), ensureActiveAdmin] },
    { methods: ["POST"], matcher: "/admin/notifications/feed/delete", bodyParser: { sizeLimit: "1kb" }, middlewares: [authenticate("user", ["session", "bearer"])] },
    { methods: ["POST"], matcher: "/admin/backups", bodyParser: { sizeLimit: "1kb" }, middlewares: [] },
    { methods: ["POST"], matcher: "/store/products/:id/reviews", bodyParser: { sizeLimit: "16kb" }, middlewares: [authenticate("customer", ["session", "bearer"]), limitReviewSubmission] },
    { methods: ["POST"], matcher: "/store/forms/:slug/submissions", bodyParser: { sizeLimit: "29mb" }, middlewares: [limitFormSubmission] },
    // Этап 4.5: сериализация завершения корзины — транзакционный
    // advisory-лок Locking Module (locking-postgres) на весь запрос
    // к ШТАТНОМУ маршруту complete. Два одновременных complete одной
    // корзины не создают дублирующих заказов (см. middleware для деталей).
    {
      methods: ["POST"],
      matcher: "/store/carts/:id/complete",
      middlewares: [serializeCartCompletion],
    },
    // Этап 5.2.1: защита корзин покупателей. Гостевые корзины работают по
    // модели Medusa (id = секрет); авторизованная корзина доступна только
    // владельцу — чтение/изменение/завершение чужой дают контролируемый
    // 404 (неотличимый от несуществующей корзины). Claim проверяет
    // принадлежность ПОД тем же advisory-локом, что и complete (4.5),
    // и повторяет проверку после захвата лока: конкурентные claim/claim
    // и claim/complete сериализуются, повторный claim своей корзины
    // идемпотентен, присвоение чужой — 404.
    {
      matcher: "/store/carts/:id/{*splat}",
      middlewares: [guardCartAccess],
    },
    // Явный базовый путь (на случай, если {*splat} не покрывает `/store/carts/:id`
    // без вложенности): дублирование middleware безвредно — проверка идемпотентна.
    {
      matcher: "/store/carts/:id",
      middlewares: [guardCartAccess],
    },
    {
      methods: ["POST"],
      matcher: "/store/carts/:id/customer",
      middlewares: [guardCartClaim],
    },
    // Этап 5.2.1: защита заказов (по официальному гайду Medusa
    // «Restrict Order Retrieval»): authenticate с allowUnauthenticated
    // заполняет auth_context, когда credentials есть, а доступ решает
    // ensureOrderAccess — свои заказы по авторизации; гостевой заказ —
    // только по подтвержденному праву (заголовок x-cart-id c id корзины
    // заказа, link order_cart); прочие запросы — контролируемый 404 без
    // раскрытия данных. Гостевой checkout не затрагивается: complete
    // возвращает заказ напрямую (proof нужен только для повторного
    // чтения GET /store/orders/:id).
    {
      method: ["GET"],
      matcher: "/store/orders/:id",
      middlewares: [
        authenticate("customer", ["session", "bearer"], {
          allowUnauthenticated: true,
        }),
        ensureOrderAccess,
        // Этап 6.5: relation fulfillments штатного Store API содержит
        // внутренние поля (data провайдера, id администраторов,
        // location_id — находка 6.4.1 №2, живая проба 6.5) — вырезаем
        // все, кроме разрешенных покупателю (allowlist).
        sanitizeStoreOrderFulfillments,
      ],
    },
    // Этап 6.5: тот же allowlist для списка заказов (fields=+fulfillments
    // разрешен и на list-маршруте ядра).
    {
      methods: ["GET"],
      matcher: "/store/orders",
      middlewares: [sanitizeStoreOrderFulfillments],
    },
    // Этап 6.4.1: собственный read-only маршрут отслеживания отгрузок
    // (GET /store/orders/:id/tracking) защищается ТЕМ ЖЕ guard-ом 5.2.1 —
    // без нового механизма авторизации. Матчер маршрута ядра
    // /store/orders/:id не покрывает вложенный путь (Express-паттерн
    // точный), поэтому право доступа регистрируется отдельной записью;
    // правила идентичны GET /store/orders/:id (владелец по JWT/сессии,
    // гость — по proof x-cart-id, отказы — 404, знание fulfillment_id
    // права не дает, cart_id в URL не передается).
    {
      methods: ["GET"],
      matcher: "/store/orders/:id/tracking",
      middlewares: [
        authenticate("customer", ["session", "bearer"], {
          allowUnauthenticated: true,
        }),
        ensureOrderAccess,
      ],
    },
    // Этап 5.2.2: распределенный rate limiting защищаемых маршрутов
    // (механизм и ограничения — решение №38 в docs/PROGRESS.md). Порядок:
    // лимит применяется ДО аутентификации и ДО guard-ов 5.2.1 —
    // отказ одинаков для любых идентификаторов (перечисление email
    // невозможно) и не расходует ресурсы штатных обработчиков.
    {
      methods: ["POST"],
      matcher: "/auth/customer/emailpass",
      middlewares: [limitLogin],
    },
    {
      methods: ["POST"],
      matcher: "/auth/customer/emailpass/register",
      middlewares: [limitRegister],
    },
    {
      methods: ["POST"],
      matcher: "/auth/customer/emailpass/reset-password",
      middlewares: [limitReset],
    },
    {
      methods: ["POST"],
      matcher: "/auth/customer/emailpass/update",
      middlewares: [limitUpdate],
    },
    {
      methods: ["POST"],
      matcher: "/store/orders/:id/transfer/request",
      middlewares: [limitTransferRequest, ensureTransferInitiator],
    },
    {
      methods: ["POST"],
      matcher: "/store/orders/:id/transfer/cancel",
      middlewares: [ensureTransferInitiator],
    },
    // Этап 5.3.1: защита платежных коллекций и сессий (закрывает находку
    // 5.3 — маршруты ядра не проверяли владельца корзины). Право на
    // коллекцию наследуется от права на её корзину (link
    // cart_payment_collection, Query API): гостевая корзина работает по
    // модели Medusa (id = секрет, гостевой checkout без регрессий),
    // авторизованная — только владелец; посторонним и неавторизованным —
    // контролируемый 404 без раскрытия суммы. Не затрагивает Admin API,
    // внутренние workflows ядра и будущие webhook-маршруты провайдеров.
    {
      methods: ["POST"],
      matcher: "/store/payment-collections",
      middlewares: [guardPaymentCollectionCreate],
    },
    {
      methods: ["POST"],
      matcher: "/store/payment-collections/:id/payment-sessions",
      // Этап 6.2: первой проверяется политика выбора провайдера
      // (production-запрет фиктивных способов — решение №41), затем
      // доступ владельца (5.3.1).
      middlewares: [guardPaymentProviderPolicy, guardPaymentSessionsAccess],
    },
    {
      methods: ["POST"],
      matcher: "/store/payment-collections/:id/payment-sessions/:session_id",
      middlewares: [guardPaymentSessionsAccess],
    },
    // Характеристики: список / создание / редактирование
    {
      methods: ["GET"],
      matcher: "/admin/catalog-attributes",
      middlewares: [validateAndTransformQuery(AdminListCatalogAttributesParams, {})],
    },
    {
      methods: ["POST"],
      matcher: "/admin/catalog-attributes",
      middlewares: [validateAndTransformBody(AdminCreateCatalogAttribute)],
    },
    {
      methods: ["POST"],
      matcher: "/admin/catalog-attributes/:id",
      middlewares: [validateAndTransformBody(AdminUpdateCatalogAttribute)],
    },

    // Допустимые значения характеристик
    {
      methods: ["POST"],
      matcher: "/admin/catalog-attributes/:id/options",
      middlewares: [validateAndTransformBody(AdminAddAttributeOptions)],
    },
    {
      methods: ["POST"],
      matcher: "/admin/catalog-attributes/:id/options/:option_id",
      middlewares: [validateAndTransformBody(AdminUpdateAttributeOption)],
    },

    // Привязки характеристик к категориям
    {
      methods: ["POST"],
      matcher: "/admin/catalog-attributes/:id/categories",
      middlewares: [validateAndTransformBody(AdminSetAttributeCategories)],
    },

    // Значения характеристик товара
    {
      methods: ["POST"],
      matcher: "/admin/products/:id/attribute-values",
      middlewares: [validateAndTransformBody(AdminSetProductAttributeValues)],
    },
    {
      methods: ["DELETE"],
      matcher: "/admin/products/:id/attribute-values",
      middlewares: [
        validateAndTransformQuery(AdminDeleteProductAttributeValuesParams, {}),
      ],
    },
    // ── Этап 7.5: Admin API Content Module (валидация — те же zod-схемы,
    // что применяет сервис модуля при записи; авторизация — штатная для
    // всех /admin/*). Схемы query строгие: неизвестные параметры → 400.
    {
      methods: ["GET"],
      matcher: "/admin/content/pages",
      middlewares: [validateAndTransformQuery(AdminListContentPagesParams, {})],
    },
    {
      methods: ["POST"],
      matcher: "/admin/content/pages",
      middlewares: [validateAndTransformBody(AdminCreateContentPage)],
    },
    {
      methods: ["POST"],
      matcher: "/admin/content/pages/:id",
      middlewares: [validateAndTransformBody(AdminUpdateContentPage)],
    },
    {
      methods: ["GET"],
      matcher: "/admin/content/news",
      middlewares: [validateAndTransformQuery(AdminListContentNewsParams, {})],
    },
    {
      methods: ["POST"],
      matcher: "/admin/content/news",
      middlewares: [validateAndTransformBody(AdminCreateContentNews)],
    },
    {
      methods: ["POST"],
      matcher: "/admin/content/news/:id",
      middlewares: [validateAndTransformBody(AdminUpdateContentNews)],
    },
    {
      methods: ["GET"],
      matcher: "/admin/content/news-categories",
      middlewares: [validateAndTransformQuery(AdminListNewsCategoriesParams, {})],
    },
    {
      methods: ["POST"],
      matcher: "/admin/content/news-categories",
      middlewares: [validateAndTransformBody(AdminUpsertNewsCategory)],
    },
    {
      methods: ["POST"],
      matcher: "/admin/content/news-categories/:id",
      middlewares: [validateAndTransformBody(AdminUpsertNewsCategory)],
    },
    {
      methods: ["GET"],
      matcher: "/admin/content/banners",
      middlewares: [validateAndTransformQuery(AdminListBannersParams, {})],
    },
    {
      methods: ["POST"],
      matcher: "/admin/content/banners",
      middlewares: [validateAndTransformBody(AdminCreateBanner)],
    },
    {
      methods: ["POST"],
      matcher: "/admin/content/banners/:id",
      middlewares: [validateAndTransformBody(AdminUpdateBanner)],
    },
    {
      methods: ["POST"],
      matcher: "/admin/content/home",
      middlewares: [validateAndTransformBody(AdminUpsertHome)],
    },
    {
      methods: ["GET"],
      matcher: "/admin/content/navigation",
      middlewares: [validateAndTransformQuery(AdminListNavigationItemsParams, {})],
    },
    {
      methods: ["POST"],
      matcher: "/admin/content/navigation",
      middlewares: [validateAndTransformBody(AdminCreateNavigationItem)],
    },
    {
      methods: ["POST"],
      matcher: "/admin/content/navigation/:id",
      middlewares: [validateAndTransformBody(AdminUpdateNavigationItem)],
    },
    {
      methods: ["POST"],
      matcher: "/admin/content/site-settings",
      middlewares: [validateAndTransformBody(AdminUpsertSiteSettings)],
    },
    // ── Этап 7.6: защита штатного Upload API (middleware на маршрутах
    // ядра, само ядро не изменяется). POST — серверная проверка файлов
    // (размер/количество/magic bytes/SVG/имя) ДО записи в File Module:
    // ядро 2.23 не проверяет ни MIME, ни содержимое (TODO FileModuleService).
    // DELETE — guard удаления: файл, используемый контентом Content Module,
    // не удаляется (409 с перечнем мест использования).
    {
      methods: ["POST"],
      matcher: "/admin/uploads",
      middlewares: [protectUploads],
    },
    {
      methods: ["DELETE"],
      matcher: "/admin/uploads/:id",
      middlewares: [guardUploadDelete],
    },
    // ── Этап 8.2 (решение №49): серверная валидация `metadata.seo`
    // коммерческих сущностей на ШТАТНЫХ маршрутах записи товара/
    // категории/коллекции (ядро не изменяется; параллельный CRUD не
    // создается). Проектные middleware выполняются ПОСЛЕ штатной
    // авторизации и zod-валидации тела. Правила: `seo`-объект — строгая
    // commerceSeoSchema (общие поля contentSeoSchema 7.5 + seoText/
    // seoTextPosition) + существование ogFileId в File Module; `""`/
    // null — штатные операции удаления/очистки; чужие ключи metadata и
    // `metadata: null`/`{}` не блокируются (штатный MetadataForm,
    // сторонние расширения — риски Р1/Р7 docs/seo.md §14).
    // Матчер `/admin/products/:id` покрывает и `/admin/products/batch`
    // (batch-тело разбирается коллектором; дубль запуска идемпотентен),
    // и `/admin/products/import` (multipart без metadata — пропуск).
    {
      methods: ["POST"],
      matcher: "/admin/products",
      middlewares: [validateSeoMetadata],
    },
    {
      methods: ["POST"],
      matcher: "/admin/products/:id",
      middlewares: [validateSeoMetadata],
    },
    {
      methods: ["POST"],
      matcher: "/admin/products/batch",
      middlewares: [validateSeoMetadata],
    },
    {
      methods: ["POST"],
      matcher: "/admin/product-categories",
      middlewares: [validateSeoMetadata],
    },
    {
      methods: ["POST"],
      matcher: "/admin/product-categories/:id",
      middlewares: [validateSeoMetadata],
    },
    {
      methods: ["POST"],
      matcher: "/admin/collections",
      middlewares: [validateSeoMetadata],
    },
    {
      methods: ["POST"],
      matcher: "/admin/collections/:id",
      middlewares: [validateSeoMetadata],
    },
    // Этап 7.5: Store API контента — строгие query-схемы (неизвестные
    // параметры → 400; фильтр публикации не параметризуется вовсе).
    // Publishable API key проверяется глобальным middleware Medusa
    // на всем пространстве /store/*.
    {
      methods: ["GET"],
      matcher: "/store/content/pages",
      middlewares: [validateAndTransformQuery(StoreListContentPagesParams, {})],
    },
    {
      methods: ["GET"],
      matcher: "/store/content/news",
      middlewares: [validateAndTransformQuery(StoreListContentNewsParams, {})],
    },
    {
      methods: ["GET"],
      matcher: "/store/content/banners",
      middlewares: [validateAndTransformQuery(StoreListBannersParams, {})],
    },
  ],
})
