# Доставка: демонстрационные способы, fulfillment и подключение собственных провайдеров

Этап 6.3 (V1; отслеживание отгрузок для покупателя — этап 6.4.1). Доставка Starter Kit — **штатный Fulfillment Module Medusa** (`@medusajs/medusa/fulfillment`; аудит 29.11.2026 — [PROGRESS.md](PROGRESS.md), решение №42): fulfillment set-ы, service zone-ы, shipping option-ы, условные цены, жизненный цикл отгрузок, события и идемпотентность — ядро Medusa 2.23.0. Собственный модуль доставки, провайдер, таблицы и механизм расчета стоимости **не создаются**; изменения этапа — только seed (демо-данные) и документация. Внешние службы доставки (СДЭК, Яндекс Доставка, Почта России) **исключены из V1** — подключаются разработчиком самостоятельно по разделу [«Подключение собственного Fulfillment Provider»](#подключение-собственного-fulfillment-provider). Единственный собственный backend-маршрут доставки — read-only отслеживание отгрузок `GET /store/orders/:id/tracking` (этап 6.4.1, решение №44 — [PROGRESS.md](PROGRESS.md); переиспользует guard заказов 5.2.1, Medusa остается единственным источником данных).

Справочник маршрутов — [docs/api.md](api.md) (Store: маршруты 34–35; Admin fulfillment: 60–63). Последовательность checkout — [docs/checkout.md](checkout.md).

---

## Содержание

- [Архитектура](#архитектура)
- [Штатные сущности Medusa](#штатные-сущности-medusa)
- [Демонстрационные способы доставки](#демонстрационные-способы-доставки)
- [Расчет стоимости (серверный)](#расчет-стоимости-серверный)
- [Условия бесплатной доставки](#условия-бесплатной-доставки)
- [Географические зоны и доступность](#географические-зоны-и-доступность)
- [Настройка через Medusa Admin](#настройка-через-medusa-admin)
- [Store API (витрина)](#store-api-витрина)
- [Управление отгрузками после оформления заказа (Admin API)](#управление-отгрузками-после-оформления-заказа-admin-api)
- [Статусы и события](#статусы-и-события)
- [Рабочие примеры (curl)](#рабочие-примеры-curl)
- [Ограничения Medusa 2.23 (зафиксировано)](#ограничения-medusa-223-зафиксировано)
- [Требования к будущему `useShipping()` (этап 9)](#требования-к-будущему-useshipping-этап-9)
- [Подключение собственного Fulfillment Provider](#подключение-собственного-fulfillment-provider)

---

## Архитектура

```text
Store API (витрина)                       Medusa Admin / Admin API
  GET  /store/shipping-options?cart_id=    Настройка: Settings → Localization →
  POST /store/carts/:id/shipping-methods    Location & Shipping (склады, fulfillment
        │                                  set-ы, зоны, опции, цены, правила)
        ▼                                  Исполнение: карточка заказа → Fulfillment
  listShippingOptionsForCartWorkflow           POST /admin/orders/:id/fulfillments
  addShippingMethodToCartWorkflow              …/shipments, /cancel, /mark-as-delivered
        │                                            │
        ▼                                            ▼
  Fulfillment Module Medusa (штатный): fulfillment set (shipping|pickup) →
  service zone → geo zone (country|province|city|zip); shipping profile;
  shipping option (flat|calculated) + rules; fulfillment → labels/shipment
        │
        ▼
  Pricing Module (штатный): calculated_price опции — базовые и условные
  цены (price rules, атрибут item_total) — порог бесплатной доставки
```

- **Вся логика стоимости и доступности — серверная**: витрина передает только `option_id`; сумма метода берется из `calculated_price` опции и пересчитывается ядром при каждом изменении корзины; невалидная опция (гео-зона, правила) отвергается, ставший невалидным метод — удаляется.
- **Провайдер `manual_manual`** — штатный провайдер Medusa (регистрируется ядром всегда): «доставка без внешней системы». Его `canCalculate() = false` → **рассчитываемые тарифы (`price_type: "calculated"`) с ним невозможны** — все демо-опции flat. Рассчитываемые тарифы появляются только с собственным провайдером (раздел ниже).
- **Seed идемпотентен** ([backend/src/scripts/seed.ts](../backend/src/scripts/seed.ts)): сущности создаются по именам при отсутствии; существующие опции и цены (включая измененные оператором) не перезаписываются; условная цена бесплатной доставки добавляется один раз — только если у опции еще нет цен с правилами `item_total`; сторонние опции и провайдеры не затрагиваются.

## Штатные сущности Medusa

| Сущность | Назначение | В демо-наборе |
|---|---|---|
| **Stock Location** | Склад/точка исполнения; связывается с sales channel-ами (какие каналы он обслуживает), fulfillment provider-ами и fulfillment set-ами | «Основной склад» (Москва) |
| **Fulfillment Set** | Набор вариантов доставки склада; тип `shipping` (курьерские) или `pickup` (самовывоз) | «Доставка основного склада» (shipping) + «Самовывоз основного склада» (pickup) |
| **Service Zone** | Зона обслуживания внутри set-а; опции привязываются к зоне | «Россия» (в shipping set), «Москва» (в pickup set) |
| **Geo Zone** | География зоны: `country`, `province`, `city`, `zip` (тип `city` требует страну+провинцию+город) | `country ru`; `city` `ru`/`MOW`/«Москва» |
| **Shipping Profile** | Профиль доставки товаров; у корзины — **один метод на профиль** (переключение опций одного профиля заменяет метод) | «Профиль доставки по умолчанию» (создается миграцией) |
| **Shipping Option** | Способ доставки: `price_type` (`flat`/`calculated`), `type {label, description, code}`, `data` провайдера, `rules` | три опции (ниже) |
| **Shipping Option Rule** | Условие доступности опции: `attribute`/`operator`/`value`; вычисляется против контекста `{is_return, enabled_in_store}` | `enabled_in_store=true`, `is_return=false` |
| **Price + Price Rules** | Цена опции в Pricing Module: базовая (регион/валюта) и **условная** (price rules, атрибут `item_total`, операторы `gte/lte/gt/lt/eq`) | 500/990/0 ₽ + условная 0 ₽ при `item_total ≥ 5000` |
| **Fulfillment** | Отгрузка заказа (создание/отмена, метки времени) | создается администратором |
| **Shipment + Labels** | Отправление: трек-номер (`tracking_number`), ссылки отслеживания (`tracking_url`, `label_url`) | создается администратором |

Связи: опция → зона → set → склад → каналы продаж. `GET /store/shipping-options?cart_id=` обходит эту цепочку от канала корзины; адрес корзины фильтрует зоны (иерархия от узкой к широкой: zip → city → province → country, OR-условия), правила опций и цены применяются к каждой опции.

## Демонстрационные способы доставки

Seed создает (идемпотентно, решение №42):

| Способ | Set / зона | Цена | Условная цена | Сценарий |
|---|---|---|---|---|
| **Самовывоз из магазина** | pickup / «Москва» (city `ru/MOW/Москва`) | **0 ₽** | — | самовывоз: бесплатен, привязан к штатному Stock Location; доступен только для адресов в Москве (условие заказа), наличие проверяется по складу (`insufficient_inventory`) |
| **Стандартная доставка** | shipping / «Россия» (country `ru`) | **500 ₽** | **0 ₽ при `item_total ≥ 5000 ₽`** | курьерская: фиксированная стоимость, зона обслуживания — вся страна; бесплатная доставка от суммы заказа |
| **Экспресс-доставка** | shipping / «Россия» | **990 ₽** | — | вторая курьерская ступень (платная всегда) |

Все значения — обычные данные Medusa и **редактируются в Medusa Admin**: цены и порог — на странице цен способа доставки; названия/описания — в карточке опции; зоны — в настройках склада (см. [Настройка](#настройка-через-medusa-admin)).

## Расчет стоимости (серверный)

- Клиент **не передает** сумму доставки. `POST /store/carts/:id/shipping-methods` с телом `{"option_id": "so_…"}`: workflow перепроверяет опцию (зона адреса, правила, профиль, регион) и берет сумму из `calculated_price.calculated_amount` (Pricing Module, контекст корзины). Поле `amount` в теле запроса **игнорируется** (проверено: запрос с `amount: 1` создает метод с серверной ценой 500).
- **Пересчет при изменениях корзины** — штатный `refreshCartShippingMethodsWorkflow` (запускается при изменении позиций, количества, промокодов, адреса): сумма выбранного метода обновляется, ставшая невалидной опция (например, адрес покинул зону самовывоза) — метод удаляется; после этого complete без доставки → 400 `"No shipping method selected…"`.
- **Смена способа** — повторный выбор опции того же профиля: в корзине всегда один метод на профиль (проверено: «курьер → самовывоз» оставляет один метод, `shipping_total` 500 → 0).
- Особенность totals Medusa: `subtotal` корзины включает доставку; «итог без доставки» — `item_subtotal` ([docs/checkout.md](checkout.md)).
- Рассчитываемые тарифы (`price_type: "calculated"`, маршрут `POST /store/shipping-options/:id/calculate`) — только для провайдеров с `canCalculate() = true`; `manual_manual` их не поддерживает (попытка расчета бросает ошибку провайдера).

## Условия бесплатной доставки

Реализованы **штатными условными ценами** (price rules на цене shipping option) — без промокодов, без кастомного кода:

```text
Цена опции «Стандартная доставка»:
  базовая:          500 ₽ (регион «Россия»)
  условная:          0 ₽  при правиле item_total gte 5000 (регион «Россия»)
```

- **Порог сравнивается с `item_total` корзины** — суммой товаров **за вычетом скидок** (промокоды уменьшают право на бесплатную доставку), до доставки и налогов. Атрибут `item_total` — единственный, поддерживаемый условными ценами доставки в Admin API 2.23.
- Поведение (проверено живыми пробами): `item_total` 4980 → курьер 500 ₽; **ровно 5000 → 0 ₽** (оператор `gte`); 5340 → 0 ₽. Выбранная бесплатно доставка (0 ₽) после уменьшения корзины ниже порога пересчитывается серверно в 500 ₽ — право теряется автоматически, платежная коллекция синхронизируется ядром.
- Право распространяется на выбранную опцию, а не на все: «Экспресс-доставка» остается платной (990 ₽) — конкурентное преимущество порога демонстрируется парой опций.
- Почему не Promotions: у промо-механизма Medusa в Admin UI нет атрибутов сумм корзины (только customer_group/region/country/sales_channel/currency), а у условных цен опций — выделенный редактор. У Shipping Option Rules порог потребовал бы кастомного hook-а `setShippingOptionsContext`; условные цены покрывают требование без единой строки кода (сравнение — в [PROGRESS.md](PROGRESS.md), решение №42).

## Географические зоны и доступность

- **Зона «Россия»** (гео-зона `country ru`) — курьерские опции: адрес корзины с любой страной `ru` проходит; страна вне региона отвергается ядром при обновлении корзины (400 `Country with code … is not within region …`) — поэтому «недоступная зона» внутри демо-региона демонстрируется городом.
- **Зона «Москва»** (гео-зона `city ru/MOW/Москва`) — самовывоз: адрес корзины матчится по стране+городу (адрес без `province` — по стране и городу; с `province` — дополнительно по коду). Проверено: город «Москва» → самовывоз в списке; город «Казань» → **исключен из списка**, а выбранный ранее самовывоз удаляется ядром из корзины.
- **Доступность по условиям заказа** (штатные механизмы): гео-зона адреса (выше), правила опций (`is_return`, `enabled_in_store`), флаг `insufficient_inventory` в листинге (нет доступного остатка на складе опции — витрине следует скрыть/пометить опцию).
- Свои условия (вес, количество, сегмент покупателя) — через правила опций + hook `setShippingOptionsContext` (официальная точка расширения, в демо не требуется) или через условные цены.

## Настройка через Medusa Admin

Medusa Admin → **Settings → Localization → Location & Shipping**:

1. **Склад**: карточка «Основной склад» — адрес, sales channel-ы, провайдеры (Fulfillment Providers), fulfillment set-ы.
2. **Fulfillment set-ы склада**: «Доставка основного склада» (Shipping) и «Самовывоз основного склада» (Pickup) — создание своих set-ов любого типа.
3. **Service zone-ы внутри set-а**: «Россия» и «Москва» — гео-зоны страны/провинции/города/индексов редактируются формой зоны.
4. **Shipping options зоны**: создание/редактирование/удаление опций — название, описание (type), провайдер, профиль, `price_type`, переключатель «доступна в витрине» (`enabled_in_store`).
5. **Цены опции** (страница Pricing в карточке опции): базовые цены (регион/валюта) и **условные цены** — строки с условиями по `item_total` (≥/≤/>/</=) и суммой. Здесь же меняются: курьерская 500 ₽, порог 5000 ₽, самовывоз 0 ₽.
6. **Исполнение заказов**: карточка заказа → Fulfillment — создание отгрузки (частичное количество), ввод трек-номера (Create shipment), отмена, отметка о доставке.

Прямой Admin API (если нужны массовые операции): `POST /admin/shipping-options`, `POST /admin/shipping-options/:id` (обновление, включая `prices[]` с `rules[]`), `POST /admin/shipping-options/:id/rules/batch`, `POST /admin/fulfillment-sets/:id/service-zones` и др. — см. [docs/api.md](api.md) и официальную документацию.

## Store API (витрина)

| Операция | Маршрут | Примечание |
|---|---|---|
| Список доступных способов | `GET /store/shipping-options?cart_id=` | опции канала корзины: зона адреса, правила, серверная цена `amount`, `insufficient_inventory` |
| Расчет рассчитываемого тарифа | `POST /store/shipping-options/:id/calculate` | только `price_type: calculated` (не для manual) |
| Выбор/переключение способа | `POST /store/carts/:id/shipping-methods` | тело `{option_id}`; сумма серверная; один метод на профиль |
| Итоги корзины | `GET /store/carts/:id` | `shipping_total`, `shipping_subtotal`, `total` — все пересчитываются ядром |
| Статус отгрузки заказа | `GET /store/orders/:id?fields=+fulfillments,+fulfillment_status` | `fulfillment_status` + `fulfillments[]` с метками времени; **трек-номера и товары отгрузки не раскрываются** (ограничение 2.23, ниже); с этапа 6.5 состав полей `fulfillments[]` ограничен разрешенными покупателю (id, метки времени, `requires_shipping`) — внутренние поля провайдера вырезаются middleware |
| **Отслеживание отгрузок (этап 6.4.1)** | `GET /store/orders/:id/tracking` | собственный read-only маршрут: трек-номера/ссылки (labels), товары и отправленные количества каждой отгрузки, статусы и даты; доступ — guard 5.2.1 (JWT владельца или `x-cart-id` гостя); контракт — [docs/api.md](api.md), маршрут 64 |

Проверенный ответ листинга (Москва, `item_total` ниже порога):

```json
{
  "shipping_options": [
    { "id": "so_01M8KTBQ2HEJXJ9YD8QQNXGJ9V", "name": "Экспресс-доставка", "amount": 990,
      "provider_id": "manual_manual", "insufficient_inventory": false },
    { "id": "so_01M8KTBQ2HNBTDRCMH1YTF8SED", "name": "Самовывоз из магазина", "amount": 0,
      "provider_id": "manual_manual", "insufficient_inventory": false },
    { "id": "so_01M8KTBQ2HXT7EJAKTPQVM8EXJ", "name": "Стандартная доставка", "amount": 500,
      "provider_id": "manual_manual", "insufficient_inventory": false }
  ]
}
```

Совместимость с платежами этапа 6.2: доставка не зависит от провайдера — checkout одинаков для `pp_cod_cash` и `pp_demo_online` (проверено полными оформлениеми с обоими). Guards корзин/заказов/платежей (4.5, 5.2.1, 5.3.1) не затрагиваются: все операции идут штатными маршрутами под существующей защитой.

## Управление отгрузками после оформления заказа (Admin API)

Полное руководство с телами и ответами — [docs/api.md](api.md), маршруты 60–63. Кратко:

| Операция | Маршрут | Результат |
|---|---|---|
| Создание отгрузки (полной/частичной) | `POST /admin/orders/:id/fulfillments` — `items: [{id, quantity}]` | `packed_at`; заказ `not_fulfilled → partially_fulfilled → fulfilled` |
| Отправление с трек-номером | `POST …/fulfillments/:fid/shipments` — `items` + `labels: [{tracking_number, tracking_url, label_url}]` | `shipped_at`; заказ `partially_shipped/shipped` |
| Отмена отгрузки | `POST …/fulfillments/:fid/cancel` | `canceled_at`, резервирования возвращаются |
| Отметка о доставке | `POST …/fulfillments/:fid/mark-as-delivered` | `delivered_at`; заказ `partially_delivered/delivered` (работает и без shipment — «самовывоз вручили») |
| Чтение | `GET /admin/fulfillments`, `GET /admin/orders/:id?fields=*fulfillments,*fulfillments.labels` | метки времени, labels, items |

Собственных маршрутов для отгрузок **нет и не требуется** — штатных достаточно (аудит 6.3).

## Статусы и события

Статусы (`order.fulfillment_status`, проверено):

```text
not_fulfilled → partially_fulfilled → fulfilled
→ partially_shipped → shipped → partially_delivered → delivered
| canceled   ← отмена fulfillments (особенность 2.23: восстановление новой отгрузкой)
```

Состояние fulfillment выражается **метками времени** (поля `status` у fulfillment в 2.23 нет): `packed_at` (создан) → `shipped_at` (shipment) → `delivered_at` (mark-as-delivered) | `canceled_at`.

События уведомлений (этап 6.4; эмиссия — штатный `emitEventStep` в workflow ядра, проверена живой шиной 29.11.2026; payload минимальный — подписчики резолвят данные через Query API; полный каталог и семантика писем — [docs/notifications.md](notifications.md)):

| Событие | Когда | Payload |
|---|---|---|
| `shipment.created` | отправление (трек-номер) | `{id: fulfillment_id, no_notification?}` |
| `delivery.created` | отметка о доставке | `{id: fulfillment_id, no_notification?}` |
| `order.fulfillment_created` | создание отгрузки | `{order_id, fulfillment_id, no_notification?}` — письмо не отправляется |
| `order.fulfillment_canceled` | отмена отгрузки | `{order_id, fulfillment_id, no_notification?}` — письмо не отправляется |

Письма «Заказ отправлен» (с трек-номером и товарами конкретной отгрузки) и «Заказ доставлен» реализованы подписчиками `backend/src/subscribers/order-shipped.ts` и `order-delivered.ts`; `no_notification: true` в запросе Admin API подавляет письмо.

Модельные события модуля fulfillment (`fulfillment.created/updated`, `service-zone.*`, `shipping-option.*` — kebab-case, минимум данных `{id}`) и модельные события заказа (имя с префиксом модуля — `order.order.*`) также эмитируются шиной; для уведомлений не используются.

## Рабочие примеры (curl)

Базовый URL `http://localhost:9000` (`MEDUSA_PUBLIC_URL`); заголовки: `x-publishable-api-key` (Store), JWT администратора (Admin, `POST /auth/user/emailpass`).

```bash
# 1. Доступные способы доставки корзины (адрес Москва)
curl "http://localhost:9000/store/shipping-options?cart_id=cart_01M8…" \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY"
# → три опции: Стандартная 500 (0 при item_total ≥ 5000), Экспресс 990, Самовывоз 0

# 2. Выбор способа (сумма — только серверная)
curl -X POST "http://localhost:9000/store/carts/cart_01M8…/shipping-methods" \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY" -H "Content-Type: application/json" \
  --data-raw '{"option_id":"so_01M8…"}'
# → {"cart":{"shipping_total":500,"total":…,"shipping_methods":[{…}]}}

# 3. Создание частичной отгрузки (1 единица позиции заказа)
curl -X POST "http://localhost:9000/admin/orders/order_01M8…/fulfillments" \
  -H "Authorization: Bearer $ADMIN_JWT" -H "Content-Type: application/json" \
  --data-raw '{"location_id":"sloc_01M8…","items":[{"id":"ordli_01M8…","quantity":1}]}'
# → 200, заказ fulfillment_status: "partially_fulfilled"

# 4. Отправление с трек-номером
curl -X POST "http://localhost:9000/admin/orders/order_01M8…/fulfillments/ful_01M8…/shipments" \
  -H "Authorization: Bearer $ADMIN_JWT" -H "Content-Type: application/json" \
  --data-raw '{"items":[{"id":"ordli_01M8…","quantity":1}],
               "labels":[{"tracking_number":"RU-6300-EXAMPLE",
                          "tracking_url":"https://track.example.com/RU-6300-EXAMPLE",
                          "label_url":"https://label.example.com/RU-6300-EXAMPLE.pdf"}]}'
# → 200, fulfillment.shipped_at заполнен, заказ "partially_shipped"

# 5. Отметка о доставке
curl -X POST "http://localhost:9000/admin/orders/order_01M8…/fulfillments/ful_01M8…/mark-as-delivered" \
  -H "Authorization: Bearer $ADMIN_JWT" -H "Content-Type: application/json" --data-raw '{}'
# → 200, заказ "partially_delivered"

# 6. Покупатель читает статус отгрузки (гостевой заказ — proof x-cart-id)
curl "http://localhost:9000/store/orders/order_01M8…?fields=+fulfillments,+fulfillment_status" \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY" -H "x-cart-id: cart_01M8…"
# → {"order":{"fulfillment_status":"partially_delivered",
#             "fulfillments":[{"id":"ful_01M8…","packed_at":"…","shipped_at":"…","delivered_at":"…"}]}}

# 7. Отслеживание отгрузок покупателем (этап 6.4.1): трек-номера, ссылки,
#    товары конкретных отгрузок (несколько отгрузок и labels поддерживаются)
curl "http://localhost:9000/store/orders/order_01M8…/tracking" \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY" -H "x-cart-id: cart_01M8…"
# → {"order_id":"order_01M8…","fulfillments":[{"id":"ful_01M8…","status":"shipped",
#       "shipped_at":"…","items":[{"line_item_id":"ordli_01M8…","title":"…","sku":"…","quantity":1}],
#       "labels":[{"tracking_number":"RU-6300-EXAMPLE","tracking_url":"https://track.example.com/…"}]}]}
```

Интеграционные тесты всех сценариев (листинг, зоны, порог, подмена суммы, пересчет, checkout, отгрузки, отмена) — `storefront/tests/integration/store-shipping.spec.ts`; отслеживание отгрузок покупателем (контракт + матрица доступа) — `storefront/tests/integration/store-order-tracking.spec.ts` (`make test`).

## Ограничения Medusa 2.23 (зафиксировано)

- **Трек-номера не раскрываются штатным Store API**: allowlist полей заказа (`allowedStoreOrderRetrieveExtraFields` ядра) не пропускает вложенные поля fulfillments — `labels` и `items` отгрузки отсутствуют при любом синтаксисе `fields` (проверено живой пробой по 8 вариантам, повторный аудит 6.4.1); само relation `fulfillments` штатно раскрывалось с избыточными внутренними полями (`data` провайдера, `location_id`, `marked_shipped_by`/`created_by`, `metadata`) — **с этапа 6.5 эти поля вырезаются санитизирующим middleware на Store-маршрутах заказа** (см. [docs/api.md](api.md), маршруты 39/45). Поэтому для покупателя реализован минимальный read-only маршрут **`GET /store/orders/:id/tracking`** (этап 6.4.1, решение №44 в [PROGRESS.md](PROGRESS.md)): только разрешенные поля (трек-номер/URL, товары отгрузки, метки времени, производный статус), переиспользованный guard заказов 5.2.1, поддержка частичных отгрузок и нескольких labels — контракт в [docs/api.md](api.md) (маршрут 64). Трек-номера также доставляет письмо «Заказ отправлен» ([docs/notifications.md](notifications.md)) и видит Medusa Admin.
- **`order.fulfillment_status: canceled` после отмены отгрузок** — отмена единственного fulfillment помечает заказ `canceled` (не `not_fulfilled`); статус восстанавливается новыми отгрузками (проверено).
- **У fulfillment нет поля `status`** — только метки времени `packed_at/shipped_at/delivered_at/canceled_at`.
- **`provider_id` нельзя передать в `POST /admin/orders/:id/fulfillments`** (unrecognized field, 400) — провайдер берется из shipping option заказа.
- **Рассчитываемые тарифы недоступны с manual-провайдером** (`canCalculate() = false`).
- **Условные цены ограничены атрибутом `item_total`** (валидатор Admin API) — для зон/весов нужны свои правила опций или провайдер.
- **Страна адреса вне региона отвергается** при обновлении корзины (400) — «недоступная гео-зона» внутри региона демонстрируется зоной города.

## Требования к будущим composables этапа 9

Composable-слой витрины **не реализуется на этапе 6** (Backend First, Frontend Last). Зафиксированные требования (по образцу контрактов `useAuth`/`usePayment` в [docs/auth.md](auth.md), [docs/composables.md](composables.md)):

### `useShipping()`

- **API-поверхность**: `options(cartId)` → `ShippingOption[]` (кэш на запрос, поля `id`, `name`, `amount`, `insufficient_inventory`); `select(optionId)` → обновленная корзина; реактивные `shippingTotal`/`selectedOption` из состояния корзины (`useCart`).
- **Серверные суммы**: composable никогда не принимает/не хранит цену от клиента; `amount` из листинга — только для отображения; после выбора — чтение `shipping_total` корзины.
- **Доступность**: опции с `insufficient_inventory: true` помечаются недоступными; пустой список = доставка недоступна для адреса (показывать сообщение, а не падение).
- **Порог бесплатной доставки**: витрина показывает «бесплатно от N ₽» из `amount === 0` и базовой цены опции; недостающая сумма — клиентский расчет (суммы серверные, отличие только в подаче).
- **Потеря права и смена адреса**: после операций корзины composable перечитывает корзину; ядро могло удалить метод (сменить сумму) — витрина отражает фактическое состояние, не кэшируя его.
- **Типизация**: типы ответов Store API в витрине — узкие локальные (по образцу интеграционных тестов), без дублирования SDK-типов.

### `useOrderTracking()` (этап 6.4.1; или расширение `useOrders()`)

Данные отслеживания покупателю — `GET /store/orders/:id/tracking` (маршрут 64, [docs/api.md](api.md)):

- **API-поверхность**: `tracking(orderId)` → `{ order_id, fulfillments[] }` (один запрос на заказ; без пагинации); рендер: статус каждой отгрузки (`fulfilled|shipped|delivered|canceled`), даты, товары отгрузки (`items[]` с `line_item_id`/`title`/`sku`/`quantity`), трек-номера и ссылки (`labels[]`, несколько на отгрузку).
- **Право доступа** — те же правила, что у `useOrders()`: авторизованный покупатель — JWT/сессия из серверного BFF; гостевой заказ — заголовок `x-cart-id` из httpOnly-cookie (серверно), никогда не из URL; 404 — ожидаемый кейс «нет доступа/не существует» (не показывать как ошибку сервера).
- **Статус производный**: витрина не вычисляет статус сама — показывает `status` маршрута и даты; изменения статусов приходят повторным запросом (постоянных соединений и опроса нет — обновление при посещении страницы заказа).
- **tracking_url**: кликабельна только при `tracking_url != null` (недопустимый протокол сервер уже отбелил в `null`); трек-номер показывается текстом всегда.
- **Никаких внутренних данных**: маршрут их не возвращает; composable не обращается к Admin API и не хранит `label_url` (его в ответе нет).
- **Типизация**: узкие локальные типы ответа (по образцу `store-order-tracking.spec.ts`).

## Подключение собственного Fulfillment Provider

Реальный провайдер (СДЭК, Яндекс Доставка, Почта России или другой) подключается после V1 **без изменения ядра и витрины** — заменой/дополнением конфигурации. Чек-лист (контракт — `AbstractFulfillmentProviderService` из `@medusajs/framework/utils`; аудит 6.3 — [PROGRESS.md](PROGRESS.md)):

1. **Модуль провайдера** — `backend/src/modules/fulfillment-<имя>/providers/<имя>/`: `index.ts` (`export default { services: [Class] }`) + класс `AbstractFulfillmentProviderService` со `static identifier = "<имя>"`. Методы: `getFulfillmentOptions` (справочник служб/тарифов провайдера — из них администратор собирает shipping options), `validateOption`, `validateFulfillmentData`, **`canCalculate`/`calculatePrice`** (рассчитываемые тарифы: получите расценки из API провайдера; суммы в основных единицах; можно использовать `context` корзины — адрес, габариты вариантов), **`createFulfillment`** (создание отправления у провайдера; верните `{data, labels}` — `data` хранится в fulfillment, `labels[]` = трек-номера: `{tracking_number, tracking_url, label_url}`), **`cancelFulfillment`**, `createReturnFulfillment`.
2. **Credentials — корневой `.env`** (`.env.example` + `docs/configuration.md` + `validate-env.mjs`); передаются только backend-контейнерам (`x-medusa-env` в `docker-compose.yml`).
3. **Регистрация** — `medusa-config.ts`, массив `providers` модуля `@medusajs/medusa/fulfillment`: `{ resolve: "./src/modules/fulfillment-<имя>/providers/<имя>", id: "<суффикс>", options: {…} }` → id провайдера `<identifier>_<суффикс>`. Loader синхронизирует запись в БД и `is_enabled`.
4. **Привязка к складу и опции**: провайдер включается складу (Medusa Admin → склад → Fulfillment Providers; seed-эквивалент — link `[Modules.STOCK_LOCATION]/[Modules.FULFILLMENT]`), затем администратор создает shipping option с `price_type`:
   - `flat` — фиксированные цены в Pricing Module (в т.ч. условные по `item_total`) — как в демо;
   - `calculated` — тариф считает провайдер (`calculatePrice`), цена не хранится; витрина при желании вызывает штатный `POST /store/shipping-options/:id/calculate`.
5. **Получение доступных способов**: `GET /store/shipping-options?cart_id=` — без изменений: опции провайдера появляются в списке, если провайдер включен складу канала, зона соответствует адресу, правила пройдены.
6. **Создание отправления и отмена**: `POST /admin/orders/:id/fulfillments` вызывает `provider.createFulfillment` (итоговое состояние отправления — в `fulfillment.data`, трек — в `labels`); `…/cancel` → `provider.cancelFulfillment` (идемпотентность отмены — на провайдере). Отгрузка/трек/доставка — штатные shipment-операции (маршруты 61–63) поверх данных провайдера.
7. **Webhook внешнего сервиса** (обновление статусов, печатные формы): свой маршрут `POST /hooks/fulfillment/<имя>` в `backend/src/api` (по образцу штатного `/hooks/payment/:provider`): проверка подписи провайдера над raw body, идемпотентность по внешнему id, обновление fulfillment через сервис модуля (`updateFulfillment`) и/или события. Задокументируйте маршрут в [docs/api.md](api.md) в том же изменении (правило AGENTS.md).
8. **Трек-номер**: сохраняйте штатно в `labels` (shipment) — администратор видит их в Medusa Admin, покупателю их доставляют письмо «Заказ отправлен» (штатный канал этапа 6.4, [docs/notifications.md](notifications.md)) и маршрут отслеживания `GET /store/orders/:id/tracking` (этап 6.4.1, [docs/api.md](api.md) маршрут 64) — трек-номера и ссылки из labels возвращаются покупателю с правом доступа 5.2.1.
9. **Расширяемость витрины**: специфичные данные (пункты выдачи, выбор окна доставки) — через `data` метода доставки (`validateFulfillmentData` провайдера валидирует и хранит их); composable-слой этапа 9 работает поверх тех же Store API, специфичный адаптер — только UI выбора ПВЗ.
10. **Проверка**: живые сценарии по образцу 6.3 (листинг/выбор/подмена/пересчет/отгрузка/отмена) + автотесты по образцу `store-shipping.spec.ts`; seed сторонние опции не удаляет — свои демонстрационные набирайте через Medusa Admin или свой seed-скрипт.

Полезные ссылки: [Fulfillment Module](https://docs.medusajs.com/resources/commerce-modules/fulfillment), [Shipping Options](https://docs.medusajs.com/resources/commerce-modules/fulfillment/shipping-option), [Shipping Option Rules / Conditions](https://docs.medusajs.com/resources/commerce-modules/fulfillment/shipping-option-rules), [Create Fulfillment Provider](https://docs.medusajs.com/resources/commerce-modules/fulfillment/create-fulfillment-provider), [Shipping Profiles](https://docs.medusajs.com/resources/commerce-modules/fulfillment/shipping-profile), [Store API: Shipping Options](https://docs.medusajs.com/api/store/shipping-options), [Admin API: Fulfillments](https://docs.medusajs.com/api/admin/fulfillments).
