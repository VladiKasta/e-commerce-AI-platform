# Каталог событий (Medusa 2.23.0 + модули Starter Kit)

Справочник событий Event Bus, доступных в установленной версии **Medusa 2.23.0**, и событий, излучаемых собственными модулями Starter Kit (`catalog_attributes`, `content`). Сквозное требование V1 «Event-driven Extensibility» — [ARCHITECTURE.md](ARCHITECTURE.md), раздел «Event-driven Extensibility».

Каталог основан на двух типах подтверждений:

- **[Исх]** — событие подтверждено исходным кодом установленных пакетов `@medusajs/*@2.23.0` (реестр констант `@medusajs/utils/dist/core-flows/events.d.ts`, шаги `emitEventStep` в `@medusajs/core-flows`, билдеры событий модулей);
- **[Live]** — событие дополнительно подтверждено живой проверкой на окружении Starter Kit (probe-подписчики и аудиты этапов 3.6, 5.2.3, 6.4, 6.5, 7.4, 7.8, 8.1; даты и результаты — [PROGRESS.md](PROGRESS.md)).

Метка [Live] означает [Исх] + живую проверку. Событие без метки [Live] в каталоге — доступно в версии, но живая эмиссия Starter Kit-ом не проверялась: перед использованием в бизнес-критичном коде проверьте фактическую эмиссию и payload probe-подписчиком (раздел 2.3).

**Что не гарантируется** (зафиксировано аудитами 6.4/6.5):

- доставка событий **ровно один раз** не гарантируется (возможны повторные доставки; доказано живой пробой: no-op повторный capture повторно эмитирует `payment.captured`);
- строгий глобальный порядок доставки событий не гарантируется и не заявляется;
- подписчики обязаны быть **идемпотентными** и не зависеть от порядка обработки (образец — идемпотентность писем по id операции, [notifications.md](notifications.md)).

---

## 1. Два семейства событий

### 1.1 События моделей (module events)

Формат имени: `<module>.<object>.<action>`.

- `<module>` — регистрационное имя модуля (`product`, `pricing`, `inventory`, `catalog_attributes`, `content`, …);
- `<object>` — имя модели в **kebab-case** (однословная модель `attribute` совпадает со snake-формой; многословная `product_attribute_value` → `product-attribute-value` — подтверждено живой пробой этапа 3.6.1, решения №№19/23 в [PROGRESS.md](PROGRESS.md));
- `<action>` — `created` / `updated` / `deleted` (также существуют `restored`, `attached`, `detached` — `CommonEvents` в `@medusajs/utils`; какие из них фактически эмитирует конкретный модуль, проверяется только исходником/пробой этого модуля).

Payload — **минимум данных**: `{ id: string }` или `{ id: string[] }` (пакетные операции). Все остальное подписчик резолвит сам через Query API (раздел 4).

Автоматизм эмиссии **не гарантируется для каждого модуля**: события моделей создаются билдерами (`moduleEventBuilderFactory`), которые модуль обязан объявить для своих операций. Подтвержденные отсутствия в 2.23.0: модуль `payment` и модуль `notification` собственных событий моделей **не эмитируют** (в их сервисных файлах нет билдеров — проверено по исходникам установленных пакетов; события `payment.captured`/`payment.refunded` — это workflow-события из core-flows, раздел 3.11).

### 1.2 События workflows (workflow events)

Формат имени: `<объект>.<действие>` (например `order.placed`, `cart.created`, `auth.password_reset`). Публикуются штатными workflow ядра (`@medusajs/medusa/core-flows`) через шаг `emitEventStep`. Официальный реестр констант — `@medusajs/framework/utils`: `OrderWorkflowEvents`, `OrderEditWorkflowEvents`, `CartWorkflowEvents`, `CustomerWorkflowEvents`, `AuthWorkflowEvents`, `ProductWorkflowEvents`, `ProductVariantWorkflowEvents`, `ProductCategoryWorkflowEvents`, `ProductCollectionWorkflowEvents`, `ProductTypeWorkflowEvents`, `ProductTagWorkflowEvents`, `ProductOptionWorkflowEvents`, `ProductOptionValueWorkflowEvents`, `PriceListWorkflowEvents`, `PromotionWorkflowEvents`, `CampaignWorkflowEvents`, `UserWorkflowEvents`, `InviteWorkflowEvents`, `RegionWorkflowEvents`, `SalesChannelWorkflowEvents`, `FulfillmentWorkflowEvents`, `ShippingOptionWorkflowEvents`, `ShippingOptionTypeWorkflowEvents`, `PaymentEvents`, `TranslationWorkflowEvents`, `InventoryItemWorkflowEvents`, `InventoryLevelWorkflowEvents`, `ReservationItemWorkflowEvents`.

