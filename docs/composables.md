# Composables витрины

Документация composables storefront (этап 2). Общие принципы:

- все composables SSR-совместимы: состояние — через `useState` (сериализуется в payload), никаких глобальных синглтонов с пользовательским состоянием;
- серверные секреты не используются; браузеру доступны только `runtimeConfig.public` и publishable API key;
- composables не зависят от UI-библиотек.

> **Контракты composables этапа 9** (`useAuth`, `useCustomer`, `useOrders`, `useOrderTracking`, `useCart`, `useCheckout`, `usePayment`, `useShipping`) зафиксированы приемками этапов 5.4 и 6.6 — см. раздел [«Контракты composables этапа 9»](#контракты-composables-этапа-9-зафиксированы) ниже; детальные контракты — [docs/auth.md](auth.md), раздел «Контракты composables этапа 9», и [docs/shipping.md](shipping.md), раздел «Требования к будущим composables этапа 9». **Контракты контент-composables** (`useContent`, `useNews`, `useBanners`, `useHomeContent`, `useNavigation`, `useSiteSettings`, `useSeoContent`) зафиксированы этапом 7.8 — см. раздел [«Контракты контент-composables этапа 9 (зафиксированы этапом 7.8)»](#контракты-контент-composables-этапа-9-зафиксированы-этапом-78) ниже. **Коммерческие SEO-composables** (`useStoreSeo` + расширение `useSeoContent`) зафиксированы этапом 8.4 — см. раздел [«Контракты коммерческих SEO-composables (зафиксированы этапом 8.4)»](#контракты-коммерческих-seo-composables-зафиксированы-этапом-84). Реализация — этап 9 (не раньше); на этапах 4–8 composables корзины/checkout/платежей/доставки/заказов/контента не реализуются (Backend First, Frontend Last).

---

## Контракты composables этапа 9 (зафиксированы)

Зафиксированы приемкой 5.4 (`useAuth`/`useCustomer`/`useOrders`/`useCart`/`useCheckout`/`usePayment` — [docs/auth.md](auth.md)) и приемкой 6.6 (`useShipping`/`useOrderTracking` — [docs/shipping.md](shipping.md); сводка ниже). Витрина реализует их на этапе 9; сейчас это **требования к будущему коду, не существующий API**. Разработчик витрины не добавляет собственных методов в обход этих контрактов без фиксации в PROGRESS.md.

### Общие требования (все composables этапа 9)

- **Транспорт**: существующий Commerce Client ([docs/commerce-client.md](commerce-client.md)) + серверный Nitro BFF для операций с credentials ([docs/auth.md](auth.md), раздел «Серверное хранение credentials»); все ошибки нормализуются в `CommerceError` (`statusCode`, `code`, `message`).
- **Секреты — только на сервере**: JWT, session cookie, `cart_id` — httpOnly-cookie/серверная сессия Nuxt; никогда — localStorage, URL, `useState`/payload SSR. Пароли не сохраняются ни в каком виде.
- **SSR-совместимость**: реактивное состояние — через `useState`; в состоянии нет секретов (после payload-сериализации их видеть нельзя).
- **Суммы, итоги, наличие — только серверные**: composables не принимают и не кэшируют клиентские цены как источник истины; после каждой операции корзины состояние перечитывается.
- **Ошибки доступа**: 404 на защищенных ресурсах — ожидаемый кейс «нет доступа/не существует» (не ошибка сервера, без раскрытия деталей); 401 на `/store/orders` — кейс «гость»; 429 — временный (окно истечет, показать ожидание по `Retry-After`).

### Сводный реестр (методы, вход/выход, ключевые ограничения)

| Composable | Методы (зафиксированная поверхность) | Вход → выход | Ключевые ограничения и безопасность |
|---|---|---|---|
| **`useAuth()`** | `register` (два шага), `login`, `logout`, `refresh`, реактивные `loggedIn`/`customer` | `{email, password}` → серверная сессия; `me` через `useCustomer` | credentials — только через BFF; JWT/session — HttpOnly; вход не различает несуществующий email (401 одинаков) |
| **`useCustomer()`** | `me()`, `update(profile)`, адреса: `list`/`create`/`update`/`remove` + дефолты | профиль → `{customer}`; адреса → `{addresses}` | только свои данные (API фильтрует сам); email не редактируется (400) — поле в UI не предлагать |
| **`useCart()`** | `getOrCreate()`, `updateContact(email, address)`, `addItem(variantId, qty)`, `updateItem(lineId, qty)`, `removeItem(lineId)`, `promotions(apply/remove)`, `claim()` | операции корзины → актуальная `{cart}` с серверными totals | `cart_id` — только серверно; после claim — обновление владельца; конкурентное изменение не теряет позиции; подмена цен невозможна (сервер игнорирует) |
| **`useCheckout()`** | шаги: `email/адрес → доставка → payment collection/session → complete()`; блокировка повторной отправки complete; подтверждение заказа из ответа complete | complete → `{type:"order", order}` | email обязателен до complete (валидирует витрина, не сервер); payment collection — после финального состава корзины; после complete сохраненный `cart_id` заменяется; повторное чтение гостевого заказа — заголовок `x-cart-id` (серверно) |
| **`usePayment()`** | `providers(regionId)`, `select(providerId, data?)`, `status` платежа заказа | список региона → выбор сессии → `payment_status` заказа | только провайдеры региона (`GET /store/payment-providers`); `client_data` без секретов; COD `authorized` ≠ оплачено (не показывать «оплачено»); demo-pending → заказ `awaiting`; изменение состава корзины удаляет сессии — выбор заново |
| **`useShipping()`** | `options(cartId)`, `select(optionId)`; реактивные `shippingTotal`/`selectedOption` | `{shipping_options[]}` (id, name, amount, insufficient_inventory) → обновленная корзина | суммы — только серверные (`amount` игнорируется); опции с `insufficient_inventory: true` — недоступны; пустой список = доставка недоступна для адреса (сообщение, не падение); после операций корзины состояние перечитывается (метод мог быть пересчитан или удален ядром) |
| **`useOrders()`** | `list(limit, offset)`, `get(orderId)` | `{orders, count}` / `{order}` | только авторизованный покупатель (серверный фильтр); гостевые заказы в историю «не подтягиваются» — только штатный transfer; `payment_status`/`fulfillment_status` — из полей заказа |
| **`useOrderTracking()`** | `tracking(orderId)` | `{order_id, fulfillments[]}` (status, даты, items[], labels[]) | право доступа — то же, что `useOrders().get` (JWT владельца или серверный `x-cart-id` гостя); статус показывает поле `status` маршрута (витрина не вычисляет его сама); `tracking_url` кликабельна только при не-`null`; внутренние данные отгрузок маршрутом не возвращаются; контракт — [docs/shipping.md](shipping.md) |

Детали по каждому (реализуемые API-маршруты, тела, обработка ошибок) — [docs/auth.md](auth.md) и [docs/shipping.md](shipping.md); последовательность checkout — [docs/checkout.md](checkout.md).

## Контракты контент-composables этапа 9 (зафиксированы этапом 7.8)

Зафиксированы приемкой 7.8. Поверхность — тонкая: ВСЕ данные идут через серверный контракт `ContentSource` (`getContentSource()`; источники — `CONTENT_SOURCE=local|medusa`, [docs/content.md](content.md)); composables не знают, откуда пришел контент, и не реализуют собственных HTTP-запросов. Реализация — этап 9; сейчас это **требования к будущему коду, не существующий API**.

### Общие требования (все контент-composables)

- **Транспорт**: server-only `getContentSource()` (Nitro; приватный `runtimeConfig.contentSource`); SSR-выборка через `useAsyncData` — данные попадают в payload, после hydration повторных запросов нет; запросов из браузера к Store API контента нет (адрес Medusa внутренний, publishable key не расходуется на клиентский контент).
- **Состояния**: `data` (DTO | null), `pending`, `error` (сериализуемый снимок `ContentSourceError`: `kind` + безопасное сообщение); «пусто» — самостоятельное состояние (`data === null` или `items.length === 0`), не ошибка.
- **404-семантика**: `null` от источника = материала нет — страница отвечает 404 (createError), не является ошибкой источника.
- **503-семантика**: `ContentSourceError` `unavailable`/`timeout` → обязательный контент (страница, новость, главная) — `createError({ statusCode: 503, statusMessage: "content_unavailable" })`; необязательные блоки (баннеры, меню, настройки) — контролируемая деградация (блок скрыт, страница работает), ни в каком состоянии демонстрационный контент не подставляется.
- **Кеш**: composables кеша не добавляют — единственный уровень (Cache Module Medusa, TTL/инвалидация — [docs/content.md](content.md)); ключи `useAsyncData` включают slug/параметры.

| Composable | Назначение | Методы (вход → выход) | Ключевые контракты |
|---|---|---|---|
| **`useContent()`** | Информационные страницы | `getPage(slug)` → `{ page: ContentPage \| null, pending, error }`; `listPages({ limit?, offset? })` → `PaginatedContent<ContentPage>` | null → 404 маршрута; `body` рендерится ТОЛЬКО конвейером `renderMarkdown` (несанифицированный HTML в `v-html` не передается); SEO-поля (`seo.metaTitle/metaDescription/h1/ogImage/canonicalUrl/robots*`) — в `useSeoContent`; `template` страницы (этап 7.9 ✅ — аддитивное поле DTO обоих источников, всегда заполнено, `default` по умолчанию) читается из DTO без отдельного метода: витрина (этап 10) выбирает Vue-компонент по статической таблице соответствия, отсутствующий в сборке шаблон → `default` fallback ([docs/page-templates.md](page-templates.md)) |
| **`useNews()`** | Новости и рубрикатор | `getArticle(slug)` → `NewsArticle \| null`; `list({ limit?, offset?, category? })` → `PaginatedContent<NewsArticle>`; `categories()` → `NewsCategory[]` | null → 404; анонс при отсутствии `excerpt` — из `body` (клиентская обрезка до рендера); фильтр по slug скрытой рубрики легален (новости возвращаются, рубрика не раскрывается — семантика источника) |
| **`useBanners()`** | Баннеры слота | `list({ placement })` → `Banner[]` | необязательный блок: ошибки источника → деградация (пустой список), не 503; расписание/активность уже отфильтрованы источником; мобильное изображение — по media-query витрины |
| **`useHomeContent()`** | Контент главной | `get()` → `HomeContent \| null` | null → витрина показывает дефолтную главную без контентных блоков (не 404); блоки закрытого набора text/image/link рендерятся явно по `type` |
| **`useNavigation()`** | Меню шапки/подвала | `get(location: "header" \| "footer")` → `SiteNavigation \| null` | необязательный блок: null/ошибка → меню не выводится, страница работает; `children` — один уровень |
| **`useSiteSettings()`** | Глобальные настройки | `get()` → `SiteSettings \| null` | необязательный блок; отображаемое имя магазина — из `useStore()` (Store Module), не из настроек контента; `seo.metaTitleTemplate`/`metaDescription`/`ogImage` — наследуемые глобальные SEO-шаблоны |
| **`useSeoContent()`** | SEO-метаданные любой контентной страницы | `compose({ title?, seo?, global? })` → готовые мета (`useHead`): metaTitle (шаблон `%s` из настроек), metaDescription, h1, canonicalUrl, robots, OG-image | приоритет: индивидуальные `seo` записи → глобальные шаблоны настроек сайта; h1 отсутствует → название материала; контент коммерческих сущностей (этап 8, `metadata.seo`) — тем же composable по тому же формату |

### Пример использования (этап 9–10)

```vue
<script setup lang="ts">
// страница /pages/[slug].vue (универсальный маршрут — этап 10)
const { getPage } = useContent()
const { data: page, pending, error } = await getPage(route.params.slug)

if (error.value?.kind === "unavailable" || error.value?.kind === "timeout") {
  throw createError({ statusCode: 503, statusMessage: "content_unavailable" })
}
if (page.value === null) {
  throw createError({ statusCode: 404, statusMessage: "Страница не найдена" })
}
const { compose } = useSeoContent()
compose({ title: page.value.title, seo: page.value.seo })
// page.value.template — идентификатор шаблона отображения (7.9): выбор
// Vue-компонента — этап 10, статическая таблица + default fallback.
</script>

<template>
  <!-- body рендерится только безопасным конвейером (marked + sanitize-html) -->
  <div v-html="renderedBody" />
</template>
```

## Контракты коммерческих SEO-composables (зафиксированы этапом 8.4)

Зафиксированы приемкой 8.4 поверх маршрутов 100–102 ([docs/api.md](api.md), раздел «Публичный SEO API»). Витрина реализует их на этапе 9; сейчас это **требования к будущему коду, не существующий API**. Разработчик витрины не разбирает `metadata.seo` вручную и не запрашивает сырой metadata через штатные `fields` — только эти контракты.

### useStoreSeo()

**Назначение**: типизированная загрузка индивидуального SEO товара/категории/коллекции через allowlist-маршруты 8.4. Один composable на все три сущности — DTO идентичен (`CommerceSeo`, `storefront/shared/types/content.ts`), отдельные `useProductSeo`/`useCategorySeo`/`useCollectionSeo` не создаются (условие ROADMAP 8.4: отдельные composables — только если типизация DTO различается).

**Входные параметры**:

```ts
useStoreSeo().get(params: {
  entity: "product" | "category" | "collection"
  handle: string
}): Promise<{
  seo: CommerceSeo | null   // null = индивидуального SEO нет (200 от маршрута)
  notFound: boolean          // true = 404 маршрута (сущность недоступна/не существует)
  error: CommerceErrorData | null
}>
```

Источник данных — маршруты по `entity`: `product` → `GET /store/products/:handle/seo`, `category` → `GET /store/product-categories/:handle/seo`, `collection` → `GET /store/collections/:handle/seo` (тонкий вызов через Commerce Client/серверный Nitro по образцу контент-адаптера 7.8; publishable key добавляется транспортом).

**Возвращаемые типы и состояния**:

| Состояние | Признак | Реакция вызывающей страницы |
|---|---|---|
| есть SEO | `seo !== null` | поля используются в `compose` |
| нет SEO | `seo === null && !notFound` | не ошибка: `compose` строит мета из fallback-полей сущности |
| нет сущности | `notFound === true` | страница отвечает 404 (сущность недоступна по штатным правилам — маршрут 404 байт-в-байт как штатный Store API) |
| сбой запроса | `error !== null` | SEO-блок необязателен: контролируемая деградация (страница работает на fallback-полях; логировать), 503 не поднимается |

404 маршрута не означает «нет данных сущности» для страницы, которая уже загрузила сущность штатным Store API (маловероятная гонка публикации/снятия) — обрабатывается как `seo: null`, не как страница-404, если сама сущность доступна.

**SSR**: выборка через `useAsyncData` (ключ включает `entity`+`handle`), ответ попадает в payload, после hydration повторного запроса нет. Кеша сверх `useAsyncData` нет (этап 8.4: измерения необходимости не дали). **Обновление через Admin Widget отражается при следующем заходе/ SSR-рендере без переиндексации** — маршруты читают сущность, а не поисковый индекс.

**Поля `CommerceSeo`** (все опциональные; `ogFileId` наружу не отдается — только резолвнутый `ogImage: {url, alt}`): `metaTitle`, `metaDescription`, `h1`, `canonicalUrl` (проходит серверный allowlist URL), `robotsIndex`, `robotsFollow` (строгие boolean: **явный `false` ≠ отсутствие** — отсутствие означает «наследовать глобальное правило», логический OR для fallback запрещен), `seoText` (Markdown — рендер ТОЛЬКО конвейером `renderMarkdown`/sanitize-html 7.6, непроверенный HTML в `v-html` не передается), `seoTextPosition` (`"before" | "after"`, сервер материализует: отсутствие означает `after`).

### useSeoContent(): расширение на коммерческие сущности

`compose()` 7.8 расширяется входом коммерческой страницы (аддитивно, тот же формат контракта):

```ts
const { compose } = useSeoContent()
compose({
  title: product.title,                    // источник fallback: штатные поля сущности
  description: product.description,       // у коллекции поля нет → undefined
  seo: storeSeo.seo,                       // CommerceSeo | null из useStoreSeo()
  ogImageFallbacks: [product.thumbnail, product.images?.[0]?.url], // товар; категория/коллекция — []
  path: `/product/${product.handle}`,      // путь витрины для self-canonical
})
```

Fallback-цепочка (порядок 8.1, [docs/seo.md](seo.md) §9): индивидуальное `seo.*` → штатные поля сущности (`title`/`name`, `description`, `thumbnail`/`images` для товара) → глобальные шаблоны `useSiteSettings().seo` (`metaTitleTemplate` с `%s`, `metaDescription`, `ogImage`). metaTitle = `seo.metaTitle ?? title`; h1 = `seo.h1 ?? title`; metaDescription = `seo.metaDescription ?? description ?? siteSettings.seo.metaDescription`; OG-изображение = `seo.ogImage ?? первый доступный ogImageFallbacks ?? siteSettings.seo.ogImage`. **Boolean-поля robots fallback-ом не «лечатся»**: `robotsIndex: false` остается `false`; отсутствие → глобальное правило сайта (политика этапа 10).

**Граница ответственности backend/Nuxt SSR (зафиксирована 8.4)**: backend хранит и отдает данные, canonical из `Host`/`X-Forwarded-Host` не строится и не доверяется; **canonical URL формирует Nuxt SSR** из известного пути витрины: `seo.canonicalUrl` как есть (абсолютный http(s) или путь от корня), иначе self-canonical по `path` + публичному `NUXT_PUBLIC_SITE_URL`; query parameters, фильтры листингов и пагинация canonical-ом не каноникализируются (политика листингов — этап 10); `robotsIndex: false` → `noindex` в мету, на доступность маршрута не влияет. **Положение SEO-текста**: `seoTextPosition` (`before`/`after`, отсутствие = `after`) — рендеренный конвейером 7.6 блок размещается до/после основного содержимого сущности; сам блок — представление этапа 10.

**Обработка Markdown**: `seoText` хранится и передается как Markdown; единственный рендер-конвейер — `renderMarkdown` (marked + sanitize-html, 7.6), второй рендерер не создается; legacy-мусор сервер уже вырезает из выдачи (allowlist 8.4).

### Пример (этап 9–10)

```vue
<script setup lang="ts">
// страница /product/[handle].vue (этап 9–10)
const commerce = useCommerce()
const { data: productResponse } = await useAsyncData(
  `product-${route.params.handle}`,
  () => commerce.products.getByHandle(route.params.handle as string),
)
const product = productResponse.value?.products?.[0]
if (!product) throw createError({ statusCode: 404 })

const storeSeo = useStoreSeo()
const { seo } = await storeSeo.get({ entity: "product", handle: route.params.handle as string })

const { compose } = useSeoContent()
compose({
  title: product.title,
  description: product.description,
  seo,
  ogImageFallbacks: [product.thumbnail, product.images?.[0]?.url],
  path: `/product/${product.handle}`,
})
</script>
```

---

## useCommerce()

**Файл**: `storefront/app/composables/useCommerce.ts`

**Назначение**: единая точка доступа к типизированному Commerce Client (транспортный и интеграционный слой). Не содержит данных каталога, корзины или авторизации.

**Входные параметры**: нет.

**Возвращаемое значение**: `CommerceClient` (см. [docs/commerce-client.md](commerce-client.md)):

```ts
{
  products: {
    list(params?: CommerceProductListParams): Promise<HttpTypes.StoreProductListResponse>
    getById(id: string, params?: CommerceProductParams): Promise<HttpTypes.StoreProductResponse>
    getByHandle(handle: string, params?: CommerceProductParams): Promise<HttpTypes.StoreProduct | null>
  }
  categories: {
    list(params?): Promise<HttpTypes.StoreProductCategoryListResponse>
    getById(id, params?): Promise<HttpTypes.StoreProductCategoryResponse>
    getByHandle(handle, params?): Promise<HttpTypes.StoreProductCategory | null>
  }
  collections: {
    list(params?): Promise<HttpTypes.StoreCollectionListResponse>
    getById(id, params?): Promise<HttpTypes.StoreCollectionResponse>
  }
  regions: {
    list(params?): Promise<HttpTypes.StoreRegionListResponse>
    getById(id, params?): Promise<HttpTypes.StoreRegionResponse>
  }
}
```

**Используемые API-маршруты** (Medusa Store API): `/store/products`, `/store/products/:id`, `/store/product-categories`, `/store/product-categories/:id`, `/store/collections`, `/store/collections/:id`, `/store/regions`, `/store/regions/:id` — см. [docs/api.md](api.md).

### Параметры методов

Параметры каждого метода = официальные query-параметры Store API (типы `HttpTypes` из `@medusajs/types`) + транспортные опции:

| Опция | Тип | Описание |
|---|---|---|
| `signal` | `AbortSignal` | Отмена запроса вызывающим кодом |
| `timeoutMs` | `number` | Таймаут запроса; `0` — отключить |
| `headers` | `Record<string, string>` | Дополнительные заголовки |

Примеры query-параметров `products.list`: `limit`, `offset`, `order`, `handle`, `category_id`, `q`, `region_id`, `country_code`, `cart_id`, `fields`.

### TypeScript-типы

```ts
import type { CommerceClient } from "#shared/types/commerce"
import type { HttpTypes } from "@medusajs/types"

const commerce: CommerceClient = useCommerce()
const response: HttpTypes.StoreProductListResponse = await commerce.products.list({ limit: 6 })
const product: HttpTypes.StoreProduct | null = await commerce.products.getByHandle("hudi-polyarnoe")
```

### Особенности SSR

- Инстанс клиента кэшируется на `nuxtApp`: на сервере — один на запрос (нет утечек между пользователями), в браузере — один на приложение (пользовательского состояния нет).
- Серверные запросы идут по `runtimeConfig.medusaUrl` (внутренняя Docker-сеть), браузерные — по `runtimeConfig.public.medusaUrl`.
- Publishable API key добавляется SDK автоматически.

### Обработка ошибок

Любая ошибка методов — `CommerceError` (`name: "CommerceError"`, поля `statusCode`, `code`, `message`, `details`). Нормализация сетевых ошибок, таймаутов, HTTP-кодов и особенностей Medusa — внутри клиента (см. [commerce-client.md](commerce-client.md#обработка-ошибок)).

### Примеры

```vue
<script setup lang="ts">
import type { HttpTypes } from "@medusajs/types"

const commerce = useCommerce()

// Список товаров с рассчитанными ценами региона
const { data } = await useAsyncData(
  "products",
  () => commerce.products.list({ limit: 12, region_id: "reg_..." }),
)

// Товар по handle: null = не найден
const product = await commerce.products.getByHandle("futbolka-meduza")
</script>
```

---

## useStore()

**Файл**: `storefront/app/composables/useStore.ts`

**Назначение**: публичный контекст магазина — название, локаль, доступные регионы, текущий регион, валюта, форматирование цен. Предоставляет региональный контекст другим composables и страницам.

**Входные параметры**: нет.

**Возвращаемое значение** (`UseStoreReturn`):

| Свойство/метод | Тип | Описание |
|---|---|---|
| `storeName` | `ComputedRef<string>` | Название магазина (`runtimeConfig.public.storeName`) |
| `locale` | `ComputedRef<string>` | Локаль витрины (`storeLocale`, напр. `ru-RU`) |
| `currency` | `ComputedRef<string>` | Валюта текущего региона, fallback — `storeCurrency` |
| `region` | `ComputedRef<HttpTypes.StoreRegion \| null>` | Полный объект текущего региона |
| `regionId` | `Ref<string \| null>` | ID текущего региона |
| `regions` | `Ref<HttpTypes.StoreRegion[]>` | Все доступные регионы (после `initialize`) |
| `pending` | `Ref<boolean>` | Идет загрузка регионов |
| `error` | `Ref<CommerceErrorData \| null>` | Сериализуемый снимок ошибки инициализации |
| `initialize()` | `() => Promise<void>` | Загрузка регионов и выбор региона по умолчанию (идемпотентна) |
| `setRegion(id)` | `(regionId: string) => void` | Переключение текущего региона (только на существующий) |
| `formatPrice(amount, currencyCode?)` | `(amount: CommerceMoneyAmount \| null \| undefined, currencyCode?: string) => string` | Форматирование суммы Medusa через `Intl.NumberFormat` |

**Используемые API-маршруты**: `GET /store/regions` через `useCommerce().regions.list()`.

### Методы

**`initialize()`** — вызывается один раз в `app.vue` через `callOnce("store:initialize", ...)`:

- запрашивает регионы, сохраняет в `useState` (сериализуется в payload — повторного запроса после hydration нет);
- выбирает регион по умолчанию: сначала регион с валютой магазина (`storeCurrency`), иначе первый доступный. Идентификаторы регионов не хардкодятся;
- идемпотентен: повторный вызов при загруженных регионах — no-op;
- при ошибке записывает снимок в `error` (успешный результат при ошибке не возвращается).

**`setRegion(regionId)`** — переключает регион только на существующий ID; после переключения зависимые `useAsyncData` (с `watch: [regionId]`) перезапрашивают данные, цены пересчитываются.

**`formatPrice(amount, currencyCode?)`** — форматирует сумму в валюте текущего региона (или явно переданной). Суммы Medusa — основные единицы (1490 = 1490 ₽); `Intl.NumberFormat` с локалью `locale`; для целых сумм дробная часть не выводится; `null`/`undefined`/нечисло → «Цена не указана».

### TypeScript-типы

```ts
import type { HttpTypes } from "@medusajs/types"
import type { CommerceErrorData, CommerceMoneyAmount } from "#shared/types/commerce"

const {
  storeName,                      // ComputedRef<string>
  region,                         // ComputedRef<HttpTypes.StoreRegion | null>
  regionId,                       // Ref<string | null>
  regions,                        // Ref<HttpTypes.StoreRegion[]>
  pending,                        // Ref<boolean>
  error,                          // Ref<CommerceErrorData | null>
  initialize,                     // () => Promise<void>
  setRegion,                      // (id: string) => void
  formatPrice,                    // (amount: CommerceMoneyAmount | null | undefined, currencyCode?: string) => string
} = useStore()
```

### Особенности SSR

- Состояние (`regions`, `regionId`, `pending`, `error`) — `useState`: на сервере изолировано по запросу, после hydration восстановлено из payload без повторного запроса.
- `error` хранит сериализуемый снимок `CommerceErrorData` (не экземпляр Error) — безопасно передается через payload.

### Обработка ошибок

Ошибка загрузки регионов фиксируется в `error.value` и НЕ прерывает рендер: страницы продолжают работу без регионального контекста (цены не рассчитываются, выводится деградированный UI). Сообщение безопасно для пользователя.

### Примеры

```vue
<script setup lang="ts">
// app.vue — инициализация один раз за цикл SSR→hydration
const store = useStore()
await callOnce("store:initialize", () => store.initialize())
</script>
```

```vue
<script setup lang="ts">
// catalog.vue — региональный контекст для запроса товаров
const { regionId, currency, formatPrice } = useStore()
const commerce = useCommerce()

const { data } = await useAsyncData(
  "catalog-products",
  () => commerce.products.list({
    limit: 6,
    offset: 0,
    region_id: regionId.value ?? undefined, // рассчитанные цены
  }),
  { watch: [regionId] },                     // смена региона → перезапрос
)

const priceText = (product) => getProductPriceText(product, formatPrice, currency.value)
</script>
```

```vue
<script setup lang="ts">
// Вспомогательное: цена товара (app/utils/product-price.ts)
import type { HttpTypes } from "@medusajs/types"

const price = resolveProductPrice(product) // { minAmount, maxAmount, currencyCode }
const text = formatPrice(price.minAmount, price.currencyCode) // "1 490 ₽"
</script>
```

---

## Вспомогательные утилиты (auto-import из `app/utils`)

| Функция | Файл | Назначение |
|---|---|---|
| `formatPrice(amount, currency, locale)` | `app/utils/format-price.ts` | Форматирование суммы Medusa через `Intl.NumberFormat` |
| `resolveProductPrice(product, fallbackCurrency?)` | `app/utils/product-price.ts` | Разрешение цены: `calculated_price` → сырые `prices` по валюте → null |
| `getProductPriceText(product, formatPrice, currency)` | `app/utils/product-price.ts` | Готовый текст цены: «1 490 ₽» / «от 1 490 ₽» / «Цена не указана» |
