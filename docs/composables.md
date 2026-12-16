# Composables витрины

[Скачать PDF со всеми 32 примерами](storefront-composables-guide.pdf) · 14.12.2026 · Nuxt 4 / Vue 3 / TypeScript

## Содержание

**Клиент и магазин** — [useCommerce](#01-usecommerce), [useStore](#02-usestore)

**Товары и подборки** — [useProducts](#03-useproducts), [useProduct](#04-useproduct), [useProductVariants](#05-useproductvariants), [useCategories](#06-usecategories), [useCollections](#07-usecollections)

**Каталог и поиск** — [useCatalog](#08-usecatalog), [useFilters](#09-usefilters), [usePagination](#10-usepagination), [useSearch](#11-usesearch), [useSearchSuggestions](#12-usesearchsuggestions)

**Сессия и покупатель** — [useAuth](#13-useauth), [useCustomer](#14-usecustomer)

**Корзина и оформление** — [useCart](#15-usecart), [useShipping](#16-useshipping), [usePayment](#17-usepayment), [useCheckout](#18-usecheckout)

**Заказы** — [useOrders](#19-useorders), [useOrderTracking](#20-useordertracking)

**Контент** — [useContent](#21-usecontent), [useNews](#22-usenews), [useBanners](#23-usebanners), [useHomeContent](#24-usehomecontent), [useNavigation](#25-usenavigation), [useSiteSettings](#26-usesitesettings)

**Поисковая оптимизация** — [useStoreSeo](#27-usestoreseo), [useSeoContent](#28-useseocontent)

**Формы и отзывы** — [useForm](#29-useform), [useFormSubmission](#30-useformsubmission), [useProductReviews](#31-useproductreviews), [useProductReviewSubmission](#32-useproductreviewsubmission)

## Как читать справочник

**Где использовать код** — Каждый пример — отдельный фрагмент для `<script setup lang="ts">` с автоимпортами Nuxt. Подставьте реальные handle, slug, ID и коды полей. Создавайте composable в setup. Изменения данных запускайте из обработчика события и обрабатывайте отклонение Promise через try/catch.

**Аргументы и опции** — `R<T>` означает `MaybeRefOrGetter<T>` из Vue. Передавайте значение, ref или функцию чтения. Знак ? отмечает необязательный аргумент. Q означает CommerceQueryOptions с полями key?: string, lazy?: boolean и immediate?: boolean. При immediate: false запускайте загрузку через execute().

**Запросы к API и CMS** — `A<T>` означает `AsyncData<T | undefined, NuxtError<CommerceErrorData> | undefined>`. Для `C<T>` вместо CommerceErrorData используется ContentQueryError. Это сокращения справочника. Для SSR ожидайте запрос через await. Читайте data.value, pending.value, error.value. Для повтора вызовите await refresh().

**Пустой ответ и ошибка** — До получения ответа data.value может быть undefined. После успешного запроса вложенное поле может быть null или массив может оказаться пустым. Сначала проверьте error.value и pending.value. В скрипте обращайтесь к ref через .value, в шаблоне Vue разворачивает верхнеуровневые ref.

**Приватные данные** — В объектах действий pending содержит boolean, error содержит CommerceErrorData | null, refresh() возвращает `Promise<void>`. Отправка может отклонить Promise. Блокируйте повторное действие до завершения. Сессией управляет Nitro BFF. Не записывайте секреты в URL, ключ запроса или SSR payload.

**Где искать типы** — StoreProduct и другие типы Store* из Medusa приведены без префикса HttpTypes. Типы проекта находятся в storefront/shared/types, опции и функции в storefront/app. Точный тип вызова можно получить через `ReturnType<typeof useCart>`, а для загруженного результата через `Awaited<ReturnType<typeof useCatalog>>`.

[Общие типы](../storefront/shared/types/) · [Опции запросов](../storefront/app/utils/commerce-query.ts) · [Приватные данные](../storefront/shared/types/private-commerce.ts)

## Клиент и магазин

### 01 useCommerce

Получить публичный API-клиент · [Исходный код](../storefront/app/composables/useCommerce.ts)

`useCommerce()`

**Принимает**

Без аргументов. Клиент использует runtimeConfig и доступен в пределах Nuxt-приложения.

**Возвращает** · `ReturnType<typeof useCommerce>`

CommerceClient. Группы products, categories, collections, regions, catalog, search, forms, reviews, seo и redirects. Методы возвращают Promise. Например, regions.list(params?: CommerceRegionListParams) → `Promise<StoreRegionListResponse>`.

```ts
const api = useCommerce()
const { data } = await useAsyncData('regions-guide', () =>
  api.regions.list({ limit: 10 })
)
const names = computed(() => data.value?.regions.map(r => r.name) ?? [])
```

names.value имеет тип string[]. Используйте прямой вызов в обработчике или внутри загрузки Nuxt. Для SSR с передачей результата браузеру оберните запрос в useAsyncData.

[К содержанию](#содержание)

### 02 useStore

Выбрать регион и отформатировать цену · [Исходный код](../storefront/app/composables/useStore.ts)

`useStore()`

**Принимает**

Без аргументов. initialize() загружает регионы. setRegion(id: string) выбирает один из загруженных регионов.

**Возвращает** · `ReturnType<typeof useStore>`

UseStoreReturn. regions: `Ref<StoreRegion[]>`, regionId: `Ref<string | null>`, region: `ComputedRef<StoreRegion | null>`. storeName, locale и currency содержат строки. Есть pending, error, initialize(): `Promise<void>`, setRegion(id: string): void и formatPrice(amount: number | string | null | undefined, currencyCode?: string): string.

```ts
const store = useStore()
await store.initialize()
const price = computed(() => store.formatPrice(1250))
const region = computed(() => store.region.value?.name)
```

price.value содержит локализованную строку. Инициализация уже вызывается в app.vue. Передавайте сумму в единицах API без самостоятельного пересчёта.

[К содержанию](#содержание)

## Товары и подборки

### 03 useProducts

Загрузить список товаров Medusa · [Исходный код](../storefront/app/composables/useProducts.ts)

`useProducts(params?: R<UseProductsParams>, options?: Q)`

**Принимает**

Параметры StoreProductListParams без cart_id и служебных параметров транспорта. Например, limit и offset типа number, order и region_id типа string. По умолчанию используется регион магазина.

**Возвращает** · `ReturnType<typeof useProducts>`

`A<StoreProductListResponse>`. В data находятся products: StoreProduct[], count: number, limit: number и offset: number.

```ts
const list = await useProducts({
  limit: 6, offset: 0, order: '-created_at'
})
const cards = computed(() => list.data.value?.products ?? [])
const total = computed(() => list.data.value?.count)
```

cards.value содержит текущую страницу. total.value показывает число совпадений по всему запросу и остаётся undefined до загрузки.

[К содержанию](#содержание)

### 04 useProduct

Найти товар по адресу страницы · [Исходный код](../storefront/app/composables/useProduct.ts)

`useProduct(handle: R<string>, params?: R<UseProductParams>, options?: Q)`

**Принимает**

Обязателен handle из URL. Второй аргумент содержит StoreProductParams без cart_id и опций транспорта, включая необязательные fields и region_id типа string.

**Возвращает** · `ReturnType<typeof useProduct>`

`A<{ product: StoreProduct | null }>`. Вложенный product содержит карточку Medusa с вариантами в пределах запрошенных полей.

```ts
const route = useRoute()
const detail = await useProduct(() => String(route.params.handle))
const product = computed(() => detail.data.value?.product)
const missing = computed(() => product.value === null)
```

При успешном поиске отсутствующего товара missing.value равно true. При ошибке проверяйте detail.error.value до показа страницы 404.

[К содержанию](#содержание)

### 05 useProductVariants

Выбрать вариант и прочитать его цену · [Исходный код](../storefront/app/composables/useProductVariants.ts)

`useProductVariants(product: R<StoreProduct | null | undefined>)`

**Принимает**

Объект товара с вариантами. Метод selectOption(id: string, value: string) принимает ID опции и значение, например размер.

**Возвращает** · `ReturnType<typeof useProductVariants>`

variants: `ComputedRef<StoreProductVariant[]>`, selectedOptions: `Ref<Record<string, string>>`, selectedVariant: `ComputedRef<StoreProductVariant | null>`, price: `ComputedRef<BaseCalculatedPriceSet | null>`, inStock: `ComputedRef<boolean | null>`. selectOption и reset возвращают void.

```ts
const detail = await useProduct('stikerpak-more')
const picker = useProductVariants(() => detail.data.value?.product)
function choose(optionId: string, value: string) {
  picker.selectOption(optionId, value)
  return picker.selectedVariant.value?.id
}
```

choose возвращает ID найденного варианта или undefined. Для корзины нужен ID варианта. inStock.value === null означает, что наличие пока неизвестно.

[К содержанию](#содержание)

### 06 useCategories

Построить список категорий · [Исходный код](../storefront/app/composables/useCategories.ts)

`useCategories(params?: R<UseCategoriesParams>, options?: Q)`

**Принимает**

Параметры StoreProductCategoryListParams и FindParams без настроек транспорта. limit и offset задают размер страницы и смещение, fields выбирает поля.

**Возвращает** · `ReturnType<typeof useCategories>`

`A<StoreProductCategoryListResponse>`. product_categories: StoreProductCategory[], count, limit и offset типа number.

```ts
const groups = await useCategories({ limit: 50, offset: 0 })
const choices = computed(() =>
  groups.data.value?.product_categories.map(category => ({
    label: category.name, value: category.handle
  })) ?? []
)
```

choices.value содержит пары подписи и handle. Для фильтра useCatalog передавайте value в category. При большом числе категорий запрашивайте следующие страницы.

[К содержанию](#содержание)

### 07 useCollections

Заполнить список коллекций · [Исходный код](../storefront/app/composables/useCollections.ts)

`useCollections(params?: R<UseCollectionsParams>, options?: Q)`

**Принимает**

StoreCollectionListParams и FindParams без настроек транспорта. Например, limit?: number, offset?: number, fields?: string.

**Возвращает** · `ReturnType<typeof useCollections>`

`A<StoreCollectionListResponse>`. collections: StoreCollection[], count: number, limit: number, offset: number. У коллекции есть id, title и handle.

```ts
const list = await useCollections({ limit: 50 })
const choices = computed(() =>
  list.data.value?.collections.map(item => ({
    label: item.title, value: item.handle
  })) ?? []
)
```

В списке может быть пара «Медузы» и «medusy», даже если в коллекции нет товаров. count здесь считает коллекции. Для числа товаров используйте useCatalog.

[К содержанию](#содержание)

## Каталог и поиск

### 08 useCatalog

Получить товары и фасеты коллекции · [Исходный код](../storefront/app/composables/useCatalog.ts)

`useCatalog(params?: R<CatalogQuery>, options?: Q)`

**Принимает**

CatalogQuery принимает q, category, collection и region_id типа string, числовые price_min, price_max, limit и offset, in_stock?: boolean, filter?: `Record<string, string[]>` и sort?: CatalogSort. Для коллекции нужен handle.

**Возвращает** · `ReturnType<typeof useCatalog>`

`A<CatalogResponse>`. products: CatalogProduct[], facets: CatalogFacet[], sortOptions: CatalogSort[], pagination: CatalogPagination с total, limit, offset, hasMore и необязательным accessibleTotal.

```ts
const result = await useCatalog({ collection: 'medusy', limit: 12 })
const message = computed(() => {
  if (result.error.value) return 'Ошибка каталога'
  if (result.pending.value || !result.data.value) return 'Загрузка'
  const total = result.data.value.pagination.total
  return total === 0 ? 'Коллекция пуста' : `Товаров: ${total}`
})
```

Для существующей пустой коллекции products будет [], pagination.total будет 0. У карточки есть title, handle, price.amount и price.currency_code. Для проверки всей коллекции уберите остальные фильтры.

[К содержанию](#содержание)

### 09 useFilters

Синхронизировать фильтры с URL · [Исходный код](../storefront/app/composables/useFilters.ts)

`useFilters(options?: UseFiltersOptions)`

**Принимает**

Объект { limit?: number }. Текущие параметры берутся из маршрута. set принимает `Partial<CatalogQuery>`, setFilter принимает код атрибута и массив строк.

**Возвращает** · `ReturnType<typeof useFilters>`

query: `ComputedRef<CatalogQuery>`. set(patch), setFilter(code: string, values: string[]), setPage(page: number) и reset() возвращают `Promise<void>`.

```ts
const filters = useFilters({ limit: 12 })
const catalog = await useCatalog(filters.query)
const choose = (handle: string) =>
  filters.set({ collection: handle, sort: 'newest' })
const clear = () => filters.reset()
```

После choose('medusy') изменятся URL и запрос каталога. Допустимые sort — relevance, price_asc, price_desc, newest, title_asc. Сброс возвращает исходный limit и offset 0.

[К содержанию](#содержание)

### 10 usePagination

Переключать страницы по общему числу записей · [Исходный код](../storefront/app/composables/usePagination.ts)

`usePagination(total?: R<number>, options?: UsePaginationOptions)`

**Принимает**

Первый аргумент — общее число записей, исходно 0. Параметры page?: number, limit?: number, maxLimit?: number, syncUrl?: boolean. По умолчанию первая страница, 24 записи, локальное состояние.

**Возвращает** · `ReturnType<typeof usePagination>`

page, limit, offset, totalPages имеют тип `ComputedRef<number>`. hasPrevious и hasNext имеют тип `ComputedRef<boolean>`. setPage(number), setLimit(number), next() и previous() возвращают `Promise<void>`.

```ts
const total = ref(53)
const pager = usePagination(total, { page: 2, limit: 12 })
const query = computed(() => ({
  limit: pager.limit.value, offset: pager.offset.value
}))
const list = await useProducts(query)
```

Для 53 записей получается 5 страниц и смещение 12 на второй странице. В реальном списке обновляйте total из ответа сервера. Для каталога учитывайте accessibleTotal.

[К содержанию](#содержание)

### 11 useSearch

Искать товары по тексту · [Исходный код](../storefront/app/composables/useSearch.ts)

`useSearch(q: R<string>, params?: R<Omit<CatalogQuery, 'q'>>, options?: Q)`

**Принимает**

Первым аргументом идёт поисковая строка. Во втором доступны фильтры, регион, сортировка и пагинация каталога. Пробелы по краям удаляются.

**Возвращает** · `ReturnType<typeof useSearch>`

`A<CatalogResponse>`. products: CatalogProduct[], facets: CatalogFacet[], pagination: CatalogPagination и sortOptions: CatalogSort[].

```ts
const term = ref('медуза')
const search = await useSearch(term, { limit: 12, in_stock: true })
const hits = computed(() => search.data.value?.products ?? [])
const more = computed(() => search.data.value?.pagination.hasMore)
```

При пустой строке запрос не отправляется. Результат содержит пустые массивы, total 0 и hasMore false. Для вывода всего каталога используйте useCatalog.

[К содержанию](#содержание)

### 12 useSearchSuggestions

Показать подсказки при вводе · [Исходный код](../storefront/app/composables/useSearchSuggestions.ts)

`useSearchSuggestions(q: R<string>, options?: SearchSuggestionsOptions)`

**Принимает**

Строка или реактивный источник. Опции Q и debounceMs?: number. Задержка изменений по умолчанию 200 мс.

**Возвращает** · `ReturnType<typeof useSearchSuggestions>`

`A<SearchSuggestionsResponse>`. suggestions: SearchSuggestion[]. У каждой подсказки text, product_id, handle и sku типа string.

```ts
const text = ref('')
const hints = await useSearchSuggestions(text, { debounceMs: 250 })
const links = computed(() =>
  hints.data.value?.suggestions.map(item => ({
    label: item.text, to: '/product/' + item.handle
  })) ?? []
)
```

Свяжите text с полем ввода. При пустой строке и в ожидании нового текста возвращается пустой список. Переход на товар строится по handle.

[К содержанию](#содержание)

## Сессия и покупатель

### 13 useAuth

Войти и получить текущего покупателя · [Исходный код](../storefront/app/composables/useAuth.ts)

`useAuth()`

**Принимает**

Без аргументов. login(email: string, password: string). register(input: RegisterCustomerInput) требует email и password, допускает first_name, last_name и phone типа string.

**Возвращает** · `ReturnType<typeof useAuth>`

data и customer: `ComputedRef<CustomerView | null>`, loggedIn: `ComputedRef<boolean>`. login, register, logout() и refreshToken() возвращают `Promise<CustomerView | null>`. requestPasswordReset(email) и resetPassword(token, password) принимают строки и возвращают `Promise<{ success: boolean }>`. Есть pending, error и refresh.

```ts
const auth = useAuth()
async function signIn(email: string, password: string) {
  if (auth.pending.value) return
  try {
    const customer = await auth.login(email.trim(), password)
    return customer?.email
  } catch {
    return auth.error.value?.message
  }
}
```

После успешного входа customer.value содержит профиль. При выходе он становится null. Пароль передавайте только из обработчика формы, токен сессии управляется BFF.

[К содержанию](#содержание)

### 14 useCustomer

Обновить профиль и прочитать адреса · [Исходный код](../storefront/app/composables/useCustomer.ts)

`useCustomer()`

**Принимает**

Без аргументов. update принимает поля first_name, last_name и phone из StoreUpdateCustomer. addresses.create принимает StoreCreateCustomerAddress, update — id: string и StoreUpdateCustomerAddress, remove — id: string.

**Возвращает** · `ReturnType<typeof useCustomer>`

data: `ComputedRef<CustomerView | null>`, pending, error, refresh. me(), update и изменения адресов возвращают `Promise<CustomerView | null>`. addresses.data содержит CustomerView['addresses'], list() возвращает Promise с этим массивом.

```ts
const profile = useCustomer()
const preferred = computed(() =>
  profile.addresses.data.value.find(a => a.is_default_shipping)
)
async function saveName(firstName: string) {
  const name = firstName.trim()
  if (!name || profile.pending.value) return
  const saved = await profile.update({ first_name: name })
  return saved?.first_name
}
```

preferred.value может быть undefined. После успешного изменения профиль обновляется из ответа сервера. Email не входит в контракт update. Удаление адреса вызывайте после подтверждения.

[К содержанию](#содержание)

## Корзина и оформление

### 15 useCart

Добавить вариант и прочитать итог корзины · [Исходный код](../storefront/app/composables/useCart.ts)

`useCart()`

**Принимает**

Без аргументов. addItem(variant_id: string, quantity = 1), updateItem(id: string, quantity: number) и removeItem(id: string). Для изменения позиции нужен её собственный ID. update принимает StoreUpdateCart, updateContact — email и необязательные адреса shipping_address и billing_address из StoreUpdateCart.

**Возвращает** · `ReturnType<typeof useCart>`

data: `ComputedRef<CartView | null>`, revision: `Ref<number>`, pending, error, refresh. getOrCreate(), изменения, claim(), recalculateTaxes() и promotions.apply(codes: string[]) и promotions.remove(codes: string[]) возвращают `Promise<CartView | null>`. clear() сбрасывает локальные данные и возвращает null.

```ts
const cart = useCart()
const total = computed(() => cart.data.value?.total)
async function add(variantId: string) {
  if (cart.pending.value) return
  const updated = await cart.addItem(variantId, 1)
  return updated?.items.length
}
```

add возвращает число строк корзины, а total.value содержит итог сервера. Чтение пустой корзины не создаёт её. addItem сам вызывает getOrCreate.

[К содержанию](#содержание)

### 16 useShipping

Показать и выбрать способ доставки · [Исходный код](../storefront/app/composables/useShipping.ts)

`useShipping()`

**Принимает**

Без аргументов. Используется текущая корзина. calculate и select принимают ID варианта доставки типа string и необязательные данные `Record<string, unknown>`.

**Возвращает** · `ReturnType<typeof useShipping>`

data: `ComputedRef<StoreCartShippingOptionWithServiceZone[]>`, shippingTotal: `ComputedRef<number>`, selectedOption содержит выбранный метод или null. options() и refresh() → `Promise<void>`, calculate → `Promise<StoreShippingOptionResponse>`, select → `Promise<CartView | null>`. Есть pending и error.

```ts
const shipping = useShipping()
async function chooseDelivery(id: string) {
  if (shipping.pending.value) return
  if (!shipping.data.value.some(item => item.id === id)) return
  const cart = await shipping.select(id)
  return cart?.shipping_total
}
```

Передавайте ID из списка доступных вариантов после сохранения адреса. selectedOption.value содержит id, name, amount и shipping_option_id. Нулевая стоимость возможна и при бесплатной доставке.

[К содержанию](#содержание)

### 17 usePayment

Посмотреть доступных провайдеров · [Исходный код](../storefront/app/composables/usePayment.ts)

`usePayment(region?: R<string | null | undefined>)`

**Принимает**

Необязательный ID региона. Если он не задан, используются регион корзины и затем регион магазина. select принимает provider_id: string и необязательный объект данных, updateClientData принимает `Record<string, unknown>`.

**Возвращает** · `ReturnType<typeof usePayment>`

data: `ComputedRef<StorePaymentProvider[]>`, status: `ComputedRef<string | null>`, pending и error. providers() и refresh() → `Promise<void>`. select и updateClientData → `Promise<CartView | null>`.

```ts
const payment = usePayment()
const providerIds = computed(() =>
  payment.data.value.map(provider => provider.id)
)
const status = computed(() => payment.status.value)
```

providerIds.value имеет тип string[]. При отсутствии статуса status.value равно null. Пример только читает список и не инициирует платёж.

[К содержанию](#содержание)

### 18 useCheckout

Проверить наличие контактного email · [Исходный код](../storefront/app/composables/useCheckout.ts)

`useCheckout()`

**Принимает**

Без аргументов. Читает текущую корзину и состояние последнего оформленного заказа. refresh() обновляет сохранённый заказ при его наличии.

**Возвращает** · `ReturnType<typeof useCheckout>`

data: `Ref<OrderView | null>`, hasEmail: `ComputedRef<boolean>`, pending, error, refresh(): `Promise<void>`. В SDK также есть complete(): `Promise<OrderView>`, который создаёт заказ и очищает локальную корзину при успехе.

```ts
const checkout = useCheckout()
const contactHint = computed(() =>
  checkout.hasEmail.value ? 'Email указан' : 'Введите email'
)
const orderNumber = computed(() => checkout.data.value?.display_id)
```

hasEmail проверяет только наличие непустой строки. Это не проверка готовности к оплате. Текущая витрина останавливается до оплаты, поэтому пример не вызывает complete.

[К содержанию](#содержание)

## Заказы

### 19 useOrders

Получить историю и детали заказа · [Исходный код](../storefront/app/composables/useOrders.ts)

`useOrders(params?: R<{ limit?: number, offset?: number }>, options?: { detailOnly?: boolean })`

**Принимает**

Параметры серверной пагинации необязательны. detailOnly: true отключает начальную загрузку списка. get принимает строковый id заказа.

**Возвращает** · `ReturnType<typeof useOrders>`

data: `Ref<OrdersResult | undefined>` с orders: OrderView[], count, limit, offset. selectedOrder: `Ref<OrderView | null>`, pending и error. list() и refresh() → `Promise<void>`, get(id) → `Promise<OrderView>`. transfer(id, operation, input?) → `Promise<{ success: boolean }>`.

```ts
const offset = ref(0)
const history = useOrders(() => ({ limit: 10, offset: offset.value }))
const rows = computed(() => history.data.value?.orders ?? [])
async function openOrder(id: string) {
  const order = await history.get(id)
  return { number: order.display_id, total: order.total }
}
```

Используйте id для запроса и display_id для показа. transfer относится к передаче прав на заказ. Операции request, cancel, accept, decline принимают опции token?: string, description?: string и update_order_email?: boolean. Это не отмена покупки.

[К содержанию](#содержание)

### 20 useOrderTracking

Показать отправления и трек-номера · [Исходный код](../storefront/app/composables/useOrderTracking.ts)

`useOrderTracking(orderId?: R<string>)`

**Принимает**

ID заказа из маршрута или пустая строка. Если ID передан при вызове, он приоритетнее выбора через tracking(id: string).

**Возвращает** · `ReturnType<typeof useOrderTracking>`

data: `Ref<OrderTracking | undefined>`, pending, error, refresh. tracking(id) → `Promise<OrderTracking | undefined>`. В OrderTracking есть order_id и массив fulfillments. У отправления есть status, items и labels с tracking_number: string и tracking_url: string | null.

```ts
const route = useRoute()
const tracking = useOrderTracking(() => String(route.params.id))
const labels = computed(() =>
  tracking.data.value?.fulfillments.flatMap(row => row.labels) ?? []
)
const numbers = computed(() => labels.value.map(l => l.tracking_number))
```

До появления отправлений numbers.value пуст. При tracking_url === null выводите номер текстом. Используйте только URL из защищённого ответа, без построения ссылки по номеру.

[К содержанию](#содержание)

## Контент

### 21 useContent

Загрузить страницу или список страниц · [Исходный код](../storefront/app/composables/useContent.ts)

`useContent()`

**Принимает**

Без аргументов. getPage(slug: `R<string>`, options?: Q) принимает slug. listPages(params?: `R<ContentListQuery>`, options?: Q) поддерживает limit?: number и offset?: number.

**Возвращает** · `ReturnType<typeof useContent>`

getPage → `C<ContentPageResponse>` с page: ContentPage | null и bodyHtml: string | null. listPages → `C<PaginatedContent<ContentPage>>` с items: ContentPage[], total, limit, offset.

```ts
const cms = useContent()
const page = await cms.getPage('delivery')
const title = computed(() => page.data.value?.page?.title)
const html = computed(() => page.data.value?.bodyHtml ?? '')
```

title.value может быть undefined при отсутствии страницы. Для вывода HTML используйте результат штатной обработки bodyHtml. Поле page.body содержит исходный Markdown.

[К содержанию](#содержание)

### 22 useNews

Получить новости и рубрики · [Исходный код](../storefront/app/composables/useNews.ts)

`useNews()`

**Принимает**

Без аргументов. list(params?: `R<NewsListQuery>`, options?: Q) принимает limit?: number, offset?: number, category?: string. getArticle(slug: `R<string>`, options?: Q) загружает статью. categories(options?: Q) загружает рубрики.

**Возвращает** · `ReturnType<typeof useNews>`

list → `C<PaginatedContent<NewsArticle>>` с items, total, limit, offset. getArticle → `C<ContentArticleResponse>` с article: NewsArticle | null и bodyHtml: string | null. categories → `C<{ categories: NewsCategory[] }>`.

```ts
const news = useNews()
const [feed, groups] = await Promise.all([
  news.list({ limit: 5 }), news.categories()
])
const titles = computed(() =>
  feed.data.value?.items.map(item => item.title) ?? []
)
```

titles.value содержит до пяти заголовков. Рубрики доступны в groups.data.value?.categories. Проверяйте ошибки двух загрузок раздельно.

[К содержанию](#содержание)

### 23 useBanners

Выбрать баннеры для блока · [Исходный код](../storefront/app/composables/useBanners.ts)

`useBanners(params?: R<{ placement?: string }>, options?: Q)`

**Принимает**

Необязательный placement выбирает место показа из CMS. Если параметры не нужны, передайте пустой объект или вызовите без аргументов.

**Возвращает** · `ReturnType<typeof useBanners>`

`C<{ banners: Banner[] }>`. У Banner есть slug: string, image: ContentMedia и необязательные mobileImage, title, text, linkUrl.

```ts
const ads = await useBanners({ placement: 'home-top' })
const slides = computed(() => ads.data.value?.banners ?? [])
const showSlider = computed(() => slides.value.length > 0)
```

showSlider.value принимает true только при наличии баннеров. Не создавайте пустой слайдер. Ошибку источника можно показать отдельно через ads.error.value.

[К содержанию](#содержание)

### 24 useHomeContent

Собрать главную страницу · [Исходный код](../storefront/app/composables/useHomeContent.ts)

`useHomeContent(options?: Q)`

**Принимает**

Принимает только опции загрузки. У главной нет обязательного slug.

**Возвращает** · `ReturnType<typeof useHomeContent>`

`C<{ home: HomeContent | null }>`. Поле home содержит необязательный hero: HomeHero и упорядоченный массив blocks: HomeBlock[].

```ts
const home = await useHomeContent()
const hero = computed(() => home.data.value?.home?.hero)
const blocks = computed(() => home.data.value?.home?.blocks ?? [])
const hasContent = computed(() => !!hero.value || blocks.value.length > 0)
```

При home: null можно показать резервный вариант главной. Пустой blocks допустим и при заполненном hero.

[К содержанию](#содержание)

### 25 useNavigation

Получить меню сайта · [Исходный код](../storefront/app/composables/useNavigation.ts)

`useNavigation(location?: R<'header' | 'footer'>, options?: Q)`

**Принимает**

Положение меню задаётся строкой header или footer. По умолчанию загружается header.

**Возвращает** · `ReturnType<typeof useNavigation>`

`C<{ navigation: SiteNavigation | null }>`. SiteNavigation содержит location и items: NavItem[]. У пункта есть label: string и url: string.

```ts
const menu = await useNavigation('footer')
const links = computed(() =>
  menu.data.value?.navigation?.items.map(item => ({
    text: item.label, href: item.url
  })) ?? []
)
```

links.value содержит ссылки верхнего уровня в порядке CMS. Если меню отсутствует, пример возвращает пустой массив. Для вложенных пунктов сохраняйте исходные NavItem.

[К содержанию](#содержание)

### 26 useSiteSettings

Прочитать публичные настройки сайта · [Исходный код](../storefront/app/composables/useSiteSettings.ts)

`useSiteSettings(options?: Q)`

**Принимает**

Только параметры загрузки. Настройки относятся ко всему сайту.

**Возвращает** · `ReturnType<typeof useSiteSettings>`

`C<{ settings: SiteSettings | null }>`. В SiteSettings доступны необязательные logo и favicon типа ContentMedia, contacts типа SiteContacts, hours типа string, socials, legal и seo.

```ts
const site = await useSiteSettings()
const phone = computed(() => site.data.value?.settings?.contacts?.phone)
const hours = computed(() => site.data.value?.settings?.hours)
```

phone.value и hours.value имеют тип string | undefined. Выводите контактный блок только при наличии соответствующего значения.

[К содержанию](#содержание)

## Поисковая оптимизация

### 27 useStoreSeo

Получить SEO-поля коммерческой сущности · [Исходный код](../storefront/app/composables/useStoreSeo.ts)

`useStoreSeo(entity: R<StoreSeoEntity>, handle: R<string>, options?: Q)`

**Принимает**

Обязательны тип сущности product, category или collection и её handle. Оба аргумента могут быть реактивными.

**Возвращает** · `ReturnType<typeof useStoreSeo>`

`A<StoreSeoResponse>` с seo: CommerceSeo | null, notFound: boolean и seoTextHtml: string.

```ts
const result = await useStoreSeo('collection', 'medusy')
const missing = computed(() => result.data.value?.notFound)
const text = computed(() => result.data.value?.seoTextHtml ?? '')
```

Проверяйте notFound отдельно от seo === null. У существующей коллекции могут отсутствовать SEO-поля. При пустом handle возвращаются notFound: true, seo: null и пустая строка.

[К содержанию](#содержание)

### 28 useSeoContent

Задать метаданные страницы · [Исходный код](../storefront/app/composables/useSeoContent.ts)

`useSeoContent()`

**Принимает**

Без аргументов. compose(input: `R<SeoContentInput>`) принимает необязательные title и path типа string, description?: string | null, seo?: CommerceSeo | null, global?: SiteSettings['seo'], ogImageFallbacks?: `Array<string | null | undefined>`.

**Возвращает** · `ReturnType<typeof useSeoContent>`

compose возвращает ComputedRef с title, h1, robots типа string, description и canonicalUrl типа string | undefined, ogImage с url, alt и размерами либо undefined, seoTextPosition типа 'before' | 'after'. Регистрирует метаданные через useHead.

```ts
const source = await useStoreSeo('collection', 'medusy')
const meta = useSeoContent().compose(() => ({
  title: 'Медузы',
  seo: source.data.value?.seo
}))
const heading = computed(() => meta.value.h1)
```

heading.value даёт строку для H1. Без явного path используется текущий маршрут, без global берутся SEO-настройки сайта. Вызывайте compose в setup.

[К содержанию](#содержание)

## Формы и отзывы

### 29 useForm

Получить схему опубликованной формы · [Исходный код](../storefront/app/composables/useForm.ts)

`useForm(slug: R<string>, options?: Q)`

**Принимает**

Обязательный slug формы из CMS и необязательные настройки запроса.

**Возвращает** · `ReturnType<typeof useForm>`

`A<{ form: StoreForm | null }>`. StoreForm содержит slug, title, description, success_message типа string, fields: FormField[] и consent с required: boolean, text и version типа string.

```ts
const schema = await useForm('contact')
const fields = computed(() => schema.data.value?.form?.fields ?? [])
const needsConsent = computed(() =>
  schema.data.value?.form?.consent.required ?? false
)
```

Пустой slug и ответ 404 превращаются в form: null. Остальные ошибки доступны в schema.error.value. Схема задаёт поля и требование согласия.

[К содержанию](#содержание)

### 30 useFormSubmission

Отправить заполненную форму · [Исходный код](../storefront/app/composables/useFormSubmission.ts)

`useFormSubmission(slug: R<string>)`

**Принимает**

submit(input: FormSubmissionInput, idempotencyKey?: string) принимает values: `Record<string, string | number | boolean | FormFileUpload | File>`, consent?: boolean и honeypot?: string. Поля должны совпадать со схемой slug.

**Возвращает** · `ReturnType<typeof useFormSubmission>`

submit → `Promise<FormSubmissionResult>` с success: boolean и message: string. data: `Ref<FormSubmissionResult | null>`, pending, error, reset(): void. refresh(): `Promise<void>` обновляет схему формы.

```ts
const form = useFormSubmission('contact')
async function send(email: string, message: string, consent: boolean) {
  if (form.pending.value) return
  const result = await form.submit({
    values: { email, message }, consent
  })
  return result.message
}
```

Замените email и message кодами полей своей формы. При повторе той же попытки сохраняется ключ идемпотентности. Для новой отправки вызовите reset(). Согласие должно отражать выбор пользователя.

[К содержанию](#содержание)

### 31 useProductReviews

Показать отзывы и среднюю оценку · [Исходный код](../storefront/app/composables/useProductReviews.ts)

`useProductReviews(productId: R<string | null | undefined>, params?: R<ProductReviewsParams>, options?: Q)`

**Принимает**

Обязательный источник ID товара может временно не иметь значения. limit?: number и offset?: number по умолчанию равны 20 и 0.

**Возвращает** · `ReturnType<typeof useProductReviews>`

`A<ProductReviewsResponse>`. reviews: ProductReview[], count, limit и offset типа number. stats: ProductReviewStatistics с count, average и distribution: `Record<string, number>`.

```ts
const detail = await useProduct('stikerpak-more')
const reviews = await useProductReviews(
  () => detail.data.value?.product?.id, { limit: 5 }
)
const rating = computed(() => reviews.data.value?.stats.average)
```

При отсутствии ID возвращаются пустой список и нулевая статистика. Если stats.count равен 0, выводите «Нет отзывов». Средняя оценка рассчитана сервером.

[К содержанию](#содержание)

### 32 useProductReviewSubmission

Отправить отзыв о покупке · [Исходный код](../storefront/app/composables/useProductReviewSubmission.ts)

`useProductReviewSubmission(productId: R<string | null | undefined>)`

**Принимает**

Источник ID товара. submit(input: ProductReviewInput) требует rating: number, title: string и body: string. Для отправки нужен реальный ID товара и подтверждённая покупка.

**Возвращает** · `ReturnType<typeof useProductReviewSubmission>`

submit → `Promise<ProductReviewSubmissionResult>` с review.id: string и review.status: ProductReviewStatus. data: `Ref<ProductReviewSubmissionResult | null>`, pending, error, reset(): void, refresh(): `Promise<void>`.

```ts
const detail = await useProduct('stikerpak-more')
const review = useProductReviewSubmission(
  () => detail.data.value?.product?.id
)
async function publish(rating: number, title: string, body: string) {
  if (review.pending.value) return
  const result = await review.submit({ rating, title, body })
  return result.review.status
}
```

Возможные статусы — pending, published, unpublished и rejected. Отправка не гарантирует публикацию. refresh обновляет список отзывов, reset очищает состояние отправки.

[К содержанию](#содержание)

## Вывод данных в своей теме

Пример страницы каталога. Замените `useCatalog({ limit: 12 })` на `useSearch(term, { limit: 12 })` с `const term = ref('стикер')` для выдачи поиска.

```vue
<script setup lang="ts">
const { data, pending, error, refresh } = await useCatalog({ limit: 12 })
</script>
<template>
  <p v-if="pending" role="status">Загрузка…</p>
  <button v-else-if="error" @click="refresh()">Повторить</button>
  <ul v-else-if="data?.products.length">
    <li v-for="item in data.products" :key="item.id">
      <NuxtLink :to="'/product/' + encodeURIComponent(item.handle)">{{ item.title }}</NuxtLink>
    </li>
  </ul>
  <p v-else>Товары не найдены</p>
</template>
```

Пример карточки с CMS-заголовком. Обработку HTTP-статусов для полноценной страницы см. в `app/pages/product/[handle].vue`.

```vue
<script setup lang="ts">
const [detail, page] = await Promise.all([useProduct('stikerpak-more'), useContent().getPage('delivery')])
</script>
<template>
  <article v-if="detail.data.value?.product">
    <h1>{{ detail.data.value.product.title }}</h1>
    <p>{{ detail.data.value.product.description }}</p>
    <NuxtLink v-if="page.data.value?.page" to="/delivery">{{ page.data.value.page.title }}</NuxtLink>
  </article>
</template>
```

---

## Дополнительные материалы и история SDK

Ниже сохранены решения этапов 7–10, расширенные сценарии и старые проектные контракты. Для актуальных сигнатур и примеров используйте [справочник выше](#содержание). Например, используйте `useSiteSettings()` напрямую, без исторического метода `get()`.

## Реализованная публичная часть 9.2–9.3

Публичный SDK расширен существующими `commerce.catalog.list(query)`, `commerce.search.list({q, ...query})`, `commerce.search.suggestions({q, region_id?})`. Backend endpoints/контракты не менялись. `filter: {brand: ["a", "b"]}` кодируется как `filter[brand]=a,b`, а не как массив вложенных HTTP-параметров. Transport options клиента (`signal`, `timeoutMs`, `headers`) сохранены; `useCommerce/useStore/MedusaTransport/CommerceError` совместимы с прежними вызовами.

### Общая поверхность загрузок

`useProducts/useProduct/useCategories/useCollections/useCatalog/useSearch/useSearchSuggestions` возвращают **исходный thenable AsyncData Nuxt**, поэтому работают и `const state = useProducts(...)`, и `const { data, pending, error, refresh } = await useProducts(...)`. Дополнительно доступны штатные `status/execute/clear`. Внутри обертки не выполняется `await useAsyncData` и не создается отдельный кеш/цикл запросов. Именованные TS-типы `Use…Return = ReturnType<typeof use…>` экспортированы из каждого файла; типы параметров — из соответствующих composables и `shared/types/commerce.ts` / `catalog.ts`.

- Аргументы запросов — значение, `Ref`, `computed` или getter (`MaybeRefOrGetter`). Опции загрузок `CommerceQueryOptions`: `key?` (дополнительное пространство имен, домен/параметры все равно включаются), `lazy?`, `immediate?`. `signal` передается от Nuxt автоматически; перезапись сигнала через параметры composable не требуется.
- `data` до загрузки может отсутствовать; после загрузки содержит **ответ API**, а не искусственно выровненную коммерческую модель. Ошибка — `NuxtError<CommerceErrorData>`: `error.value?.data?.code/message/statusCode`; HTTP-статус также доступен как `error.value?.statusCode`. Код нормализован существующим `CommerceError`; ошибку не заменяют пустым успешным ответом.
- Ключ включает домен, все параметры и регион. Порядок ключей объектов стабилен; значения-множества фасетов сортируются и дедуплицируются. Одинаковые запросы разделяют штатное состояние Nuxt, разные параметры/регионы изолированы. SSR payload используется при hydration; handler `AbortSignal` передается до SDK. Старая загрузка без потребителей отменяется штатным Nuxt, актуальный ответ не заменяется поздним старым.
- `useProducts/useProduct/useCatalog/useSearch` используют регион из `useStore`, если он не указан явно. Для собственного корневого приложения сначала выполняется существующий `callOnce(...initialize)`; поставляемый `app.vue` уже это делает. Полная карточка использует calculated_price Medusa; поисковая проекция не заменяет `/store/products`.

### Аргументы, данные и рабочие примеры

Все примеры ниже вызываются в `<script setup lang="ts">`; они не требуют изменения существующих страниц или CSS.

**`usePagination(total = 0, options = {})` → `UsePaginationReturn`.** `total` — реактивное число; options: начальные `page/limit`, `syncUrl` (false по умолчанию). Возвращает computed `page/limit/offset/totalPages/hasPrevious/hasNext`, асинхронные `setPage/setLimit/next/previous`. Изменение limit сбрасывает page. При URL-режиме сохраняет посторонние параметры и реагирует на back/forward. Страница не зажимается по еще не загруженному total. Ошибки навигации — отклонение Promise методов; сетевого `pending/error` у этого помощника нет.

```ts
const total = ref(0)
const pagination = usePagination(total, { limit: 6, syncUrl: true })
const products = await useProducts(() => ({ limit: pagination.limit.value, offset: pagination.offset.value }))
watchEffect(() => { total.value = products.data.value?.count ?? 0 })
await pagination.next() // обычно вызывается обработчиком кнопки
```

**`useProducts(params = {}, options = {})` → `UseProductsReturn`.** Query — официальный `StoreProductListParams` без приватного cart_id и транспортных опций; data — `StoreProductListResponse` (`products/count/limit/offset`). API: [маршрут 1](api.md#1-список-товаров). Сеть/400/503 — в общем error.

```ts
const offset = ref(0)
const { data, pending, error, refresh } = await useProducts(() => ({ limit: 12, offset: offset.value, order: '-created_at' }))
const products = computed(() => data.value?.products ?? [])
```

**`useCatalog(params = {}, options = {})` → `UseCatalogReturn`.** Query — `CatalogQuery`; data — `CatalogResponse` (`products/pagination/facets/sortOptions`). Counts и доступные значения не пересчитываются на клиенте. API: [маршрут 12](api.md#12-каталог-с-фасетами). Неизвестный фасет/регион и неверные диапазоны обрабатывает backend (400), недоступный поиск — 503.

```ts
const filters = useFilters({ limit: 12 })
const catalog = await useCatalog(filters.query)
const facets = computed(() => catalog.data.value?.facets ?? [])
```

**`useProduct(handle, params = {}, options = {})` → `UseProductReturn`.** Handle реактивен; params — официальный product query без cart_id/transport. Data — `{product: StoreProduct | null}`: конверт сохраняет `null` при hydration без повторного запроса. Дополнительно запрашивается штатный `variants.inventory_quantity`; calculated_price добавляет существующий клиент по контексту цены. API: [маршрут 3](api.md#3-товар-по-handle). Пустой handle/отсутствующий товар → `product: null`; решение о page-404 принимает страница, не composable.

```ts
const route = useRoute()
const product = await useProduct(() => String(route.params.handle ?? ''))
if (!product.error.value && product.data.value?.product === null) throw createError({ statusCode: 404 })
```

**`useProductVariants(product)` → `UseProductVariantsReturn`.** Product — реактивный `StoreProduct | null | undefined`. Возвращает `variants/selectedOptions/selectedVariant/price/inStock`, `selectOption(optionId,value)` и `reset()`. Выбор точен по ID опций и существующим значениям, несовместимая комбинация → null. `price` — calculated_price выбранного варианта; `inStock` — boolean или null, если вариант/штатный inventory_quantity неизвестны. Для unmanaged/backorder используются флаги Medusa. Это подсказка отображения; окончательную доступность проверяет backend. Смена товара очищает выбор, refresh того же товара сохраняет совместимые значения. HTTP-запросов нет.

```ts
const product = await useProduct('hudi-polyarnoe')
const variants = useProductVariants(() => product.data.value?.product)
// В обработчике выбора: variants.selectOption(option.id, optionValue.value)
const selectedId = computed(() => variants.selectedVariant.value?.id ?? null)
```

**`useCategories(params = {}, options = {})` → `UseCategoriesReturn`.** Официальные list params; data — `StoreProductCategoryListResponse`. API: [маршрут 4](api.md#4-список-категорий). Ошибки — общий error; пустой список допустим.

```ts
const parent = ref<string>()
const categories = await useCategories(() => ({ parent_category_id: parent.value, limit: 20 }))
const items = computed(() => categories.data.value?.product_categories ?? [])
```

**`useCollections(params = {}, options = {})` → `UseCollectionsReturn`.** Официальные list params; data — `StoreCollectionListResponse`. API: [маршрут 6](api.md#6-список-коллекций). Ошибки — общий error.

```ts
const collections = await useCollections({ limit: 20, offset: 0 })
const items = computed(() => collections.data.value?.collections ?? [])
```

**`useFilters({limit?} = {})` → `UseFiltersReturn`.** Возвращает computed `query: CatalogQuery`, методы `set(patch)/setFilter(code,values)/setPage(page)/reset()`. URL хранит q/category/collection/sort/price_min/price_max/in_stock/filter[code]/page/limit; offset вычисляется. Сохраняются false/0 и посторонний query; значения фасетов — множество. Изменение фильтра/сортировки/региона сбрасывает page; `setPage` меняет offset. Удаление фильтра — `setFilter(code, [])`. `reset` очищает только собственные поля. Методы возвращают Promise навигации. Backend остается валидатором кодов фасетов и пределов запросов.

```ts
const filters = useFilters({ limit: 24 })
const catalog = await useCatalog(filters.query)
// В обработчиках UI:
await filters.setFilter('brand', ['north-polar'])
await filters.set({ sort: 'price_asc', in_stock: true, price_min: 0 })
await filters.setPage(2)
```

**`useSearch(q, params = {}, options = {})` → `UseSearchReturn`.** Q реактивен; остальные параметры — `CatalogQuery` без q. Data — `CatalogResponse`. Пустой trimmed q — локальное пустое состояние, HTTP не выполняется; остальные ограничения проверяет backend. API: [маршрут 13](api.md#13-полнотекстовый-поиск).

```ts
const query = ref('футболка')
const search = await useSearch(query, { limit: 12 })
const found = computed(() => search.data.value?.products ?? [])
```

**`useSearchSuggestions(q, options = {})` → `UseSearchSuggestionsReturn`.** Data — `{suggestions: SearchSuggestion[]}`. Options дополняются `debounceMs` (200 по умолчанию). Первая SSR-выборка не задерживается; изменение текста немедленно отцепляет устаревший запрос, затем отправляется последний текст. Пустая строка не вызывает HTTP; таймер очищается при disposal. Регион — текущий useStore. API: [маршрут 14](api.md#14-поисковые-подсказки).

```ts
const query = ref('')
const suggestions = useSearchSuggestions(query, { debounceMs: 200 })
const items = computed(() => suggestions.data.value?.suggestions ?? [])
```

### Проверки публичного слоя

`tests/unit/public-composables.spec.ts` проверяет собственные ключи/параметры/URL/выбор варианта на Vue reactivity, подменяя только Nuxt context. `commerce-client.spec.ts` проверяет HTTP serialization/cancellation; `tests/integration/public-sdk.spec.ts` выполняет только GET на работающем backend. Для реального Nuxt SSR/hydration/cancellation есть отдельный layer `tests/fixtures/public-sdk` — он не монтируется основной витриной. Запуск:

```sh
bash infrastructure/scripts/test-isolated.sh tests/unit/public-composables.spec.ts tests/unit/commerce-client.spec.ts tests/unit/commerce-error.spec.ts tests/integration/public-sdk.spec.ts
docker compose run --rm --no-deps -p 127.0.0.1:3100:3100 storefront pnpm exec nuxt dev tests/fixtures/public-sdk --host 0.0.0.0 --port 3100
```

В fixture initial SSR показывает два разных товара (offset 0/1), `started: 2`, `missing: true`. После hydration `started` остается 2. Нажатия Slow request → Fast request дают `cancelled: 1`, итоговый offset 2, secondary остается offset 1, error отсутствует. Test-only same-origin GET-мост `/store/products` нужен из-за CORS рабочего backend, который не разрешает порт 3100; он находится только в fixture и не является новым маршрутом поставляемого storefront.

<details>
<summary>Исторические планы и проектные контракты этапа 9</summary>

## Этап 9: аудит и план реализации (01.12.2026)

**Исторический аудит перед реализацией (9.1).** Текущее состояние реализации описано выше и ниже в разделе приватного/контентного SDK. Проверен исходный код на `a5b7a90`, документация API, ROADMAP/PROGRESS/ARCHITECTURE, контракты этапов 4–8 и конфигурация тестов. Незакоммиченные изменения владельца в `storefront/app/pages/catalog.vue` не изменялись. Остановленный этап 8.7.6 не возобновляется и не объявляется принятым этим планом.

### Что существует и что необходимо расширить

| Слой | Фактическое состояние | Работа этапа 9 |
|---|---|---|
| `useCommerce` | Фабрика `createCommerceClient`, экземпляр на `nuxtApp`, отдельный SSR scope | Сохранить публичные методы; приватные операции направлять в Nitro BFF |
| `useStore` | `useState`, регионы, валюта, форматирование, `initialize/setRegion` | Сохранить совместимость; добавить согласованный refresh и проверить ожидание конкурентной инициализации |
| Commerce Client | Только `products/categories/collections/regions` | Добавлять группы по мере реализации реальных контрактов, без пустых заглушек |
| `MedusaTransport` | Только GET через SDK; таймаут, отмена, `CommerceError` | Расширить метод/body для серверных мутаций, сохранить GET и общую нормализацию; не включать browser token storage SDK |
| Типы | Официальные `HttpTypes`, `commerce.ts`, `content.ts` | Публичные типы каталога/подсказок/отслеживания и безопасных BFF DTO; не копировать коммерческие типы Medusa |
| Поиск | Backend `/store/catalog`, `/store/search`, `/store/search/suggestions` готов; клиентских групп нет | Тонкие методы клиента; фасеты, counts, сортировка и наличие приходят с backend |
| `ContentSource` | Два server-only адаптера, 9 методов, `ContentSourceError`; per-request signal в контракте отсутствует | Сохранить выбор local/medusa; тонкий Nitro-мост для SSR и переходов браузера; аддитивно провести отмену до транспорта Medusa |
| Nitro | Только `/api/health`; auth/cart/customer/order BFF отсутствует | Явные разрешенные обработчики и общий доступ к штатной сессии, без универсального HTTP proxy |
| Тесты | Vitest `environment: node`; тесты клиента/чистых функций есть, composable lifecycle/SSR не проверяется | Проверять собственные преобразования, реактивность, смену контекста и SSR/hydration; не тестировать внутренности Nuxt/Medusa |

Заметка о дрейфе документации: `backend/src/types/catalog.ts` упоминает зеркальный `storefront/shared/types/catalog.ts`, которого в текущем дереве нет. При 9.2 потребуется действительно предоставить frontend-контракт и проверку совместимости с backend. Готовый публичный API чтения назначенных характеристик товара отдельно не объявлен: методы Admin API характеристик в браузерный SDK не включаются.

### Реестр покрытия: 32 composables

На 02.12.2026 реализованы 32 composables, включая отдельный `useProductReviewSubmission` для защищенной отправки. Backend 8.9/8.10, BFF и Admin UI приняты; полный test 833/833, lint/typecheck/build успешны. Типизированные интерфейсы, примеры и ошибки реализованных методов описаны в этом документе. Существующие согласованные контракты ниже сохраняются.

| Composables | Источник данных / граница ответственности | API и статус |
|---|---|---|
| `useCommerce`, `useStore`, `usePagination` | Клиент, региональный контекст, общая page/limit/offset-пагинация | Штатные products/categories/collections/regions; [Commerce Client](commerce-client.md) |
| `useProducts`, `useProduct`, `useProductVariants` | Полный StoreProduct, calculated_price, выбор существующего варианта по options; backend подтверждает возможность покупки | `GET /store/products`, `GET /store/products/:id`, выбор по handle — фильтр списка; [api.md](api.md), маршруты 1–3 |
| `useCatalog`, `useFilters` | Поисковая проекция, точные фасеты backend, URL-состояние; отличать ее от полной карточки товара | `GET /store/catalog`; [api.md](api.md), маршрут 12; [filters.md](filters.md) |
| `useCategories`, `useCollections` | Списки/детали, штатные фильтры, дерево категорий | `GET /store/product-categories[/:id]`, `/store/collections[/:id]`; [api.md](api.md), маршруты 4–7 |
| `useSearch`, `useSearchSuggestions` | Поиск и подсказки, отмена устаревших запросов, локальный debounce без библиотеки | `GET /store/search`, `/store/search/suggestions`; [api.md](api.md), маршруты 13–14 |
| `useCart`, `useCheckout` | Состояние/действия текущей корзины, email, адреса, позиции, промокоды, claim, complete; credentials только BFF | `/store/carts*`, complete, claim; [api.md](api.md), маршруты 28–38/50; [checkout.md](checkout.md) |
| `useShipping`, `usePayment` | Способы доставки, calculate/select, региональные платежные провайдеры, коллекция/сессии; суммы и статусы серверные | Store shipping-options, carts shipping-methods, payment-providers/payment-collections; [api.md](api.md), 34–37; [shipping.md](shipping.md), [payments.md](payments.md) |
| `useAuth`, `useCustomer` | register/login/logout/refresh, password reset/update, профиль/адреса через BFF; восстановление двухшаговой регистрации | `/auth/customer/*`, `/auth/session`, `/store/customers*`; [api.md](api.md), 40–49; [auth.md](auth.md) |
| `useOrders`, `useOrderTracking` | История/детали, гостевой proof серверно, штатный transfer request/accept/cancel, отслеживание | `/store/orders*`, `/store/orders/:id/tracking`; [api.md](api.md), 39/51–53/64 |
| `useContent`, `useNews`, `useBanners`, `useHomeContent`, `useNavigation`, `useSiteSettings` | Все 9 методов существующего ContentSource, оба источника; ошибки источника не превращаются в ложный 404 | Nitro → `ContentSource`; для medusa — Store Content API 91–98 в [api.md](api.md) |
| `useStoreSeo`, `useSeoContent` | Allowlist SEO товара/категории/коллекции, наследование полей, явный false для robots; серверный безопасный Markdown-конвейер | Store SEO API 100–102 в [api.md](api.md); `CommerceSeo/ContentSeo`, `renderMarkdown` |
| `useForm`, `useFormSubmission`, `useProductReviews`, `useProductReviewSubmission` | Активная форма, безопасная отправка через BFF; опубликованные отзывы и отправка авторизованным покупателем | [API №107–109](api.md#107-forms--submissions-89), [forms.md](forms.md), [product-reviews.md](product-reviews.md) |

«Все возможности API V1» здесь означает Store/Auth-возможности покупателя и публичный контент. Admin API, импорт/экспорт, capture/refund, управление fulfillment и административные формы не становятся методами SDK витрины. Реальные платежные интеграции остаются вне V1; поддерживаются принятые COD/demo-online и фактические провайдеры региона.

### Архитектурные правила реализации

1. Сохранить цепочку: компоненты → domain composables → Commerce Client → MedusaTransport → JS SDK → Medusa. Приватная ветка: domain composables → same-origin Nitro BFF → серверный экземпляр **того же** Commerce Client/транспорта → Medusa. Контент: domain composables → тонкие Nitro handlers → ContentSource → выбранный адаптер. Дополнительные repository/event/queue/cache-слои не нужны.
2. Загрузки возвращают типизированные `data/pending/error/refresh`; методы мутаций публикуют соответствующее состояние операции. `useCommerce` как клиент и синхронные `usePagination/useFilters/useProductVariants/useSeoContent` не получают фиктивных сетевых состояний. Реактивные аргументы — `MaybeRefOrGetter<T>`, чистые функции — обычные типы.
3. Ключи `useAsyncData` задаются явно: домен/операция, ID или handle, нормализованные параметры и контекст цены. Стабильная сериализация сортирует ключи объекта; только семантически неупорядоченные значения фильтров нормализуются как множества. Не включать токены, cart proof или адрес/email. Для приватных данных учитывать смену пользователя неприватным маркером и очищать прежние данные при login/logout. Никаких пользовательских singleton на уровне модуля и общего HTTP-кеша приватных ответов.
4. Использовать реактивный ключ и передавать штатный handler `signal` до SDK/BFF. Проверить отмену при смене параметров, чтобы поздний ответ старого запроса не заменял новый. Debounce нужен подсказкам, а не всем запросам. Отмененный запрос не показывается как пользовательская ошибка; автоматический повтор мутаций не вводится.
5. Пагинация поддерживает backend limit/offset и page; фильтры двусторонне синхронизируются с URL, сохраняют посторонние query-поля, сбрасывают page при изменении фильтра/сортировки/региона, работают с back/forward. Не пересчитывать серверные facet counts и не выводить стоимость checkout из поискового индекса.
6. Сессии — штатный H3 `useSession`, cookie-only, encrypted/sealed HttpOnly, SameSite и Secure по окружению; отдельный секрет только из корневого `.env` с документацией/генерацией. Не добавлять auth-библиотеку или собственный session store без доказанной необходимости. Проверить размер cookie и ограниченный жизненный цикл proof завершенного гостевого заказа; конкретную схему полей зафиксировать в 9.4 до кода.
7. Браузер не передает произвольные cart_id/customer_id/payment_collection_id для операций текущей сессии. BFF получает их из доверенного контекста и обращается к существующим guards Medusa. Ответы — явные безопасные DTO: исключить JWT, upstream session, cart proof, включая вложенные поля, из JSON/SSR payload и логов. Нормальные публичные DTO и данные покупателя не заменять самодельной коммерческой моделью.
8. Cookie-auth BFF требует проверки origin для мутаций, allowlist методов/тел/заголовков, корректного no-store и безопасной обработки 401/404/429/Retry-After. Для SSR использовать request-scoped запрос к доверенному same-origin BFF; проверить перенос `Set-Cookie` наружу, не предполагать, что он происходит автоматически. GET/SSR не создает корзину: создание — явное действие.
9. Корзина — единое состояние в рамках Nuxt-приложения; после мутации использовать полный серверный результат либо перечитать корзину. Клиент сериализует конфликтующие действия и блокирует повторный complete, при этом серверные guards/workflows остаются источником корректности между вкладками/запросами. Смена региона/состава инвалидирует зависимые shipping/payment данные согласно ответу backend.
10. Сохранить `CommerceError` и `ContentSourceError.kind` с сериализуемыми безопасными снимками, различать пустой результат и отказ источника. SEO/Markdown не рендерить небезопасно. Thin content BFF необходим для браузерной навигации и local-source; это не новый самостоятельный backend Content API и не второй TTL-кеш. Соответствующее прежнее ограничение ROADMAP уточнить этим назначением.

### Подэтапы и критерии перехода

| Подэтап | Результат | Проверки перед переходом |
|---|---|---|
| **9.1 — аудит и план (этот документ)** | Реестр существующего кода/API, зависимостей и безопасных границ | Статическое сопоставление; read-only проверка установленных API Nuxt/H3. Исполняемый код не меняется |
| **9.2 — Commerce Client** | Типы каталога/поиска/SEO/tracking, публичные группы; общий transport method/body; сохранение текущих сигнатур. Приватные группы добавляются вместе с 9.4–9.6, не как заглушки | Unit собственного mapping/serialization/ошибок/cancellation; typecheck, lint |
| **9.3 — публичные composables** | useStore/usePagination, продукты/варианты, категории/коллекции, каталог/фильтры/поиск/подсказки | Unit нормализации, ключей, URL, выбора варианта; проверки реактивности и двух одновременных экземпляров; read-only API/SSR/hydration; typecheck, lint |
| **9.4 — BFF, сессии и тестовая изоляция** | Минимальная схема session и безопасных DTO, явные обработчики, CSRF/origin, no-store, сериализация ошибок. Документировать новые Nitro-маршруты в api.md при их реализации | Сначала отдельный тестовый стек; затем cookies/SSR Set-Cookie/изоляция двух пользователей/отсутствие credentials в payload. Реальные мутации на dev запрещены |
| **9.5 — корзина и checkout** | useCart/useCheckout/useShipping/usePayment, полный гостевой сценарий и защита повторного complete | Изолированные cart → shipping → payment → order; состав/промокоды/регион/инвалидация; отказ/повтор/конкурентные действия, safe DTO; typecheck, lint |
| **9.6 — покупатель и заказы** | useAuth/useCustomer/useOrders/useOrderTracking; claim, reset и transfer | Изолированные register/login/refresh/logout/reset/profile/addresses/order/transfer; две сессии и смена пользователя; гостевой proof; typecheck, lint |
| **9.7 — контент и SEO; зависимые домены** | 8 контент/SEO composables, паритет local/medusa, безопасный рендер и fallback; формы/отзывы только после backend 8.9/8.10 | Fixtures local + Medusa ContentSource, null/503, отмена/SSR/navigation, SEO robots false/наследование/XSS. Формы/отзывы проверять по появившимся контрактам; typecheck, lint |
| **9.8 — документация и приемка** | По каждому реализованному composable: публичный TS interface, аргументы/методы/результаты/ошибки, рабочий пример, ссылка на реальный API. Полная матрица покрытия | Полный разрешенный прогон в изолированном окружении, lint/typecheck/status, сценарии SSR/hydration и покупок. Не объявлять весь этап готовым без форм/отзывов и выполненной матрицы |

После каждого подэтапа обновлять PROGRESS с фактическими командами, результатами и датой; API/README/configuration — по затронутым контрактам. Демонстрационные страницы могут служить проверкой интеграции, но окончательные страницы, дизайн, CSS и компоненты этапа 10 не разрабатываются.

### Обязательная граница тестирования

Текущий `make test` запускает интеграционные тесты на Medusa из корневой конфигурации; отдельного изолированного тестового стека в репозитории нет. Уникальный префикс fixture не является изоляцией. До изменяющих данные тестов 9.4–9.8 подготовить минимальный override существующего Compose: отдельные project/volumes PostgreSQL/Redis/Meilisearch/Medusa/Nitro и тестовая почта. Не дублировать Dockerfiles или создавать собственную тестовую платформу. Изолированный bootstrap не должен менять рабочий `.env`/publishable key, использовать рабочие credentials внешних интеграций, публичные порты/файлы или очищать рабочие volumes. Проверка целевого окружения перед мутациями — fail-closed. Точный способ bootstrap и безопасного запуска зафиксировать в 9.4; до готовности допускаются unit/fixtures и read-only проверки.

Существующий Vitest node-runner переиспользуется для чистых функций и управляемых зависимостей. Для реального SSR/hydration нужен узкий Nuxt/browser-сценарий; решение о добавлении официального test utility принимается только при отсутствии достаточного установленного инструмента. Не заменять проверку поведения тестом, который лишь повторяет реализацию, и не писать тесты внутренней логики SDK.

### Проверенные платформенные опоры

В установленном `nuxt@4.7.0` проверена декларация `useAsyncData`: reactive key, handler AbortSignal и dedupe. Через зависимости Nuxt подтверждены `nitropack@2.14.0`, `h3@1.15.11` и наличие `useSession`. Прямое разрешение транзитивного `nitropack` из корня storefront не сработало из-за pnpm layout; проверка выполнена через зависимости самого Nuxt. Основные правила сверены с официальными [useAsyncData](https://nuxt.com/docs/4.x/api/composables/use-async-data), [useRequestFetch](https://nuxt.com/docs/4.x/api/composables/use-request-fetch) и [H3 v1 session utils](https://v1.h3.dev/utils/advanced). Документация текущей ветки не заменяет проверку установленной версии.

Аудит 9.1 не запускал тесты, `make lint/typecheck/test`, seed, reconcile, нагрузку или изменяющие данные интеграционные запросы. Результаты проверок предыдущих этапов не считаются приемкой этапа 9.

---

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

</details>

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


## Приватный SDK: сессия, корзина, checkout и кабинет (9.4–9.6)

Все восемь composables ниже возвращают синхронный объект (`Use…Return`, экспортирован из соответствующего файла), содержащий refs `data/pending/error` и `refresh(): Promise<void>`. Это фасады действий, а не thenable AsyncData; для ожидания начального чтения при SSR используйте `await state.refresh()`. Чтения зарегистрированы через штатный useAsyncData; ключи включают идентичность/параметры, корзина разделяется в пределах Nuxt app. Мутации возвращают Promise результата и отклоняются при ошибке; ошибка также сохраняется в `error: CommerceErrorData | null`. Для отображения достаточно `error.value?.message/code/statusCode`. После смены пользователя очищаются данные предыдущего кабинета/корзины/заказа; другой SSR request имеет отдельный Nuxt app.

Запросы выполняются только через [BFF, API №104](api.md#104-commerce-bff--текущая-сессия-покупателя-этап-9). JWT/cart_id хранятся в зашифрованной HttpOnly SameSite=Lax cookie H3 (24 часа), не в localStorage, URL или payload. Требуется `NUXT_SESSION_PASSWORD` (генератор секретов); при HTTPS cookie Secure. Мутации требуют JSON и точный Origin `NUXT_PUBLIC_SITE_URL`. Приватный SSR пробрасывает Set-Cookie и помечает ответ `private, no-store`, `Vary: Cookie`. Страницы с кабинетом нельзя добавлять в общий CDN-кеш/пререндер.

Действия упорядочиваются в пределах одного Nuxt app штатными Promise; повторный одновременный complete разделяет один Promise. Между вкладками/процессами собственной блокировки нет: окончательные права, остатки, суммы и конкурентный complete проверяет существующий backend. Автоматического retry мутаций нет. Поддерживаемые ошибки: 400 валидация, 401 сессия, 403 Origin, 404 нет права/ресурса, 409 конфликт, 415 content-type, 422 identity уже существует, 429 лимит, 503/504 backend/таймаут. SDK 2.23 не предоставляет точный Retry-After upstream; повтор решает интерфейс. Не передавайте произвольные browser headers в Medusa.

### useAuth

`useAuth()` → `UseAuthReturn`: data/customer (`CustomerView|null`), loggedIn, общие состояния; `login(email,password)`, `register({email,password,first_name?,last_name?,phone?})`, `logout()`, `refreshToken()` возвращают покупателя либо null. `refresh()` перечитывает текущую сессию; `requestPasswordReset(email)` и `resetPassword(token,password)` возвращают `{success}`. Регистрация использует штатные identity/customer/login, resume существующей identity проверяет пароль. Logout удаляет cookie и последний гостевой proof; JWT Medusa stateless, глобальный отзыв токена этим не создается. API: [auth.md](auth.md), BFF №104.

```ts
const auth = useAuth()
const signIn = (email: string, password: string) => auth.login(email, password)
const signOut = () => auth.logout()
const name = computed(() => auth.customer.value?.first_name ?? 'Гость')
// Отдельный обработчик страницы сброса: await auth.resetPassword(token, newPassword)
```

### useCustomer

`useCustomer()` → `UseCustomerReturn`: data `CustomerView|null`; `me()/refresh()` читают профиль; `update({first_name?,last_name?,phone?})`. `addresses.data` — computed адресов; `list()/create(StoreCreateCustomerAddress)/update(id,StoreUpdateCustomerAddress)/remove(id)` используют официальные типы HttpTypes. Мутации возвращают обновленного покупателя и обновляют общую auth-сессию. Чужой адрес не раскрывается. API: [auth.md](auth.md), BFF №104.

```ts
const customer = useCustomer()
const saveName = (first_name: string) => customer.update({ first_name })
const saveAddress = () => customer.addresses.create({ first_name: 'Иван', address_1: 'Ленина, 1', city: 'Москва', country_code: 'ru' })
```

### useCart

`useCart()` → `UseCartReturn`: data `CartView|null`, revision, общие состояния. GET пустой сессии не создает корзину. `getOrCreate()` использует регион useStore; `update(StoreUpdateCart)` разрешает только поля BFF (регион, email, адреса, locale), `updateContact(email,shipping_address?,billing_address?)`, `addItem(variant_id,quantity=1)`, `updateItem(lineId,quantity)`, `removeItem(lineId)`, `promotions.apply(codes)/remove(codes)`, `claim()`, `recalculateTaxes()`. Результат — актуальная CartView, суммы вычисляет Medusa. `clear()` очищает только отображаемый снимок (используется checkout), не удаляет серверную корзину. Нельзя передать cart_id/клиентскую сумму. API: [checkout.md](checkout.md), BFF №104.

```ts
const cart = useCart()
const add = (variantId: string) => cart.addItem(variantId, 1)
const applyPromo = (code: string) => cart.promotions.apply([code])
const total = computed(() => cart.data.value?.total ?? 0)
```

### useShipping

`useShipping()` → `UseShippingReturn`: data — StoreShippingOption[], selectedOption, shippingTotal; `options()/refresh()` перечитывают варианты текущей корзины; `select(optionId,data?)` возвращает CartView и обновляет корзину. `calculate(optionId,data?)` → StoreShippingOptionResponse для штатного calculated provider. Встроенный manual provider не умеет calculate: вернет штатную ошибку, его flat rate читается из options. Смена корзины инвалидирует чтение по revision. API: [shipping.md](shipping.md), BFF №104.

```ts
const shipping = useShipping()
const chooseShipping = (id: string) => shipping.select(id)
const delivery = computed(() => shipping.shippingTotal.value)
```

### usePayment

Только контракт SDK. В UI версии 10.10 оплата и завершение заказа отключены. Фрагменты выбора провайдера и complete применимы только к изолированному тестовому сценарию.

`usePayment(region?)` → `UsePaymentReturn`: реактивный region, иначе регион корзины/useStore; data — StorePaymentProvider[], status, общие состояния; `providers()/refresh()`, `select(provider_id,data?)`, `updateClientData(client_data)` возвращают CartView. Collection/session выбираются сервером из текущей корзины; приватные payment IDs/data не выдаются. V1 — существующие demo/COD провайдеры; подключения эквайринга этим не создаются. API: [payments.md](payments.md), BFF №104.

```ts
const payment = usePayment()
const payOnDelivery = () => payment.select('pp_cod_cash') // используйте id из payment.data
const status = computed(() => payment.status.value)
```

### useCheckout

`useCheckout()` → `UseCheckoutReturn`: data — OrderView|null, общие состояния; `complete()` возвращает OrderView, требует email, использует штатный complete и обновляет cart. `refresh()` читает последний заказ по proof. Сохраняется только последний гостевой proof, до logout/истечения cookie; старая история доступна владельцу после входа/transfer. Повтор complete без новой корзины возвращает последний заказ. API: [checkout.md](checkout.md), BFF №104.

```ts
const cart = useCart()
const checkout = useCheckout()
const submit = async (email: string) => {
  await cart.updateContact(email)
  // До complete выбрать адрес, доставку и provider через useShipping/usePayment.
  return await checkout.complete()
}
```

### useOrders

`useOrders(params={}, options={})` → `UseOrdersReturn`; params реактивны `{limit?,offset?}`; data — `{orders:OrderView[],count,limit,offset}`, selectedOrder — OrderView|null; `list()/refresh()`, `get(id)` возвращает заказ; `transfer(id, operation, input={})` → `{success}`. Operation request/cancel/accept/decline; input token?/description?/update_order_email?. Список требует входа; get также принимает последний гостевой заказ текущей cookie. API: [auth.md](auth.md), BFF №104.

```ts
const offset = ref(0)
const orders = useOrders(() => ({ limit: 10, offset: offset.value }))
const openOrder = (id: string) => orders.get(id)
const acceptTransfer = (id: string, token: string) => orders.transfer(id, 'accept', { token })
```

### useOrderTracking

`useOrderTracking(orderId='')` → `UseOrderTrackingReturn`: orderId реактивен; data — OrderTracking|null (fulfillments/items/labels/status), общие состояния; `tracking(id)` выбирает заказ и обновляет состояние, `refresh()` перечитывает текущий. Пустой ID не вызывает backend. Метки/статусы приходят из существующего API №64, не выводятся из UI-логики. API: [№64](api.md#64-отслеживание-отгрузок-покупателем-store), BFF №104.

```ts
const route = useRoute()
const tracking = useOrderTracking(() => String(route.params.id ?? ''))
const shipments = computed(() => tracking.data.value?.fulfillments ?? [])
```

## Контент и SEO (9.7)

Контентные загрузки возвращают исходный thenable AsyncData: data/pending/error/refresh/status/execute/clear, `CommerceQueryOptions` и реактивные аргументы как в публичном SDK. `useContent/useNews` — синхронные фабрики методов, каждый метод возвращает AsyncData. Тип каждого экспортируется как Use…Return. Обработчики вызывают существующий **ContentSource** server-only; source local/medusa не попадает в браузер. Ошибка `error.value?.data?.kind` сохраняет ContentErrorKind, code/statusCode/message; 400 invalid_request, 503 source/degraded. Отсутствующий detail — успешный конверт с null. Render Markdown и sanitization выполняются только Nitro. API: [№105](api.md#105-content-bff--чтение-contentsource) и [content.md](content.md).

**useContent()**: `getPage(slug, options?)` → ContentPageResponse `{page,bodyHtml}`, `listPages({limit?,offset?},options?)` → PaginatedContent<ContentPage>.

```ts
const content = useContent()
const page = await content.getPage('about')
const pages = await content.listPages({ limit: 10, offset: 0 })
// В шаблоне допустим v-html только page.data.value?.bodyHtml (серверный sanitizer).
```

**useNews()**: `getArticle(slug,options?)` → ContentArticleResponse `{article,bodyHtml}`; `list({limit?,offset?,category?},options?)` → PaginatedContent<NewsArticle>; `categories(options?)` → `{categories:NewsCategory[]}`.

```ts
const news = useNews()
const categories = await news.categories()
const articles = await news.list({ limit: 10 })
const article = await news.getArticle('otkrytie-magazina') // отсутствующий slug дает article:null
```

**useBanners(params={},options?)**: реактивный `{placement?}` → `{banners:Banner[]}`.

```ts
const banners = await useBanners({ placement: 'home' })
```

**useHomeContent(options?)** → `{home:HomeContent|null}`.

```ts
const home = await useHomeContent()
```

**useNavigation(location='header',options?)**: реактивный header/footer → `{navigation:SiteNavigation|null}`.

```ts
const navigation = await useNavigation('footer')
```

**useSiteSettings(options?)** → `{settings:SiteSettings|null}`.

```ts
const settings = await useSiteSettings()
const contacts = computed(() => settings.data.value?.settings?.contacts)
```

**useStoreSeo(entity,handle,options?)**: реактивные entity product/category/collection и handle; data — `{seo:CommerceSeo|null,notFound:boolean,seoTextHtml:string}`. Использует существующие Store SEO API через разрешенный Nitro-мост с sanitizer, API [№106](api.md#106-commerce-seo-bff). 404 ресурса → notFound:true, пустой handle — локальный конверт. Другие ошибки сохраняются.

```ts
const route = useRoute()
const seo = await useStoreSeo('product', () => String(route.params.handle ?? ''))
const seoHtml = computed(() => seo.data.value?.seoTextHtml ?? '')
```

**useSeoContent()**: `compose(input)` → computed метаданных SeoContentInput (реактивные title?/description?/seo?/global?/path?). Объединяет индивидуальное SEO с глобальными настройками, уважает явный robotsIndex:false, применяет titleTemplate `%s`, canonical привязывает к настроенному siteUrl, блокирует javascript/protocol-relative URL. Регистрирует реактивный useHead: title, description, robots, canonical, OpenGraph image/title/description. Собственных сетевых pending/error нет; глобальные settings используют общий useSiteSettings. Ошибку settings при необходимости отображайте через него. JSON-LD/компонент отображения SEO-текста — этап 10.

```ts
const page = await useContent().getPage('about')
const metadata = useSeoContent().compose(() => ({
  title: page.data.value?.page?.title,
  seo: page.data.value?.page?.seo,
}))
```

## Нереализованные зависимости и ограничения

Формы/отзывы подключены после функциональной приемки backend 8.9/8.10. `useProductSeo/useCategorySeo/useCollectionSeo` из прежней дорожной карты заменены одним параметризованным useStoreSeo (без трех одинаковых оберток). Всего доступны 32 composables (31 из исходного запроса и отдельная отправка отзыва), включая сохраненные useCommerce/useStore. Окончательный дизайн и пользовательские правки catalog.vue не изменялись.

Сессия cookie выдерживает перезапуск Nitro при неизменном секрете, но отдельного session store/глобального logout/межвкладочного lock нет. Ротация NUXT_SESSION_PASSWORD завершает текущие сессии. До production следует настроить HTTPS, точный siteUrl и доверенный proxy/IP rate limiting; upstream Retry-After недоступен через SDK2.23. Изменяющие данные интеграционные проверки выполняются **только** через `make test` / `make test-sdk` (новый Compose-проект на каждый запуск), в изолированных БД/Redis/Meilisearch/Mailpit/файловых volumes; рабочий `make test` для этого этапа не запускался. Результат актуальной полной регрессии — в PROGRESS.md.

Изоляция всех integration усилена 02.12.2026: общий guard, новый чистый demo-store на каждый прогон, readiness Nuxt/API, выбор demo ID по handle. Прямые команды vitest на основном магазине теперь отклоняются. Актуальный запуск — [testing.md](testing.md).


## Формы и отзывы: публичные интерфейсы и примеры

Типы: `shared/types/forms.ts`, `shared/types/product-reviews.ts`; каждый composable экспортирует именованный `Use…Return`. Публичные загрузки возвращают штатный thenable AsyncData с `data/pending/error/refresh/status/execute/clear`. Реактивные ключи, SSR payload и AbortSignal использует существующий `usePublicCommerceQuery`. Рейтинг и подтверждение покупки вычисляются исключительно backend.

**`useForm(slug: MaybeRefOrGetter<string>, options?: CommerceQueryOptions)`** — `data: {form: StoreForm | null}`. Пустой slug, выключенная/отсутствующая форма → null без ошибки; остальные ошибки в общем Nuxt error. Поля `StoreForm` — slug/title/description/success_message/fields/consent. Получателей email и ответов здесь нет. API: GET `/store/forms/:slug` (№107).

```ts
const route = useRoute()
const form = await useForm(() => String(route.params.slug ?? 'contact'))
const fields = computed(() => form.data.value?.form?.fields ?? [])
// Каждый field содержит key/type/label/required/order и необязательные ограничения.
```

**`useFormSubmission(slug: MaybeRefOrGetter<string>)`** — локальные `data: Ref<FormSubmissionResult | null>`, `error: Ref<CommerceErrorData | null>`, computed pending; `submit(input, idempotencyKey?)`, `reset()`, `refresh()` определения формы. `FormSubmissionInput = {values: Record<string,string|number|boolean>, consent?: boolean, honeypot?: string}`. Результат `{success: boolean, message: string}`. submit отклоняет Promise при ошибке; error сохраняет типизированный CommerceError. 400 — валидация, 404 — форма скрыта, 409 — ключ уже использован для другого ответа, 429 — лимит. Ключ попытки генерируется один раз на экземпляр; повтор после сетевой ошибки использует его снова. Для нового ответа сначала reset. Не вызывать reset после неизвестного результата сети. Значения копируются в момент submit, не попадают в Nuxt payload или localStorage.

```ts
const sender = useFormSubmission('contact')
async function send() {
  try {
    await sender.submit({ values: { email: 'buyer@example.test', message: 'Вопрос о доставке' }, consent: true })
  } catch { /* показать sender.error.value?.message */ }
}
// Имена email/message и необходимость consent должны соответствовать реальной форме.
// sender.refresh() перечитывает определение, НЕ повторяет отправку.
// sender.reset() начинает новую попытку с новым ключом.
```

Параметр `idempotencyKey` позволяет явно передать ранее сохраненный неприватный ключ попытки (16–100 латинских букв/цифр/_/-). Автоматического сохранения ключа или персональных данных нет; после перезагрузки приложения без такого ключа невозможно распознать повтор гостевой отправки. Запись ключа и уникальность сохраняются PostgreSQL при перезапуске backend. Поля формы/согласие при повторе проверяются по первоначальному snapshot.

**`useProductReviews(productId: MaybeRefOrGetter<string | null | undefined>, params?: MaybeRefOrGetter<{limit?: number; offset?: number}>, options?: CommerceQueryOptions)`** — `data: ProductReviewsResponse`: reviews/count/limit/offset/stats. stats — count/average/distribution (ключи 1–5); только опубликованные отзывы. Пустой ID дает локальный пустой результат; неизвестный/недоступный товар → 404 в error. Пределы limit 1–100, offset>=0 проверяет backend. API: GET `/store/products/:id/reviews` (№108). Это ID товара, не handle.

```ts
const product = await useProduct('hudi-polyarnoe')
const offset = ref(0)
const reviews = await useProductReviews(() => product.data.value?.product?.id, () => ({ limit: 10, offset: offset.value }))
const average = computed(() => reviews.data.value?.stats.average ?? 0)
```

**`useProductReviewSubmission(productId: MaybeRefOrGetter<string | null | undefined>)`** — data с receipt `{id,status}` либо null, pending/error, `submit({rating,title,body})`, `reset()`, `refresh()` публичных отзывов. Только BFF и HttpOnly customer session. API №109 → POST `/store/products/:id/reviews` (№108). 401 — нет покупателя, 403 — нет подтвержденной покупки, 409 — другой отзыв этой пары уже существует, 400 — валидация, 429 — лимит. Первоначальный статус pending, публикация выполняется менеджером; отправка не меняет публичный рейтинг. Точный повтор возвращает прежний receipt, включая после перезапуска процесса.

```ts
const product = await useProduct('hudi-polyarnoe')
const auth = useAuth()
const sender = useProductReviewSubmission(() => product.data.value?.product?.id)
async function sendReview() {
  if (!auth.loggedIn.value) return // страница может предложить вход
  try { await sender.submit({ rating: 5, title: 'Отличный товар', body: 'Размер подошел.' }) }
  catch { /* показать sender.error.value?.message */ }
}
```

Обе mutation-обертки используют существующий сериализованный BFF action, но собственные локальные data/error; форма и отзыв не делят ошибку. При смене slug/товара/покупателя результаты очищаются; запоздалый результат не записывается в новый контекст (`409 context_changed`). Такой отказ не отменяет уже подтвержденную сервером запись. refresh только перечитывает публичные данные; submit выполняется явным действием пользователя, не при SSR. StoreForm добавлен отдельным запросом 03.12.2026 (см. ниже); UI отзывов и JSON-LD остаются этапом10.

## Файловые формы (расширение 03.12.2026)

useFormSubmission.submit принимает File в values[fieldKey] либо JSON `{filename,content_base64}`. File кодируется только при действии submit, не попадает в Nuxt payload/localStorage. Сервер проверяет байты/формат/размер и сохраняет приватный файл; публичный receipt не содержит ссылки. useForm возвращает type:file, max_file_size_mb (default5,1..20), accepted_extensions для accept. Пример произвольной страницы и реальные границы CMS formSlugs — [forms.md](forms.md#разместить-форму-на-собственной-nuxt-странице). Прежний PDF от02.12 фиксирует срез до файловых полей; актуальное расширение описано здесь. Повтор с прежним ключом не создает новые вложения; refresh не повторяет submit.

### Готовый renderer StoreForm (03.12.2026)

`<StoreForm slug="contact" />` переиспользует useForm/useFormSubmission и поддерживает все типы, File, согласие и состояния. Пропсы, события, правила очистки и пример CMS — [forms.md](forms.md#storeform-готовый-компонент-по-slug-03122026). Это согласованная отдельная часть этапа10; дизайн пользовательских страниц не изменяется.

## CMS storefront (этап10, 03.12.2026)

/news → useNews.list/categories + usePagination(syncUrl,maxLimit=100). /news/:slug → useNews.getArticle; /:slug → useContent.getPage. Обе детальные страницы: useSeoContent/useSiteSettings, ContentForms → StoreForm → useForm/useFormSubmission. useNavigation используется в ContentNavigation в нейтральном CMS layout; существующая шапка/страницы магазина не переписываются. useStoreSeo остается коммерческим SEO (product/category/collection); CMS передает seo из собственного DTO, не делает фиктивных коммерческих запросов. Пример вставки: `<ContentForms :slugs="page.formSlugs" />`. usePagination получил необязательный maxLimit: верхняя граница URL limit, прежнее поведение без опции сохранено. Рендер bodyHtml серверный, не raw Markdown/v-html из стороннего ввода. Полный контракт — content.md; статус приемки — PROGRESS.md.

URL Redirects: `createCommerceClient(...).redirects.resolve(path, options?)` → `Promise<UrlRedirectResolution>` (`redirect:null | {from_path,location,status_code:301}`). Переиспользует общий Medusa transport/CommerceError/signal/timeout; Store API `/store/url-redirects/resolve`, publishable key. Отдельный composable не нужен: серверный Nitro middleware вызывает метод до SSR и отправляет301. Для страницы/новости используйте типизированные useContent/useNews, не клиентский router.replace для исторических URL.

## Использование в главной (10.2)

Страница '/' использует существующие useHomeContent, useBanners({placement:'home-top'}), useProducts({limit:6,order:'-created_at'}), useStore и useSeoContent. Сигнатуры, типы и число32composables сохранены. HomeBlocks принимает optional presentation field bodyHtml, которое существующий Nitro content endpoint создает рядом с Markdown text; это frontend HTML-проекция, не новый метод/тип SDK. Другие consumers HomeContent продолжают использовать прежний контракт. Backend публикацию/расписание/цены/остатки на клиенте не дублируем.

### Уточнение пагинации каталога/поиска14.12.2026

CatalogResponse.pagination.total остается полным точным количеством совпадений; optional accessibleTotal — доступное окно для постраничного просмотра. Для usePagination используйте `pagination.accessibleTotal ?? pagination.total`, отдельно показывая total. hasMore учитывает окно. Размеры12/24/48 сохранены, механизм SDK/32composables не менялся. Отсутствие нового поля совместимо со старым backend. Согласованное исправление и пример11100/5000 — в storefront.md.


## Заполненные коллекции каталога

GET /store/available-collections требует publishable API key. Возвращает { collections, count, limit, offset } для коллекций с опубликованными товарами в каналах ключа. limit от 1 до 100, по умолчанию 50, offset от 0. Сортировка по title и id. Наличие на складе не требуется. Пустые и недоступные каналу коллекции исключены до пагинации. Используются два общих запроса Medusa Query API, чтение не зависит от поискового индекса. Текущая реализация читает связи опубликованных товаров на сервере, поэтому при росте каталога следует замерить объём и время запроса.

В фильтре каталога используется `useCollections({ has_products: true, limit: 50 })`. Параметр has_products необязательный boolean. Без него прежний список коллекций остаётся доступен. Для этого режима передавайте только limit и offset. Ответ сохраняет форму StoreCollectionListResponse.