Payload большинства workflow-событий — тоже идентификаторы (`{ id }`); расширенные payload указаны в каталоге ниже.

### 1.3 Семантика доставки

- **Транспорт** — штатный Event Bus на Redis (`event-bus-redis`, [medusa-config.ts](../backend/medusa-config.ts)); собственная шина не создается.
- **Попытки доставки** — ядро эмитирует события через `emitEventStep` без `attempts`: ретраев события на шине **нет** (1 попытка). Падение подписчика фиксируется warn-логом и не повторяется шиной (подтверждено аудитом 6.4).
- **Практика проекта**: подписчики не бросают ошибки, а фиксируют отказ в собственной персистентной очереди (образец — `failure`-строки Notification Module + job `notification-retry`); где идемпотентное хранилище не нужно, ошибка логируется без ретрая.
- **Повторная доставка** возможна (см. выше) — идемпотентность обязательна.
- **Приоритет**: события checkout-контура эмитируются с CRITICAL (аудит 6.4); использование приоритетов при собственной эмиссии не требуется (KISS).

---

## 2. Подписка на события

### 2.1 Минимальный рабочий subscriber

Расположение — `backend/src/subscribers/<имя>.ts` (каждый файл загружается автоматически):

```ts
import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework/subscribers"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

export default async function productCreated({
  event,
  container,
}: SubscriberArgs<{ id: string }>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  logger.info(`product.created: ${JSON.stringify(event.data)}`)
}

export const config: SubscriberConfig = {
  event: "product.product.created",
  context: { subscriberId: "product-created-log" },
}
```

Рабочие образцы проекта: [backend/src/subscribers/order-placed.ts](../backend/src/subscribers/order-placed.ts), [backend/src/subscribers/content-events.ts](../backend/src/subscribers/content-events.ts), [backend/src/subscribers/catalog-attribute-values-search.ts](../backend/src/subscribers/catalog-attribute-values-search.ts).

`SubscriberConfig.event` принимает строку или массив строк (групповая подписка — образец `content-events.ts`).

### 2.2 Правила проекта для подписчиков

1. **Идемпотентность** — обработка повторной доставки не создает дублей (раздел 4).
2. **Ошибки не бросаются** наружу без осознанного решения (штатная шина не ретраит; сбой подписчика не должен ломать остальные).
3. **Данные резолвируются через Query API**, а не кладутся в payload при эмиссии.
4. **Секреты и ПД в логи не пишутся** (токены, адреса, содержимое материалов).
5. Не подписываться на события с «угаданными» именами — только каталог/исходник/probe.

### 2.3 Probe-подписчик (практика проекта)

Перед использованием нового события в бизнес-логике фактические имя и payload проверяются временным probe-подписчиком, который логирует `event.name` и `event.data`, удаляемым после проверки. Так обнаружены: расхождение имени `auth.password_reset` (5.2.3), no-op эмиссия `payment.captured` и мертвый встроенный подписчик ядра (6.4), kebab-case объектной части событий собственных модулей (3.6.1). Для чувствительных auth-событий payload/token не логировать даже в probe: проверять только actor_type и факт доставки в изолированном Mailpit. Probe-файлы в репозиторий не коммитятся и в production не остаются (требование этапа 8.6: активные демонстрационные подписчики запрещены).

---

## 3. Каталог событий по группам

### 3.1 Товары

