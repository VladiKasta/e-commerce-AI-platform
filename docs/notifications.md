# Email-уведомления (Notification Module)

Доставка писем покупателям **штатным Notification Module Medusa** (`@medusajs/medusa/notification`): одноразовые токены (сброс пароля, перенос заказа — этап 5.2.3) и **транзакционные уведомления заказа** (заказ оформлен, оплата получена, заказ отменен, возврат средств, заказ отправлен, заказ доставлен — этап 6.4). Собственный сервис рассылок, очередь и Event Bus не создаются — решения №39 и №43 в [PROGRESS.md](PROGRESS.md). С этапа 8.7.2 модуль обслуживает и **канал `feed`** — уведомления «колокольчика» Medusa Admin о штатном импорте/экспорте товаров (штатный провайдер `notification-local`); см. раздел «[Канал feed (8.7.2)](#канал-feed-872)».

## Архитектура

```text
Ядро Medusa (workflow)                     Наш код (тонкий слой)            Инфраструктура
──────────────────────────                ──────────────────────           ──────────────
completeCartWorkflow ──► order.placed ─────────────────────────┐
capturePaymentWorkflow ─► payment.captured ─┐                  │
refundPaymentWorkflow ─► payment.refunded ─┤                  ├─► подписчики ─► createNotifications(...)
cancelOrderWorkflow ──► order.canceled ────┤   (Query API:     │   (штатный Notification Module,
createShipmentWorkflow ► shipment.created ─┤    email заказа,  │    idempotency_key) ─► SMTP-провайдер
markAsDeliveredWorkflow ► delivery.created ┘    суммы, товары) │                        notification-smtp
generateResetPasswordTokenWorkflow ► auth.password_reset ──────┤                              │
requestOrderTransferWorkflow ─► order.transfer_requested ──────┘                              ▼
                                                                     job notification-retry   SMTP-сервер
                                                                     (повтор FAILURE, окна:    (production)
                                                                     токены 15 мин /            или Mailpit (dev)
                                                                     транзакционные 24 ч)
```

Компоненты:

| Компонент | Расположение | Назначение |
|---|---|---|
| Notification Module (штатный) | `medusa-config.ts` | Таблица `notification`, идемпотентность `idempotency_key`, вызов провайдера канала (`email` и/или `feed`), статус `success`/`failure`. С 8.7.2 модуль регистрируется **всегда** (раньше — только при `SMTP_HOST`). |
| Feed-провайдер `notification-local` (штатный, 8.7.2) | `@medusajs/medusa/notification-local` (`medusa-config.ts`, `channels: ["feed"]`) | Уведомления «колокольчика» Medusa Admin о штатном импорте/экспорте товаров (`sendNotificationsStep`/`notifyOnFailureStep` ядра жестко требуют провайдера этого канала). `send` логирует; уведомление модуль персистит в БД **до** вызова провайдера — Admin UI читает `GET /admin/notifications?channel=feed`. Не зависит от SMTP. |
| SMTP-провайдер `notification-smtp` | `backend/src/modules/notification-smtp/providers/smtp/` | Единственный нештатный элемент контура: в Medusa 2.23 нет SMTP-провайдера (встроены только `notification-local` и `notification-sendgrid`). Реализует штатный контракт `AbstractNotificationProviderService` (nodemailer). Регистрируется при заданном `SMTP_HOST`. |
| Подписчики токенов | `backend/src/subscribers/customer-password-reset.ts`, `order-transfer-requested.ts` | Доставка одноразовых токенов (5.2.3). Ошибок не бросают. |
| Подписчики транзакционные | `backend/src/subscribers/order-placed.ts`, `order-canceled.ts`, `payment-captured.ts`, `payment-refunded.ts`, `order-shipped.ts`, `order-delivered.ts` | Шесть писем о заказе (6.4). Резолвят данные заказа/платежа/отгрузки через Query API, получатель — email заказа. Ошибок не бросают. |
| Общий слой | `backend/src/utils/notifications.ts` | `createNotification` (не бросает, уважает `NOTIFICATION_ENABLED`), `idempotencyKey`, резолверы контекста письма (заказ, платеж+заказ, отгрузка+заказ). |
| Шаблоны | `backend/src/modules/notification-smtp/providers/smtp/templates.ts` | Реестр: тема/HTML/plain text. Русский язык, экранирование данных, суммы через `Intl.NumberFormat`. |
| Job повторной доставки | `backend/src/jobs/notification-retry.ts` | Повторяет `failure`-уведомления через ту же `createNotifications` с тем же `idempotency_key`; раздельные окна для писем с токенами и транзакционных. |
| Mailpit | `docker-compose.yml` (profile `mailpit`) | Локальный SMTP-ящик: Web UI на `127.0.0.1:8025`. |

## Канал feed (8.7.2)

- **Что это**: уведомления Medusa Admin (шаблон ядра `admin-ui`) о завершении/провале штатного CSV-импорта и экспорта товаров: «Product import of file X completed successfully!», «Failed to import products from file X», «Product export completed successfully!» + ссылка на CSV-файл экспорта. Канал обязателен для штатного UX: без провайдера экспорт откатывался компенсацией, а импорт завершался failed при созданных данных (аудит 8.7.1, находки №1–2).
- **Провайдер**: штатный `notification-local` (`send` логирует отправку). Уведомление персистится модулем в таблицу `notification` **до** вызова провайдера, поэтому отображение в UI не зависит от результата `send`. Адресация `to: <actor_id>` — уведомления о своих операциях видит запустивший их администратор.
- **Независимость от SMTP** (проверено live, 8.7.2): при `SMTP_HOST` не задан модуль регистрируется только с feed-провайдером (`notification-local|{feed}` enabled, `smtp` отключен штатным sync-загрузчиком; ошибок старта нет), полный цикл импорта работает и доставляет feed-уведомление; email-канал деградирует предсказуемо — `reset-password` без провайдера email возвращает 201 (операция успешна, письмо не отправлено, приложение не падает). При заданном, но недоступном SMTP письма получают `failure` и retry, feed не затрагивается. Существующие сценарии писем (заказы, оплата, доставка, токены) не изменились.
- **Ограничения**: уведомления не удаляются штатным API (накапливаются в `notification`); payloads — строки о файлах, без ПД; файл экспорта по ссылке из уведомления доступен без авторизации (локальный провайдер — [catalog-import-export.md](catalog-import-export.md) §10, блокер).

## Каталог уведомлений

| Письмо | Событие ядра | Когда приходит | Не приходит |
|---|---|---|---|
| **Заказ оформлен** (`order-placed`) | `order.placed` | complete корзины → заказ создан (гость и авторизованный) | гость без email (нет получателя); повторный complete (идемпотентен, 4.5) |
| **Оплата получена** (`payment-captured`) | `payment.captured` | каждый подтвержденный Capture (в т.ч. из webhook демо-онлайна и mark-as-paid) | техническая авторизация COD/demo (`authorized` ≠ деньги); no-op повторный capture (дедуп по capture) |
| **Заказ отменен** (`order-canceled`) | `order.canceled` | отмена заказа администратором (авто-возврат оплаченных платежей дает отдельное письмо о возврате) | — |
| **Возврат средств** (`payment-refunded`) | `payment.refunded` | каждый новый refund (в т.ч. авто-возврат при отмене заказа) | replay уже успешного refund (ядро не эмитирует) |
| **Заказ отправлен** (`order-shipped`) | `shipment.created` | создание shipment у отгрузки (обычно с трек-номером) | `no_notification: true` в запросе Admin API |
| **Заказ доставлен** (`order-delivered`) | `delivery.created` | mark-as-delivered (работает и без shipment — «самовывоз вручили») | `no_notification: true` |
| Сброс пароля (`customer-password-reset`) | `auth.password_reset` | запрос reset для существующей identity | несуществующий email (событие не эмитится) |
| Перенос заказа (`order-transfer-request`) | `order.transfer_requested` | запрос переноса гостевого заказа | — |

Письма для `order.fulfillment_created` (сборка) и `order.fulfillment_canceled` (отмена отгрузки) **не реализованы** — не входят в состав транзакционных уведомлений этапа (решение №43 п. 2).

**Письмо об отказе оплаты не реализуется**: в Medusa 2.23 нет события отказа платежа (`PaymentEvents` = только `payment.captured`/`payment.refunded`, исходники). Отказ в демо-онлайне означает несоздание заказа (complete → 400, заказ и письмо «оформлен» не возникают) — ложных подтверждений оплаты не бывает. Отдельное письмо появится только при подключении реального провайдера, если у него есть надежное штатное событие.

## Фактические события и payload (проверено живой эмиссией, 29.11.2026)

Payload событий несет минимум идентификаторов — подписчики резолвят данные через Query API (аудит 6.4, PROGRESS.md):

| Событие | Payload | Эмитент и нюансы |
|---|---|---|
| `order.placed` | `{id}` — заказ | `completeCartWorkflow` (приоритет CRITICAL) |
| `order.canceled` | `{id}` — заказ | `cancelOrderWorkflow` |
| `payment.captured` | `{id}` — **платеж** | `capturePaymentWorkflow`; эмитируется на **каждый** запрос capture, включая no-op повтор после полного — идемпотентность писем строится по id каждого capture (см. раздел «Идемпотентность», исправление 6.5) |
| `payment.refunded` | `{id}` — платеж | `refundPaymentWorkflow`; на replay успешного refund НЕ эмитируется (isReplay-щит ядра) |
| `order.fulfillment_created` | `{order_id, fulfillment_id, no_notification?}` | `createFulfillmentWorkflow` |
| `shipment.created` | `{id: fulfillment_id, no_notification?}` | `createShipmentWorkflow` |
| `delivery.created` | `{id: fulfillment_id, no_notification?}` | `markOrderFulfillmentAsDeliveredWorkflow` |
| `order.fulfillment_canceled` | `{order_id, fulfillment_id, no_notification?}` | `cancelOrderFulfillmentWorkflow` |
| `auth.password_reset` | `{entity_id, actor_type, token, metadata}` | `generateResetPasswordTokenWorkflow` |
| `order.transfer_requested` | `{id, order_change_id}` — токен в событии отсутствует | `requestOrderTransferWorkflow` |

`no_notification` присутствует в payload только когда администратор передал его явно (штатный флаг Admin API «не уведомлять покупателя»).

**Upstream-особенность (аудит 6.4):** встроенный подписчик ядра `configurable-notifications` (шаблон `order-created-template`) подписан на модельное событие `order.created`, которое в 2.23 **не эмитируется** — фактическое имя события заказа `order.order.created` (правило `<module>.<object>.<action>`). Подписчик мертв (0 строк notification на сотни заказов), дубль письма «заказ оформлен» невозможен, ядро не изменяется.

Резолвинг данных (штатный Query API, форма подтверждена живыми письмами): заказ → `items`, `shipping_methods`, `payment_collections.payment_sessions`, `summary.paid_total`/`refunded_total`, totals; платеж → `captures[]`/`refunds[]` и заказ через link `order_payment_collection` (тот же entry point использует сам `capturePaymentWorkflow`); отгрузка → заказ через link `order_fulfillment`, товары отгрузки (`fulfillments.items` → названия позиций заказа), трек из `labels`. Денежные суммы приходят из Query API как объекты BigNumber — слой `utils/notifications.ts` нормализует их в числа.

## Идемпотентность

Штатная идемпотентность Notification Module: повторный вызов `createNotifications` с тем же `idempotency_key` при статусе `success` пропускается, `failure` — повторяется. Ключ строится по **конкретной бизнес-операции** (не по order_id для всех событий — иначе терялись бы частичные capture/refund/отгрузки). События `payment.captured`/`payment.refunded` несут в payload только id платежа (без id операции), поэтому подписчики создают уведомление для **каждой** операции платежа одним массивным вызовом `createNotifications` — уже доставленные письма модуль пропускает по ключу (исправление 6.5: выбор «новейшего» capture на момент обработки терял уведомление о первой из двух быстрых частичных операций — воспроизведено живой пробой, см. [PROGRESS.md](PROGRESS.md)):

| Письмо | idempotency_key | Что защищает |
|---|---|---|
| заказ оформлен / отменен | `order-placed|canceled:<sha256(order_id)>` | повторная доставка события, повторный complete |
| оплата получена | `payment-captured:<sha256(capture_id)>` — по одному на **каждый** capture | несколько частичных capture → письмо на каждый (в любом порядке обработки событий); no-op повторный capture после полного → дубликата нет |
| возврат средств | `payment-refunded:<sha256(refund_id)>` — по одному на каждый refund | несколько refund → письмо на каждый; replay → событие и так не эмитируется |
| заказ отправлен / доставлен | `order-shipped|delivered:<sha256(fulfillment_id)>` | несколько отгрузок одного заказа → письмо на каждую отгрузку; повторная доставка события |
| сброс пароля | `password-reset:<sha256(token)>` | повторная доставка события; новый reset-токен аннулирует старый |
| перенос заказа | `order-transfer:<sha256(order_change_id)>` | повторная обработка события |

Суммы в письмах о частичных операциях детерминированы: `paid_total`/`refunded_total` письма — префиксная сумма операций этого платежа на момент соответствующей операции (не «текущее» агрегированное состояние), поэтому семантика письма не зависит от порядка обработки событий.

## Семантика и безопасность писем

- **Получатель — только email заказа** (серверные данные, Query API); гость без email письма не получает. Гостевые и авторизованные заказы обрабатываются одинаково.
- **В письмах нет ссылок на заказ**: `cart_id` не используется как публичный токен (модель доступа 5.2.1), гостевое письмо информативно само по себе; ссылки формируются только из доверенной конфигурации (`NUXT_PUBLIC_SITE_URL`). JWT, секреты, платежные credentials, внутренние идентификаторы в письмах отсутствуют.
- **Честные статусы оплаты**: «оплата получена» отправляется только после подтвержденного capture — техническая авторизация COD (и `authorized` демо-онлайна) письмом об оплате не сопровождается; при частичном capture письмо показывает «оплачено X из Y» и не утверждает полную оплату. Письмо «заказ оформлен» показывает фактический статус оплаты (COD — «оплата при вручении», онлайн — «авторизован, списание позднее», отложенная сессия — «ожидает подтверждения»).
- **Возврат**: показывает сумму операции и накопленный `refunded_total` против полученной оплаты (`paid_total`); различает частичный («возвращено X из оплаченных Y») и полный («на всю полученную оплату») возврат. Для COD возврат — ручная операция: письмо явно говорит, что средства возвращаются вручную, и не утверждает автоматический перевод.
- **Отправка/доставка — по конкретной отгрузке**: только товары этой отгрузки (названия позиций заказа); трек-номер и ссылка отслеживания — из labels при наличии (штатный Store API трек-номера не раскрывает — ограничение allowlist 2.23; покупателю их доставляют это письмо и read-only маршрут отслеживания 6.4.1); при частичной отгрузке письмо не утверждает отправку всего заказа («остальные позиции будут отправлены отдельно»).
- **Отмена заказа**: если оплата была получена, ядро инициирует авто-возврат — об этом отдельное письмо; письмо об отмене не обещает возврат там, где оплаты не было.
- **no_notification** уважается для shipment/delivery (флаг Admin API «не уведомлять покупателя» → письмо не создается).
- Токены и адреса получателей не логируются; `notification-local` из состава Medusa отклонен именно потому, что логирует `data` с токеном.

## Настройка SMTP

Все переменные — в корневом `.env` (шаблон `.env.example`); SMTP-credentials передаются только backend-контейнерам (`x-medusa-env` в `docker-compose.yml`) и никогда не попадают в storefront.

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `NOTIFICATION_ENABLED` | `true` | `false` — все подписчики и job повторной доставки выключены (события ядра продолжают эмититься, уведомления не создаются). |
| `SMTP_HOST` | `mailpit` (в `.env.example`) | Хост SMTP-сервера. |
| `SMTP_PORT` | `587` | Порт SMTP. |
| `SMTP_SECURE` | `false` | TLS с момента соединения (порт 465); `false` — STARTTLS. |
| `SMTP_USER` / `SMTP_PASSWORD` | пусто | Аутентификация SMTP (для Mailpit не нужны). |
| `SMTP_FROM_EMAIL` | `no-reply@localhost` | Адрес отправителя. |
| `SMTP_FROM_NAME` | `STORE_NAME` | Имя отправителя. |
| `NOTIFICATION_RETRY_CRON` | `*/5 * * * *` | Расписание job-а повторной доставки. |
| `NOTIFICATION_RETRY_WINDOW_MINUTES` | `15` | Окно повторов писем с **auth-токенами** (≈ TTL reset-токена: мертвые ссылки не рассылаются; срок повторной доставки auth-токенов не увеличивается). |
| `NOTIFICATION_RETRY_TRANSACTIONAL_WINDOW_MINUTES` | `1440` (24 ч) | Окно повторов **транзакционных** писем (6.4): у них нет одноразовых токенов и срока годности, потеря письма о заказе при кратком сбое SMTP недопустима. |

Production: укажите реальный SMTP-сервер (или провайдера типа SendGrid — см. ниже), доменный `SMTP_FROM_EMAIL`, установите `MAILPIT_ENABLED=false`.

## Повторная доставка (retry)

Ядро эмитит события уведомлений через `emitEventStep` без `attempts` — ретраев события на шине нет (1 попытка). Подписчики ошибок не бросают: письмо фиксируется модулем как `failure` с `idempotency_key`, повторяет отправку job `notification-retry` (Locking Module исключает параллельные запуски; race «два чтения failure» ядра закрыт пропуском запуска при занятом lock-е):

- письма с auth-токенами (`password-reset:`, `order-transfer:` по префиксу ключа) — окно `NOTIFICATION_RETRY_WINDOW_MINUTES` (15 мин);
- транзакционные письма — окно `NOTIFICATION_RETRY_TRANSACTIONAL_WINDOW_MINUTES` (24 ч), классификация по префиксу ключа.

Сбой SMTP не меняет HTTP-ответов штатных сценариев (complete/capture/refund отвечают своим кодом); письмо остается в `failure` и доставляется job-ом. Проверено живой пробой (29.11.2026): письмо «заказ оформлен» при остановленном Mailpit → `failure`, после подъема Mailpit доставлено job-ом в его окне.

## Локальное тестирование через Mailpit

`MAILPIT_ENABLED=true` (по умолчанию) — `make init`/`make up`/`make dev` автоматически запускают Mailpit (SMTP `mailpit:1025` внутри Docker-сети, Web UI **http://localhost:8025** только на `127.0.0.1` хоста; API `GET /api/v1/messages`, `GET /api/v1/message/{id}`).

Быстрая проверка транзакционного письма (гостевой COD-заказ):

```bash
# 1. Корзина → email/адрес → позиция → доставка → COD-сессия → complete
curl -X POST http://localhost:9000/store/carts \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY" \
  -H 'Content-Type: application/json' -d '{"region_id":"reg_…"}'
# ... шаги 3–8 из docs/checkout.md ...
# 2. Письмо «Заказ №N оформлен» → http://localhost:8025
# 3. Оплата (Admin, маршрут 55 api.md) → письмо «Оплата получена»
# 4. Отгрузка + shipment с трек-номером (маршруты 60–61) → письмо «Заказ отправлен»
```

Интеграционные тесты: `storefront/tests/integration/store-order-notifications.spec.ts` (12 тестов: состав писем, семантика частичных операций, no_notification, идемпотентность, race-сценарии быстрых частичных capture/refund — исправление 6.5) + `store-auth-notifications.spec.ts` (3, токены) — `make test`; письма читаются через Mailpit API, содержимое проверяется фактически.

## Шаблоны

Восемь шаблонов реестра `TEMPLATES` в `backend/src/modules/notification-smtp/providers/smtp/templates.ts`: русский язык, HTML + plain text, `STORE_NAME` в теме/подписи, суммы через `Intl.NumberFormat` (ru-RU), экранирование пользовательских данных в HTML, никаких жестко заданных доменов.

| Шаблон | Ссылки в письме |
|---|---|
| `customer-password-reset` | `{SITE_URL}/reset-password?token=…&email=…` |
| `order-transfer-request` | `{SITE_URL}/account/order-transfer?token=…&order_id=…` |
| `order-placed`, `payment-captured`, `order-canceled`, `payment-refunded`, `order-shipped`, `order-delivered` | ссылок на заказ нет (только витрина из доверенной конфигурации) |

**Переопределение шаблона / добавление нового** — правка реестра `TEMPLATES` (или добавление файла рядом). Подписчики передают логическое имя шаблона и данные — инфраструктура не меняется. Визуальный редактор шаблонов сознательно не реализуется.

## Добавление нового уведомления

1. Найдите событие ядра (списки — `OrderWorkflowEvents`/`PaymentEvents`/`FulfillmentWorkflowEvents` в `@medusajs/framework/utils`; полный каталог событий появится в `docs/events.md` на этапе 8.4) и проверьте **фактический** payload на живом окружении probe-подписчиком (так в 5.2.3 найдено расхождение имени события сброса пароля, а в 6.4 — no-op эмиссия capture и dead-код `configurable-notifications`).
2. Добавьте шаблон в реестр (раздел выше).
3. Добавьте подписчик `backend/src/subscribers/<event>.ts`: резолв данных через Query API (образцы — резолверы `utils/notifications.ts`), `to` — только серверные данные, `idempotency_key` по уникальной части бизнес-операции, вызов `createNotification` из `backend/src/utils/notifications.ts` (не бросает ошибки и уважает `NOTIFICATION_ENABLED`).
4. Если у письма нет одноразового токена — убедитесь, что классификация окна retry в `notification-retry.ts` охватывает его префикс ключа (транзакционное окно), иначе укажите префикс в `TOKEN_KEY_PREFIXES`.
5. Обновите таблицы этого документа и `docs/events.md` (этап 8.4).

## Подключение другого провайдера

Замена SMTP-сервера — правка переменных `.env` (бизнес-логика, шаблоны и подписчики не меняются).

Замена провайдера (например, на SendGrid) — замена записи в `medusa-config.ts`:

```ts
{
  resolve: "@medusajs/medusa/notification",
  options: {
    providers: [
      {
        resolve: "@medusajs/medusa/notification-sendgrid", // или свой по контракту
        id: "sendgrid",
        options: { channels: ["email"], api_key: "...", /* … */ },
      },
    ],
  },
}
```

Провайдер получает `template` (логическое имя) и `data` — маппинг имен на шаблоны провайдера выполняется на его стороне (как template id у SendGrid). Один провайдер на канал: несколько email-провайдеров одновременно модуль не допускает.

## Обработка ошибок

- **SMTP недоступен** — `sendMail` падает → модуль помечает notification `failure`, подписчик логирует ошибку (без токенов и адресов) → HTTP-ответ штатного сценария не меняется (complete → 200, capture → 200). Job `notification-retry` повторяет `failure`-строки в их окне через штатную идемпотентность.
- **Неизвестный шаблон** — провайдер бросает `MedusaError` → `failure`-строка, ошибка в логах со списком поддерживаемых шаблонов.
- **Данные не резолвятся** (заказ/платеж/отгрузка не найдены, нет email заказа) — подписчик логирует и не создает уведомление; штатные сценарии не затрагиваются.
- **Event Bus** — ретраев события на шине нет (1 попытка); подписчики не бросают ошибки — доставка восстанавливается job-ом.
- **Параллельные запуски job-а** исключены Locking Module; race «два чтения `failure` → две отправки» (известный TODO ядра) закрыт пропуском запуска при занятом lock-е.
- **Rate limiting** — на `reset-password` и `transfer/request` действуют лимиты 5.2.2 (429 не создает уведомлений: middleware стоит до workflow); транзакционные письма лимитами не обкладываются (создаются администраторскими операциями и завершением корзины).

## Ограничения безопасности

- Получатель определяется сервером; перечисление email через письма невозможно (reset — только существующие identity; заказы — только email из данных заказа).
- `cart_id` не используется в письмах как токен доступа; гостевое письмо информативно без раскрытия proof. Усиление доступа к гостевым заказам (OTP) — предложение после V1 ([ROADMAP.md](ROADMAP.md)).
- Токены хранятся в таблице `notification` (PostgreSQL) — публичные API их не раскрывают; retention/зачистка — техдолг приемки 8.5.
- Mailpit — только локальная разработка (`MAILPIT_ENABLED=false` в production).
- Credentials — только в корневом `.env`; в storefront не передаются.

## Что не входит в этот этап

SMS/Telegram, маркетинговые рассылки, подписки на товары, визуальный редактор шаблонов, OTP-подтверждение гостевых заказов (предложение — [ROADMAP.md](ROADMAP.md)). Трек-номер покупателю доставляют письма и маршрут отслеживания `GET /store/orders/:id/tracking` (реализован подэтапом 6.4.1 — [ROADMAP.md](ROADMAP.md), [docs/api.md](api.md) маршрут 64); **штатный Store API не раскрывает labels заказов** (allowlist 2.23 — повторный аудит 6.4.1: ни `labels`, ни `items` отгрузки ни одним синтаксисом `fields`).


## Уведомления форм (8.9)

`forms.form-submission.created` обрабатывает `form-submission-created.ts`. После сохранения ответа получатели берутся из административных notification_recipients (не более пяти), необязательное подтверждение — из валидного email-поля confirmation_email_field. Шаблоны `form-submission-manager` / `form-submission-confirmation` получают только название/id ответа либо заданное менеджером success_message. Введенные пользователем ответы в письма не копируются. Менеджер читает PII только через Admin API.

Существующий createNotification формирует ключи идемпотентности; failed-уведомления обрабатывает прежний retry-job (окно 24 часа). SMTP-сбой не откатывает PostgreSQL. Для шаблонов форм SMTP-ошибка редактируется до нейтрального delivery_error, чтобы адрес из ответа сервера SMTP не попал в журнал. Никаких новых SMTP-провайдеров или транспортов не добавлено. Пропущенное событие/сбой до создания notification не покрываются retry; сохраненные ответы доступны Admin независимо от email.
