# Кастомизация и расширение Starter Kit (Medusa 2.23.0)

## Действия в ленте Admin

В Dashboard 2.23.0 нет зоны виджетов внутри окна уведомлений. Локальный плагин `backend/src/utils/feed-admin-plugin.ts` подключает React-компонент `FeedDelete` к заголовку и личным записям при сборке Vite и предварительной сборке зависимостей в dev. Установленные файлы остаются без изменений. Компонент использует Medusa UI, штатный кеш React Query и [Admin API](api.md#удаление-личных-уведомлений-admin).

Привязка зависит от внутренней разметки и ключа кеша Dashboard. При обновлении Medusa запустить `cd backend && pnpm exec ts-node --transpile-only tests/feed-delete.test.ts`, проверить сборку и обе кнопки в колокольчике. Для применения изменений перезапустить dev-сервер или пересобрать production Admin.

Практическое руководство для разработчика: как расширять eCommerce Starter Kit, не изменяя ядро Medusa. Охватывает все штатные механизмы расширения Medusa 2.23.0, точки расширения конкретного проекта и проверенные образцы из его кода.

Принципы (AGENTS.md): **Medusa First, Custom Last** — прежде чем писать код, проверь штатный механизм; **Backend First, Frontend Last**; **KISS/DRY/YAGNI**; ядро Medusa (`node_modules`) не изменяется.

Связанные документы: [events.md](events.md) — каталог событий; [upgrading.md](upgrading.md) — обновление и сопровождение; отраслевые руководства — [payments.md](payments.md), [shipping.md](shipping.md), [notifications.md](notifications.md), [auth.md](auth.md), [content.md](content.md), [seo.md](seo.md), [search.md](search.md), [indexing.md](indexing.md), [testing.md](testing.md), [api.md](api.md), [composables.md](composables.md).

---

## 1. Порядок расширения (лестница решений)

Каждая новая потребность решается по очередности — **от дешевле к дороже**:

| № | Уровень | Примеры в проекте |
|---|---|---|
| 1 | **Конфигурация** — переменные `.env`, опции модулей в `medusa-config.ts`, cron-расписания, лимиты | `SMTP_*`, `SEARCH_RECONCILE_CRON`, `webhook_delay` |
| 2 | **Штатная точка расширения Medusa** — workflow hook, middleware на штатном маршруте, подписчик на штатное событие, штатные workflows/core-flows | guard-ы 5.2.x, подписчики 6.4 |
| 3 | **Собственный модуль или provider** — когда данных/логики нет в ядре | `catalog-attributes`, `content`, `notification-smtp`, демо-платежи |
| 4 | **Собственный workflow** — доменная операция на штатном движке | Forms/Reviews: проверка и сохранение в одном шаге; сценарий E — многошаговая операция |
| 5 | **Контролируемый patch** — исключение: фиксируется в [PROGRESS.md](PROGRESS.md) с обоснованием и стратегией обновления | не применялся |
| 6 | **Fork ядра** — крайняя мера, выходящая за рамки поддержки Starter Kit | запрещен в V1 |

**Запрещено**: ручное изменение файлов в `node_modules` (любой фикс-vanishing при переустановке; pnpm store read-only для проекта). Всё, что требует изменения ядра, — либо обходится штатной точкой расширения, либо фиксируется как ограничение/техдолг в PROGRESS.md.

---

## 2. Аудит механизмов расширения Medusa 2.23.0

Все факты ниже проверены по установленным пакетам `@medusajs/*@2.23.0` и рабочему коду Starter Kit. Формат: назначение → когда использовать / когда не использовать → расположение → пример → регистрация → ограничения.

### 2.1 Custom Modules (собственные модули)

- **Назначение**: собственные данные + бизнес-логика внутри Medusa-приложения (таблицы в общей PostgreSQL, собственный сервис, события моделей, собственные Admin/Store API поверх).
- **Когда использовать**: данные, которых нет в ядре (характеристики, контент), с полноценным CRUD, валидацией и админкой.
- **Когда не использовать**: для пары скалярных полей у существующей сущности (см. 2.4 Module Links и рецепт «Собственные данные товара» в §3.2); для интеграций без собственного хранения (достаточно подписчика).
- **Расположение**: `backend/src/modules/<module-name>/` — `index.ts` (регистрация), `models/`, `service.ts`, `migrations/`, `utils/`.
- **Регистрация**: массив `modules` в [medusa-config.ts](../backend/medusa-config.ts) (`{ resolve: "./src/modules/<name>" }`). Имя модуля — **snake_case** (линтер `@medusajs/module-name-snake-case`); имя контейнера может отличаться.
- **Минимальный пример** (эталон проекта — [catalog-attributes/index.ts](../backend/src/modules/catalog-attributes/index.ts)):

```ts
import { Module } from "@medusajs/framework/utils"
import MyModuleService from "./service"

export const MY_MODULE = "my_module" // snake_case

export default Module(MY_MODULE, { service: MyModuleService })
```

- **Типизация**: проект экспортирует класс сервиса из `index.ts` (`export { CatalogAttributeModuleService }`) — потребители резолвят типизированно: `container.resolve<CatalogAttributeModuleService>(CATALOG_ATTRIBUTES_MODULE)`. Официальный шаблон Medusa — отдельный `interface MyModuleService extends MedusaService<{ MyEntity: ... }> {}` в `service.ts` и его экспорт; в проекте достаточно класса.
- **Ограничения**: отдельная БД не поддерживается штатным loader-ом (модули живут в общей БД приложения — KISS); имя события моделей выводится из имени модуля; миграции генерируются и применяются штатными командами (`make migrate`).
- **Образцы в проекте**: `catalog-attributes` (этап 3), `content` (этап 7, решение №47) — оба с моделями, сервисом, валидацией, API и админкой.
- **Документация Medusa**: https://docs.medusajs.com/learn/fundamentals/modules

### 2.2 DML Models (модели данных)

- **Назначение**: типизированная декларация таблицы модуля; генерирует миграцию и типы DTO.
- **Когда использовать**: любая собственная сущность.
- **Расположение**: `backend/src/modules/<name>/models/<entity>.ts` + `index.ts`.
- **Минимальный пример** (фрагмент реального [attribute.ts](../backend/src/modules/catalog-attributes/models/attribute.ts)):

```ts
import { model } from "@medusajs/framework/utils"

const Attribute = model.define("attribute", {
  id: model.id().primaryKey(),
  code: model.text(),
  name: model.text(),
  unit: model.text().nullable(),
  filterable: model.boolean().default(true),
  position: model.number().default(0),
  data_type: model.enum(["text", "number", "boolean", "select", "multi_select"]).default("text"),
})

export default Attribute
```

- **Регистрация**: модели передаются в `MedusaService({ ... })` сервиса; миграция — `make migrate` (генерация миграций модуля — штатная CLI Medusa в папку `migrations/` модуля).
- **Типизация**: вывод типов из DML; связи — `model.belongsTo()/hasMany()` (в проекте внешние ключи хранятся явными полями `*_id` — проще и достаточно).
- **Ограничения**: DML — не произвольный SQL: сложные индексы (частичные уникальные с учетом soft delete) пишутся вручную в миграции (образец — Content Module 7.4); уникальность на уровне БД обязательна для slug-полей (соревнование запросов → контролируемая 400, образец — [content/service.ts](../backend/src/modules/content/service.ts)).
- **Образцы**: 4 модели catalog-attributes, 7 моделей content.
- **Документация**: https://docs.medusajs.com/learn/fundamentals/modules#1-create-data-model

### 2.3 MedusaService (сервис модуля)

- **Назначение**: базовый класс сервиса модуля — генерирует полный CRUD для каждой модели (`createAttributes`, `updateAttributes`, `listAttributes`, `retrieveAttribute`, `deleteAttributes`, soft delete + `withDeleted`, пакетные операции) и **автоматически эмитирует события моделей** (§2.10).
- **Когда использовать**: всегда для сервиса модуля — CRUD не пишется руками (DRY).
- **Когда не использовать**: «чистый» провайдер интеграции (без моделей) — это ModuleProvider, не MedusaService.
- **Минимальный пример** (фрагмент [content/service.ts](../backend/src/modules/content/service.ts)):

```ts
import { MedusaService } from "@medusajs/framework/utils"
import { ContentPage } from "./models"

class ContentModuleService extends MedusaService({ ContentPage }) {
  // только бизнес-операции; CRUD сгенерирован
  async publishContentPage(id: string) { /* ... */ }
}
```

- **Ограничения** (проверено проектом):
  - `create*` возвращает **массив** — seed-код, взявший `.id` у результата, получал `undefined` (первопричина дефекта 7.9);
  - автоматические события моделей несут минимум данных `{ id }` — резолвинг в подписчике;
  - `attached/detached` не эмитируются для собственных модулей (состав эмиссии проверяется пробой — решения №№19/23);
  - уникальные нарушения БД не транслируются в `MedusaError` автоматически — оборачивайте в контролируемую 400 (образец `isUniqueViolation` в content/service.ts).
- **Образцы**: оба модуля проекта — эталон «CRUD сгенерирован, бизнес-операции написаны».
- **Документация**: https://docs.medusajs.com/learn/fundamentals/modules#4-create-module-service

### 2.4 Module Links (связи модулей)

- **Назначение**: связь собственной модели с моделью ядра или другого модуля (join-таблица, управляемая Medusa) + чтение связей через Query API.
- **Когда использовать**: собственная сущность, которую нужно присоединять к товарам/заказам/покупателям в общем графе (пакетные операции из Admin UI ядра, единый запрос данных сущность+связь).
- **Когда не использовать**: связь уже существует штатно (в 2.23 десятки встроенных links: `order_fulfillment`, `cart_payment_collection`, `order_payment_collection`, `product_sales_channel` и др. — читайте их Query API без создания новых); данные касаются только вашей пары таблиц внутри одного модуля (обычный FK в DML); для полей расширяемой сущности достаточно `metadata` (SEO этапа 8 — сравнение в [seo.md](seo.md) §3).
- **Расположение**: `backend/src/links/<name>.ts` (глобальная папка проекта; загружается LinkLoader-ом).
- **Минимальный пример**:

```ts
import { defineLink, Modules } from "@medusajs/framework/utils"
import { MY_MODULE } from "../modules/my-module"
import MyEntity from "../modules/my-module/models/my-entity"

// двусторонняя связь MyEntity ↔ Product
export default defineLink(
  { service: MY_MODULE, model: MyEntity },
  Modules.PRODUCT
)
```

- **Регистрация**: файл в `src/links` загружается автоматически; **требует миграции** (`make migrate`); чтение — `query.graph` с полем модели по link.
- **Типизация**: имена полей связи выводятся из defineLink.
- **Ограничения**: read-only связь (без join-таблицы) — опция `readOnly` третьим аргументом `defineLink(..., { readOnly: true, isList? , shortcut? })` (проверено по d.ts 2.23); удаление link-ов в running-системе требует миграций. Starter Kit **не создает собственных links** — потребности закрыты штатными и `metadata.seo`; решение о link принимается по критериям seo.md §3 (12 критериев) и фиксируется в PROGRESS.md.
- **Образцы в проекте**: потребление **штатных** links через Query API — [utils/notifications.ts](../backend/src/utils/notifications.ts) (`order_payment_collection`, `order_fulfillment`), tracking-маршрут 6.4.1, payment-access guard 5.3.1 (`cart_payment_collection`).
- **Документация**: https://docs.medusajs.com/learn/fundamentals/module-links

### 2.5 Query API (граф запросов)

- **Назначение**: единый граф запросов поверх всех модулей и links — единственный способ читать связанные данные из разных модулей без ручных джойнов; повсеместный стандарт проекта.
- **Когда использовать**: любой сценарий «сущность + связанные сущности» (в т.ч. внутри подписчиков, маршрутов, сервисов).
- **Когда не использовать**: прямые SQL-запросы к таблицам ядра (кроме служебных задач с обоснованием — образец: JSONB-проверки guard-а файлов 8.2 через `PG_CONNECTION`); обращение к другому модулю через его приватные таблицы.
- **Расположение**: резолвинг — `container.resolve(ContainerRegistrationKeys.QUERY)`.
- **Минимальный пример** (фрагмент [utils/notifications.ts](../backend/src/utils/notifications.ts)):

```ts
const query = container.resolve<QueryGraph>(ContainerRegistrationKeys.QUERY)
const { data } = await query.graph({
  entity: "order",
  fields: ["id", "email", "items.title", "items.quantity", "payment_collections.payment_sessions.provider_id"],
  filters: { id: orderId },
})
```

- **Типизация**: `QueryGraph` в проекте — минимальный **локальный** тип поверх `query.graph` ([utils/notifications.ts](../backend/src/utils/notifications.ts), образец для подписчиков); официальный контракт — `@medusajs/framework/types` (`RemoteQueryFunction`/`QueryContext`); поля — строки по схеме сущности.
- **Ограничения**: soft-deleted записи по умолчанию скрыты (нужен сервис модуля с `withDeleted` — образец 3.6.1); результат — `{ data: [...] }`; суммы приходят как BigNumber (нормализация — utils/notifications.ts).
- **Образцы**: все подписчики уведомлений, tracking-маршрут, каталог-сервис, SEO-маршруты 8.4.
- **Документация**: https://docs.medusajs.com/learn/fundamentals/query-api (или /advanced/module-links/query-api в старых URL)

### 2.6 Workflows

- **Назначение**: декларативные многошаговые процессы: транзакционность (компенсации шагов при сбое), идемпотентность, длинные транзакции (retentionTime), запуск из маршрутов/подписчиков/job-ов/CLI, собственные hooks.
- **Когда использовать**: многошаговая запись с возможностью отката; процесс, который могут запускать разные точки входа.
- **Когда не использовать**: одношаговая операция (вызовите сервис модуля напрямую); чистое чтение (Query API); V1 Starter Kit не имеет собственных workflows — все потребности закрыты штатными (Medusa First; при появлении своей потребности — сначала hook штатного workflow).
- **Расположение**: `backend/src/workflows/<name>.ts` — саморегистрируются при импорте (loader сканирует `src/workflows`, включая `index.ts`).
- **Минимальный пример**:

```ts
import { createWorkflow, WorkflowResponse } from "@medusajs/framework/workflows-sdk"

const myWorkflow = createWorkflow("my-workflow", function (input: { id: string }) {
  // steps...
  return new WorkflowResponse({ ok: true })
})

// запуск: await myWorkflow(container).run({ input })
export default myWorkflow
```

- **Регистрация**: файл в `src/workflows`; запуск — `myWorkflow.runAsStep` внутри другого workflow или `myWorkflow(container).run({ input })`.
- **Ограничения**: вход/выход сериализуются — шаги не могут передавать функции; компенсации описываются явно у каждого шага.
- **Образцы в проекте**: только потребление штатных (`createNotifications` внутри подписчиков, `processPaymentWorkflow` в демо-webhook, `uploadFilesWorkflow` в seed) — собственные workflows не потребовались.
- **Документация**: https://docs.medusajs.com/learn/fundamentals/workflows

### 2.7 Workflow Steps

- **Назначение**: единица работы workflow с компенсацией (откатом) при сбое последующих шагов.
- **Расположение**: `backend/src/steps/<name>.ts` или рядом с workflow.
- **Минимальный пример**:

```ts
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"

export const myStep = createStep("my-step", async (input: { id: string }, { container }) => {
  // основная работа
  return new StepResponse({ done: true }, { id: input.id }) // 2-й аргумент — данные компенсации
}, async (compensationData, { container }) => {
  // откат при сбое последующих шагов
})
```

- **Ограничения**: компенсация получает данные, переданные вторым аргументом `StepResponse`; шаги идемпотентны при ретраях движка (Redis-движок включен в проекте).
- **Образцы**: проект не пишет собственные шаги (штатные покрывают); компенсации видны в поведении ядра — `compensatePaymentIfNeededStep` в `completeCartWorkflow` возвращает оплату при сбое завершения корзины (исходники 2.23).
- **Документация**: https://docs.medusajs.com/learn/fundamentals/workflows/step

### 2.8 Workflow Hooks

- **Назначение**: официальные точки расширения **штатных** workflow: ваш код выполняется внутри workflow как псевдо-шаг — без копирования workflow и без изменений ядра.
- **Когда использовать**: добавить бизнес-правило/контекст в штатный процесс (сценарий B — проверка checkout; контексты ценообразования `setPricingContext`/`setPromotionContext`/`setShippingOptionsContext`/`setTaxLineContext`).
- **Когда не использовать**: реакция на свершившийся факт (subscriber — после; hook — до/в процессе); изменение итогов корзины через hook `validate` в completeCart запрещено самим ядром (JSDoc: «Don't use this hook to mutate the cart's line items or totals»).
- **Расположение**: обработчики — `backend/src/workflows/hooks/<name>.ts` (любой файл под `src/workflows` импортируется; регистрация обработчика — побочный эффект импорта).
- **Минимальный пример** (сценарий B, §4.2):

```ts
// backend/src/workflows/hooks/complete-cart-validate.ts
import { completeCartWorkflow } from "@medusajs/medusa/core-flows"

completeCartWorkflow.hooks.validate(async ({ input, cart }, { container }) => {
  // бизнес-правило; throw останавливает checkout до создания заказа и авторизации платежа
})
```

- **Проверенный реестр потребляемых hooks в 2.23.0** (createHook, возвращенный в `WorkflowResponse` — только такие потребляемы): полный список по workflow приведен в §2.8.1. **Важно**: у `completeCartWorkflow` в исходниках 2.23 создаются `validate`, `beforePaymentAuthorization` и `orderCreated`, но в `WorkflowResponse` возвращается **только `validate`** — остальные два недоступны для подписки.
- **Ограничения**: обработчик hook выполняется в транзакции workflow; изменение корзины в validate-хук ядра запрещено; `setPricingContext`-семейство требует возврата контекста по контракту workflow.
- **Документация**: https://docs.medusajs.com/learn/fundamentals/workflows/workflow-hooks

#### 2.8.1 Реестр потребляемых hooks Medusa 2.23.0 (по исходникам core-flows)

| Домен | Workflow → hooks |
|---|---|
| **Cart** | `createCartWorkflow` → `validate`, `cartCreated`, `setPricingContext`; `updateCartWorkflow` → `validate`, `cartUpdated`; `addToCartWorkflow` → `validate`, `setPricingContext`; `updateLineItemInCartWorkflow` → `validate`, `setPricingContext`; `addShippingMethodToCartWorkflow` → `validate`; `updateCartPromotionsWorkflow` → `validate`, `setPromotionContext`; `refreshCartItemsWorkflow` → `setPricingContext`, `beforeRefreshingPaymentCollection`; `refreshCartShippingMethodsWorkflow` → `validate`; `refreshPaymentCollectionWorkflow` → `validate`; `transferCartCustomerWorkflow` → `validate`; `listShippingOptionsForCartWorkflow` → `setPricingContext`, `setShippingOptionsContext`; `completeCartWorkflow` → **`validate` (только; см. выше)** |
| **Order** | `createOrderWorkflow` → `orderCreated`, `setPricingContext`; `cancelOrderWorkflow` → `orderCanceled`; `createFulfillmentWorkflow` → `fulfillmentCreated`; `cancelOrderFulfillmentWorkflow` → `orderFulfillmentCanceled`; `createShipmentWorkflow` → `shipmentCreated`; `completeOrdersWorkflow` → `ordersCompleted`; `addLineItemsWorkflow` → `setPricingContext`; `updateTaxLinesWorkflow` (order/cart) → `setTaxLineContext`; `upsertTaxLinesWorkflow` → `setTaxLineContext`; `computeAdjustmentsForPreviewWorkflow` → `setPromotionContext`; return/claim/exchange-shipping-method workflows → `setPricingContext`; `maybeRefreshShippingMethodsWorkflow` → `setCalculatedShippingPricingContext`; `fetchShippingOptionWorkflow` → `setPricingContext`, `setCalculatedShippingPricingContext` |
| **Product** | `createProductsWorkflow`/`updateProductsWorkflow`/`deleteProductsWorkflow` → `productsCreated/Updated/Deleted`; аналогично `*ProductVariants`, `*ProductOptions`, `*ProductTypes`, `*ProductTags`, `*Collections`. **Потребляется проектом (8.7.2)**: `productsCreated` + `productsUpdated` → [workflows/hooks/products-seo-validation.ts](../backend/src/workflows/hooks/products-seo-validation.ts) — серверная валидация `metadata.seo` на всех путях записи (throw → компенсации откатывают запись; доказано живой пробой — [catalog-import-export.md §14.2](catalog-import-export.md)); первый рабочий hook-обработчик проекта (регистрация — побочный эффект импорта файла из `src/workflows/`) |
| **Product Category** | `createProductCategoriesWorkflow`/`updateProductCategoriesWorkflow`/`deleteProductCategoriesWorkflow` → `categoriesCreated/Updated/Deleted` |
| **Customer** | `createCustomersWorkflow`/`updateCustomersWorkflow`/`deleteCustomersWorkflow` → `customersCreated/Updated/Deleted`; `createAddressesWorkflow`/`updateAddressesWorkflow`/`deleteAddressesWorkflow` → `addressesCreated/Updated/Deleted`; `createCustomerAccountWorkflow` → `validate`; `exportCustomersWorkflow` → `customerDataExport` |
| **Promotion/Campaign** | `createPromotionsWorkflow`/`updatePromotionsWorkflow`/`deletePromotionsWorkflow` → `promotionsCreated/Updated/Deleted`; `updatePromotionsStatusWorkflow` → `promotionStatusUpdated`; campaigns аналогично |
| **Search** | `reindexSearchIndexesWorkflow` → `searchIndexesReindexed`; `deleteSearchIndexWorkflow` → `searchIndexDeleted` |
| **Прочие** | api-keys, stock-locations, shipping-option-types, draft-order контексты — см. исходники `@medusajs/core-flows` |

### 2.9 Subscribers (подписчики событий)

- **Назначение**: реакция на события (штатные и собственных модулей): уведомления, синхронизация, инвалидация кеша, интеграции.
- **Когда использовать**: любой асинхронный отклик на факт; все сценарии «после операции».
- **Когда не использовать**: изменение входа операции (middleware), прерывание операции (hook), собственная очередь (штатного ретрая нет — проектируйте идемпотентность, §4.1).
- **Расположение**: `backend/src/subscribers/<name>.ts`.
- **Минимальный пример** — [events.md](events.md) §2.1; рабочие образцы: 10 подписчиков проекта (уведомления, поиск, кеш).
- **Регистрация**: автоматическая (каждый файл); `config.event` — строка или массив.
- **Ограничения**: шина не ретраит (1 попытка); подписчик не должен бросать ошибки без решения; payload — идентификаторы ([events.md](events.md)).
- **Документация**: https://docs.medusajs.com/learn/fundamentals/events-and-subscribers

### 2.10 Event Bus Module

- **Назначение**: транспорт событий. В проекте — штатный `event-bus-redis` (production-конфигурация с этапа 1).
- **Регистрация**: [medusa-config.ts](../backend/medusa-config.ts), `resolve: "@medusajs/medusa/event-bus-redis"`.
- **Собственная эмиссия**: события моделей MedusaService — автоматически; события собственных workflows — `emitEventStep` (`{ eventName, data, metadata? }`, образец — core-flows; `attempts` не поддерживается → проектируйте идемпотентность). Подписчикам эмитировать события-эхо не нужно (риск циклов); произвольные имена событий без workflow в проекте не требуются (KISS).
- **Ограничения**: ретраев нет; повторные доставки возможны; порядок не гарантирован (events.md §1.3).
- **Документация**: https://docs.medusajs.com/learn/architecture/redis (модули инфраструктуры)

### 2.11 Scheduled Jobs (фоновые задачи)

- **Назначение**: периодические фоновые процессы (cron): сверка индекса, повторная доставка уведомлений.
- **Когда использовать**: обслуживание/восстановление данных, отложенные повторные попытки, регламентные операции.
- **Когда не использовать**: реакция на событие (subscriber); долгий процесс с транзакциями по нескольким сущностям (workflow + job-триггер).
- **Расположение**: `backend/src/jobs/<name>.ts`.
- **Минимальный пример** (фрагмент [notification-retry.ts](../backend/src/jobs/notification-retry.ts)):

```ts
import type { ScheduledJobHandler } from "@medusajs/framework/jobs"

const handler: ScheduledJobHandler = async ({ container, logger }) => { /* ... */ }

export const config = {
  name: "notification-retry",
  schedule: process.env.NOTIFICATION_RETRY_CRON || "*/5 * * * *",
}

export default handler
```

- **Регистрация**: автоматическая; загружаются в worker/shared режиме. Cron — стандартный формат crontab; выносится в `.env` (переменные задокументированы в [configuration.md](configuration.md)).
- **Ограничения**: job должен быть идемпотентен и защищен от параллельного запуска (Locking Module — сценарий F); в dev-режиме `medusa develop` выполняет job-ы в том же процессе.
- **Образцы**: `search-index-reconcile.ts` (3.6.2), `notification-retry.ts` (5.2.3/6.4).
- **Документация**: https://docs.medusajs.com/learn/fundamentals/scheduled-jobs

### 2.12 API Routes (собственные маршруты)

- **Назначение**: собственные Store/Admin API поверх модулей ядра/собственных.
- **Когда использовать**: только при подтвержденной недостаточности штатных Store/Admin API (аудит! этапы 6.4.1 и 8.4 — образцы); read-only проекции с allowlist.
- **Когда не использовать**: дублирование штатных маршрутов; прокси к ядру; BFF-логика витрины (Nuxt Nitro — [commerce-client.md](commerce-client.md)).
- **Расположение**: `backend/src/api/store|admin/<resource>/[[id]/...]/route.ts` (пути = URL); валидаторы — `validators.ts` рядом; регистрация middlewares — `src/api/middlewares.ts`.
- **Минимальный пример** (паттерн маршрута 64 «tracking» — [store/orders/[id]/tracking/route.ts](../backend/src/api/store/orders/[id]/tracking/route.ts)):

```ts
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  // ... Query API, DTO-проекция, 404
  res.status(200).json({ ... })
}
```

- **Регистрация**: файловая маршрутизация (автозагрузка); каждый новый маршрут **обязан** попадать в [api.md](api.md) и `openapi.yaml` в том же изменении (AGENTS.md п. 6).
- **Типизация**: `MedusaRequest`/`MedusaResponse` (или `AuthenticatedMedusaRequest`); zod-схемы через `validateAndTransformBody/Query` в middlewares.
- **Ограничения**: Store API обязан требовать publishable key (штатный глобальный middleware фреймворка) и уважать правила публикации/владения; Admin API — штатная auth `/admin/*` (создавать собственную авторизацию запрещено — решение №47).
- **Образцы**: каталог/поиск (этап 3), admin catalog-attributes, content API (65–98), tracking (64), SEO (100–102).
- **Документация**: https://docs.medusajs.com/learn/fundamentals/api-routes

### 2.13 Middleware (HTTP-middleware на маршрутах ядра и свои)

- **Назначение**: кросс-срезная логика на пути запроса: guards доступа, валидация zod, санитизация ответов, rate limiting — **без изменения ядра и без копирования маршрутов**.
- **Когда использовать**: доступ-контроль и валидация штатных маршрутов ядра (проект закрыл так 7 находок безопасности), серверная валидация нестандартных форм payload (SEO 8.2), санитизация ответов ядра (fulfillments 6.5).
- **Когда не использовать**: бизнес-логику создания данных (workflow/сервис); то, что дает query-config ядра.
- **Расположение**: `backend/src/api/middlewares/<name>.ts` + регистрация в [middlewares.ts](../backend/src/api/middlewares.ts) через `defineMiddlewares`:

```ts
export default defineMiddlewares({
  routes: [
    {
      matcher: "/store/carts/:id/complete",
      method: "POST",
      middlewares: [serializeCartCompletion()],
    },
  ],
})
```

- **Ограничения**: middleware ядра выполняются в порядке: глобальные фреймворка (publishable key, CORS) → ваши по порядку регистрации; `authenticate`/`validateAndTransform*` — до ваших custom; для Admin-маршрутов к моменту вашего middleware auth уже применен (образец — seo-metadata.ts работает после штатной auth+zod).
- **Образцы (9 файлов)**: `cart-access.ts`/`cart-completion.ts` (4.5/5.2.1), `order-access.ts` (5.2.1), `order-fulfillment-sanitize.ts` (6.5), `payment-access.ts` (5.3.1/6.2), `auth-rate-limit.ts` (5.2.2), `upload-protection.ts`/`upload-delete-guard.ts` (7.6/8.2), `seo-metadata.ts` (8.2).
- **Документация**: https://docs.medusajs.com/learn/fundamentals/api-routes/middlewares

### 2.14 Payment Providers (платежные провайдеры)

- **Назначение**: способ оплаты по контракту `AbstractPaymentProvider` (именно `AbstractPaymentProvider` из `@medusajs/framework/utils`; `AbstractPaymentService` — v1, не существует в 2.23).
- **Когда использовать**: реальный способ оплаты (ЮKassa, Т-Банк и др.) — после V1, по [payments.md](payments.md).
- **Расположение**: `backend/src/modules/payment-<name>/providers/<name>/index.ts`.
- **Регистрация**: опция `providers` штатного Payment Module в medusa-config.ts: `{ resolve, id, options }`; id → `pp_<id>_<provider-identifier>`; связывание с регионом — seed/Admin API; webhook — штатный `POST /hooks/payment/:provider` (проверка подписи на провайдере).
- **Обязательные методы** (abstract, установленный контракт): `initiatePayment`, `authorizePayment`, `capturePayment`, `refundPayment`, `cancelPayment`, `deletePayment`, `getPaymentStatus`, `retrievePayment`, `updatePayment`, `getWebhookActionAndData`; static `identifier` и `validateOptions` (fail-fast старта).
- **Ограничения**: идемпотентность authorize — штатная; webhook-задержка `webhook_delay`; production-политика проекта: демо-провайдер обязан блокироваться в production (условная регистрация + validateOptions + Store guard — тройная защита `pp_demo_online`).
- **Образцы**: [payment-cod](../backend/src/modules/payment-cod/providers/cod/index.ts) (production-доступный), [payment-demo-online](../backend/src/modules/payment-demo-online/providers/demo/index.ts) (dev/test).
- **Документация**: https://docs.medusajs.com/learn/customization/payment-provider — и локальное руководство [payments.md](payments.md).

### 2.15 Fulfillment Providers (провайдеры доставки)

- **Назначение**: внешняя логика доставки по контракту `AbstractFulfillmentProviderService` (расчет тарифа `canCalculate`/`calculateOptionPrice`, отгрузка, трек-номера, отмена).
- **Когда использовать**: внешние службы (СДЭК и др.) — после V1; рассчитываемые тарифы невозможны с штатным manual-провайдером (`canCalculate() = false`).
- **Регистрация**: опции штатного Fulfillment Module в medusa-config.ts.
- **Образцы в проекте**: нет (этап 6.3 сознательно обошелся штатным `manual_manual` + условными ценами); чек-лист подключения — [shipping.md](shipping.md).
- **Документация**: https://docs.medusajs.com/learn/customization/fulfillment-provider

### 2.16 Notification Providers (провайдеры уведомлений)

- **Назначение**: канал доставки уведомлений по контракту `AbstractNotificationProviderService` — единственный нештатный метод `send(notification)` (+ static `identifier`, `validateOptions`).
- **Когда использовать**: свой канал (SMTP, Telegram, SMS); замена SendGrid/local.
- **Регистрация**: опции `providers` штатного Notification Module; **один провайдер на канал**.
- **Ограничения**: модуль не ретраит сам — retry через идемпотентность `createNotifications` (+job проекта); токены в `notification.data` хранятся в БД (retention — техдолг 8.5).
- **Образец**: [notification-smtp](../backend/src/modules/notification-smtp/providers/smtp/index.ts) + шаблоны; полное руководство — [notifications.md](notifications.md).
- **Документация**: https://docs.medusajs.com/learn/customization/notification-provider

### 2.17 File Providers (провайдеры файлов)

- **Назначение**: хранилище медиа по контракту `AbstractFileProviderService` (`upload`, `delete`, `getUploadStream`, `getPresignedDownloadUrl`…); `FileModuleService` — посредник без БД (file_id = ключ провайдера, ссылка скачивания формируется провайдером).
- **Когда использовать**: S3/иное внешнее хранилище — при выносе медиа из Docker-volume (production-этап 10); собственный провайдер — для политики доступа, которую штатный local не обеспечивает.
- **Регистрация**: опции штатного File Module в medusa-config.ts (`@medusajs/medusa/file`, providers).
- **Ограничения**: Upload API защищен проектным middleware (magic bytes, размер, запрет SVG — 7.6); guard удаления используемых файлов (7.6/8.2) работает через File Module id — при смене провайдера контракт сохраняется.
- **Реализовано в проекте (8.7.2.2, решение №54)**: провайдер [file-protected](../backend/src/modules/file-protected/providers/protected/index.ts) — публичные изображения в `static/` (URL/file_id не меняются), все прочие файлы (CSV импорта, экспорты, chunk-файлы) в каталоге вне web-root; ссылки приватных — авторизованный маршрут `GET /admin/downloads/:fileKey` (штатная auth `/admin`). Заменяет дефолтный localfs; конфигурация — `MEDUSA_PUBLIC_URL`/`FILE_PRIVATE_DIR` (общие резолверы провайдера и маршрута). ADR и матрица классификации — [catalog-import-export.md](catalog-import-export.md) §15; маршрут — [api.md](api.md) №103.
- **Документация**: https://docs.medusajs.com/learn/customization/file-provider

### 2.18 Search Providers (провайдеры поиска)

- **Назначение**: бэкенд поиска для штатного Search Module по контракту `AbstractSearchProvider` (индексация через определение индекса, ingestion по событиям, поиск/фасеты).
- **Когда использовать**: замена Meilisearch (например, на Algolia) — контрактом предусмотрено; определение индекса (`src/search/products.ts`) остается тем же.
- **Регистрация**: `providers` штатного Search Module в medusa-config.ts.
- **Образец**: [search-meilisearch](../backend/src/modules/search-meilisearch/providers/meilisearch/index.ts) + определение индекса [products.ts](../backend/src/search/products.ts); архитектура — [search.md](search.md), [indexing.md](indexing.md).
- **Документация**: https://docs.medusajs.com/learn/customization/search-provider

### 2.19 Admin Widgets (виджеты Medusa Admin)

- **Назначение**: React-компонент в существующей странице ядра админки — карточка товара, заказ, категория и т.д.
- **Когда использовать**: управление собственными данными сущности там, где ею пользуется менеджер.
- **Когда не использовать**: отдельный раздел со списком/фильтрами (это UI Route); изменение штатных страниц (зоны фиксированы).
- **Расположение**: `backend/src/admin/widgets/<name>.tsx`.
- **Минимальный пример** (структура [product-seo.tsx](../backend/src/admin/widgets/product-seo.tsx)):

```tsx
import { defineWidgetConfig } from "@medusajs/admin-sdk"

const MyWidget = ({ data }: { data: { id: string } }) => (
  /* data.id — id открытой сущности */
)

export const config = defineWidgetConfig({
  zone: "product.details.side.before",
})

export default MyWidget
```

- **Регистрация**: автоматическая (папка `widgets`); зона — из фиксированного `INJECTION_ZONES` (admin-shared 2.23; краткая карта зон проекта: product/category/variant — `details.before/after` + `side.before/after`; collection — **только `details.before/after`**, side-зон нет — аудит 8.1; order/customer/campaign/location и др. — аналогичные пары; полные списки — `@medusajs/admin-shared`).
- **Ограничения**: виджет получает только `{ data: { id } }`-подобный проп (типизируйте сами); данные тянутся штатными Admin API через React Query; бандлер — vite Medusa Admin (React 19; heavy-зависимости согласовывайте отдельно).
- **Образцы**: `product-attributes.tsx` (3.5.3, зона `product.details.after`), три SEO-виджета 8.3 (`product.details.side.before`, `product_category.details.side.before`, `product_collection.details.after`).
- **Документация**: https://docs.medusajs.com/learn/customization/admin/widgets

### 2.20 Admin UI Routes (собственные разделы админки)

- **Назначение**: целая страница админки со своим пунктом в сайдбаре (списки, формы, дашборды).
- **Когда использовать**: управление собственным модулем (раздел «Характеристики», «Контент»).
- **Расположение**: `backend/src/admin/routes/<path>/page.tsx` (роутинг файловый; `[id]` — параметр).
- **Минимальный пример** (фрагмент [catalog-attributes/page.tsx](../backend/src/admin/routes/catalog-attributes/page.tsx)):

```tsx
import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Container, Heading } from "@medusajs/ui"

export const config = defineRouteConfig({
  label: "Мой раздел",
})

const MyPage = () => (
  <Container><Heading>…</Heading></Container>
)

export default MyPage
```

- **Ограничения (проверено по admin-shared 2.23)**: группировка секциями сайдбара через `defineRouteConfig` невозможна (`nested` поддерживает только /orders|/products|/inventory|/customers|/promotions|/price-lists); обход — один пункт сайдбара + дочерние маршруты (паттерн «Контент» 7.7); сайдбар ядра не модифицируется.
- **Образцы**: `catalog-attributes` (3.5.1–3.5.2), `content/*` (7.7 — 7 разделов); данные — Admin API через React Query (клиент [admin/lib/admin-fetch.ts](../backend/src/admin/lib/admin-fetch.ts)), компоненты `@medusajs/ui`, редактор/MediaField общие (7.6).
- **Документация**: https://docs.medusajs.com/learn/customization/admin/routes

### 2.21 Dependency Injection (контейнер)

- **Назначение**: единый IoC-контейнер приложения: сервисы модулей, QUERY, LOGGER, PG_CONNECTION, CONFIG_MODULE.
- **Использование**: `container.resolve(...)` / `req.scope.resolve(...)` (запрос-скопированный контейнер маршрутов). Ключи: `ContainerRegistrationKeys.{QUERY, LOGGER, PG_CONNECTION, CONFIG_MODULE, ...}`; модули — `Modules.{SEARCH, NOTIFICATION, CACHE, LOCKING, FULFILLMENT, PAYMENT, ...}` или константа собственного модуля (`CONTENT_MODULE`, `CATALOG_ATTRIBUTES_MODULE`).
- **Типизация**: `container.resolve<T>(key)` — передавайте тип сервиса явно (interface сервиса модуля).
- **Ограничение**: не разрешайте контейнер внутри чистых утилит — передавайте его параметром (тестируемость, образец — utils/notifications.ts).
- **Образцы**: весь backend-код проекта.
- **Документация**: https://docs.medusajs.com/learn/fundamentals/dependency-injection

### 2.22 Cache Module

- **Назначение**: кеш данных с TTL; в проекте — штатный `cache-redis` (Redis).
- **Когда использовать**: горячие публичные чтения (кеш контента 7.8 — единственный уровень); распределенные счетчики (rate limiting 5.2.2).
- **Когда не использовать**: кеширование того, что должно быть мгновенно (маршруты по slug — 7.8); второй витринный кеш поверх (не обоснован).
- **API**: `container.resolve(Modules.CACHE)` → `get`/`set` (TTL)/`invalidate` (поддерживает wildcard-паттерн `prefix:*`).
- **Ограничения**: Redis недоступен → кеш не работает, логика обязана деградировать fail-open (образец — [content-events.ts](../backend/src/subscribers/content-events.ts) и Store-маршруты контента).
- **Документация**: https://docs.medusajs.com/learn/architecture/redis

### 2.23 Locking Module

- **Назначение**: распределенные блокировки (advisory-локи PostgreSQL — провайдер `locking-postgres`); сериализация конкурентных операций между процессами и инстансами.
- **Когда использовать**: защита «только один выполняет» (scheduled job-ы, complete корзины, claim), транзакционные блокировки на время HTTP-запроса.
- **API**: `container.resolve<ILockingModule>(Modules.LOCKING)` → `acquire`/`release` (всегда release в finally); **транзакционный вариант** `execute(key, waiter, timeout)` — лок живет до коммита/отката транзакции (штатная рекомендация; проект использует в `cart-completion.ts` и guards).
- **Ограничения**: ownerId уникален на каждый захват (константный ownerId реентерабелен и пропускал параллельные запуски — исправлено в 3.6.3); таблица `locking` — только для долгоживущих локов (advisory живут в транзакции, утечек нет).
- **Образцы**: `search-index-reconcile.ts` + `notification-retry.ts` (job-ы), `cart-completion.ts` (`pg_advisory_xact_lock` через `execute`), content API 7.5 (структурные гонки).
- **Документация**: https://docs.medusajs.com/learn/fundamentals/locking-module

### 2.24 Сводная таблица «каким механизмом решать»

| Потребность | Механизм |
|---|---|
| Изменить поведение/прервать штатную операцию | Workflow Hook (до/в процессе) или Middleware (валидация/доступ на входе) |
| Отреагировать после операции | Subscriber |
| Данные, которых нет в ядре | Custom Module (DML + MedusaService) |
| Присоединить данные к товару/заказу | `metadata` (простое) / Module Link (граф) / FK собственной модели — критерии в рецепте №2 |
| Способ оплаты / канал уведомлений / хранилище / поиск | Provider соответствующего модуля |
| Периодическое обслуживание | Scheduled Job (+ Locking) |
| Кнопка/форма в существующей странице админки | Admin Widget |
| Новый раздел админки | Admin UI Route |
| Свой API-контракт | API Route (после аудита недостаточности штатного) |
| Кеш / конкурентность | Cache Module / Locking Module |

### 2.25 Чем различаются Workflow Hook, Subscriber, Middleware и Provider

| | Workflow Hook | Subscriber | Middleware | Provider |
|---|---|---|---|---|
| **Когда выполняется** | синхронно, **внутри** транзакции workflow, до/между шагами | асинхронно, **после** фиксации операции | синхронно, на HTTP-пути **до** контроллера | при вызове модулем (payment/notification/file/search контракты) |
| **Может прервать операцию** | да (throw останавливает workflow; для validate-хуков это контракт) | нет (операция уже завершилась) | да (ошибка/изменение ответа) | да (ошибка операции, которую модуль вызвал) |
| **Может изменить данные операции** | ограниченно (контексты `setPricingContext`; корзину в validate менять запрещено) | нет — только эффекты | payload до ядра (валидация/реконструкция) и ответ ядра (санитизация) | в рамках контракта (например, исход платежа) |
| **Идемпотентность** | обязательна (ретраи движка) | обязательна (повторные доставки) | не требуется (per-request) | обязательна (повторные вызовы ядра) |
| **Хранение/жизненный цикл** | `src/workflows/hooks/` | `src/subscribers/` | `src/api/middlewares*.ts` | `src/modules/*/providers/` + регистрация в medusa-config.ts |
| **Аналогия** | «перехват до» | «событие после» | «фильтр запроса» | «драйвер внешней системы» |
| **Образец проекта** | не используются в V1 (сценарий B) | 10 подписчиков | 9 файлов guards/валидации | 4 собственных провайдера (2 платежных, SMTP-уведомлений, Meilisearch; fulfillment — штатный manual) |

---

## 3. Карта расширения Starter Kit (17 рецептов)

Каждый рецепт опирается на существующий рабочий код проекта. Общие требования к любому рецепту: `make lint` + `make typecheck`, `make test` для новой логики, обновление [api.md](api.md) (маршруты), [events.md](events.md) (события), [PROGRESS.md](PROGRESS.md) (всегда).

### 3.1 Добавить собственную сущность

Эталон: **Catalog Attributes Module** ([backend/src/modules/catalog-attributes/](../backend/src/modules/catalog-attributes/)) — минимальный полный цикл:

1. Модель DML — `models/<entity>.ts` (§2.2).
2. Сервис `MedusaService({ Entity })` + бизнес-операции (§2.3).
3. `index.ts` — `Module("my_module", { service })`, экспорт интерфейса и `MY_MODULE`.
4. Регистрация в medusa-config.ts.
5. Миграция: сгенерировать в модуль и применить (`make migrate`); проверить на чистой БД и существующей.
6. zod-схемы валидации (для API и сервиса).
7. API (при необходимости) — §3.3/3.4; админка — §3.9/3.10.
8. Seed-данные идемпотентно (если демо-набор нужен).
9. Тесты бизнес-правил (unit) + API-контракты (интеграционные) — [testing.md](testing.md).

### 3.2 Связать сущность с товаром или заказом — и куда класть данные сущности

Три подтвержденных варианта (сравнение 12 критериев — [seo.md](seo.md) §3):

| Вариант | Когда | Образец |
|---|---|---|
| **`metadata` существующей сущности** | небольшое число типизированных полей, редактирование из админки ядра, без отдельной таблицы; обязательна серверная валидация формы (middleware) и allowlist-выдача | `metadata.seo` (8.2/8.4) |
| **Отдельная модель с FK `product_id`/`order_id` в своем модуле** | полноценные записи со своей жизненным циклом, CRUD, привязка «одна сущность — много значений» | `product_attribute_value` (этап 3): `product_id` — обычная колонка, связь резолвится сервисом модуля |
| **Module Link** | собственная сущность должна участвовать в общем графе Query API с сущностью ядра, читаться в тех же запросах (`fields: "my_entities.*"` из order/product) | в V1 не используется; инструкция §2.4 |

Почему характеристики — модель, а SEO — metadata: у характеристик своя жизненная логика (типы данных, допустимые значения, привязки категорий, фильтрация в поиске); у SEO — малый набор полей на существующих сущностях без отдельных запросов (KISS). Решение о link фиксируется в PROGRESS.md по критериям seo.md §3.

### 3.3 Создать собственный Store API

Только после аудита недостаточности штатного Store API (примеры обоснований проекта: allowlist ядра не раскрывает labels/items отгрузок — маршрут 64; metadata раскрывается целиком — маршруты 100–102). Минимальные шаги (эталон — [tracking](../backend/src/api/store/orders/[id]/tracking/route.ts)):

1. `backend/src/api/store/<resource>/route.ts`; запрос — Query API; ответ — DTO-проекция allowlist (никаких внутренних полей).
2. Доступ: publishable key (штатный глобальный middleware), принадлежность ресурса — переиспользованный guard (для ресурсов покупателя — `order-access.ts`/`cart-access.ts`); отказы — 404 без раскрытия.
3. Правила видимости штатных сущностей воспроизводятся серверно (publication/sales channel — как в SEO-маршрутах 8.4).
4. Документация: api.md (номер маршрута), openapi.yaml, PROGRESS.md. Тесты: контракт + матрица доступа (образцы — `store-order-tracking.spec.ts`, SEO-спеки 8.4).

### 3.4 Создать собственный Admin API

Эталон — [admin catalog-attributes](../backend/src/api/admin/catalog-attributes/) и [admin content](../backend/src/api/admin/content/):

1. `backend/src/api/admin/<resource>/route.ts` (+ `[id]` для конкретной записи); штатная auth `/admin/*` применяется фреймворком.
2. zod-валидаторы + регистрация в `middlewares.ts` (`validateAndTransformBody/Query`).
3. Сервис модуля — вся бизнес-логика (маршруты тонкие); конкурентные операции — Locking Module при структурных гонках (образец 7.5 — удаление категории/навигация).
4. Документация: api.md, openapi.yaml; тесты — по [testing.md](testing.md).

### 3.5 Добавить проверку бизнес-правил

- **На входе штатной операции** — middleware с zod (образец `seo-metadata.ts`: строгая схема, чужие ключи не трогаются, ошибки — 400) или workflow hook validate (сценарий B, §4.2 — прерывание checkout).
- **В собственном сервисе** — zod-схемы переиспользуются API и сервисом (образец `utils/validation` модуля content); нарушение бизнес-правила — `MedusaError(MedusaError.Types.INVALID_DATA, ...)` → 400.
- **Invariant на уровне БД** — уникальные индексы/ограничения (slug, singleton PK); гонка → контролируемая 400 (образец `isUniqueViolation`).

### 3.6 Расширить существующий workflow

Только через **hooks** (реестр §2.8.1) — копирование workflow в свой код запрещено (дублирование бизнес-логики, потеря upstream-фиксов). **Рабочий образец проекта (8.7.2)**: [workflows/hooks/products-seo-validation.ts](../backend/src/workflows/hooks/products-seo-validation.ts) — обработчики `productsCreated`/`productsUpdated`, серверная валидация `metadata.seo` на всех путях записи; исключение в обработчике фейлит транзакцию, компенсации шагов откатывают запись (доказано живой пробой — [catalog-import-export.md §14.2](catalog-import-export.md)). Контрактные факты hook-ов: обработчик = псевдо-шаг внутри workflow (выполняется в транзакции, после основных шагов); throw останавливает workflow с компенсациями; регистрация — побочный эффект импорта файла из `src/workflows/`. Если нужного hook нет — штатная альтернатива: middleware на маршруте (до workflow) или subscriber (после) — с их ограничениями (§2.25). Отсутствие подходящего hook — фиксируется в PROGRESS.md как ограничение; запрос upstream-фичи приветствуется, fork — нет.

### 3.7 Подписаться на событие

Каталог подтвержденных событий — [events.md](events.md); новые имена проверяются probe-подписчиком (events.md §2.3). Скелет и правила — там же. Групповая подписка массивом — образец `content-events.ts`. Сквозной сценарий — §4.1.

### 3.8 Добавить фоновую задачу

§2.11 + сценарий F (§4.6): cron из `.env`, Locking Module от параллельного запуска, идемпотентность, логирование проверенного/исправленного, задокументированные переменные в `.env.example`/[configuration.md](configuration.md).

### 3.9 Добавить административный виджет

§2.19; эталоны: SEO-виджет (компактная сводка + Drawer с формой) и виджет характеристик (полноценный редактор значений). Данные — только штатные Admin API через React Query; конфликты с другими виджетами зон исключены выбором свободной зоны (карта зон — §2.19). Компоненты: `@medusajs/ui`, общие RichTextEditor/MediaField (7.6), клиент `admin/lib/admin-fetch.ts`.

### 3.10 Создать собственный раздел админки

§2.20; эталоны: раздел «Характеристики» (3.5.1–3.5.2: список + детальная с `[id]`), разделы «Контент» (7.7: один пункт сайдбара + дочерние маршруты). Группировка в один пункт сайдбара — единственный штатный способ в 2.23.

### 3.11 Подключить платежного провайдера

Контракт `AbstractPaymentProvider` (§2.14) — обязательные методы, static identifier/validateOptions, webhook через штатный маршрут. Пошаговое руководство с чек-листом (credentials, подписи, идемпотентность, redirect-оплата, связывание с регионом, замена демо) — **[payments.md](payments.md)**; эталоны-реализации — `payment-cod`, `payment-demo-online`. Production-политика: демо-провайдеры не должны быть доступны в production (тройная защита — образец).

### 3.12 Подключить службу доставки

Контракт `AbstractFulfillmentProviderService` (§2.15): рассчитываемые тарифы (`canCalculate`/`calculateOptionPrice`), `createFulfillment`/`cancelFulfillment`, `getFulfillmentOptions`. Чек-лист и ограничения (расширение зон fulfillment set-ов, тестирование) — **[shipping.md](shipping.md)**. В V1 доставка — штатный manual-провайдер + условные цены.

### 3.13 Добавить новый тип уведомлений

Пошаговый рецепт (событие → шаблон → подписчик → классификация retry) — **[notifications.md](notifications.md)**, раздел «Добавление нового уведомления»: (1) событие из [events.md](events.md) + probe-проверка payload; (2) шаблон в реестр; (3) подписчик с Query API-резолвером и `idempotency_key` по бизнес-операции; (4) классификация окна retry (токены/транзакционные); (5) обновление catalogs (notifications.md, events.md).

### 3.14 Расширить каталог и поисковую проекцию

Характеристики — эталон: модель `product_attribute_value` → значения попадают в поисковые документы автоматически, **без изменений индекса**: фасетируемость всех вложенных полей `attributes` настроена wildcard-ом на уровне индекса (этап 3, [search.md](search.md)). События модели (`catalog_attributes.product-attribute-value.*`) добавлены в `events` определения индекса ([products.ts](../backend/src/search/products.ts)) — синхронизация ~1–2 с штатным ingestion-конвейером. Особый случай (soft-deleted значение) закрыт подписчиком-мостом (§3.7 проекта). Новый тип данных значения — правка `AttributeDataTypes` + трансформация в документе; **не** требует миграций индекса.

### 3.15 Расширить Content Module

Аддитивно, по образцу расширений 7.7–7.9: новое поле модели → миграция (`ALTER ... ADD` — существующие строки получают default, образец `template` 7.9) → zod-схемы → DTO Store API (без внутренних полей) → при необходимости элемент Admin UI (переиспользование форм 7.7). События моделей добавятся автоматически (MedusaService); карта инвалидации кеша — при новых объектах ([content.md](content.md)). Ревью обязательных точек: ContentSource DTO (витрина — аддитивно!), локальный источник (паритет), seed.

### 3.16 Добавить новый шаблон информационной страницы

Единый реестр [page-templates.ts](../backend/src/modules/content/page-templates.ts) — правка одного файла: запись `{ id, label, description }`. Без миграций (поле `template` — строковое), без правок Admin UI (Select строится из реестра), корректность проверяется при старте backend. Полное руководство — **[page-templates.md](page-templates.md)** (включая контракт «шаблон удален из реестра» и витринную таблицу соответствия с `default`-fallback — этап 10).

### 3.17 Расширить SEO-контракт совместимо

Схема `commerceSeoSchema` (8.2, решение №49) — единый SEO DTO: общие поля `contentSeoSchema` + `seoText`/`seoTextPosition`. Правила совместимого расширения:

1. **Только аддитивные поля** (образец: `seoText` добавлен к общему контракту 7.5 без его изменения); старые записи валидны.
2. Схема в одном месте — Content Module (переиспользуется middleware 8.2 и проекцией 8.4); второй валидатор не пишется.
3. Новые поля должны: появиться в DTO `CommerceSeo` (storefront тип — аддитивно), в allowlist-проекции `projectCommerceSeo`, в формах SeoForm (коммерческий режим), в [seo.md](seo.md) §5 и [composables.md](composables.md) (контракт 9).
4. Legacy-значения (записанные до валидации) вырезаются проекцией без падения — сохраняйте это поведение.
5. Канонические fallback-правила и запрет логического OR для robots — [seo.md](seo.md) §7.

---

## 4. Практические сценарии

Все сценарии используют подтвержденные механизмы установленных версий; примеры сверены с рабочим кодом проекта (не активный демо-код — подключать по необходимости).

### 4.1 Сценарий A. Реакция на создание заказа

**Задача**: после оформления заказа передать факт во внешнюю систему/собственный учет (демо — логирование, без реальных внешних вызовов).

Событие — `order.placed` [Live] (полный формат карточки — [events.md](events.md) §3.10). Рабочая реализация проекта (письмо «Заказ оформлен») — [order-placed.ts](../backend/src/subscribers/order-placed.ts); скелет идемпотентного подписчика:

```ts
// backend/src/subscribers/order-external-sync.ts
import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework/subscribers"
import {
  ContainerRegistrationKeys,
  OrderWorkflowEvents,
} from "@medusajs/framework/utils"

export default async function orderPlacedSync({
  event,
  container,
}: SubscriberArgs<{ id: string }>) {
  const orderId = event.data?.id
  if (!orderId) {
    return
  }
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)

  // Минимальный локальный тип поверх query.graph — рабочая практика проекта
  // (utils/notifications.ts: resolveQuery). Данные — штатный Query API.
  type QueryGraph = {
    graph: (input: {
      entity: string
      fields: string[]
      filters?: Record<string, unknown>
    }) => Promise<{ data: Array<Record<string, unknown>> }>
  }

  try {
    // 1. Резолв данных штатным Query API (payload — только { id })
    const query = container.resolve<QueryGraph>(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "order",
      fields: ["id", "display_id", "email", "total", "currency_code", "status"],
      filters: { id: orderId },
    })
    const order = data[0]
    if (!order) {
      logger.warn(`order.placed(${orderId}): заказ не найден — синхронизация пропущена`)
      return
    }

    // 2. Идемпотентный эффект: ключ по бизнес-операции (повторная доставка
    //    события и повторный идемпотентный complete не создают дублей).
    //    Внешний вызов в демонстрационном коде НЕ выполняется — см. сценарий E.
    logger.info(
      `order.placed(${orderId}): заказ №${order.display_id} готов к внешней синхронизации`
    )
  } catch (error) {
    // Штатная шина не ретраит: логируем без секретов и ПД.
    const message = error instanceof Error ? error.message : String(error)
    logger.error(`order.placed(${orderId}): ${message}`)
  }
}

export const config: SubscriberConfig = {
  event: OrderWorkflowEvents.PLACED,
  context: { subscriberId: "order-external-sync" },
}
```

Идемпотентность при реальном эффекте — §4.1.1 (сценарий E): персистентный маркер `processed:<sha256(order_id)>`, уникальный индекс или идемпотентный ключ внешнего API. Гарантии: событие может прийти повторно; повторный complete возвращает тот же заказ (4.5) и не ретраит письмо дублем — тот же принцип.

### 4.2 Сценарий B. Дополнительная проверка оформления заказа

**Задача**: блокировать checkout при нарушении бизнес-правила (например, обязательный email, лимит позиции).

**Штатный механизм — hook `validate` у `completeCartWorkflow`** (единственный потребляемый hook этого workflow в 2.23.0 — §2.8.1; выполняется **до создания заказа и авторизации платежа**, throw останавливает workflow):

```ts
// backend/src/workflows/hooks/complete-cart-validate.ts
import { MedusaError } from "@medusajs/framework/utils"
import { completeCartWorkflow } from "@medusajs/medusa/core-flows"

// Контракт 2.23: hook получает { input: { id }, cart } и выполняется после
// штатных проверок ядра (позиции, payment-сессии), до создания заказа.
// Менять позиции/итоги корзины в этом hook запрещено (JSDoc ядра).
completeCartWorkflow.hooks.validate(async ({ input, cart }, { container }) => {
  if (!cart.email) {
    // Требование приемки 4.4: Medusa не требует email, витрина должна.
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Email обязателен для оформления заказа"
    )
  }
})
```

Файл кладется в `src/workflows/hooks/` и подхватывается автоматически. Подписка доступна потому, что workflow возвращает hook в `WorkflowResponse` (проверено по исходникам 2.23.0; пример выше дополнительно проверен компиляцией `tsc --noEmit` — этап 8.6).

**Альтернативы и их ограничения**:

- **Middleware на `POST /store/carts/:id/complete`** — проверка до запуска workflow (проект уже ставит туда advisory-лок `cart-completion.ts`); может читать корзину Query API. Ограничение: дублирует чтение корзины, выполняется до штатных проверок (некорректные корзины отклоняются вашей ошибкой, а не штатной).
- **Subscriber на `order.placed`** — только пост-фактум (отменять заказ нельзя — это уже другое действие).
- Hooks `beforePaymentAuthorization`/`orderCreated` **недоступны** в 2.23.0 (не возвращены в WorkflowResponse — §2.8.1): правило «не изменять существующий checkout без необходимости» (граница этапа) соблюдается — изменение минимально и отключается удалением одного файла.

**Не делается**: копирование `completeCartWorkflow`, правка ядра, собственный маршрут checkout.

### 4.3 Сценарий C. Собственные данные товара

Эталон — Catalog Attributes Module (этап 3): модель значения `product_attribute_value` (FK `product_id`, `variant_id?`, типизированное значение), Admin API CRUD, виджет на карточке товара, автоматическая синхронизация с поиском. Сравнение `metadata` / отдельная модель / Module Link — §3.2 (и [seo.md](seo.md) §3, 12 критериев): выбор зафиксирован в PROGRESS.md.

Почему не `metadata` для характеристик: типизация значений (text/number/boolean/select/multi_select), допустимые значения, привязки к категориям, поисковая проекция — всё это метаданные-в-JSON не выдерживают без дублирования валидации на каждом чтении. Почему не Module Link: связь одна (товар→значения), не нужна в графе Query API ядра.

### 4.4 Сценарий D. Расширение админки

**Минимальный виджет** — §3.9; рабочий полный образец: `product-attributes.tsx` (форма значений, контролы по типу данных) и `commerce-seo-widget.tsx` (сводка + Drawer). **Минимальный UI Route** — §3.10; полные образцы: `catalog-attributes/page.tsx` (список + детальная), `content/*` (7 разделов). Структура минимальна:

```text
backend/src/admin/
├── widgets/my-widget.tsx        # defineWidgetConfig({ zone: "product.details.after" })
├── routes/my-section/page.tsx   # defineRouteConfig({ label: "Мой раздел" })
├── components/                  # общие компоненты (переиспользуйте существующие)
└── lib/my-api.ts               # тонкие вызовы Admin API (admin-fetch + React Query)
```

Данные — только через штатные Admin API и собственные `/admin/*` (§3.4); авторизация — штатная; сборка проверяется `medusa build` (vite-бандлер админки).

### 4.5 Сценарий E. Интеграция с внешней системой

**Архитектура** (без универсального webhook-модуля — V1.1; без 1С):

```text
Событие ядра (order.placed / payment.captured / …)
  └─ Subscriber (тонкий: резолв данных Query API)
       └─ собственный Workflow (шаги: маркер идемпотентности → внешний вызов → фиксация результата)
            ├─ Шаг 1: INSERT INTO integration_outbox (order_id, status, attempts) — уникальный индекс по (event, entity_id) = идемпотентность
            ├─ Шаг 2: HTTP-вызов c timeout (AbortController, единый HTTP-клиент) → успех: метка delivered; сбой: MedusaError → компенсация/метка failed
            └─ Шаг 3 (сбой): scheduled job по outbox-таблице повторяет c exponential backoff в пределах окна
```

Ключевые правила (все подтверждены практикой проекта — контур уведомлений 5.2.3/6.4):

- **Идемпотентность**: уникальный маркер бизнес-операции (id заказа/capture/fulfillment — не «последнее состояние»); вставка маркера и эффект — в одной транзакции шага; внешний вызов с идемпотентным ключом протокола, если поддерживает.
- **Timeout** — на каждый внешний вызов (AbortController; лимит конфигурацией); зависший вызов не блокирует шину (subscriber не бросает).
- **Retry**: шина не ретраит — повторная попытка через персистентную очередь (outbox/job) с окном и лимитом попыток (образец окон — `notification-retry.ts`: токены 15 мин, транзакционные 24 ч). Компенсации шагов — при многошаговом workflow.
- **Ошибки**: фиксированы и логируются без ПД; «доставлено, но не подтверждено» дедуплицируется маркером (известный TODO ядра для notification — не повторять).
- **Секреты**: только `.env` → medusa-config/опции провайдера; никогда в payload событий, в `metadata`, в логи, в клиентский код (AGENTS.md п. 5; проверка — `store-auth-ratelimit.spec.ts` не находит ключи в логах, образец).
- **Не выполняйте** реальные внешние вызовы в демо/тестовом коде этапа; изолируйте заглушкой (Vitest).

### 4.6 Сценарий F. Фоновая задача

Эталон — **search-index-reconcile** (3.6.2): сверка поискового индекса с PostgreSQL. Разбор механизма ([indexing.md](indexing.md), [search.md](search.md)):

- **Cron**: `SEARCH_RECONCILE_CRON` (раз в час по умолчанию) + ручной запуск `make search-reconcile` (маршрут 27) — расписание конфигурацией, не кодом.
- **Распределенная блокировка**: Locking Module (`locking-postgres` — advisory-локи в общей БД): job сначала пытается взять лок; занято → пропуск запуска (параллельное выполнение исключено между процессами/инстансами; уникальный ownerId на каждый запуск — реентерабельный константный ownerId пропускал параллельные запуски одного владельца, исправлено 3.6.3).
- **Идемпотентность и повторный запуск**: PostgreSQL — источник истины; job сверяет и чинит только расхождения (батчи без загрузки каталога в память) — безопасно запускать повторно и после сбоя; недоступность Meilisearch обрабатывается без падения.
- **Логирование**: проверено/исправлено/ошибки — диагностика без ПД.
- Тот же паттерн — `notification-retry.ts` (лок `notification-retry-job`, пропуск при занятости — закрывает известный race ядра «два чтения failure»).

---

## 5. Безопасность и надежность расширений

### 5.1 Граница Store API и Admin API

- **Store API** (`/store/*`): публичный, publishable key обязателен (штатный глобальный middleware), правила видимости ядра (publication, sales channel, is_active/is_internal), матрица доступа «гость/владелец/посторонний» — для ресурсов покупателя. Собственный Store API обязан воспроизводить это (эталоны: tracking 64, SEO 100–102).
- **Admin API** (`/admin/*`): штатная аутентификация JWT/session фреймворка; собственная авторизация не создается (решение №47). Публичные поля и внутренние настройки не смешиваются (контент: Store API не раскрывает черновики, комментарии, адреса получателей).
- **Nuxt Server API** — отдельный слой с серверными секретами ([commerce-client.md](commerce-client.md)); не дублирует Store API.

### 5.2 Аутентификация и авторизация

- **Publishable API key — не авторизация пользователя**: идентификация канала продаж; право на корзину/заказ/платежи — владелец по JWT/session либо гостевое владение «id = секрет» (guards 5.2.1/5.3.1). Не используйте publishable key для разграничения пользователей.
- **Принадлежность ресурса проверяется сервером** на каждом маршруте работы с чужими данными: право наследуется через штатные links (payment-access — через `cart_payment_collection`), отказы — единый 404 без раскрытия существования.
- **RBAC в V1 не реализуется** (граница этапа); аудит административных прав — отдельная задача приемки 8.5 (решение №52).

### 5.3 Данные клиента

- **Серверная валидация обязательна**: zod на входе (маршруты/middleware), инварианты БД (уникальность, PK singleton), серверные вычисления (цены, суммы, наличие). Клиентские значения — только пожелания: подмена `unit_price`, `amount` отвергается/игнорируется сервером (аудиты 4.1, 4.3), `customer_id` из запроса — не доказательство личности (5.1).
- **Клиентским данным не доверять**: контекст товара/заказа проверяется сервером; перечисление ресурсов (email, заказов, корзин) недопустимо — отказы оформляются контролируемым 404 без раскрытия существования (5.1/5.2.1).

### 5.4 Идемпотентность, конкурентность, транзакции

- Идемпотентность подписчиков/job-ов/hook-ов — обязательна (§4.1, [events.md](events.md) §4).
- Конкурентные операции сериализуются Locking Module (advisory-локи): complete/claim, job-ы, структурные операции. Транзакционные блоки — `execute` (лок до коммита).
- Транзакционные границы: одно шаговое действие = одна транзакция; многошаговые процессы — workflow с компенсациями (штатный движок, ретраи idempotent-шагов); не создавайте собственные распределенные транзакции.
- Гонки БД (slug, singleton) → уникальные ограничения → контролируемая 400 (образец content/service.ts).

### 5.5 Сбои и повторные обработки

- Внешние сбои (SMTP, поиск, интеграции) не меняют HTTP-коды штатных сценариев; восстановление — персистентная очередь/окно retry (§4.5–4.6); fail-open только для некритичных слоев (кеш, rate limiting — с задокументированным обоснованием).
- Повторная обработка событий: проектируйте от повторной доставки (маркер операции), от сбоя «после эффекта» (write-ahead маркер в одной транзакции), от отсутствия порядка (prefix-суммы в письмах о частичных операциях — исправление 6.5).

### 5.6 Секреты и чувствительные данные

- Секреты — только `.env` (шаблон `.env.example`), передача по контейнерам через compose; новые переменные документируются в тот же коммит (AGENTS.md п. 5).
- **`metadata` — не место для секретов** и не место для Base64/бинарных данных (8.1/8.2): штатный Store API раскрывает metadata целиком через `fields` — свойство платформы ([seo.md](seo.md) §14, Р7).
- **Логи без токенов/паролей/ПД** без необходимости: подписчики логируют шаблон и текст ошибки, не адреса и токены (utils/notifications.ts); probe-подписчики тоже.
- Токены в `notification.data` — известный техдолг retention (8.5).

---

## 6. Чек-лист нового расширения (Definition of Done)

- [ ] Штатный механизм рассмотрен первым (Medusa First) — ссылка на аудируемый аналог.
- [ ] Имена событий/hooks/зон сверены с установленной версией (2.23.0), probe при сомнении.
- [ ] Идемпотентность обработчиков и конкурентность (Locking Module) продуманы.
- [ ] Матрица доступа (Store: гость/владелец/посторонний; Admin: штатная auth) определена; отказы — 404 без раскрытия.
- [ ] Валидация серверная (zod/инварианты БД); клиент не доверяется.
- [ ] Секреты — `.env`; ПД и токены не логируются, в `metadata` не кладутся.
- [ ] `make lint`, `make typecheck`, `make test` — чисто; API-маршруты — в api.md/openapi.yaml; события — events.md; PROGRESS.md обновлен.
- [ ] Ничего из будущих этапов не реализовано (ROADMAP).


## Forms / Reviews: новые примеры V1

После аудита штатного Medusa 2.23.0 и опубликованных плагинов реализованы два независимых доменных Module/DML + MedusaService: `backend/src/modules/forms` (StoreForm, FormSubmission), `backend/src/modules/product-reviews` (ProductReview). Причины выбора и точные ограничения плагинов: [forms.md](forms.md), [product-reviews.md](product-reviews.md). Зависимости не добавлялись; ядро и поисковые индексы не менялись ради рейтинга.

Workflows `submitFormWorkflow` / `createProductReviewWorkflow` используют штатный createWorkflow/createStep. Сериализация — существующий PostgreSQL Locking Module.execute (освобождение при смерти соединения), окончательные unique-инварианты — PostgreSQL. Отправка формы сначала сохраняет snapshot; независимый native subscriber создает Notifications. Отзыв получает customer_id из auth_context, а подтвержденную покупку — Query graph + штатный getOrderDetailWorkflow; цены/оплата/доставка не вычисляются вторым алгоритмом. Междоменные product/customer/order IDs — проверенные сервером ссылки без собственного commerce-сервиса.

API Routes и существующий rate limiter расширены allowlist/валидацией новых операций. Admin Routes `forms`, `product-reviews`; widget `product.details.after`; штатные Medusa UI и React Query. CMS хранит проверенные ссылки form_slugs, без исполняемого HTML/shortcode. Frontend SDK использует прежний Commerce Client, usePublicCommerceQuery и Nitro BFF с HttpOnly сессией. Новых очередей, event bus, scheduler или механизмов авторизации нет. Миграции применяются штатным `make migrate`; файлы содержат только схемы новых моделей и nullable JSON ссылок CMS.

### Файловые поля Forms (03.12.2026)

Поле file расширяет существующий JSON fields/values, без миграции/новой таблицы. Штатный File Module createFiles/deleteFiles вызывается существующим submit workflow внутри блокировки формы; storage и скачивание — существующий file-protected/Admin download. Проверки формата/сигнатуры/размера — forms/utils/files.ts; исходный MIME и file IDs пользователя не принимаются. DELETE upload guard проверяет JSON-ссылки только для generated form-файлов; удаление ответа удаляет его файлы через File Module. Новый native workflow/Event Bus/очередь не создавались. Базовые правила загрузки — [OWASP File Upload](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html), ограничения AV/FS-DB atomicity — forms.md.

### CMS renderer Nuxt — 03.12.2026

Новые информационные страницы и новости не требуют создания Vue-файла: CMS-маршруты читают существующий ContentSource через прежние composables. Для оформления расширяйте ContentLayout/ContentHeading/ContentMarkdown/ContentForms и остальные `app/components/content/*`; текущие страницы каталога/товара этим renderer не заменяются. Статические маршруты Nuxt имеют приоритет, одноуровневый CMS slug дополнительно проверяется на зарезервированные имена. Не используйте HTML или имена компонентов из CMS как исполняемый шаблон. `bodyHtml` создается только существующим серверным `renderMarkdown`, зарегистрированные `formSlugs` рендерятся существующим StoreForm.

Medusa Admin использует штатный `admin.storefrontUrl` и константу сборщика `__STOREFRONT_URL__` для ссылки «Открыть на сайте». Источник — существующая NUXT_PUBLIC_SITE_URL, переданная backend через Compose; отдельный API настроек и новая переменная не требуются. Изменение URL требует перезапуска dev Admin / пересборки production Admin. Пользовательский контент по-прежнему обновляется без сборки Nuxt.


### URL history (8.8)

`url_redirects` is a native DML/MedusaService module with an additive migration for `url_redirect` and `url_snapshot`. `pnpm url-redirects:init` (native medusa exec script) initializes missing baseline snapshots once during activation, before URL edits; Medusa2 does not discover application src/loaders. `src/utils/url-redirects.ts` owns canonical path/visibility/conflict rules and uses the existing PostgreSQL Locking Module (`url-redirects:mutations`). Extend existing product SEO hooks rather than registering a second callback: Medusa2.23 permits only one handler per named hook. Category/collection hooks are in `workflows/hooks/url-redirects.ts`. CMS page/news writes wrap existing business services with `writeContentUrl`; custom scripts that rename URLs must use the same path or the native workflows. Direct service writes while the application is offline cannot reconstruct intermediate URL history from ID-only events. Runtime HTTP301 is a stage10 Nitro responsibility (seo.md §20).

### Admin adapter существующего backup CLI (03.12.2026)

Native Admin route/API/authentication, существующие adminFetch/React Query/Medusa UI. Узкий host runner исполняет фиксированный infrastructure/scripts/backup.mjs без shell; backend проксирует только status/start/encrypted download и проверяет отдельный allowlist/Origin. Status-файлы — служебные metadata host операции, не бизнес-модель/очередь. Event Bus не используется для запуска host-команды, новых commerce events/subscribers нет. Никаких миграций/seed/reindex. Прежний CLI и его криптографический формат не менялись; новые backup-настройки opt-in, ошибки runner не должны нарушать работу магазина.

### Notification/Admin compatibility — 8.5 (09.12.2026)

Native AuthWorkflowEvents.PASSWORD_RESET → `subscribers/admin-password-reset.ts` → существующий Notification Module/SMTP. `utils/notification-delivery.ts` и `jobs/notification-retry.ts` используют native Notification service и PostgreSQL Locking, без своей очереди. `api/middlewares/active-admin.ts` добавляет проверку существования native User после native authenticate. `utils/http-log-redaction.ts` через штатный Morgan token API убирает query/hash из url/referrer журнала; Morgan разрешается из уже установленного framework/http, зависимостей не добавлено. Детали/ограничения — [notifications.md](notifications.md), [admin-accounts.md](admin-accounts.md).

Notification retention8.5: `backend/src/jobs/notification-retention.ts` делегирует `utils/notification-retention.ts`; native Notification Module generated updateNotifications/deleteNotifications, global/per-delivery-key native PG Locking. Native hard-delete, без новой DML-модели/очереди/миграции. Общий ключ блокировки и запрет воскрешения stale retry — `utils/notification-delivery.ts`. CLI action retention — существующий `src/scripts/notifications.ts`/`infrastructure/scripts/notifications.mjs`. Новых HTTP-маршрутов и пользовательских событий нет.