**События моделей** (модуль `product`; payload `{ id }` / `{ id: string[] }`; потребляются поисковым индексом с этапа 3 — рабочий код [backend/src/search/products.ts](../backend/src/search/products.ts)):

| Событие | Подтверждение | Условия возникновения |
|---|---|---|
| `product.product.created` | [Live] | создание товара (штатный Admin API/workflow) |
| `product.product.updated` | [Live] | любое обновление товара, включая metadata-only правку (SEO-виджет 8.3 — живая проба 8.1) |
| `product.product.deleted` | [Live] | удаление товара (soft delete) |
| `product.product.attached` | [Live] | привязка товара к связанной записи модуля (категории/коллекции/каналы продаж) |
| `product.product.detached` | [Live] | отвязка товара от связанной записи модуля |

**События workflows** (реестр `ProductWorkflowEvents`; payload `{ id }`; эмитенты — `createProductsWorkflow`, `updateProductsWorkflow`, `deleteProductsWorkflow`):

| Событие | Подтверждение |
|---|---|
| `product.created` | [Исх] |
| `product.updated` | [Исх] |
| `product.deleted` | [Исх] |

Обе группы событий возникают на одних и тех же операциях — выбирайте одну (проект использует события моделей: они же питают поиск). Payload `{ id }` — для полных данных нужен запрос `query.graph({ entity: "product", ... })`.

**Workflow hooks** (не события; точки расширения — [customization.md](customization.md), раздел «Workflow Hooks»): `createProductsWorkflow` → `productsCreated`, `updateProductsWorkflow` → `productsUpdated`, `deleteProductsWorkflow` → `productsDeleted`.

### 3.2 Варианты

| Событие | Подтверждение | Примечание |
|---|---|---|
| `product.product-variant.created` | [Live] | модельное; потребляется поиском |
| `product.product-variant.updated` | [Live] | модельное |
| `product.product-variant.deleted` | [Live] | модельное |
| `product-variant.created` | [Исх] | workflow-событие (`ProductVariantWorkflowEvents`) |
| `product-variant.updated` | [Исх] | workflow-событие |
| `product-variant.deleted` | [Исх] | workflow-событие |

Payload всех — `{ id }` (id варианта). Нюанс поиска: смена остатка по варианту приходит через события `inventory.*` (3.6), а цены — через `pricing.price.*`; сами варианты эмитируются только при создании/изменении/удалении варианта.

### 3.3 Категории каталога

| Событие | Подтверждение | Примечание |
|---|---|---|
| `product.product-category.updated` | [Live] | модельное; потребляется поиском (изменение состава/данных категории влияет на документы товаров) |
| `product-category.created` | [Исх] | workflow-событие (`createProductCategoriesWorkflow`) |
| `product-category.updated` | [Исх] | workflow-событие (`updateProductCategoriesWorkflow`) |
| `product-category.deleted` | [Исх] | workflow-событие (`deleteProductCategoriesWorkflow`) |

Модельные `product.product-category.created/deleted` в составе индекса не слушаются и живьем не проверялись — **не документируются как подтвержденные**.

### 3.4 Коллекции

| Событие | Подтверждение | Примечание |
|---|---|---|
| `product.product-collection.updated` | [Live] | модельное; потребляется поиском |
| `product-collection.created` | [Исх] | workflow-событие |
| `product-collection.updated` | [Исх] | workflow-событие |
| `product-collection.deleted` | [Исх] | workflow-событие |

### 3.5 Цены и прайс-листы

| Событие | Подтверждение | Примечание |
|---|---|---|
| `pricing.price.created` | [Live] | модельное; потребляется поиском |
| `pricing.price.updated` | [Live] | модельное |
| `pricing.price.deleted` | [Live] | модельное |
| `price-list.created` / `price-list.updated` / `price-list.deleted` | [Исх] | workflow-события прайс-листов (с 2.21.3), payload `{ id }` |
| `price-list.prices_added` / `prices_updated` / `prices_removed` | [Исх] | payload `{ id, price_set_ids }` |

Payload модельных событий цен — `{ id }` (id записи цены). Поисковая проекция читает минимальную цену варианта (правила — [search.md](search.md)); прайс-листы в индекс этапа 3 не входят.

### 3.6 Остатки и резервирования

| Событие | Подтверждение | Примечание |
|---|---|---|
| `inventory.inventory-item.created` / `.updated` / `.deleted` | [Live] | модельные; потребляются поиском |
| `inventory.inventory-level.created` / `.updated` / `.deleted` | [Live] | модельные; `updated` срабатывает в т.ч. при резервировании/отгрузке |
| `inventory.reservation-item.created` / `.updated` / `.deleted` | [Live] | модельные; создаются/удаляются в order-flow (резерв при оформлении, снятие при отгрузке); порядок доставки относительно `order.placed` не гарантирован — подписчики не зависят от порядка |
| `inventory-item.created` / `.updated` / `.deleted` | [Исх] | workflow-события `InventoryItemWorkflowEvents` (с 2.18.0); `inventory-level.updated` несет опциональный `order_id`, если изменение вызвано order-flow |
| `inventory-level.created` / `.updated` / `.deleted` | [Исх] | workflow-события; payload `{ id, order_id? }` для level-событий |
| `reservation-item.created` / `.updated` / `.deleted` | [Исх] | workflow-события; payload `{ id, order_id? }` |

Проект слушает модельные события (потребляются тем же индексом `products`). Проблема «обновление товара при нулевом изменении» и точность наличия в поиске — [indexing.md](indexing.md).

### 3.7 Характеристики товаров (модуль catalog_attributes Starter Kit)

Модельные события собственного модуля (этап 3.4/3.6.1; имена подтверждены живой пробой — kebab-case от `product_attribute_value`):

| Событие | Подтверждение | Payload | Условия |
|---|---|---|---|
| `catalog_attributes.attribute.created` / `.updated` / `.deleted` | [Live] | `{ id }` | CRUD характеристики (Admin API маршруты 16/18/19 [api.md](api.md)) |
| `catalog_attributes.product-attribute-value.created` / `.updated` | [Live] | `{ id }` | назначение/изменение значения товара (маршруты 25) |
| `catalog_attributes.product-attribute-value.deleted` | [Live] | `{ id }` | удаление значения (soft delete; маршрут 26) |

Особенности (рабочие, проверенные в 3.6.1): к моменту доставки `.deleted` строка уже soft-deleted — резолвинг затронутого товара требует `withDeleted` (образец — [catalog-attribute-values-search.ts](../backend/src/subscribers/catalog-attribute-values-search.ts)); события моделей **своих** модулей MedusaService эмитирует автоматически, но **не** эмитирует для `attached/detached` — состав проверяется пробой.

### 3.8 Покупатели

| Событие | Подтверждение | Эмитент | Payload |
|---|---|---|---|
| `customer.created` | [Исх] | `createCustomersWorkflow` | `{ id }` |
| `customer.updated` | [Исх] | `updateCustomersWorkflow` | `{ id }` |
| `customer.deleted` | [Исх] | `deleteCustomersWorkflow` | `{ id }` |

События регистрации покупателя как такового нет: регистрация — это два шага auth + customer (маршруты 40–41 [api.md](api.md)); при необходимости реакции на регистрацию подписывайтесь на `customer.created` (профиль создается один раз на email).

### 3.9 Корзины

Workflow-события (`CartWorkflowEvents`), эмитенты подтверждены исходниками core-flows:

| Событие | Подтверждение | Эмитент | Payload |
|---|---|---|---|
| `cart.created` | [Исх] | `createCartWorkflow` | `{ id }` |
| `cart.updated` | [Исх] | операции с корзиной: `addToCartWorkflow`, `updateCartWorkflow`, позиции, способы доставки | `{ id }` |
| `cart.customer_updated` | [Исх] | `updateCartWorkflow` (смена покупателя) | `{ id }` |
| `cart.region_updated` | [Исх] | `updateCartWorkflow` (смена региона; эмитируется вместе с `cart.updated`) | `{ id }` |
| `cart.customer_transferred` | [Исх] | `transferCartCustomerWorkflow` (с 2.8.0) | `{ id, customer_id }` |

Живыми пробами Starter Kit события корзин не проверялись (бизнес-логика проекта их не использует). Все payload — `{ id }`: состав корзины резолвится Query API.

### 3.10 Заказы

Workflow-события (`OrderWorkflowEvents`) — живые проверки аудитов 6.4/6.5; эмитенты — исходники core-flows:

| Событие | Подтверждение | Эмитент | Payload | Условия |
|---|---|---|---|---|
| `order.placed` | [Live] | `completeCartWorkflow` (приоритет CRITICAL), также конвертация draft-order | `{ id }` | завершение корзины → заказ создан; повторный complete идемпотентен (4.5) — заказ тот же |
| `order.updated` | [Исх] | `updateOrderWorkflow`, `updateDraftOrderWorkflow` | `{ id }` | обновление деталей заказа (без правок edit) |
| `order.canceled` | [Live] | `cancelOrderWorkflow` | `{ id }` | отмена заказа администратором; авто-возвраты дают отдельные `payment.refunded` |
| `order.completed` | [Исх] | `completeOrdersWorkflow` | `{ id }` | отметка заказа выполненным |
| `order.archived` | [Исх] | `archiveOrdersWorkflow` | `{ id }` | архивация |
| `order.fulfillment_created` | [Live] | `createFulfillmentWorkflow` | `{ order_id, fulfillment_id, no_notification? }` | создана отгрузка (сборка); письмо этапа 6.4 не реализовано сознательно |
| `order.fulfillment_canceled` | [Live] | `cancelOrderFulfillmentWorkflow` | `{ order_id, fulfillment_id, no_notification? }` | отмена отгрузки |
| `order.return_requested` | [Исх] | `createCompleteReturnWorkflow` / `confirmReturnRequestWorkflow` | `{ order_id, return_id }` | подтвержден запрос возврата |
| `order.return_received` | [Исх] | `confirmReceiveReturnRequestWorkflow` | `{ order_id, return_id }` | возврат получен |
| `order.claim_created` | [Исх] | `confirmClaimRequestWorkflow` | `{ order_id, claim_id }` | создан claim |
| `order.exchange_created` | [Исх] | `confirmExchangeRequestWorkflow` | `{ order_id, exchange_id }` | создан обмен |
| `order.transfer_requested` | [Live] | `requestOrderTransferWorkflow` | `{ id, order_change_id }` | запрос переноса гостевого заказа; токен — только в `order_change_action.details` (резолвится Query API, [notifications.md](notifications.md)) |

`no_notification` присутствует только если администратор передал флаг явно.

**Модельное событие заказа**: `order.order.created` [Исх] — имя по правилу `<module>.<object>.<action>` (не `order.created`!). Starter Kit его не использует; упомянуто потому, что встроенный подписчик ядра `configurable-notifications` подписан на несуществующее `order.created` и мертв (аудит 6.4 — upstream-особенность 2.23.0, ядро не изменяется).

**Workflow hooks** (точки расширения, не события): `createOrderWorkflow` → `orderCreated`, `setPricingContext`; `cancelOrderWorkflow` → `orderCanceled`; `createFulfillmentWorkflow` → `fulfillmentCreated`; `createShipmentWorkflow` → `shipmentCreated`; `completeOrdersWorkflow` → `ordersCompleted`; `cancelOrderFulfillmentWorkflow` → `orderFulfillmentCanceled` — [customization.md](customization.md).

### 3.11 Оплата

`PaymentEvents` — ровно два события в 2.23.0 (**события отказа/инициализации платежа не существует** — аудит 6.1, повторено 6.4):

| Событие | Подтверждение | Эмитент | Payload | Условия |
|---|---|---|---|---|
| `payment.captured` | [Live] | `capturePaymentWorkflow` | `{ id }` — id **платежа** | каждый подтвержденный Capture, включая no-op повтор после полного (повторная эмиссия доказана живой пробой 6.5) и capture из webhook/mark-as-paid |
| `payment.refunded` | [Live] | `refundPaymentWorkflow` | `{ id }` — id платежа | каждый новый refund, включая авто-возврат при отмене заказа; на replay успешного refund НЕ эмитируется (isReplay-щит ядра) |

Payload не содержит id операции capture/refund — подписчики резолвят операции платежа (captures/refunds) через Query API и создают обработку **на каждую операцию** с идемпотентным ключом по её id (рабочий образец — [payment-captured.ts](../backend/src/subscribers/payment-captured.ts), исправление 6.5). Модель платежа резолвится с заказом через link `order_payment_collection` ([notifications.md](notifications.md)).

### 3.12 Возвраты

Отдельной группы событий возврата нет: жизненный цикл возврата раскрыт через `order.return_requested` / `order.return_received` (3.10) и `payment.refunded` (3.11). При частичном возврате каждый refund — отдельное событие `payment.refunded`.

### 3.13 Fulfillment (сборка отгрузок)

События приведены в 3.10 (`order.fulfillment_created`, `order.fulfillment_canceled`): fulfillment принадлежит заказу и эмитируется в группе `order.*`. Отдельного `fulfillment.*` workflow-события в 2.23.0 нет.

### 3.14 Отправления (shipment)

| Событие | Подтверждение | Эмитент | Payload | Условия |
|---|---|---|---|---|
| `shipment.created` | [Live] | `createShipmentWorkflow` | `{ id }` — id **fulfillment**, `no_notification?` | создание shipment у отгрузки (трек-номер); id заказа резолвится через link `order_fulfillment` |

### 3.15 Доставка (отметка delivered)

| Событие | Подтверждение | Эмитент | Payload | Условия |
|---|---|---|---|---|
| `delivery.created` | [Live] | `markOrderFulfillmentAsDeliveredWorkflow` | `{ id }` — id fulfillment | отметка о вручении; работает и без shipment («самовывоз вручили») |

### 3.16 Авторизация

`AuthWorkflowEvents`:

| Событие | Подтверждение | Эмитент | Payload | Условия |
|---|---|---|---|---|
| `auth.password_reset` | [Live] | `generateResetPasswordTokenWorkflow` | `{ entity_id, actor_type, token, metadata? }` | запрос сброса пароля для существующей identity (несуществующий email событие не эмитирует — проверено 5.2.3). Фактическое имя в 2.23.0 — `auth.password_reset`, НЕ `auth.password_reset_token_generated` из старой документации |
| `auth.verification_requested` | [Исх] | ядро auth (с 2.15.5) | `{ entity_id, entity_type, code_provider, auth_identity_id, code, expires_at, metadata? }` | генерация кода подтверждения; payload изменялся в 2.17.0 — сверяйте перед использованием |

Событий входа/выхода/refresh JWT нет — сессия и JWT живут в HTTP-слое ([auth.md](auth.md)).

### 3.17 Контент (модуль content Starter Kit)

Модельные события модуля `content` (этапы 7.4/7.8; имена подтверждены живой пробой, payload `{ id }`):

| Объект | События | Подтверждение |
|---|---|---|
| `content.content-page` | `created` / `updated` / `deleted` | [Live] |
| `content.content-news` | `created` / `updated` / `deleted` | [Live] |
| `content.news-category` | `created` / `updated` / `deleted` | [Live] |
| `content.banner` | `created` / `updated` / `deleted` | [Live] |
| `content.content-home` | `created` / `updated` / `deleted` | [Live] |
| `content.navigation-item` | `created` / `updated` / `deleted` | [Live] |
| `content.site-settings` | `created` / `updated` / `deleted` | [Live] |

Используются подписчиком [content-events.ts](../backend/src/subscribers/content-events.ts) для инвалидации кеша публичных Store-маршрутов (Cache Module; карта «объект → ключи» — [content.md](content.md)). Особенности: singleton-сущности (`content-home`, `site-settings`) эмитируют события upsert-ов; расписание баннеров не эмитирует событий — TTL кеша баннеров ограничен границей расписания (7.8).

### 3.18 Уведомления

**Собственных событий у контура уведомлений в 2.23.0 нет** (проверено по исходникам: Notification Module не объявляет билдеров событий моделей). Уведомления — не источник событий, а подписчик: письма создаются на событиях из групп 3.10–3.16 ([notifications.md](notifications.md)). Повторная доставка при сбое SMTP — не событийная: job `notification-retry` перечитывает `failure`-строки через штатную идемпотентность Notification Module.

### 3.19 Прочие события ядра (справочно, [Исх])

Доступны в реестре 2.23.0, живьем Starter Kit не проверялись и в бизнес-логике не используются; приведены для полноты (payload — `{ id }`, кроме отмеченного):

- **Пользователи и инвайты**: `user.created/updated/deleted` (`UserWorkflowEvents`), `invite.accepted/created/deleted/resent` (`InviteWorkflowEvents`) — пригодятся для уведомлений администраторов.
- **Регионы и каналы**: `region.created/updated/deleted`, `sales-channel.created/updated/deleted`.
- **Прочие сущности каталога**: `product-type.*`, `product-tag.*`, `product-option.*`, `product-option-value.*` (с 2.20.0), `translation.*` (с 2.12.3).
- **Промо-механика**: `promotion.created/updated/deleted/rules_updated`, `campaign.*` (с 2.22.7), `price-list.*` (3.5).
- **Доставка-конфигурация**: `shipping-option.created/updated/deleted` (с 2.12.4), `shipping-option-type.created/updated/deleted` (с 2.10.0).

---

## 4. Идемпотентность и резолвинг данных

Payload всех событий — идентификаторы. Схема обработки в проекте (проверена аудитами 6.4/6.5):

1. **Прочитать payload** → id сущности/операции.
2. **Резолвить данные Query API** (`ContainerRegistrationKeys.QUERY` → `query.graph`): заказ с позициями/итогами, платеж с captures/refunds и заказом через link, отгрузка с заказом через link. Образцы резолверов — [backend/src/utils/notifications.ts](../backend/src/utils/notifications.ts).
3. **Создать эффект** с идемпотентным ключом по уникальной части бизнес-операции:
   - письмо: `idempotency_key` Notification Module по id операции (`payment-captured:<sha256(capture_id)>`), не по id сущности — иначе теряются частичные capture/refund (исправление 6.5);
   - внешний вызов: собственный ключ по `<prefix>:<sha256(operation_id)>` (сценарий E — [customization.md](customization.md));
   - запись в БД: уникальный индекс/upsert.
4. **Повторная доставка** безопасна: ключ дедуплицирует.
5. **Событие о не найденной сущности** (заказ удален) — контролируемый пропуск с warn-логом, не ошибка (образец — order-placed.ts).

---

## 5. Что сознательно не документируется

- **Будущие события 8.9–8.10** (`form.submission.created`, события отзывов) — модули не реализованы; каталог пополнится после этапов 8.9/8.10 (раздел 6).
- **События `restored/attached/detached` для модулей, где эмиссия не подтверждена** (кроме `product.product.attached/detached` — 3.1): presence в `CommonEvents` ≠ эмиссия конкретным модулем.
- **Upstream-обещания из документации Medusa, не подтвержденные установленной версией**: каталог описывает только 2.23.0.

## 6. Обновление каталога

Каталог обязателен к обновлению в том же изменении, которое добавляет события (AGENTS.md, п. 7):

- **8.8 (301-редиректы)** — события собственного модуля редиректов, если появятся;
- **8.9 (Forms & Submissions)** — `form.submission.created` с payload `{ id }` (предварительно; фактическое имя — по итогам аудита);
- **8.10 (Product Reviews)** — события модуля отзывов (аудит определит состав);
- любые новые подписчики/модули собственного кода — в группу соответствующего модуля с меткой [Live] после проверки.

Правила неизменны: только подтвержденные имена, payload — фактический, идемпотентность указывается.


### 02.12.2026 — связь категории и workflow-событие товара

Изолированный regression test подтвердил: изменение только categories через штатный update-products workflow сохраняет связь в PostgreSQL, но не гарантирует внутреннее `product.product.updated`; прежний список ingestion оставлял category_handles пустым. Существующее определение Search Index дополнено штатным `ProductWorkflowEvents.UPDATED` (`product.updated`, payload `{id}`), который обрабатывается тем же resolveAffectedProducts → upsertProducts. Внутренние подписки сохранены для прямых module-операций; дополнительный workflow event может повторять обновление, повтор корректен. Новый subscriber/очередь/доставка не создаются. Проверка не использует ручной reconcile после изменения категории и дополнительно подтверждает сохраненную связь Admin API. Нагрузочный этап 8.7.6 не возобновлялся.


## Модули Forms и Product Reviews (8.9–8.10)

Штатные события MedusaService, payload `{id: string}`; значения полей, email, customer/order IDs и снимки не передаются в Event Bus.

| Событие | Эмитент | Обработчик / подтверждение |
|---|---|---|
| `forms.store-form.created/updated/deleted` | Forms Module, StoreForm | [Исх] стандартный MedusaService |
| `forms.form-submission.created` | Forms Module, FormSubmission | [Live] `form-submission-created.ts`: manager/confirmation Notifications; три конкурентных одинаковых запроса → одна запись и два письма в изолированном Mailpit |
| `forms.form-submission.updated/deleted` | Forms Module | [Исх] стандартный MedusaService, дополнительного обработчика нет |
| `product_reviews.product-review.created/updated/deleted` | Product Reviews Module | [Исх] стандартный MedusaService; рейтинг читается из PostgreSQL, отдельный subscriber/кеш не нужен |

Уведомления форм используют существующие `createNotification`, SMTP и `notification-retry`. Идемпотентность — submission + назначение/получатель. HTTP-успех зависит от сохранения ответа, а не от доставки письма. Как и у других подписчиков, сбой до создания строки Notification или потерянное событие не восстанавливаются retry-job, который читает только уже созданные failure-уведомления; отдельного outbox в V1 нет. Сам ответ остается доступен менеджеру. Обработчик не логирует answers/email и не рассылает введенные values.

Файловые поля Forms (03.12.2026) не добавляют событий: формы и ответы сохраняют прежние forms.*. Подписчик уведомления отправляет факт ответа без файлов/приватных URL. Физические вложения обслуживает прежний File Module, отдельной доставки/очереди нет.


## URL Redirects (8.8)

Native model events `product.product.{created,updated,deleted}`, `product.product-category.{created,updated,deleted}`, `product.product-collection.{created,updated,deleted}`, `content.content-page.{created,updated,deleted}`, `content.content-news.{created,updated,deleted}` feed `src/subscribers/url-redirects.ts` with `{id}`. This subscriber is a safety net for compensation/deletion; durable old-path capture is provided synchronously by native product/category/collection workflow hooks and the existing CMS API write wrappers. Event payload has no old handle; do not rely on event ordering or exactly-once delivery. Repeated events converge to the current source record. Custom writers must use the workflows/wrapper, not direct module mutations for URL changes.

DML emits `url_redirects.url-redirect.{created,updated,deleted}` and `url_redirects.url-snapshot.{created,updated,deleted}` with `{id}`. No notification or search ingestion subscriber consumes these records. Snapshots survive restart in PostgreSQL. Deleting a target removes its automatic aliases via the native event; manual aliases remain editable but resolve to null. No independent bus, queue or job was introduced.

Admin backup adapter (03.12.2026): новых бизнес-событий/подписчиков нет. Запрос оператора вызывает существующий host CLI через закрытый HTTP runner; CLI только читает прежние очереди и не отключает/не очищает Medusa Event Bus. Ошибка backup не меняет коммерческие сущности и не создает автоматических повторов.


### 8.5: email Admin reset (09.12.2026)

`auth.password_reset` [Live]: actor_type=user обрабатывает `backend/src/subscribers/admin-password-reset.ts` (subscriberId=admin-password-reset-notification), actor_type=customer — прежний customer-password-reset.ts. Нового события/очереди нет. Шаблон Admin использует публичный backend URL `/app/reset-password`; token в payload не логируется. Полный реестр10email subscribers/11templates и ограничения повторов — [notifications.md](notifications.md).
