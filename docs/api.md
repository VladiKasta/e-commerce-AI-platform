# Справочник API

## Удаление личных уведомлений Admin

`POST /admin/notifications/feed/delete` принимает сессию администратора или его Bearer JWT. Тело JSON до 1 КБ содержит строго один вариант — `{"id":"noti_..."}` для одной записи или `{"all":true}` для всей личной ленты на момент запроса. Получатель определяется по авторизованному пользователю. Общие записи, чужие уведомления, почта и файлы остаются без изменений. После удаления ссылка на скачивание исчезает из ленты.

Ответ 200 содержит `{"deleted":1}` со счётчиком удалённых записей. Для отсутствующего или недоступного ID возвращается ноль. Ошибка формата даёт 400, отсутствие авторизации — 401. Массовая очистка идёт порциями по 200. При прерывании запроса уже удалённые записи не восстанавливаются, запрос можно повторить.

## Публичные SEO-маршруты Nitro · 10.10

- `GET /robots.txt` → 200, text/plain UTF-8. Общее правило запрещает обход /api/ и указывает абсолютный адрес sitemap. Остальные страницы доступны роботу для чтения noindex. Авторизацию и контроль доступа выполняют middleware и сервер.
- `GET /sitemap.xml` → 200, application/xml UTF-8, Cache-Control public, max-age=300. Без параметров, авторизации и пользовательских данных. Origin берётся из NUXT_PUBLIC_SITE_URL. В urlset входят главная, каталог, новости, опубликованные страницы и статьи из ContentSource и видимые в Store API товары, категории, коллекции. Исключаются robotsIndex=false и страницы с другим canonical. Варианты, фильтры, поиск, корзина, оформление и кабинет отсутствуют. Недоступность источника, незавершённое чтение или превышение 50 000 URL → 503, no-store. Маршрут не публикует частичный результат.
- Обход выполняется без Meilisearch и Admin API. Запросы к Store API используют fields=id,handle,metadata, order=id и шаг до 500, CMS до 100. В XML попадает только loc. Доступность товара означает видимость в канале Store API. Нулевой остаток сам по себе не снимает опубликованную карточку с витрины.

### Уточнения контрактов 14.12.2026 — Cart и граница выдачи

Существующие GET /store/catalog и GET /store/search дополнены `pagination.accessibleTotal`: число товаров, доступных для постраничного просмотра, ограниченное настройкой maxTotalHits определения индекса и существующим maxOffset API. `total` сохраняет точное полное количество совпадений; `hasMore` сравнивается с доступным окном и false для пустого окна. SDK mirror допускает отсутствие нового поля для совместимости со старым backend, тогда frontend использует прежний total. Новых методов/endpoint нет. При total11100/maxTotalHits5000 страницы для limit12/24/48 заканчиваются на417/209/105; последняя содержит8товаров. Сам maxTotalHits и индекс не изменены. offset>10000 по-прежнему400 invalid_query; это ограничение запроса не отменяется.

Существующая CartView/CartItem BFF-проекция не расширена. Внутренний GET /store/carts/:id теперь явно запрашивает +items.subtotal,+items.total: ранее эти уже объявленные поля могли возвращаться null. Итоги передаются от Medusa, не вычисляются Nitro/браузером. Отдельная скидка позиции в CartItem отсутствует, UI показывает только общую discount_total корзины. Дополнительные handle/название варианта/опции читаются пакетно публичным Products API, не добавляются в приватный DTO. HttpOnly/Origin/JSON/private-no-store/Vary Cookie остаются прежними.

Актуально для **Medusa v2.23.0** (зафиксирована в `backend/package.json`) и **Commerce Client** витрины (этап 2).

Перечислены только маршруты, которые **реально используются или проверены** на текущем этапе. Документ расширяется после реализации каждого модуля — актуальная документация API является критерием приемки этапа.

Машиночитаемая OpenAPI-спецификация собственных маршрутов поиска, характеристик, отслеживания отгрузок, контента, форм, отзывов и защищенного скачивания файлов — [docs/openapi.yaml](openapi.yaml).

Базовый URL в примерах: `http://localhost:9000` (переменная `MEDUSA_PUBLIC_URL`).

Официальная документация Store API: <https://docs.medusajs.com/api/store>

---

## Содержание

- [Общие сведения](#общие-сведения)
  - [Publishable API key](#publishable-api-key)
  - [Формат сумм](#формат-сумм)
  - [Выбор полей ответа (fields)](#выбор-полей-ответа-fields)
  - [Пагинация](#пагинация)
  - [Контракт ошибок Medusa](#контракт-ошибок-medusa)
- [Товары](#товары)
  - [Список товаров](#1-список-товаров)
  - [Товар по ID](#2-товар-по-id)
  - [Товар по handle](#3-товар-по-handle)
  - [Рассчитанные цены в контексте региона](#рассчитанные-цены-в-контексте-региона)
- [Категории](#категории)
  - [Список категорий](#4-список-категорий)
  - [Категория по ID](#5-категория-по-id)
  - [Категория по handle и дерево категорий](#категория-по-handle-и-дерево-категорий)
  - [Товары категории](#товары-категории)
- [Коллекции](#коллекции)
  - [Список коллекций](#6-список-коллекций)
  - [Коллекция по ID](#7-коллекция-по-id)
- [Каталог и поиск (Meilisearch, этап 3)](#каталог-и-поиск-meilisearch-этап-3)
  - [12. Каталог с фасетами](#12-каталог-с-фасетами)
  - [13. Полнотекстовый поиск](#13-полнотекстовый-поиск)
  - [14. Поисковые подсказки](#14-поисковые-подсказки)
- [Admin API характеристик каталога (модуль catalog_attributes, этап 3)](#admin-api-характеристик-каталога-модуль-catalog_attributes-этап-3)
  - [Общие сведения Admin API](#общие-сведения-admin-api)
  - [15. Список характеристик](#15-список-характеристик)
  - [16. Создание характеристики](#16-создание-характеристики)
  - [17. Характеристика по ID](#17-характеристика-по-id)
  - [18. Редактирование характеристики](#18-редактирование-характеристики)
  - [19. Удаление характеристики](#19-удаление-характеристики)
  - [20. Добавление допустимых значений](#20-добавление-допустимых-значений)
  - [21. Редактирование допустимого значения](#21-редактирование-допустимого-значения)
  - [22. Удаление допустимого значения](#22-удаление-допустимого-значения)
  - [23. Привязка характеристики к категориям](#23-привязка-характеристики-к-категориям)
  - [24. Значения характеристик товара: получение](#24-значения-характеристик-товара-получение)
  - [25. Значения характеристик товара: перезапись](#25-значения-характеристик-товара-перезапись)
  - [26. Значения характеристик товара: удаление](#26-значения-характеристик-товара-удаление)
  - [27. Сверка поискового индекса с PostgreSQL](#27-сверка-поискового-индекса-с-postgresql)
  - [Целостность данных и синхронизация с индексом](#целостность-данных-и-синхронизация-с-индексом)
- [Регионы](#регионы)
  - [Список регионов](#8-список-регионов)
  - [Регион по ID](#9-регион-по-id)
- [Корзина, checkout и заказы (аудит этапа 4)](#корзина-checkout-и-заказы-аудит-этапа-4)
  - [28. Создание корзины](#28-создание-корзины)
  - [29. Получение и обновление корзины](#29-получение-и-обновление-корзины)
  - [30. Позиции: добавление](#30-позиции-добавление)
  - [31. Позиции: изменение количества](#31-позиции-изменение-количества)
  - [32. Позиции: удаление](#32-позиции-удаление)
  - [33. Промокоды](#33-промокоды)
  - [34. Способы доставки: список](#34-способы-доставки-список)
  - [35. Способ доставки корзины](#35-способ-доставки-корзины)
  - [36. Пересчет налогов](#36-пересчет-налогов)
  - [37. Платежные коллекции и сессии](#37-платежные-коллекции-и-сессии)
  - [38. Завершение корзины (complete)](#38-завершение-корзины-complete)
  - [39. Заказ по ID](#39-заказ-по-id)
  - [Безопасность (проверено)](#безопасность-корзины-и-заказов-проверено)
- [Авторизация и покупатели (аудит этапа 5)](#авторизация-и-покупатели-аудит-этапа-5)
  - [40. Регистрация покупателя: auth identity](#40-регистрация-покупателя-auth-identity)
  - [41. Регистрация покупателя: профиль](#41-регистрация-покупателя-профиль)
  - [42. Вход (JWT)](#42-вход-jwt)
  - [43. Сессия: обмен токена и выход](#43-сессия-обмен-токена-и-выход)
  - [44. Обновление JWT](#44-обновление-jwt)
  - [45. Сброс пароля: запрос токена](#45-сброс-пароля-запрос-токена)
  - [46. Смена пароля](#46-смена-пароля)
  - [47. Текущий покупатель](#47-текущий-покупатель)
  - [48. Изменение профиля](#48-изменение-профиля)
  - [49. Адреса покупателя](#49-адреса-покупателя)
  - [50. Привязка корзины к покупателю (claim)](#50-привязка-корзины-к-покупателю-claim)
  - [51. История заказов покупателя](#51-история-заказов-покупателя)
  - [52. Заказ по ID и авторизованные заказы](#52-заказ-по-id-и-авторизованные-заказы)
  - [53. Перенос гостевого заказа (transfer)](#53-перенос-гостевого-заказа-transfer)
  - [Безопасность авторизации и покупателей (проверено)](#безопасность-авторизации-и-покупателей-проверено)
- [Платежи: Admin API и webhook (штатный, аудит этапа 6.1)](#платежи-admin-api-и-webhook-штатный-аудит-этапа-61)
  - [54. Платежи: список и чтение (Admin)](#54-платежи-список-и-чтение-admin)
  - [55. Capture (Admin)](#55-capture-admin)
  - [56. Refund, в том числе частичный (Admin)](#56-refund-в-том-числе-частичный-admin)
  - [57. Отмена заказа и авто-отмена/возврат платежа (Admin)](#57-отмена-заказа-и-авто-отменавозврат-платежа-admin)
  - [58. Mark-as-paid и авторизация отложенной сессии (Admin)](#58-mark-as-paid-и-авторизация-отложенной-сессии-admin)
  - [59. Webhook провайдера](#59-webhook-провайдера)
  - [Жизненный цикл платежа и статусы (проверено)](#жизненный-цикл-платежа-и-статусы-проверено)
- [Доставка и fulfillment: Admin API (штатные маршруты, этап 6.3)](#доставка-и-fulfillment-admin-api-штатные-маршруты-этап-63)
  - [60. Создание fulfillment (отгрузки)](#60-создание-fulfillment-отгрузки)
  - [61. Shipment (отправление с трек-номером)](#61-shipment-отправление-с-трек-номером)
  - [62. Отмена fulfillment](#62-отмена-fulfillment)
  - [63. Отметка о доставке и чтение fulfillments](#63-отметка-о-доставке-и-чтение-fulfillments)
  - [64. Отслеживание отгрузок покупателем (Store)](#64-отслеживание-отгрузок-покупателем-store)
  - [Жизненный цикл fulfillment и статусы (проверено)](#жизненный-цикл-fulfillment-и-статусы-проверено)
- [Контент: Admin и Store API (модуль content, этап 7.5)](#контент-admin-и-store-api-модуль-content-этап-75)
  - [Защита Upload API (7.6)](#защита-upload-api-76)
  - [Штатный импорт/экспорт каталога CSV (маршруты Medusa; этап 8.7.2)](#штатный-импортэкспорт-каталога-csv-маршруты-medusa-этап-872)
  - [65. Страницы: список (Admin)](#65-страницы-список-admin)
  - [66. Страницы: создание (Admin)](#66-страницы-создание-admin)
  - [69. Страница: публикация/снятие (Admin)](#69-страница-публикацияснятие-admin)
  - [71–76. Новости (Admin)](#7176-новости-admin)
  - [77–79. Категории новостей (Admin)](#7779-категории-новостей-admin)
  - [80–82. Баннеры (Admin)](#8082-баннеры-admin)
  - [83–84. Главная страница (Admin, singleton)](#8384-главная-страница-admin-singleton)
  - [85–88. Навигация (Admin)](#8588-навигация-admin)
  - [89–90. Настройки сайта (Admin, singleton)](#8990-настройки-сайта-admin-singleton)
  - [91. Опубликованные страницы (Store)](#91-опубликованные-страницы-store)
  - [95. Рубрикатор новостей (Store)](#95-рубрикатор-новостей-store)
  - [96. Баннеры слота (Store)](#96-баннеры-слота-store)
  - [97. Навигация меню (Store)](#97-навигация-меню-store)
  - [98. Главная и настройки сайта (Store)](#98-главная-и-настройки-сайта-store)
  - [99. Реестр шаблонов страниц (Admin, read-only; этап 7.9)](#99-реестр-шаблонов-страниц-admin-read-only-этап-79)
- [SEO-контракт metadata.seo (штатные Admin-маршруты; этап 8.2)](#seo-контракт-metadataseo-штатные-admin-маршруты-этап-82-решение-49)
- [Публичный SEO API (Store; этап 8.4)](#публичный-seo-api-store-этап-84)
  - [100. SEO товара (Store)](#100-seo-товара-store)
  - [101. SEO категории (Store)](#101-seo-категории-store)
  - [102. SEO коллекции (Store)](#102-seo-коллекции-store)
  - [103. Защищенное скачивание приватного файла (Admin)](#защищенное-скачивание-приватных-файлов--get-admindownloadsfilekey-8722)
- [Nuxt Server API](#nuxt-server-api)
  - [Health check витрины](#10-health-check-витрины)
- [Справочно: аутентификация администратора](#11-аутентификация-администратора-справочно)
- [Последовательности запросов витрины](#последовательности-запросов-витрины)
- [Что будет добавлено на следующих этапах](#что-будет-добавлено-на-следующих-этапах)

---

## Общие сведения

### Publishable API key

Все маршруты `/store/*` требуют заголовок `x-publishable-api-key`. Ключ создается автоматически при инициализации (`make init`) и записывается в корневой `.env` как `MEDUSA_PUBLISHABLE_KEY`.

Ключ **публичен по определению Medusa** — это идентификатор канала продаж, а не секрет; он передается и серверу, и браузеру витрины. Commerce Client добавляет заголовок ко всем запросам автоматически.

**Без ключа или с недействительным ключом Medusa отвечает `400` (не 401):**

```json
HTTP 400
{"type":"not_allowed","message":"Publishable API key required in the request header: x-publishable-api-key. You can manage your keys in settings in the dashboard."}
```

> Примечание: в документации этапа 1 ошибочно указывался код 401. Проверено на Medusa 2.23: фактический код — **400**.

### Формат сумм

Medusa хранит и возвращает суммы в **основных денежных единицах**: `1490` = 1490 ₽ (не в копейках). Подтверждено официальным линт-правилом `prices-in-major-units` и реальными ответами API.

- `calculated_price.calculated_amount` — число (`number`).
- `prices[].amount` — обычно число; для BigNumber-значений Medusa дополнительно возвращает `raw_amount.value` строкой. Компоненты витрины приводят суммы через `Number(...)`.
- Витрина форматирует суммы через `Intl.NumberFormat` (`useStore().formatPrice`). Деление/умножение на 100 **не выполняется**.

### Выбор полей ответа (fields)

Параметр `fields` выбирает поля и связи (через запятую). Префикс `+` **добавляет** связь к значениям по умолчанию; без префикса — заменяет набор полей; `*` — все поля связи.

Дефолтный ответ `GET /store/products` уже включает: `variants` (с `options`), `options` (с `values`), `images`, `tags`, `type`, `collection`. Цены при этом **не входят** в дефолт — их нужно запросить явно:

- `+*variants.calculated_price` — рассчитанные цены (требуется региональный контекст, см. ниже);
- `+*variants.prices` — сырые ценовые записи.

Commerce Client автоматически добавляет `+*variants.calculated_price`, если в параметрах передан `region_id` / `country_code` / `cart_id` и поле еще не запрошено явно.

### Пагинация

Все списковые маршруты Medusa используют `limit` + `offset` (не постраничную нумерацию) и возвращают метаданные:

```json
{ "count": 10, "limit": 6, "offset": 0 }
```

`count` — общее число записей, доступных по ключу. Витрина переводит номер страницы в `offset`: `offset = (page - 1) * limit` (страница каталога `/catalog?page=2` → `limit=6&offset=6`).

### Контракт ошибок Medusa

Формат тела ошибки: `{ "type": "...", "message": "..." }`. Проверенные типы:

| HTTP | `type` | Когда возникает |
|---|---|---|
| 400 | `not_allowed` | Отсутствует/недействителен publishable API key |
| 400 | `invalid_data` | Неверный тип query-параметра (например, `limit=abc`) |
| 404 | `not_found` | Ресурс не существует или не виден через ключ |
| 409 | `conflict` | Конфликт состояния (например, complete корзины, чья блокировка занята дольше 30 с) |
| 429 | `rate_limited` | Превышен лимит попыток защищаемого маршрута (этап 5.2.2) — с заголовком `Retry-After` |
| 5xx | — | Внутренняя ошибка backend (тело не детерминировано) |

Commerce Client нормализует любые ошибки к `CommerceError` (`statusCode`, `code`, `message`) — см. [docs/commerce-client.md](commerce-client.md).

---

## Товары

Официальная документация: [List Products](https://docs.medusajs.com/api/store/products/list-products), [Get Product](https://docs.medusajs.com/api/store/products/get-product).

### 1. Список товаров

| | |
|---|---|
| **Назначение** | Список опубликованных товаров канала продаж: главная, каталог, пагинация, фильтры по категории/handle |
| **Метод** | `GET` |
| **URL** | `/store/products` |
| **Принадлежность** | Medusa Store API (вызывается Commerce Client напрямую: сервер SSR — по внутренней сети, браузер — по публичному URL) |
| **Авторизация** | Publishable API key (заголовок, без пользовательской авторизации) |
| **Заголовки** | `x-publishable-api-key: <MEDUSA_PUBLISHABLE_KEY>` |
| **Commerce Client** | `useCommerce().products.list(params)` |

#### Path parameters

Нет.

#### Query parameters (проверенные)

| Параметр | Тип | Описание |
|---|---|---|
| `limit` | `number` | Максимум товаров в ответе (по умолчанию 50) |
| `offset` | `number` | Сколько товаров пропустить (пагинация) |
| `order` | `string` | Сортировка, например `-created_at` |
| `handle` | `string` | Фильтр по handle товара (используется для получения товара по handle) |
| `category_id` | `string[]` | Фильтр по категориям (товары категории) |
| `q` | `string` | Поиск по названию/описанию |
| `region_id` | `string` | Контекст ценообразования: включает `calculated_price` вариантов в валюте региона |
| `country_code` | `string` | Альтернативный контекст ценообразования (наследует регион по стране) |
| `cart_id` | `string` | Контекст ценообразования из корзины |
| `fields` | `string` | Выбор полей/связей (см. выше) |

Полный официальный список фильтров: [StoreProductListParams](https://docs.medusajs.com/api/store/products/list-products#body-parameters).

#### Пример curl

```bash
curl "http://localhost:9000/store/products?limit=2&order=-created_at&region_id=reg_01M87JXH28ZWDP5S4FJTY79RPF&fields=+*variants.calculated_price" \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY"
```

#### Пример ответа (200 OK)

Фрагмент реального ответа (сокращено; идентификаторы будут отличаться):

```json
{
  "products": [
    {
      "id": "prod_01M87JXH5R6WX9T1HH0G6DG3EA",
      "title": "Худи «Полярное»",
      "handle": "hudi-polyarnoe",
      "is_giftcard": false,
      "discountable": true,
      "thumbnail": null,
      "options": [
        {
          "id": "opt_01M87JXH5AY0YKZM1281ECE836",
          "title": "Размер",
          "values": [
            { "id": "optval_01M87JXH5A8ZH2X8HJMMJT3PFF", "value": "L" },
            { "id": "optval_01M87JXH5AVR58BJENV1JBCAXT", "value": "M" },
            { "id": "optval_01M87JXH5AZWJ6NY17PP081JY0", "value": "OS" },
            { "id": "optval_01M87JXH5AMXV3ZMG1AXMVNVMK", "value": "S" },
            { "id": "optval_01M87JXH5AAKCK9D76VX31PETT", "value": "XL" }
          ]
        }
      ],
      "images": [],
      "variants": [
        {
          "id": "variant_01M87JXH78C4ESGHPEMMCBHZWA",
          "title": "L",
          "sku": "HOODIE-POL-L",
          "manage_inventory": true,
          "options": [
            { "id": "optval_01M87JXH5A8ZH2X8HJMMJT3PFF", "value": "L", "option_id": "opt_01M87JXH5AY0YKZM1281ECE836" }
          ],
          "calculated_price": {
            "id": "pset_01M87JXH8GNDV16W63BSC3QC40",
            "is_calculated_price_price_list": false,
            "calculated_amount": 4590,
            "original_amount": 4590,
            "currency_code": "rub"
          }
        }
      ],
      "created_at": "2026-11-24T20:10:52.991Z",
      "updated_at": "2026-11-24T20:10:52.991Z"
    }
  ],
  "count": 10,
  "offset": 0,
  "limit": 2
}
```

Без `region_id` поле `calculated_price` у вариантов **отсутствует**.

#### Возможные HTTP-коды

| Код | Причина |
|---|---|
| 200 | Успех (в т.ч. пустой результат) |
| 400 `not_allowed` | Проблема с publishable API key |
| 400 `invalid_data` | Неверный тип параметра (например, `limit=abc`) |

#### Пример ошибки

```json
HTTP 400
{"type":"invalid_data","message":"Invalid request: Expected type: 'number' for field 'limit', got: 'abc'"}
```

---

### 2. Товар по ID

| | |
|---|---|
| **Назначение** | Карточка товара по внутреннему ID |
| **Метод** | `GET` |
| **URL** | `/store/products/{id}` |
| **Принадлежность** | Medusa Store API |
| **Авторизация** | Publishable API key |
| **Заголовки** | `x-publishable-api-key: <MEDUSA_PUBLISHABLE_KEY>` |
| **Commerce Client** | `useCommerce().products.getById(id, params)` |

#### Path parameters

| Параметр | Тип | Описание |
|---|---|---|
| `id` | `string` | ID товара (`prod_...`) |

#### Query parameters

Те же, что у списка: `region_id` / `country_code` / `cart_id` (контекст цен), `fields`.

#### Пример curl

```bash
curl "http://localhost:9000/store/products/prod_01M87JXH5R6WX9T1HH0G6DG3EA?region_id=reg_01M87JXH28ZWDP5S4FJTY79RPF&fields=+*variants.calculated_price" \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY"
```

#### Пример ответа (200 OK)

```json
{
  "product": {
    "id": "prod_01M87JXH5R6WX9T1HH0G6DG3EA",
    "title": "Худи «Полярное»",
    "description": "Утепленное худи для холодного сезона. Высокий ворот, плотный трикотаж.",
    "handle": "hudi-polyarnoe",
    "variants": [
      {
        "id": "variant_01M87JXH78C4ESGHPEMMCBHZWA",
        "title": "L",
        "sku": "HOODIE-POL-L",
        "calculated_price": {
          "calculated_amount": 4590,
          "original_amount": 4590,
          "currency_code": "rub"
        }
      }
    ]
  }
}
```

#### Возможные HTTP-коды

| Код | Причина |
|---|---|
| 200 | Успех |
| 400 `not_allowed` | Проблема с publishable API key |
| 404 `not_found` | Товар не существует или не виден через ключ |

#### Пример ошибки

```json
HTTP 404
{"type":"not_found","message":"Product with id: prod_nonexistent was not found"}
```

Commerce Client нормализует это в `CommerceError { statusCode: 404, code: "not_found" }`.

---

### 3. Товар по handle

Отдельного маршрута «по handle» в Store API нет — используется **штатный фильтр** `handle` маршрутa «Список товаров». Commerce Client инкапсулирует это в `products.getByHandle(handle)` (запрос `limit=1`, первый элемент или `null`).

```bash
curl "http://localhost:9000/store/products?handle=futbolka-meduza&region_id=reg_01M87JXH28ZWDP5S4FJTY79RPF&fields=+*variants.calculated_price" \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY"
```

Ответ — стандартный список; `count: 1` при существующем handle, `count: 0, products: []` — при отсутствии (HTTP 200, не 404). Страница товара витрины (`/product/:handle`) превращает `null` в 404 Nuxt.

### Рассчитанные цены в контексте региона

Проверено на Medusa 2.23: при передаче `region_id` и запросе `fields=+*variants.calculated_price` каждый вариант содержит `calculated_price`:

| Поле | Тип | Описание |
|---|---|---|
| `calculated_price.calculated_amount` | `number` | Итоговая цена варианта в основных единицах |
| `calculated_price.original_amount` | `number` | Цена до применения price list |
| `calculated_price.currency_code` | `string` | Валюта региона (`rub`) |
| `calculated_price.is_calculated_price_price_list` | `boolean` | Цена из price list |
| `calculated_price.raw_calculated_amount.value` | `string` | BigNumber-сырое значение |

Без регионального контекста (`region_id` / `country_code` / `cart_id`) поле `calculated_price` не возвращается. Альтернатива без региона — сырые записи `fields=+*variants.prices` (все цены всех валют варианта).

---

## Категории

Официальная документация: [List Product Categories](https://docs.medusajs.com/api/store/product-categories/list-product-categories), [Get Product Category](https://docs.medusajs.com/api/store/product-categories/get-a-product-category).

### 4. Список категорий

| | |
|---|---|
| **Назначение** | Категории каталога (навигация, каталог по категориям — этапы 9–10) |
| **Метод** | `GET` |
| **URL** | `/store/product-categories` |
| **Принадлежность** | Medusa Store API |
| **Авторизация** | Publishable API key |
| **Заголовки** | `x-publishable-api-key: <MEDUSA_PUBLISHABLE_KEY>` |
| **Commerce Client** | `useCommerce().categories.list(params)` / `categories.getByHandle(handle)` |

#### Path parameters

Нет.

#### Query parameters (проверенные)

| Параметр | Тип | Описание |
|---|---|---|
| `limit` / `offset` | `number` | Пагинация |
| `handle` | `string` | Фильтр по handle категории (используется `getByHandle`) |
| `parent_category_id` | `string` | Фильтр по родительской категории (обход дерева) |
| `fields` | `string` | Выбор полей/связей, например `+parent_category,+category_children` |

#### Пример curl

```bash
curl "http://localhost:9000/store/product-categories?limit=5" \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY"
```

#### Пример ответа (200 OK)

Реальный ответ (сокращено):

```json
{
  "product_categories": [
    {
      "id": "pcat_01M87JXH52XRX3DV0D5SWRZR25",
      "name": "Футболки",
      "description": "",
      "handle": "t-shirts",
      "rank": 0,
      "external_id": null,
      "parent_category_id": null,
      "metadata": null,
      "parent_category": null,
      "category_children": []
    },
    {
      "id": "pcat_01M87JXH53E6DJXF589Y7AP3JE",
      "name": "Худи и свитшоты",
      "handle": "hoodies",
      "rank": 1
    },
    {
      "id": "pcat_01M87JXH53KD998NHJQB3P64T2",
      "name": "Аксессуары",
      "handle": "accessories",
      "rank": 2
    }
  ],
  "count": 3,
  "offset": 0,
  "limit": 5
}
```

#### Возможные HTTP-коды

| Код | Причина |
|---|---|
| 200 | Успех |
| 400 `not_allowed` | Проблема с publishable API key |

### 5. Категория по ID

| | |
|---|---|
| **Назначение** | Отдельная категория |
| **Метод** | `GET` |
| **URL** | `/store/product-categories/{id}` |
| **Принадлежность** | Medusa Store API |
| **Авторизация** | Publishable API key |
| **Commerce Client** | `useCommerce().categories.getById(id)` |

```bash
curl "http://localhost:9000/store/product-categories/pcat_01M87JXH52XRX3DV0D5SWRZR25" \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY"
```

Реальный ответ (сокращено):

```json
{
  "product_category": {
    "id": "pcat_01M87JXH52XRX3DV0D5SWRZR25",
    "name": "Футболки",
    "handle": "t-shirts",
    "rank": 0,
    "external_id": null,
    "parent_category_id": null,
    "parent_category": null,
    "category_children": []
  }
}
```

#### ⚠ Особенность Medusa 2.23 (проверено)

Для **несуществующей** категории маршрут возвращает **200 с пустым объектом** `{}` вместо 404:

```json
HTTP 200
{}
```

Commerce Client нормализует это в `CommerceError { statusCode: 404, code: "not_found" }` — вызывающий код получает честную ошибку.

### Категория по handle и дерево категорий

- **По handle**: штатный фильтр `?handle=t-shirts` списка категорий → `count: 1` (или 0). Инкапсулировано в `categories.getByHandle()` (первый элемент или `null`).
- **Дерево**: список возвращает `parent_category_id` / `parent_category` / `category_children`; вложенность фильтруется через `parent_category_id` и запрашивается через `fields`. В демо-данных этапа 1 дерево плоское (3 корневые категории, `category_children: []`).

### Товары категории

Штатный фильтр `category_id` маршрута «Список товаров»:

```bash
curl "http://localhost:9000/store/products?limit=5&category_id=pcat_01M87JXH52XRX3DV0D5SWRZR25" \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY"
```

Проверено: для категории «Футболки» возвращается `count: 3` (`futbolka-prostaya`, `futbolka-meduza`, `futbolka-kraken`). Commerce Client: `products.list({ category_id })`.

---

## Коллекции

Официальная документация: [List Collections](https://docs.medusajs.com/api/store/collections/list-collections), [Get Collection](https://docs.medusajs.com/api/store/collections/get-a-collection).

### 6. Список коллекций

| | |
|---|---|
| **Назначение** | Список коллекций товаров |
| **Метод** | `GET` |
| **URL** | `/store/collections` |
| **Принадлежность** | Medusa Store API |
| **Авторизация** | Publishable API key |
| **Commerce Client** | `useCommerce().collections.list(params)` |

Query parameters: `limit` / `offset`, `handle`, `q`, `fields` (официальные).

```bash
curl "http://localhost:9000/store/collections?limit=10" \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY"
```

Реальный ответ (после seed этапа 1 коллекции не создаются — маршрут проверен на живом API):

```json
{
  "collections": [],
  "count": 0,
  "offset": 0,
  "limit": 10
}
```

Возможные коды: 200; 400 `not_allowed`.

### 7. Коллекция по ID

| | |
|---|---|
| **Назначение** | Отдельная коллекция |
| **Метод** | `GET` |
| **URL** | `/store/collections/{id}` |
| **Принадлежность** | Medusa Store API |
| **Авторизация** | Publishable API key |
| **Commerce Client** | `useCommerce().collections.getById(id)` |

```bash
curl "http://localhost:9000/store/collections/pcol_nonexistent" \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY"
```

Проверенный контракт ошибок (в отличие от категорий — корректный 404):

```json
HTTP 404
{"type":"not_found","message":"Collection with id: pcol_nonexistent was not found"}
```

---

## Каталог и поиск (Meilisearch, этап 3)

Поисковые маршруты каталога поверх Meilisearch через официальный Search Module Medusa: структура индекса и события — [docs/indexing.md](indexing.md); полнотекстовый поиск, подсказки, настройки индекса, синонимы/стоп-слова — [docs/search.md](search.md); модель характеристик и фасетов — [docs/filters.md](filters.md); модель индекса — [docs/ARCHITECTURE.md](ARCHITECTURE.md).

Контракт ответа един для каталога и поиска: `{products, pagination, facets, sortOptions}`. TypeScript-контракты — `backend/src/types/catalog.ts`.

Ключевые свойства (проверено на живых данных 26.11.2026):

- Счетчики фасетов — **точное число уникальных товаров** (не вариантов): фасет `brand` на всем каталоге суммируется ровно в `pagination.total`.
- Фильтрация **вариант-ориентированная**: значения, определенные покупаемым вариантом (цвет/размер из штатных опций Medusa), фильтруются по одному варианту. Пример (критический сценарий): у футболки «Медуза» вариант Чёрный/M отсутствует, а Чёрный/S и Белый/M — в наличии; фильтр `color=Чёрный AND size=M AND in_stock=true` не находит этот товар.
- Логика фильтров: между разными характеристиками — AND, между значениями одной характеристики — OR (`filter[brand]=deep-sea,urban-basic` — товары любого из брендов).
- Счетчики фасетов disjunctive: считаются с учетом остальных фильтров, но без фильтра самого фасета; выбранные значения остаются в списке для снятия фильтра.
- Валюта и канал продаж определяются на backend: регион проверяется по модулю Region, канал — из контекста publishable API key, статус — всегда `published`.

### 12. Каталог с фасетами

| | |
|---|---|
| **Назначение** | Каталог: товары + фасеты + точная пагинация одним запросом |
| **Метод** | `GET` |
| **URL** | `/store/catalog` |
| **Авторизация** | Publishable API key |
| **Заголовки** | `x-publishable-api-key: <MEDUSA_PUBLISHABLE_KEY>` |

#### Query parameters

| Параметр | Тип | Описание |
|---|---|---|
| `q` | `string` | Полнотекстовый запрос (необязателен для каталога) |
| `category` | `string` | Хэндл категории |
| `collection` | `string` | Хэндл коллекции |
| `region_id` | `string` | Регион ценообразования; без него — регион по умолчанию (валюта магазина) |
| `filter[code]` | `string` | Значения характеристики через запятую: `filter[brand]=deep-sea,urban-basic`. Для чисел также допустим один включительный диапазон `280..300`, `280..` или `..300`. Неверные числа, пустой диапазон, смешение со списком или обратный порядок → 400. Коды — из реестра характеристик; неизвестный код → 400 |
| `price_min` / `price_max` | `number` | Диапазон цен в валюте региона (основные единицы) |
| `in_stock` | `boolean` | Фильтр по наличию: `true` — есть хотя бы один вариант в наличии; `false` — есть хотя бы один отсутствующий вариант (согласовано со счетчиком фасета) |
| `sort` | `string` | `relevance` (по умолчанию), `price_asc`, `price_desc`, `newest`, `title_asc` |
| `limit` / `offset` | `number` | Пагинация (`limit` 1–100, по умолчанию 24) |

#### Пример curl

```bash
curl "http://localhost:9000/store/catalog?filter%5Bbrand%5D=deep-sea,urban-basic&limit=6" \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY"
```

#### Пример ответа (200 OK, реальные данные, сокращено)

```json
{
  "products": [
    {
      "id": "prod_01M87JXH5R6WX9T1HH0G6DG3EA",
      "variant_id": "variant_01M87JXH78C4ESGHPEMMCBHZWA",
      "title": "Худи «Полярное»",
      "handle": "hudi-polyarnoe",
      "sku": "HOODIE-POL-L",
      "price": { "amount": 4590, "currency_code": "rub" },
      "in_stock": true,
      "category_handles": ["hoodies"],
      "collection_handles": ["eko"],
      "attributes": { "brand": "north-polar", "material": ["cotton", "polyester"], "rating": 4.7, "eco": true, "size": "L" }
    }
  ],
  "pagination": { "total": 12, "limit": 2, "offset": 0, "hasMore": true },
  "facets": [
    { "code": "price", "label": "Цена", "type": "range", "unit": "RUB", "min": 390, "max": 4590 },
    { "code": "in_stock", "label": "Наличие", "type": "boolean", "options": [
      { "value": "true", "label": "В наличии", "count": 10, "selected": false },
      { "value": "false", "label": "Нет в наличии", "count": 4, "selected": false }
    ]},
    { "code": "brand", "label": "Бренд", "type": "checkbox", "options": [
      { "value": "medusa-originals", "label": "Medusa Originals", "count": 4, "selected": false },
      { "value": "deep-sea", "label": "Deep Sea", "count": 3, "selected": false }
    ]}
  ],
  "sortOptions": ["relevance", "price_asc", "price_desc", "newest", "title_asc"]
}
```

`id` — ID товара (выдача сгруппирована по товарам, `variant_id` — вариант-представитель). Карточка товара и checkout обязаны использовать штатный `/store/products` с рассчитанными ценами: поисковый документ — производная проекция, не источник истины.

#### Возможные HTTP-коды

| Код | Причина |
|---|---|
| 200 | Успех (в т.ч. пустая выдача) |
| 400 `invalid_query` | Некорректные параметры (неизвестная характеристика в фильтре, `limit=abc`, неизвестный регион и т.п.) |
| 503 `search_unavailable` | Meilisearch недоступен |
| 500 | Внутренняя ошибка (логируется) |

### 13. Полнотекстовый поиск

`GET /store/search` — тот же контракт ответа, что и каталог; параметр `q` обязателен. Поиск идет по названию, описанию, артикулу и значениям характеристик; поддерживаются русский язык, опечатки и поиск по неполному слову (проверено прототипом на Meilisearch 1.58).

```bash
curl "http://localhost:9000/store/search?q=%D1%84%D1%83%D1%82%D0%B1%D0%BE%D0%BB%D0%BA%D0%B0&limit=3" \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY"
```

Проверенный ответ (26.11.2026): `total: 3` — найдены «Футболка «Простая»», «Футболка «Медуза»», «Футболка «Кракен»».

> Примечание: кириллица в curl-примерах должна быть percent-encoded (браузеры и Medusa JS SDK делают это автоматически).

### 14. Поисковые подсказки

`GET /store/search/suggestions?q=...` — подсказки для typeahead: до 8 уникальных товаров по префиксу (название/артикул/характеристики).

```bash
curl "http://localhost:9000/store/search/suggestions?q=%D1%84%D1%83%D1%82%D0%B1" \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY"
```

```json
{
  "suggestions": [
    { "text": "Футболка «Простая»", "product_id": "prod_...", "handle": "futbolka-prostaya", "sku": "TEE-BASIC-OS" },
    { "text": "Футболка «Медуза»", "product_id": "prod_...", "handle": "futbolka-meduza", "sku": "TEE-MED-L-WHT" }
  ]
}
```

#### Ограничения (фактические)

- Значения фасетов ограничены 25 на фасет, до 10 фасетов; `limit` ≤ 100, `offset` ≤ 10 000, длина `q` ≤ 128 символов.
- Диапазонный фасет `price` (и числовые характеристики) — min/max без бакетов.
- Цены в поисковом ответе — минимальная цена варианта в валюте (прайс-листы исключены); точная рассчитанная цена — только `/store/products`.
- При смене активной версии индекса (переиндексация) до 30 секунд запросы может обслуживать предыдущая версия — корректные, но пред-переиндексационные данные.
- `pagination.maxTotalHits` Meilisearch = 5000 — предел глубокой пагинации по документам одной валюты.
- Полный список ограничений поисковой подсистемы — [docs/search.md](search.md).

---

## Admin API характеристик каталога (модуль catalog_attributes, этап 3)

Управление универсальными характеристиками товаров (бренд, материал, технические параметры): реестр характеристик, их допустимые значения, привязки к категориям и значения товаров. Использует сервис модуля `catalog_attributes` (модели Attribute, AttributeOption, CategoryAttribute, ProductAttributeValue — см. [docs/filters.md](filters.md)).

Реализация: `backend/src/api/admin/` — маршруты + zod-валидаторы (`backend/src/api/admin/catalog-attributes/validators.ts`), валидация применяется штатными middleware Medusa (`validateAndTransformBody` / `validateAndTransformQuery`, `src/api/middlewares.ts`).

### Общие сведения Admin API

- **Авторизация:** все маршруты `/admin/*` (включая эти) защищены штатной аутентификацией Medusa — заголовок `Authorization: Bearer <jwt>` (см. [аутентификацию администратора](#11-аутентификация-администратора-справочно)). **Без токена — HTTP 401.**
- **Валидация:** тела и query-параметры проверяются zod-схемами до обработчика; ошибки — 400 `invalid_data` с перечнем проблем (контракт `{type, message}`).
- **Формат ответов:** обертка по имени сущности (`attribute`, `attribute_options`, `product_attribute_values`, …); удаление — `{id|ids, object, deleted: true}`.
- **Формат сумм** — не применяется (модуль не оперирует деньгами).
- `data_type` и `code` характеристики — неизменяемые поля (ключи поискового индекса и типизированных колонок значений); попытка изменить — 400.

#### Управление характеристиками через Medusa Admin

Стандартный Medusa Admin (`http://localhost:9000/app`) покрывает весь цикл без обращения к API вручную:

- **Список и реестр** — раздел «Характеристики» в навигации: таблица всех характеристик (код, название, тип данных, тип фильтра, число допустимых значений), создание через «Создать», удаление с подтверждением (каскад: значения товаров, допустимые значения, привязки).
- **Детальная страница** — редактирование названия, типа фильтра, единицы измерения, позиции и признака «участвует в фильтрации» (неизменяемые `code`/`data_type` — только чтение); секция «Категории» — привязки с добавлением из каталога категорий и удалением (порядок = позиция привязки в каталоге категории); секция «Допустимые значения» — добавление, изменение подписи/позиции, удаление (вместе со значениями товаров).
- **Карточка товара** — блок «Характеристики товара»: показывает характеристики, определенные категориями товара (если хотя бы у одной категории и всех её предков нет привязок, доступны все), и уже назначенные значения (они не удаляются при смене категорий). Значения редактируются контролами по типу данных (текст/число/флажок/выбор значения/набор чипов для мультивыбора), сохраняются построчно; иконка корзины удаляет значения характеристики у товара. Характеристики со штатной опцией (цвет/размер) в блоке не показываются — они задаются опциями вариантов Medusa.

Изменения характеристик попадают в поисковый индекс **автоматически по событиям модуля** (назначение/изменение/удаление значения — ~1–2 с, проверено сквозным сценарием 27.11.2026) или через `make search-reindex` (см. раздел о синхронизации ниже).

Сущности ответа:

| Поле | Тип | Описание |
|---|---|---|
| `attribute` | `object` | Характеристика: `id`, `code`, `name`, `data_type` (`text`\|`number`\|`boolean`\|`select`\|`multi_select`), `filter_type` (`checkbox`\|`select`\|`radio`\|`range`\|`color`\|`boolean`), `unit`, `filterable`, `searchable`, `position`, `option_title`, `options[]`, `categories[]`, `created_at`, `updated_at` |
| `attribute.options[]` | `object[]` | Допустимые значения: `id`, `value` (машинное), `label`, `position` |
| `attribute.categories[]` | `object[]` | Привязки: `id`, `category_id`, `position` |
| `product_attribute_values[]` | `object[]` | Значения товара: `id`, `attribute_id`, `product_id`, `variant_id`, типизированные колонки (`text_value` / `numeric_value` / `boolean_value` — заполнена ровно одна) |

### 15. Список характеристик

| | |
|---|---|
| **Назначение** | Реестр характеристик с допустимыми значениями и привязками к категориям |
| **Метод** | `GET` |
| **URL** | `/admin/catalog-attributes` |
| **Авторизация** | Bearer JWT администратора |

#### Query parameters

| Параметр | Тип | Описание |
|---|---|---|
| `q` | `string` | Подстрока в `code` или `name` (без учета регистра) |
| `limit` | `number` | 1–100, по умолчанию 20 |
| `offset` | `number` | ≥ 0, по умолчанию 0 |

#### Пример curl

```bash
curl "http://localhost:9000/admin/catalog-attributes?limit=20" \
  -H "Authorization: Bearer $TOKEN"
```

#### Пример ответа (200 OK, сокращено)

```json
{
  "attributes": [
    {
      "id": "attr_01MC...",
      "code": "brand",
      "name": "Бренд",
      "data_type": "select",
      "filter_type": "checkbox",
      "unit": null,
      "filterable": true,
      "searchable": true,
      "position": 1,
      "option_title": null,
      "options": [
        { "id": "attopt_01MC...", "attribute_id": "attr_01MC...", "value": "medusa-originals", "label": "Medusa Originals", "position": 1 }
      ],
      "categories": [
        { "id": "catattr_01MC...", "category_id": "pcat_...", "attribute_id": "attr_01MC...", "position": 1 }
      ]
    }
  ],
  "count": 6,
  "limit": 20,
  "offset": 0
}
```

Возможные коды: 200; 401 (без токена); 400 `invalid_data` (параметры).

### 16. Создание характеристики

| | |
|---|---|
| **Метод** | `POST` |
| **URL** | `/admin/catalog-attributes` |
| **Авторизация** | Bearer JWT администратора |

#### Тело запроса

| Поле | Тип | Обязателен | Описание |
|---|---|---|---|
| `code` | `string` | да | Уникальный код (латиница kebab/snake, `[a-z0-9][a-z0-9_-]*`) |
| `name` | `string` | да | Название |
| `data_type` | `string` | нет | `text` (по умолчанию), `number`, `boolean`, `select`, `multi_select` |
| `filter_type` | `string` | нет | `checkbox` (по умолчанию), `select`, `radio`, `range`, `color`, `boolean` |
| `unit` | `string\|null` | нет | Единица измерения |
| `filterable` | `boolean` | нет | По умолчанию `true` |
| `searchable` | `boolean` | нет | По умолчанию `true` |
| `position` | `number` | нет | По умолчанию 0 |
| `option_title` | `string\|null` | нет | Название штатной опции Medusa для вариант-специфичных значений |
| `options` | `object[]` | нет | Допустимые значения: `{value, label, position?}` |

```bash
curl -X POST "http://localhost:9000/admin/catalog-attributes" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  --data-raw '{"code":"season","name":"Сезон","data_type":"select","options":[{"value":"summer","label":"Лето"},{"value":"winter","label":"Зима"}]}'
```

Ответ — **201 Created** с объектом `attribute` (включая созданные `options`, `categories: []`).

Возможные коды: 201; 400 `invalid_data` (неуникальный `code`, дубликаты значений в `options`, ошибки схемы); 401.

### 17. Характеристика по ID

`GET /admin/catalog-attributes/{id}` — 200 с объектом `attribute` (включая `options` и `categories`).

```bash
curl "http://localhost:9000/admin/catalog-attributes/attr_01MC..." \
  -H "Authorization: Bearer $TOKEN"
```

Возможные коды: 200; 404 `not_found` (`Attribute with id: ... was not found`); 401.

### 18. Редактирование характеристики

| | |
|---|---|
| **Метод** | `POST` |
| **URL** | `/admin/catalog-attributes/{id}` |
| **Авторизация** | Bearer JWT администратора |

Тело — частичное: `name`, `filter_type`, `unit`, `filterable`, `searchable`, `position`, `option_title`. Переданные `code`/`data_type` допустимы только со значением, равным текущему (иначе 400 — неизменяемые ключи индекса).

```bash
curl -X POST "http://localhost:9000/admin/catalog-attributes/attr_01MC..." \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  --data-raw '{"name":"Сезонность","filterable":false}'
```

Ответ — 200 с обновленным `attribute`. Возможные коды: 200; 400 (изменение `code`/`data_type`); 404; 401.

### 19. Удаление характеристики

| | |
|---|---|
| **Метод** | `DELETE` |
| **URL** | `/admin/catalog-attributes/{id}` |
| **Авторизация** | Bearer JWT администратора |

Каскад (soft delete): значения товаров → допустимые значения → привязки к категориям → сама характеристика. «Осиротевших» записей не остается.

```bash
curl -X DELETE "http://localhost:9000/admin/catalog-attributes/attr_01MC..." \
  -H "Authorization: Bearer $TOKEN"
```

```json
{ "id": "attr_01MC...", "object": "catalog-attribute", "deleted": true }
```

Возможные коды: 200; 404; 401.

### 20. Добавление допустимых значений

| | |
|---|---|
| **Назначение** | Добавление опций характеристики (для select/multi_select и подписей фасетов) |
| **Метод** | `POST` |
| **URL** | `/admin/catalog-attributes/{id}/options` |
| **Авторизация** | Bearer JWT администратора |

Тело: `{ "options": [{ "value": "demi", "label": "Межсезонье", "position": 3 }] }` — минимум один элемент; дубликаты значений (в запросе или среди существующих) → 400.

```bash
curl -X POST "http://localhost:9000/admin/catalog-attributes/attr_01MC.../options" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  --data-raw '{"options":[{"value":"demi","label":"Межсезонье"}]}'
```

Ответ — **201** с `{ "attribute_options": [...] }`. Возможные коды: 201; 400; 404; 401.

### 21. Редактирование допустимого значения

`POST /admin/catalog-attributes/{id}/options/{option_id}` — изменяет `label` и/или `position`. Машинное `value` неизменяемо (400 при попытке — на него ссылаются значения товаров и индекс). Ответ — 200 с `{ "attribute_option": {...} }`.

Возможные коды: 200; 404 (в т.ч. если опция принадлежит другой характеристике); 401.

### 22. Удаление допустимого значения

`DELETE /admin/catalog-attributes/{id}/options/{option_id}` — soft delete опции **и всех значений товаров, ссылающихся на нее** (значения удаляются первыми — их события переиндексируют товары). Ответ — `{ "id": "...", "object": "attribute-option", "deleted": true }`.

Возможные коды: 200; 404; 401.

### 23. Привязка характеристики к категориям

| | |
|---|---|
| **Назначение** | Идемпотентная замена всего набора привязок: какие фильтры показывать в категории каталога и в каком порядке |
| **Метод** | `POST` |
| **URL** | `/admin/catalog-attributes/{id}/categories` |
| **Авторизация** | Bearer JWT администратора |

Тело: `{ "category_ids": ["pcat_...", "pcat_..."] }` — порядок задает `position`; пустой массив снимает все привязки. Категории проверяются на существование (Product Module): несуществующие → 400 с их списком.

```bash
curl -X POST "http://localhost:9000/admin/catalog-attributes/attr_01MC.../categories" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  --data-raw '{"category_ids":["pcat_01M87JXH52XRX3DV0D5SWRZR25"]}'
```

Ответ — 200 с `{ "category_attributes": [...] }` (новый набор привязок). Возможные коды: 200; 400; 404 (характеристика); 401.

Маршрут №23 управляет только прямыми привязками. Каталог, поиск и виджет товара учитывают также привязки всех предков по пути Medusa `mpath`. Для повторяющейся характеристики позицию в фильтрах определяет ближайшая привязка. Удаление локальной привязки оставляет унаследованную. Значения товаров не копируются и не удаляются. Виджет запрашивает дополнительно `+categories.mpath` в штатном GET /admin/products/:id.

### 24. Значения характеристик товара: получение

| | |
|---|---|
| **Назначение** | Все значения характеристик товара (уровень товара и вариантов) |
| **Метод** | `GET` |
| **URL** | `/admin/products/{id}/attribute-values` |
| **Авторизация** | Bearer JWT администратора |

```bash
curl "http://localhost:9000/admin/products/prod_01M8.../attribute-values" \
  -H "Authorization: Bearer $TOKEN"
```

Ответ — 200 с `{ "product_attribute_values": [...] }`; несуществующий товар → 404 `not_found`. Возможные коды: 200; 404; 401.

### 25. Значения характеристик товара: перезапись

| | |
|---|---|
| **Назначение** | Идемпотентная перезапись значений: для каждой пары (характеристика × товар/вариант) набор значений заменяется целиком |
| **Метод** | `POST` |
| **URL** | `/admin/products/{id}/attribute-values` |
| **Авторизация** | Bearer JWT администратора |

Тело: `{ "values": [{ "attribute_id": "attr_...", "variant_id": "variant_..." (опционально), "value": string|number|boolean }] }`.

Проверки перед записью (некорректные связи исключены):

- товар существует, `variant_id` (если передан) принадлежит этому товару — иначе 404/400;
- `attribute_id` существуют — иначе 400 со списком;
- тип `value` соответствует `data_type` характеристики (string для text/select/multi_select, number, boolean) — иначе 400;
- для `select`/`multi_select` значение обязано быть допустимым (`attribute_options`) — иначе 400. Для нескольких значений multi_select передается несколько элементов с одним `attribute_id`.

```bash
curl -X POST "http://localhost:9000/admin/products/prod_01M8.../attribute-values" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  --data-raw '{"values":[{"attribute_id":"attr_01MC...","value":"medusa-originals"}]}'
```

Ответ — **201** с `{ "product_attribute_values": [...] }` (созданные строки).

Возможные коды: 201; 400 (все проверки выше); 404 (товар); 401.

### 26. Значения характеристик товара: удаление

| | |
|---|---|
| **Назначение** | Удаление значений одной характеристики в области товара или конкретного варианта |
| **Метод** | `DELETE` |
| **URL** | `/admin/products/{id}/attribute-values?attribute_id=attr_...[&variant_id=variant_...]` |
| **Авторизация** | Bearer JWT администратора |

Без `variant_id` удаляются значения уровня товара (variant_id IS NULL); с `variant_id` — значения этого варианта.

```bash
curl -X DELETE "http://localhost:9000/admin/products/prod_01M8.../attribute-values?attribute_id=attr_01MC..." \
  -H "Authorization: Bearer $TOKEN"
```

```json
{ "ids": ["prodattr_01MC..."], "object": "product-attribute-value", "deleted": true, "product_id": "prod_01M8...", "attribute_id": "attr_01MC...", "variant_id": null }
```

Возможные коды: 200 (в т.ч. при отсутствии значений — `ids: []`); 404 (товар/характеристика); 401.

### 27. Сверка поискового индекса с PostgreSQL

| | |
|---|---|
| **Назначение** | Ручной запуск сверки индекса (та же логика, что у scheduled job `search-index-reconcile` и `make search-reconcile`): обнаружение отсутствующих/устаревших/лишних документов и сирот, точечный ремонт затронутых товаров через Search Module |
| **Метод** | `POST` |
| **URL** | `/admin/search/reconcile` |
| **Авторизация** | Bearer JWT администратора |

Полная переиндексация не выполняется. Параллельный запуск пропускается (lock).

```bash
curl -X POST "http://localhost:9000/admin/search/reconcile" \
  -H "Authorization: Bearer $TOKEN"
```

```json
{
  "status": "completed",
  "summary": {
    "physicalName": "store_products_v3",
    "checkedProducts": 12, "checkedDocs": 30,
    "missing": 0, "stale": 0, "extra": 0,
    "orphanProducts": 0, "orphanDocs": 0,
    "reindexedProducts": 0, "deletedDocs": 0, "errors": 0
  }
}
```

Возможные коды: 200 (`"status": "completed"` с итогами или `"status": "skipped"` — предыдущий запуск еще выполняется); 401.

### Целостность данных и синхронизация с индексом

- **Каскадные удаления.** Удаление характеристики удаляет (soft delete) все зависимые записи: значения товаров, допустимые значения, привязки к категориям. Удаление допустимого значения удаляет ссылающиеся на него значения товаров. Проверено SQL-запросом: после удаления характеристики живых строк во всех таблицах модуля не остается.
- **Неизменяемые ключи.** `code`/`data_type` характеристики и `value` допустимого значения — на них ссылается поисковый индекс (ключ документа `attributes.<code>`) и типизированные колонки значений.
- **Синхронизация с поисковым индексом (проверено на Medusa 2.23, 27.11.2026).** Операции Admin API со значениями характеристик синхронизируют индекс автоматически через события модуля `catalog_attributes.product-attribute-value.*` (назначение/изменение — событие `created`, удаление — `deleted`): документ затронутого товара пересобирается из БД за ~1–2 с (замер сквозным сценарием с ограниченным polling). Нюансы реализации: (1) Medusa 2.23 строит имена событий моделей модуля в kebab-case (`product-attribute-value`, не `product_attribute_value`); (2) событие `deleted` несет только id строк, поэтому значения удаляются soft delete-ом (контракт маршрутов не меняется — list-методы и витрина видят только живые строки), а подписчик `catalog-attribute-values-search` резолвит затронутые товары через сервис модуля (`withDeleted`) и подает обогащенное событие в официальный ingestion-конвейер Search Module (`searchModule.ingest` — тот же вход, что у встроенного подписчика). Каскадные удаления (характеристика/опция) переиндексируют затронутые товары тем же механизмом. Периодическая сверка индекса с PostgreSQL (этап 3.6.2, scheduled job `search-index-reconcile`, расписание `SEARCH_RECONCILE_CRON`; ручной запуск — маршрут №27 или `make search-reconcile`) закрывает разрывы автоматически; полная переиндексация `make search-reindex` нужна только для массовых операций.


---

## Регионы

Официальная документация: [List Regions](https://docs.medusajs.com/api/store/regions/list-regions), [Get Region](https://docs.medusajs.com/api/store/regions/get-a-region).

### 8. Список регионов

| | |
|---|---|
| **Назначение** | Доступные регионы магазина (валюта, страны). Используется `useStore()` при инициализации витрины |
| **Метод** | `GET` |
| **URL** | `/store/regions` |
| **Принадлежность** | Medusa Store API |
| **Авторизация** | Publishable API key |
| **Commerce Client** | `useCommerce().regions.list()` (вызывается в `useStore().initialize()`) |

Query parameters: `limit` / `offset`, `q`, `fields` (официальные).

```bash
curl "http://localhost:9000/store/regions" \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY"
```

Реальный ответ (сокращено):

```json
{
  "regions": [
    {
      "id": "reg_01M87JXH28ZWDP5S4FJTY79RPF",
      "name": "Россия",
      "currency_code": "rub",
      "created_at": "2026-11-24T20:10:52.875Z",
      "metadata": null,
      "countries": [
        {
          "iso_2": "ru",
          "iso_3": "rus",
          "num_code": "643",
          "display_name": "Russian Federation",
          "region_id": "reg_01M87JXH28ZWDP5S4FJTY79RPF"
        }
      ]
    }
  ],
  "count": 1,
  "offset": 0,
  "limit": 50
}
```

Возможные коды: 200; 400 `not_allowed`.

### 9. Регион по ID

| | |
|---|---|
| **Назначение** | Отдельный регион |
| **Метод** | `GET` |
| **URL** | `/store/regions/{id}` |
| **Принадлежность** | Medusa Store API |
| **Авторизация** | Publishable API key |
| **Commerce Client** | `useCommerce().regions.getById(id)` |

```bash
curl "http://localhost:9000/store/regions/reg_nonexistent" \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY"
```

Проверенный контракт ошибок (корректный 404):

```json
HTTP 404
{"type":"not_found","message":"Region with id: reg_nonexistent was not found"}
```

---

## Корзина, checkout и заказы (аудит этапа 4)

Все маршруты раздела — **штатный Store API Medusa 2.23.0**; собственных маршрутов этап не создает. Проверено реальными HTTP-запросами на живом окружении: подэтап 4.1 — аудит штатного Cart API (полный гостевой цикл от создания корзины до заказа), подэтап 4.3 — покрытие интеграционными тестами (`storefront/tests/integration/store-cart-checkout.spec.ts`, 26 тестов, `make test`). Результаты аудита и решения — [PROGRESS.md](PROGRESS.md).

Ключевые свойства (проверено фактически):

- **Корзина гостя** не требует авторизации: адресуется непредсказуемым id (`cart_…`), доступ — publishable API key + id.
- **Цены и итоги считает сервер**: `unit_price` позиции берется из прайс-листа региона и совпадает с `calculated_price` каталога; денежные поля в payload не принимаются.
- **Наличие проверяется сервером** при добавлении и изменении количества.
- **Промокоды**: применяются только активные промоушены (`status: "active"`); промоушен, созданный через Admin API без явного `status`, находится в `draft` и скидку не дает.
- **Платеж**: payment collection создается явно; отдельного store-маршрута авторизации платежной сессии в 2.23 нет — авторизация выбранного провайдера происходит при завершении корзины (`order.payment_status = "authorized"` для COD/demo-success — техническая, не «оплачено»; проверено через Admin API). Провайдеры региона — с этапа 6.2 `pp_cod_cash` и `pp_demo_online`; служебный `pp_system_default` покупателю не предлагается (seed снимает его связь с регионом, живая проба 6.2: сессия с ним → 400 «not enabled in the cart's region»).
- **Особенность totals**: `subtotal` корзины и заказа **включает доставку** (`subtotal = item_subtotal + shipping_subtotal`); «итог без доставки» — поле `item_subtotal`.
- **Sales channel**: seed связывает ключ витрины только с каналом «Веб-витрина» (задача 4.2, 27.11.2026) — `sales_channel_id` в теле создания корзины можно не передавать. Поведение Medusa при ключе с несколькими каналами сохраняется: без явного `sales_channel_id` — 400.

### 28. Создание корзины

| | |
|---|---|
| **Назначение** | Создание гостевой корзины (контекст: регион, валюта, канал продаж) |
| **Метод** | `POST` |
| **URL** | `/store/carts` |
| **Принадлежность** | Medusa Store API |
| **Авторизация** | Publishable API key |

Тело: `{ "region_id": "reg_…" }`. `sales_channel_id` передавать не требуется: ключ витрины связан только с каналом «Веб-витрина», Medusa подставляет его из publishable API key (ключ с несколькими каналами потребовал бы явный `sales_channel_id` — 400).

```bash
curl -X POST "http://localhost:9000/store/carts" \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY" -H "Content-Type: application/json" \
  --data-raw '{"region_id":"reg_01M87JXH28ZWDP5S4FJTY79RPF"}'
```

Пример ответа (200 OK, реальный, сокращено):

```json
{
  "cart": {
    "id": "cart_01M8EM2ZZ51P5ZYCC7NSWYH4P9",
    "currency_code": "rub",
    "region_id": "reg_01M87JXH28ZWDP5S4FJTY79RPF",
    "sales_channel_id": "sc_01M87JXH172AS6PG13N2QSWNPG",
    "email": null,
    "items": [],
    "subtotal": 0, "discount_total": 0, "shipping_total": 0, "tax_total": 0, "total": 0
  }
}
```

`sales_channel_id` в ответе — канал из publishable API key (проверено 27.11.2026 после задачи 4.2). Возможные коды: 200; 400 `not_allowed` — «key has multiple associated sales channels» (для ключей с несколькими каналами без явного `sales_channel_id`) или проблема ключа; 400 `invalid_data` — несуществующий регион.

### 29. Получение и обновление корзины

`GET /store/carts/{id}` — дефолтный ответ уже содержит `items`, адреса и полный набор totals (`item_subtotal`, `discount_total`, `shipping_total`, `tax_total`, `original_total` и др.).

`POST /store/carts/{id}` — обновление: `email`, `shipping_address`, `region_id`, `sales_channel_id`, `metadata`. Привязка покупателя выполняется отдельным штатным маршрутом [`POST /store/carts/{id}/customer`](#50-привязка-корзины-к-покупателю-claim) (этап 5). Адрес передается объектом (`first_name`, `last_name`, `address_1`, `city`, `country_code`, `postal_code`, `phone`).

```bash
curl -X POST "http://localhost:9000/store/carts/cart_01M8EJM9QSQ571G9WXJFP228R1" \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY" -H "Content-Type: application/json" \
  --data-raw '{"email":"guest@example.com","shipping_address":{"first_name":"Иван","last_name":"Гость","address_1":"ул. Тестовая, 1","city":"Москва","country_code":"ru","postal_code":"101000","phone":"+7 999 000-00-00"}}'
```

Ответ — 200 с обновленной корзиной (`email` заполнен, `shipping_address` сохранен — проверено). Возможные коды: 200; 400 (невалидное тело); 404 `not_found` (`Cart with id 'null' not found`).

### 30. Позиции: добавление

`POST /store/carts/{id}/line-items` — тело `{ "variant_id": "variant_…", "quantity": 2 }`.

```bash
curl -X POST "http://localhost:9000/store/carts/cart_01M8EJM9QSQ571G9WXJFP228R1/line-items" \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY" -H "Content-Type: application/json" \
  --data-raw '{"variant_id":"variant_01M87JXH78C4ESGHPEMMCBHZWA","quantity":2}'
```

Пример ответа (200 OK, реальный): позиция с серверной ценой и пересчитанными totals корзины:

```json
{
  "cart": {
    "items": [
      { "id": "cali_01M8EJM9XD1RK1JFRBNQTYPM2B", "variant_id": "variant_01M87JXH78C4ESGHPEMMCBHZWA",
        "title": "Худи «Полярное»", "quantity": 2, "unit_price": 4590, "requires_shipping": true }
    ],
    "subtotal": 9180, "discount_total": 0, "shipping_total": 0, "tax_total": 0, "total": 9180
  }
}
```

`unit_price` (4590) равен `calculated_price.calculated_amount` каталога — цена назначается сервером.

> Особенность (проверено 27.11.2026): в **дефолтном** ответе суммы уровня позиции — `items[].subtotal`, `total`, `discount_total`, `adjustments` — равны `null`; заполнены только `quantity`, `unit_price` и totals корзины. Суммы позиции нужны только с явным параметром, например `?fields=+items.subtotal,+items.discount_total,+items.total,+items.adjustments` (проверено: `subtotal: 780, discount_total: 78, adjustments: [{code, amount}]`).

Возможные коды: 200; 400 `insufficient_inventory` (тело `{"code":"insufficient_inventory","type":"not_allowed","message":"Some variant does not have the required inventory"}` — проверено на варианте с нулевым остатком и при превышении доступного остатка); 400 `invalid_data` — посторонние поля (`unit_price` → `"Unrecognized fields: 'unit_price'"`), `quantity < 1` (сообщение `"Value for field 'quantity' too small, expected at least: '0'"` — отклоняет и `-1`, и `0`) или несуществующий вариант (`"Variants variant_… do not exist or belong to a product that is not published"` — проверено 27.11.2026).

### 31. Позиции: изменение количества

`POST /store/carts/{id}/line-items/{line_id}` — тело `{ "quantity": 3 }`. Ответ — 200 с обновленной корзиной (`total: 13770` при 3 × 4590 — проверено). Проверки наличия выполняются и здесь. Возможные коды: 200; 400 (`invalid_data`, `insufficient_inventory`); 404.

### 32. Позиции: удаление

`DELETE /store/carts/{id}/line-items/{line_id}` — ответ (200 OK, реальный):

```json
{ "id": "cali_01M8EJM9XD1RK1JFRBNQTYPM2B", "object": "line-item", "deleted": true,
  "parent": { "id": "cart_01M8EJM9QSQ571G9WXJFP228R1", "total": 0 } }
```

Корзина возвращается в поле `parent`. Возможные коды: 200; 404.

### 33. Промокоды

`POST /store/carts/{id}/promotions` — тело `{ "promo_codes": ["AUDIT10"] }` (массив). Снятие — `DELETE /store/carts/{id}/promotions` с тем же телом.

Проверено на живом промоушене (создан Admin API: `type: "standard"`, `application_method: {type: "percentage", value: 10, target_type: "items", allocation: "each", max_quantity: 5}`, `status: "active"` — `allocation: "each"` требует `max_quantity`, без него Admin API отвечает 400):

```json
{
  "cart": {
    "promotions": [{ "code": "AUDIT10", "status": "active" }],
    "items": [
      { "quantity": 2, "unit_price": 4590, "subtotal": 9180, "discount_total": 918, "total": 8262,
        "adjustments": [{ "code": "AUDIT10", "amount": 918 }] }
    ],
    "subtotal": 9180, "discount_total": 918, "total": 8262
  }
}
```

Особенности (проверено): несуществующий код → 400 `invalid_data` (`"The promotion code NO_SUCH_CODE is invalid"`); **`draft`-промоушен** принимается молча (200), но не привязывается и скидку не дает; снятие не примененного кода → 200 (идемпотентно).

### 34. Способы доставки: список

`GET /store/shipping-options?cart_id={cart_id}` — опции, доступные корзине: fulfillment set-ы складов канала продаж → service zone-ы, отфильтрованные по адресу (`country/province/city/postal`), правила опций и цены (Pricing Module, серверно).

С этапа 6.3 seed создает три демонстрационных способа (решение №42 в [PROGRESS.md](PROGRESS.md); провайдер всех — штатный `manual_manual`):

```json
{
  "shipping_options": [
    { "id": "so_01M87JXH3WV1Q4QVEMWDGANTAT", "name": "Стандартная доставка", "amount": 500,
      "provider_id": "manual_manual", "insufficient_inventory": false },
    { "id": "so_01M87JXH3WM9ZVK4ZR3YAXSZN4", "name": "Экспресс-доставка", "amount": 990,
      "provider_id": "manual_manual", "insufficient_inventory": false },
    { "id": "so_01M8KTG7YYQZAB5XDBV9QSTTKA", "name": "Самовывоз из магазина", "amount": 0,
      "provider_id": "manual_manual", "insufficient_inventory": false }
  ]
}
```

- **География**: «Стандартная» и «Экспресс» — зона «Россия» (гео-зона `country ru`); «Самовывоз» — зона «Москва» (гео-зона `city`, fulfillment set типа `pickup` того же склада): адрес с другим городом (например, «Казань») **исключает самовывоз из списка** (проверено; выбранная ранее опция при этом удаляется из корзины ядром). Страна адреса вне региона отвергается ядром при обновлении корзины (400 «Country with code … is not within region …»).
- **`amount`** — серверная рассчитанная цена опции для этой корзины. У «Стандартной доставки» к базовой цене 500 ₽ добавлена штатная **условная цена 0 ₽ при `item_total ≥ 5000 ₽`** (price rule на цене опции): ниже порога — 500, на пороге и выше — 0. Значения и порог редактируются в Medusa Admin (страница цен способа доставки) — [docs/shipping.md](shipping.md).
- **`insufficient_inventory`** — `true`, если у какого-то товара корзины нет доступного остатка на складе опции (совет витрине скрыть/пометить опцию).
- Опции без рассчитанной цены (нет цены для региона/валюты корзины) в ответ не попадают.

Возможные коды: 200; 400.

### 35. Способ доставки корзины

`POST /store/carts/{id}/shipping-methods` — тело `{ "option_id": "so_…" }`. Ответ — 200 с пересчитанными totals (`shipping_total: 500`, `total` вырос на сумму доставки — проверено). Возможные коды: 200; 400; 404.

Фактическое поведение (этап 6.3, проверено):

- **Сумма всегда серверная**: берется из `calculated_price` опции на момент запроса; поле `amount` в теле игнорируется (запрос с `amount: 1` создает метод с серверной ценой 500 — подмена невозможна). При изменении состава корзины сумма выбранного метода пересчитывается ядром (в т.ч. потеря права на бесплатную доставку: 0 → 500).
- **Один метод на shipping profile**: выбор опции того же профиля (все демо-опции используют профиль по умолчанию) заменяет существующий метод — переключение «курьер → самовывоз» оставляет в корзине ровно один метод.
- **Опция перепроверяется серверно**: гео-зона адреса, правила опции (`enabled_in_store`, `is_return`), связь с регионом и профилем. Невалидная опция → 400 `invalid_data` «Shipping Options are invalid for cart.».
- **Смена адреса корзины** повторно валидирует выбранные методы: метод, чья зона перестала соответствовать адресу (например, самовывоз при переезде в другой город), **удаляется ядром** — покупатель выбирает способ заново (complete без доставки → 400 «No shipping method selected…»).

### 36. Пересчет налогов

`POST /store/carts/{id}/taxes` — принудительный пересчет налоговых ставок корзины (тело `{}`); актуален для регионов с настроенными tax rates. Для завершенной корзины — 400 (`"Cart … is already completed"`). Возможные коды: 200; 400.

### 37. Платежные коллекции и сессии

Доступные провайдеры региона: `GET /store/payment-providers?region_id={region_id}` — с этапа 6.2 seed связывает с регионом демонстрационные способы оплаты: `pp_cod_cash` (оплата при получении — все окружения) и `pp_demo_online` (тестовая фиктивная онлайн-оплата — только development/test; в production не регистрируется и блокируется guard-ом); служебный `pp_system_default` покупателю **не предлагается** (используется внутренними операциями ядра). Полный перечень зарегистрированных провайдеров — `GET /admin/payments/payment-providers` (маршрут 54).

Выбор способа: при создании сессии укажите `provider_id` из списка региона; для `pp_demo_online` исход задается полем `data.outcome` (`success|decline|pending`, по умолчанию `success` — детали и webhook-подтверждение в [docs/payments.md](payments.md)). Выбор провайдера, не связанного с регионом, → 400 «Payment provider … is not enabled in the cart's region …» (в т.ч. `pp_system_default`); в production Store-маршрут дополнительно блокирует фиктивные провайдеры (400 `not_allowed`, guard этапа 6.2 — внутренние workflows и mark-as-paid не затрагиваются).

Создание collection для корзины (явное; авто-создания при добавлении доставки нет — проверено):

```bash
curl -X POST "http://localhost:9000/store/payment-collections" \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY" -H "Content-Type: application/json" \
  --data-raw '{"cart_id":"cart_01M8EJPQ4RNBYM7WSJTPMCY6D5"}'
```

Ответ (200): `{"payment_collection":{"id":"pay_col_01M8EJNQ74V9EQDZ4HVDTME4YY","currency_code":"rub","amount":9680,"payment_sessions":[]}}` — `amount` равен `total` корзины на момент создания.

Сессия: `POST /store/payment-collections/{id}/payment-sessions` — тело `{ "provider_id": "pp_cod_cash" }` (или `"pp_demo_online"`; исход демо-онлайна задается полем `data.outcome` — `success|decline|pending`, [docs/payments.md](payments.md)):

```json
{ "payment_collection": { "id": "pay_col_…", "amount": 9680,
  "payment_sessions": [ { "id": "payses_01M8EJNQ8HN1JC1MSCQJC048SR", "provider_id": "pp_cod_cash", "status": "pending", "amount": 9680 } ] } }
```

Ограничения 2.23 (проверено): маршрутов `GET /store/payment-collections/{id}` и авторизации сессии (`…/payment-sessions/{id}/authorize`) в Store API **нет** (404); состояние collection читается через корзину (`GET /store/carts/{id}?fields=+payment_collection,*payment_collection.payment_sessions`); авторизация выбранного провайдера происходит при завершении корзины (COD и demo-success → `authorized`, demo-pending → заказ `awaiting` с подтверждением webhook-ом). Обновление данных сессии: `POST /store/payment-collections/{id}/payment-sessions/{session_id}` — тело `{ "client_data": { … } }` (произвольный клиентский record — провайдер не должен доверять его содержимому). Аудит 6.1 добавил: провайдер обязан быть связан с регионом (`Payment provider … is not enabled in the cart's region …` — 400), а замена сессии после авторизации/платежа запрещена («Payment session … can't be replaced because it has an authorized or captured payment» — 400). Жизненный цикл capture/refund/cancel/mark-as-paid/webhook — [раздел «Платежи: Admin API и webhook»](#платежи-admin-api-и-webhook-штатный-аудит-этапа-61).

**Доступ (этап 5.3.1)**: ядро 2.23 не проверяет владельца на этих маршрутах — защита обеспечена middleware `payment-access.ts` на штатных маршрутах. Право на платежную коллекцию наследуется от права на её корзину (link `cart_payment_collection`, Query API): коллекция гостевой корзины (владелец `null`/`has_account:false`) работает по гостевой модели Medusa (id = секрет); коллекция авторизованной корзины — **только владелец**: посторонний покупатель и неавторизованный запрос получают контролируемый **404** (для создания — `Cart with id … not found`, для сессий — `Payment collection with id … was not found` — штатные форматы, без раскрытия суммы). Знание `payment_collection_id`/`payment_session_id` права не дает: сессии адресуются через id коллекции, а право определяется состоянием корзины. После claim коллекция наследует защиту владельца; конкурентный claim постоянного обхода не дает (stateless-проверка на каждом запросе). Admin API, внутренние workflows ядра (complete) и будущие webhook-маршруты провайдеров не затрагиваются.

Возможные коды: 200; 400; 404 (нет права / не существует).

### 38. Завершение корзины (complete)

`POST /store/carts/{id}/complete` — тело `{}`. Ответ — заказ:

```json
{
  "type": "order",
  "order": {
    "id": "order_01M8EJNQB9XP37Q8FZKZ8SCECY",
    "display_id": 1,
    "status": "pending",
    "email": "guest@example.com",
    "currency_code": "rub",
    "subtotal": 9680, "discount_total": 0, "shipping_total": 500, "tax_total": 0, "total": 9680,
    "items": [ { "title": "Худи «Полярное»", "quantity": 2, "unit_price": 4590, "subtotal": 9180, "total": 9180 } ]
  }
}
```

Со скидкой (реальный заказ с промокодом AUDIT10 и экспресс-доставкой): `subtotal: 10170` (9180 + 990), `discount_total: 918`, `shipping_total: 990`, `total: 9252` — все суммы серверные.

> `customer_id` в Store API-ответах заказа (complete и `GET /store/orders/:id`) **отсутствует вовсе** (проверено 27.11.2026). Гостевому заказу Medusa автоматически создает неявную запись customer с `has_account: false` и email гостя: связь видна только в Admin API (`GET /admin/orders/:id?fields=+customer_id` — в дефолтном ответе Admin API это поле тоже отсутствует).

Серверные требования (проверено изоляцией): payment collection с сессией; способ доставки, если позиции `requires_shipping` (без них — 400). **Email сервером не требуется** — заказ создается и без него (проверено, display_id 3); сбор email — ответственность витрины.

**Повторное завершение той же корзины идемпотентно (проверено 27.11.2026, уточнение аудита 4.1):** `completeCartWorkflow` возвращает **200 с тем же заказом** (`{"type":"order","order":{"id": <тот же>}}`) — дублирующий заказ не создается (`GET /admin/orders?id=…` count остается 1). Ранее здесь ошибочно указывался 400.

**Серверная сериализация завершения (этап 4.5, 27.11.2026):** маршрут защищен межпроцессной блокировкой по `cart_id` — транзакционный advisory-лок PostgreSQL через штатный Locking Module (провайдер `locking-postgres`), middleware `backend/src/api/middlewares/cart-completion.ts` на самом штатном маршруте. Блокировка охватывает весь запрос (проверку состояния корзины, выполнение workflow, коммит) и гарантированно освобождается (транзакционный лок снимается PostgreSQL при коммите/откате/обрыве соединения). Два одновременных complete одной корзины создают **ровно один заказ** (второй запрос дожидается и получает существующий); разные корзины оформляются параллельно. Блокировка не обходима прямым вызовом Store API. Покрыто регрессионным тестом (`store-cart-checkout.spec.ts`, Promise.allSettled).

Возможные коды: 200 (`{"type":"order"}` — в том числе при повторном и одновременном complete); 409 `conflict` «Cart is already being completed by another request» — блокировка той же корзины занята дольше 30 с (незавершающееся оформление); **404 — с этапа 5.2.1 для чужой авторизованной корзины** (middleware cart-access); 400 `invalid_data`: `"Payment collection has not been initiated for cart"` / `"Payment sessions are required to complete cart"` / `"No shipping method selected but the cart contains items that require shipping."`.

### 39. Заказ по ID

`GET /store/orders/{id}` — чтение заказа по id. **С этапа 5.2.1 маршрут защищен серверной проверкой права доступа** (ранее — «непредсказуемый id» без авторизации, аудит 5.1):

- авторизованный покупатель — только собственные заказы (посторонним и неавторизованным — 404);
- гостевой заказ — только по подтвержденному праву: заголовок `x-cart-id` с id корзины, из которой заказ оформлен (связь order↔cart создает ядро при complete, проверяется штатным Query API):
```bash
curl "http://localhost:9000/store/orders/order_01M8…" \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY" \
  -H "x-cart-id: cart_01M8…"   # право доступа гостя (из httpOnly-cookie витрины)
```
- любой отказ — контролируемый **404** `not_found` (`"Order with id: … was not found"`), неотличимый от несуществующего заказа: не раскрывает ни существование, ни персональные данные.

Ответ (200, сокращено): `{"order":{"id":"…","status":"pending","payment_status":"authorized","summary":{"paid_total":0,…}}}` — `payment_status` доступен прямо в Store API-ответе (`authorized` для `pp_system_default`; дополнительно подтверждено через Admin API). Возможные коды: 200; 404 (нет права/не существует).

> **Санитизация relation `fulfillments` (этап 6.5):** при `fields=+fulfillments` (маршруты 39 и 45) ядро 2.23 раскрывало внутренние поля отгрузок (`data` провайдера, `location_id`, `created_by`/`marked_shipped_by`, `provider_id`, `metadata` — живая проба 29.11.2026). Middleware `order-fulfillment-sanitize.ts` на штатных Store-маршрутах заказа вырезает из каждого fulfillment все поля, кроме разрешенных покупателю: `id`, `created_at`, `packed_at`, `shipped_at`, `delivered_at`, `canceled_at`, `requires_shipping` (allowlist — будущие внутренние поля ядра скрываются автоматически). Трек-номера и товары отгрузок доставляет маршрут 64.

> **Уточнение аудита 6.1:** `payment_status` отсутствует в ответе `POST /store/carts/:id/complete` (маршрут 38) — статус платежа читается этим маршрутом. Возможные значения и их эволюция (authorized → partially_captured → captured → partially_refunded → refunded; canceled; awaiting) — [раздел «Платежи: Admin API и webhook»](#платежи-admin-api-и-webhook-штатный-аудит-этапа-61). Перенос заказа покупателю — [маршрут 53](#53-перенос-гостевого-заказа-transfer).

### Безопасность корзины и заказов (проверено)

| Проверка | Результат |
|---|---|
| Любой `/store/*` без publishable key | 400 `not_allowed` |
| Подмена цены (`unit_price` в payload) | 400 `invalid_data` «Unrecognized fields» — цена назначается только сервером |
| Отрицательное/нулевое количество | 400 `invalid_data` |
| Вариант с нулевым остатком | 400 `insufficient_inventory` |
| Доступ к чужой корзине/гостевому заказу | Гостевая корзина и гостевой заказ адресуются непредсказуемыми id (`cart_…`/`order_…`, ULID) — модель Medusa для гостей; **с этапа 5.2.1 авторизованная корзина (владелец `has_account: true`) доступна только владельцу** (чтение/изменение/complete/claim чужой — 404), **гостевой заказ — по подтвержденному праву** `x-cart-id` (см. маршруты 39/50/52); id не должен раскрываться третьим сторонам (хранение id на витрине — этапы 9–10) |
| ~~Маршруты платежных коллекций (37)~~ | **Устранено этапом 5.3.1** (ранее — находка 5.3, upstream): `POST /store/payment-collections` и payment-sessions не проверяли владельца корзины; теперь право на коллекцию наследуется от права на её корзину (middleware `payment-access.ts`, link `cart_payment_collection`): гостевая корзина — по гостевой модели Medusa, авторизованная — только владелец (посторонним/неавторизованным — 404 без раскрытия суммы), после claim защита наследуется, конкурентный claim обхода не дает |
| Итоги, скидки, наличие | Вычисляются только сервером |

---

## Авторизация и покупатели (аудит этапа 5)

Все маршруты раздела — **штатные Auth API и Store API Medusa 2.23.0**; собственных маршрутов этап не создает. Проверено реальными HTTP-запросами на живом окружении (подэтап 5.1, 27.11.2026): полный цикл регистрации → входа → профиля → адресов → привязки корзины → заказа → истории; сессии и JWT; сброс/смена пароля; перенос гостевого заказа; негативные и межпользовательские сценарии безопасности. Результаты аудита — [PROGRESS.md](PROGRESS.md). **Практическое руководство разработчика — [docs/auth.md](auth.md)** (архитектура, жизненный цикл токенов, примеры, контракты composables этапа 9).

Ключевые свойства (проверено фактически):

- **Два способа авторизации**: JWT (заголовок `Authorization: Bearer <jwt>`, срок действия по умолчанию **24 ч**) и **session cookie** (`connect.sid`, HttpOnly, создается обменом JWT в `POST /auth/session`). Оба принимаются всеми маршрутами покупателя (`/store/customers/*`, `GET /store/orders`, `POST /store/carts/:id/customer`).
- **Регистрация — два шага**: сначала auth identity (`/auth/customer/emailpass/register`), затем профиль покупателя (`POST /store/customers`) по выданному «actorless» JWT.
- **Маршруты `/auth/*` не требуют publishable API key** (проверено) — ключ обязателен только для `/store/*`.
- **Выход отзывает только сессию**: JWT — stateless, действует до истечения (проверено: после `DELETE /auth/session` JWT продолжает работать).
- **Гостевые заказы не наследуются** при регистрации покупателя с тем же email — заказ виден в истории только после штатного transfer (маршрут 53).
- **Список заказов серверно фильтруется по покупателю** (`customer_id` из auth context) — требование приемки 4.4 выполняется штатно.
- **Rate limiting (этап 5.2.2)**: вход, регистрация, сброс и смена пароля, запрос переноса заказа лимитируются серверно (429 + `Retry-After`; детали и значения — [docs/configuration.md](configuration.md), механизм — решение №38 в [PROGRESS.md](PROGRESS.md)). Лимит применяется до аутентификации и одинаков для существующих/несуществующих email — перечисление аккаунтов невозможно. Штатных блокировок нет: 429 — всегда временный (окно истекает само).

### 40. Регистрация покупателя: auth identity

| | |
|---|---|
| **Назначение** | Создание учетных данных (email+пароль) покупателя; первый шаг регистрации |
| **Метод** | `POST` |
| **URL** | `/auth/customer/emailpass/register` |
| **Принадлежность** | Medusa Auth API |
| **Авторизация** | Не требуется (publishable key не нужен) |

Тело: `{ "email": "<уникальный email>", "password": "<пароль>" }`.

```bash
curl -X POST "http://localhost:9000/auth/customer/emailpass/register" \
  -H "Content-Type: application/json" \
  --data-raw '{"email":"customer@example.com","password":"<пароль>"}'
```

```json
HTTP 200
{ "token": "<jwt>" }
```

Возможные коды: 200; **401** `unauthorized` `"Identity with email already exists"` — повторная регистрация существующего email (проверено); **429** `rate_limited` — превышен лимит попыток (IP 30/60 с, email 5/ч; этап 5.2.2). Штатная семантика ядра: повторный register с тем же email **и тем же паролем** до создания профиля идемпотентно возвращает существующую identity (resume-режим); **после создания профиля** — 401 при любом пароле. Выданный токен — actorless JWT: он создает профиль (маршрут 41), но **не авторизует покупателя** в маршрутах `/store/customers/*` (`GET /store/customers/me` с ним → 401 — авторизация только после входа, маршрут 42).

### 41. Регистрация покупателя: профиль

| | |
|---|---|
| **Назначение** | Создание customer profile и привязка его к auth identity (второй шаг регистрации) |
| **Метод** | `POST` |
| **URL** | `/store/customers` |
| **Авторизация** | Publishable API key + `Authorization: Bearer <actorless JWT с шага 40>` |

Тело: `{ "email": "<тот же email>", "first_name": "...", "last_name": "...", "phone": "..." (опционально) }`.

```bash
curl -X POST "http://localhost:9000/store/customers" \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY" \
  -H "Authorization: Bearer <jwt>" -H "Content-Type: application/json" \
  --data-raw '{"email":"customer@example.com","first_name":"Анна","last_name":"Иванова"}'
```

```json
HTTP 200
{ "customer": { "id": "cus_01M8EQSDRMVA3C…", "email": "customer@example.com",
  "first_name": "Анна", "last_name": "Иванова", "phone": null,
  "has_account": true, "addresses": [], "metadata": null } }
```

Возможные коды: 200; **401** без токена (`{"message":"Unauthorized"}` — анонимное создание профиля невозможно, проверено); **422** `duplicate_error` `"Customer with this email already has an account"` — повторное создание профиля с тем же email (проверено).

### 42. Вход (JWT)

| | |
|---|---|
| **Назначение** | Аутентификация покупателя, получение JWT |
| **Метод** | `POST` |
| **URL** | `/auth/customer/emailpass` |
| **Авторизация** | Не требуется |

Тело: `{ "email": "...", "password": "..." }`. Ответ: `{ "token": "<jwt>" }` — JWT с `actor_type: "customer"` и `actor_id` (срок действия по умолчанию 24 ч — `jwtExpiresIn`, проверено по payload).

Возможные коды: 200; **401** `unauthorized` `"Invalid email or password"` — и для неверного пароля, и для несуществующего email (одинаковый ответ — **перечисление email через вход невозможно**, проверено); **429** `rate_limited` + `Retry-After` — превышен лимит попыток (этап 5.2.2: по IP 30/60 с, по email 5/15 мин; счетчик единый для любых email).

### 43. Сессия: обмен токена и выход

`POST /auth/session` с заголовком `Authorization: Bearer <jwt>` — обмен JWT на session cookie (для витрин, предпочитающих cookie; JWT при этом клиент больше не хранит):

```bash
curl -i -X POST "http://localhost:9000/auth/session" \
  -H "Authorization: Bearer <jwt>"
```

```text
HTTP 200
Set-Cookie: connect.sid=<opaque>; Path=/; HttpOnly
{"jwtExpiresIn": 86400}
```

Дальнейшие запросы идентифицируют покупателя cookie `connect.sid` (проверено: `GET /store/customers/me` с cookie без Bearer → 200). Без Bearer → 401.

`DELETE /auth/session` (с cookie) — **выход**: сессия отзывается, тот же cookie далее → 401 (проверено). JWT при этом остается действующим до истечения срока (stateless; проверено) — вышедший по сессии клиент с сохраненным JWT продолжает доступ.

### 44. Обновление JWT

`POST /auth/token/refresh` — выпуск нового JWT по действующему Bearer или session cookie → 200 `{ "token": "<новый jwt>" }` (проверено). С истекшим токеном → 401.

### 45. Сброс пароля: запрос токена

| | |
|---|---|
| **Метод** | `POST` |
| **URL** | `/auth/customer/emailpass/reset-password` |
| **Авторизация** | Не требуется |

Тело: `{ "identifier": "<email>" }`. Ответ — **201 без тела** для существующего и несуществующего email **одинаково** (перечисление email невозможно, проверено). Одноразовый reset-токен (TTL **15 минут**, `purpose: "reset"`, jti, атомарное поглощение при использовании — по исходникам 2.23) генерируется workflow и публикуется **событием `auth.password_reset`** (фактическое имя 2.23, подтверждено live-probe; имя `auth.password_reset_token_generated` из старых версий в 2.23 не эмитится). С этапа 5.2.3 токен доставляется письмом через штатный Notification Module (провайдер `notification-smtp`, шаблон `customer-password-reset`, ссылка `/reset-password?token=…&email=…`) — для существующих identity; несуществующий email события не порождает, письма нет. Архитектура — [docs/notifications.md](notifications.md). Возможные коды: 201; **429** `rate_limited` — превышен лимит (IP 30/60 с, identifier 3/ч — этап 5.2.2, одинаково для любых email).

### 46. Смена пароля

| | |
|---|---|
| **Метод** | `POST` |
| **URL** | `/auth/customer/emailpass/update` |
| **Авторизация** | Bearer **reset-токен** из шага 45 (не обычный JWT) |

Тело: `{ "password": "<новый пароль>" }` → 200 `{ "success": true }`. Обычный JWT (вход/refresh) отклоняется: **401** `"Invalid token"` (проверено) — маршрут принимает только токены `purpose: "reset"` с jti; токен одноразовый. Возможные коды: 200; 401; **429** `rate_limited` — превышен IP-лимит 30/60 с (этап 5.2.2).

### 47. Текущий покупатель

| | |
|---|---|
| **Метод** | `GET` |
| **URL** | `/store/customers/me` |
| **Авторизация** | Publishable API key + Bearer JWT или session cookie |

```json
HTTP 200
{ "customer": { "id": "cus_…", "email": "…", "company_name": null, "first_name": "…",
  "last_name": "…", "phone": "…", "metadata": null, "has_account": true,
  "addresses": [ … ], "created_at": "…", "updated_at": "…" } }
```

Дефолтные поля 2.23 (проверено): `id`, `email`, `company_name`, `first_name`, `last_name`, `phone`, `metadata`, `has_account`, `addresses[]` (полные объекты адресов с флагами `is_default_shipping`/`is_default_billing`). Поля `default_shipping_address_id`/`default_billing_address_id` в Store API-ответе **не возвращаются даже с явным `fields`** (проверено) — дефолты читаются по флагам адресов. Без авторизации → **401** `{"message":"Unauthorized"}`; с недействительным токеном → 401.

### 48. Изменение профиля

`POST /store/customers/me` — тело: частичное `{ first_name, last_name, phone, company_name, metadata }` → 200 с обновленным `customer` (проверено: имя/телефон сохраняются). **Email этим маршрутом не меняется**: поле `email` в теле отвергается валидатором ядра — 400 `invalid_data` «Unrecognized fields: 'email'» (проверено 5.3; email профиля идентифицирует transfer-семантику и историю заказов). Валюта покупателя маршрутом также не меняется.

### 49. Адреса покупателя

Все маршруты требуют publishable key + авторизацию покупателя. Дефолты доставки/выставления счета задаются флагами `is_default_shipping` / `is_default_billing` при создании.

**Создание** — `POST /store/customers/me/addresses`:

```bash
curl -X POST "http://localhost:9000/store/customers/me/addresses" \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY" \
  -H "Authorization: Bearer $JWT" -H "Content-Type: application/json" \
  --data-raw '{"first_name":"Анна","last_name":"Иванова","address_1":"ул. Тестовая, 5","city":"Москва","country_code":"ru","postal_code":"101000","is_default_shipping":true}'
```

Ответ — **200 с объектом `customer`** (не `address` — проверено): созданный адрес доступен в `customer.addresses[]`, дефолты — по флагам. Тело адреса: `first_name`, `last_name`, `company`, `address_1`, `address_2`, `city`, `province`, `postal_code`, `country_code`, `phone`, `metadata`, `is_default_shipping`, `is_default_billing`.

**Список** — `GET /store/customers/me/addresses` → 200 `{ "addresses": [...], "count": 2, "offset": 0, "limit": ... }` (только свои — фильтр по `customer_id` из auth context).

**Один адрес** — `GET /store/customers/me/addresses/{address_id}` → 200 `{ "address": { "id": "cuaddr_…", "city": "…", "is_default_shipping": true, … } }`; **чужой адрес (другого покупателя) → 404** `not_found` (проверено).

**Изменение** — `POST /store/customers/me/addresses/{address_id}` — частичное тело → 200 `{ "customer": … }` (проверено: город/индекс обновились).

**Удаление** — `DELETE /store/customers/me/addresses/{address_id}` → 200:

```json
{ "id": "<customer_id>", "object": "address", "deleted": true, "parent": { "customer": … } }
```

Возможные коды: 200; 404 (несуществующий/чужой адрес).

### 50. Привязка корзины к покупателю (claim)

| | |
|---|---|
| **Назначение** | Перенос гостевой корзины (с позициями) авторизованному покупателю — например, гость собрал корзину, затем вошел |
| **Метод** | `POST` |
| **URL** | `/store/carts/{id}/customer` |
| **Авторизация** | Publishable API key + Bearer JWT или session cookie |

```bash
curl -X POST "http://localhost:9000/store/carts/cart_01M8…/customer" \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY" \
  -H "Authorization: Bearer $JWT" -H "Content-Type: application/json" --data-raw '{}'
```

```json
HTTP 200
{ "cart": { "id": "cart_01M8…", "customer_id": "cus_01M8EQSDRMVA…",
  "email": "customer@example.com", "items": [ …позиции сохранены… ] } }
```

Проверено: позиции и итоги **сохраняются** после claim; повторный claim тем же покупателем — 200 (идемпотентно). **Корзина, созданная под авторизацией, привязывается автоматически** (`POST /store/carts` с Bearer подставляет `customer_id` из auth context — проверено); для корзин, созданных до входа, нужен явный claim. Несколько корзин одного покупателя сосуществуют без ограничений (проверено).

**С этапа 5.2.1 claim защищен серверно** (`backend/src/api/middlewares/cart-access.ts`): привязать можно гостевую корзину (без владельца или с неявным покупателем `has_account: false`, которого ядро назначает при установке email) или свою собственную; присвоение чужой авторизованной корзины — 404. Проверка выполняется под тем же advisory-локом, что и complete (4.5), и повторяется после захвата: конкурентные claim/claim и claim/complete одной корзины сериализуются, победитель фиксирует владельца в транзакции workflow — конкурент получает 404; повторный claim своей корзины идемпотентен. Обход прямым вызовом Store API невозможен — middleware стоит на штатном маршруте.

### 51. История заказов покупателя

| | |
|---|---|
| **Метод** | `GET` |
| **URL** | `/store/orders` |
| **Авторизация** | Publishable API key + Bearer JWT или session cookie (**обязательна**) |

```json
HTTP 200
{ "orders": [ { "id": "order_…", "display_id": 33, "status": "pending",
  "email": "customer@example.com", "total": 5090, "currency_code": "rub", … } ],
  "count": 1, "offset": 0, "limit": 50 }
```

Список **с сервера фильтруется по `customer_id` из auth context** (требование приемки 4.4; проверено: покупатель B не видит заказы A; свежезарегистрированный покупатель с email гостевого заказа видит `count: 0`). Без авторизации → **401** `{"message":"Unauthorized"}`. Query: `limit`/`offset`, `fields`.

### 52. Заказ по ID и авторизованные заказы

`GET /store/orders/{id}` — **с этапа 5.2.1 доступ защищен серверной проверкой права** (реализация — [маршрут 39](#39-заказ-по-id) и официальный гайд Medusa «Restrict Order Retrieval»; middleware `order-access.ts` на штатном маршруте):

| Кто | Доступ |
|---|---|
| Владелец (Bearer/сессия) | 200 — свой заказ |
| Посторонний авторизованный покупатель | **404** (контролируемый отказ без раскрытия) |
| Неавторизованный запрос | **404** — голый order_id больше не авторизация |
| Гость с заголовком `x-cart-id` (корзина этого заказа) | 200 — подтвержденное право possession-типа |
| Заказ зарегистрированного покупателя + `x-cart-id` | **404** — proof открывает только гостевые заказы |

Заказ, оформленный авторизованным покупателем (claim → complete), в Store API-ответах не отличается от гостевого: `customer_id` не экспонируется; принадлежность видна через список (51) и Admin API (`fields=+customer_id`).

### 53. Перенос гостевого заказа (transfer)

Штатный механизм связывания ранее оформленных гостевых заказов с зарегистрированным покупателем. **С этапа 5.2.1 инициатор request/cancel проверяется серверно** (middleware `order-access.ts`): допустим только покупатель, чей email совпадает с email заказа (легитимная семантика Medusa «оформил гостем со своим email — забираю в аккаунт»); посторонний получает тот же 404, что и для несуществующего заказа, — ответ с полными данными заказа уходит только легитимному инициатору (закрывает утечку из аудита 5.1):

- `POST /store/orders/{id}/transfer/request` (Bearer покупателя; тело `{ "description": "..." (опц.), "update_order_email": bool (опц.) }`) → **200** `{ "order": … }`. Создает order change типа `transfer` (статус `requested`, токен-UUID внутри change-action), публикует событие `order.transfer_requested`; с этапа 5.2.3 токен доставляется **письмом на email заказа** через штатный Notification Module (провайдер `notification-smtp`, шаблон `order-transfer-request`, ссылка `/account/order-transfer?token=…&order_id=…` — см. [docs/notifications.md](notifications.md)); в API-ответе request токена нет (только письмо). Повторный request до завершения → **400** `invalid_data` `"Order (…) already has an active transfer request"` (проверено). **429** `rate_limited` — превышен лимит попыток (IP 30/60 с, покупатель 10/ч — этап 5.2.2).
- `POST /store/orders/{id}/transfer/cancel` (Bearer инициатора) → 200 — отменяет transfer change (проверено).
- `POST /store/orders/{id}/transfer/accept` — **без авторизации**, тело `{ "token": "<из письма>" }`; неверный токен → **400** `not_allowed` `"Invalid token."` (проверено).
- `POST /store/orders/{id}/transfer/decline` — аналогично, по токену.

**После accept доступ меняется (проверено 5.3)**: заказ принадлежит зарегистрированному покупателю — читается владельцем по JWT/сессии, а **гостевой proof `x-cart-id` больше не открывает заказ** (404, как и для любого заказа зарегистрированного покупателя); посторонний авторизованный — 404. До transfer (включая после регистрации с тем же email) proof продолжает работать. Токен подтверждения хранится в order change action (`details.token`, дублируется Admin API `GET /admin/orders/:id/changes`) и доставляется письмом на email заказа; одноразовый (повторный accept → 400).

### Безопасность авторизации и покупателей (проверено)

| Проверка | Результат |
|---|---|
| `GET /store/orders` без авторизации | **401** — история заказов требует JWT/сессию |
| Заказы покупателя A в списке покупателя B | **Отсутствуют** — серверный фильтр по `customer_id` из auth context |
| Профиль/адрес покупателя A из-под B | **Недоступны**: `/store/customers/me` всегда возвращает только себя; чужой `address_id` → 404 (чтение/изменение/удаление) |
| Email профиля через `POST /store/customers/me` | **Не меняется**: поле `email` → 400 `invalid_data` «Unrecognized fields» (валидатор ядра) |
| Actorless JWT регистрации на маршрутах покупателя | **401** — токен шага регистрации создает профиль, но не авторизует (`me` требует входа) |
| `GET /store/orders/:id` (чужой/без права доступа) | **404** с этапа 5.2.1: владелец — по авторизации, гость — по `x-cart-id` (маршрут 39/52); отказ неотличим от несуществующего заказа |
| `GET /store/orders/:id/tracking` (чужой/без права доступа) | **404** — тот же guard 5.2.1 и тот же контракт отказа, что у чтения заказа (маршрут 64, этап 6.4.1); знание fulfillment_id права не дает; внутренние данные отгрузок (data провайдера, location_id, себестоимость) не раскрываются |
| Гостевой заказ после transfer accept | **Proof `x-cart-id` закрывается** (404) — заказ зарегистрированного покупателя читает только владелец (5.3) |
| Claim чужой корзины (`POST /store/carts/:id/customer`) | **404** с этапа 5.2.1: привязать можно гостевую или свою корзину; проверка под advisory-локом (конкурентные claim/claim, claim/complete сериализуются) |
| Чтение/изменение/complete чужой авторизованной корзины | **404** с этапа 5.2.1 на всех маршрутах `/store/carts/:id*` (middleware `cart-access.ts`) |
| Конкурентное изменение корзины во время claim | Владелец фиксируется атомарно, существующие позиции **не теряются**; изменение после фиксации владельца — 404 guard-а (5.3) |
| `transfer/request` чужого заказа | **404** с этапа 5.2.1 — инициатор только с email заказа; ответ с данными только легитимному |
| Customer JWT → `/admin/*` | **401** — разграничение акторов |
| Admin JWT → `/store/customers/me` | **401** — admin-токен не является customer-актором |
| Искаженный/недействительный JWT | **401** `{"message":"Unauthorized"}` |
| Перебор паролей (5×неверный вход) | **429 `rate_limited` + `Retry-After` с 6-й попытки** (этап 5.2.2: лимит email 5/15 мин, IP 30/60 с; 5×401 до лимита — как в аудите 5.1); лимит применяется до аутентификации, одинаков для любых email — перечисление невозможно; блокировка временная (окно истекает само), аккаунт не блокируется навсегда |
| Перечисление email (вход / сброс пароля) | **Невозможно**: одинаковые ответы 401 (вход) и 201 (сброс) для существующих/несуществующих email |
| Выход (`DELETE /auth/session`) | Отзывает **сессию**; JWT остается действующим до истечения (stateless) |
| Смена пароля | Только по одноразовому reset-токену (TTL 15 мин, атомарное поглощение); обычный JWT → 401 |

---

## Nuxt Server API

Публичный Commerce Client обращается к Medusa напрямую. Этап 9 добавляет ограниченный Nitro BFF для операций текущей пользовательской сессии; произвольного HTTP proxy нет. `/api/health` сохранен.

### 104. Commerce BFF — текущая сессия покупателя (этап 9)

Реализация: `storefront/server/api/commerce/[...path].ts`. Ниже перечислены разрешенные операции, а не wildcard-проксирование пути. JWT/cart_id/payment collection/session ID сервер получает из sealed HttpOnly cookie `starter_session`; клиент не задает их. Секрет — приватный `NUXT_SESSION_PASSWORD` в корневом `.env`. Cookie: HttpOnly, SameSite=Lax, Secure при HTTPS siteUrl, TTL 24 ч; заголовок сессии H3 отключен. Новые cookies SSR BFF-клиент переносит в внешний ответ, credentials в SSR payload не сериализуются. Необходим перезапуск storefront с новым env после генерации секрета.

Все ответы: `Cache-Control: private, no-store`, `Vary: Cookie`. Мутации — JSON и Origin, точно совпадающий с origin `NUXT_PUBLIC_SITE_URL`; неверный origin → 403, не-JSON → 415. Неизвестные поля тела → 400; неизвестная операция → 404. Ошибки Medusa нормализованы в безопасный `CommerceErrorData` внутри `data`; cart/payment IDs удаляются и из текста ошибок. Отсутствие секрета сессии → 503. Backend guards сохраняются; BFF не заменяет проверку владельца.

| Метод и путь `/api/commerce/…` | JSON/query | Ответ / существующий upstream |
|---|---|---|
| GET `session` | — | `{customer: CustomerView|null}`, `/store/customers/me` для вошедшего |
| POST `auth/login` | email, password | `{customer}`; `/auth/customer/emailpass`; JWT остается в cookie |
| POST `auth/register` | email, password, first_name?, last_name?, phone? | Два штатных шага регистрации + login; повтор после незавершенного profile-step разрешается через проверку пароля, не через доверие к email |
| POST `auth/logout` | `{}` | `{customer:null}`, очищает BFF-сессию; stateless JWT Medusa не отзывается |
| POST `auth/refresh` | `{}` | `/auth/token/refresh`, обновляет JWT server-side, `{customer}` |
| POST `auth/password-reset` | email | `/auth/customer/emailpass/reset-password`, `{success:true}` для существующего и неизвестного email. BFF использует native `Accept: text/plain` для пустого upstream HTTP201; клиентский контракт не меняется |
| POST `auth/password-update` | token, password | `/auth/customer/emailpass/update` с reset Bearer server-side, `{success:true}` |
| GET/POST `customer` | POST: first_name?, last_name?, phone? | `/store/customers/me`, `{customer}`; требуется вход |
| GET `customer/addresses[/:id]` | — | `{addresses}` текущего покупателя; публичная проекция |
| POST `customer/addresses[/:id]` | Штатные поля адреса/дефолтов | create/update через `/store/customers/me/addresses*`, `{customer}` |
| DELETE `customer/addresses/:id` | `{}` | Штатное удаление своего адреса, `{customer}` |
| GET `cart` | — | `{cart:CartView|null}`; GET не создает корзину |
| POST `cart/create` | region_id?, email? | Создает при отсутствии, иначе возвращает текущую корзину; `{cart}` |
| POST `cart` | region_id?, email?, shipping_address?, billing_address?, locale? | Штатное обновление текущей корзины, `{cart}` |
| POST `cart/items` | variant_id, quantity, metadata? | Штатное добавление позиции, `{cart}` |
| POST/DELETE `cart/items/:id` | POST quantity, metadata?; DELETE `{}` | Обновление/удаление позиции текущей корзины, `{cart}` |
| POST/DELETE `cart/promotions` | promo_codes: string[] | Штатное применение/удаление кодов, `{cart}` |
| POST `cart/claim` / `cart/taxes` | `{}` | Штатный claim (вход обязателен) / пересчет налогов, `{cart}` |
| GET `shipping` | — | Доступные `/store/shipping-options` с server-side cart_id; без корзины — пустой список |
| POST `shipping/calculate/:optionId` | data? | Штатный расчет тарифа для текущей корзины; StoreShippingOptionResponse. Manual provider не поддерживает calculate |
| POST `shipping/select` | option_id, data? | `/store/carts/:id/shipping-methods`, `{cart}`; сумму клиент не задает |
| GET `payment/providers` | region_id? | `/store/payment-providers`, иначе регион текущей корзины |
| POST `payment/select` | provider_id, data? | Создание/использование collection текущей корзины и штатной сессии; `{cart}` без платежных секретов |
| POST `payment/update` | client_data | Обновление первой сессии collection текущей корзины; `{cart}` |
| POST `checkout/complete` | `{}` | Проверка обязательного email + штатный complete; `{order:OrderView}`. Текущая корзина очищается, только один последний гостевой proof сохраняется в cookie; повтор возвращает последний заказ |
| GET `orders` | limit?, offset? | `/store/orders`, только вошедший; `{orders:OrderView[],count,limit,offset}` |
| GET `orders/:id` | — | Штатное чтение с JWT владельца или proof только последнего гостевого заказа сессии; `{order}` |
| GET `orders/:id/tracking` | — | Allowlist tracking API №64, без новых вычислений статусов |
| POST `orders/:id/transfer/:operation` | request: description?, update_order_email?; cancel: `{}`; accept/decline: token | operation только request/cancel/accept/decline; штатный transfer №53; `{success:true}` |

`CartView/OrderView/CustomerView` — явные allowlist-проекции в `shared/types/private-commerce.ts`: серверные суммы, безопасные позиции/адреса/статусы; без cart proof, raw metadata и payment session data. Это транспортная граница безопасности, не новая коммерческая логика. История гостевых proof ограничена **последним** завершенным заказом; после logout proof теряется. Доступ к старым заказам — штатная авторизованная история/transfer.

SDK Medusa 2.23 `FetchError` не сохраняет upstream headers; статус 429 передается, точный upstream `Retry-After` пока недоступен через этот SDK transport. BFF не выдумывает время ожидания и не повторяет мутацию автоматически. Для production также учитывать, что upstream IP-rate-limit по умолчанию видит Nitro как один IP; настройка доверенного reverse proxy относится к deployment, а не к передаче произвольных browser headers.

> Маршрут `/api/products` (proxy этапа 1) **удален** — его роль полностью выполняет `useCommerce().products.list()`.

### 10. Health check витрины

| | |
|---|---|
| **Назначение** | Docker health check контейнера storefront и статус Medusa на демо-страницах |
| **Метод** | `GET` |
| **URL** | `http://localhost:3000/api/health` |
| **Принадлежность** | Nuxt Server API (Nitro) |
| **Авторизация** | Не требуется |
| **Заголовки** | Не требуются |

```bash
curl http://localhost:3000/api/health
```

Реальный ответ:

```json
{"status":"ok","medusa":"ok"}
```

При недоступной Medusa: `{"status":"ok","medusa":"unreachable"}` — маршрут отвечает всегда (200).

---

## 11. Аутентификация администратора (справочно)

Используется Medusa Admin (`http://localhost:9000/app`). Проверено в этапе 1 для подтверждения учетных данных из `.env`.

| | |
|---|---|
| **Метод** | `POST` |
| **URL** | `/auth/user/emailpass` |
| **Тело** | `{"email": "<ADMIN_EMAIL>", "password": "<ADMIN_PASSWORD>"}` |
| **Авторизация** | Не требуется |

```bash
curl -X POST 'http://localhost:9000/auth/user/emailpass' \
  -H 'Content-Type: application/json' \
  --data-raw '{"email": "admin@example.com", "password": "<ADMIN_PASSWORD>"}'
```

Успех (200 OK): `{"token": "<jwt>"}`. JWT передается в `Authorization: Bearer <jwt>` в маршруты `/admin/*`. Ошибки: 401 `invalid_credentials`.

---

## Последовательности запросов витрины

### Главная страница `/`

```text
1. SSR: GET /store/regions                      → регионы; useStore выбирает регион по умолчанию
              (валюта RUB → регион «Россия»)
2. SSR: GET /store/products?limit=6&order=-created_at&region_id=<id>
              &fields=+*variants.calculated_price  → 6 товаров с рассчитанными ценами
3. HTML рендерится на сервере; данные передаются в payload —
   после hydration запросы не повторяются.
4. Клиентская навигация (например, в /catalog) → запрос выполняет
   браузер напрямую к публичному URL Medusa.
```

### Страница каталога `/catalog?page=N`

```text
1. SSR: GET /store/regions (из payload/по необходимости) — контекст региона
2. SSR: GET /store/products?limit=6&offset=(N-1)*6&order=-created_at&region_id=<id>
              &fields=+*variants.calculated_price
3. count → число страниц; ссылки ?page=N; смена страницы при клиентской
   навигации → запрос из браузера к Medusa напрямую.
```

### Страница товара `/product/:handle`

```text
1. SSR: GET /store/products?handle=<handle>&limit=1&region_id=<id>
              &fields=+*variants.calculated_price  (products.getByHandle)
2. products[0] отсутствует → Nuxt 404 (error.vue)
3. Иначе: варианты (options, sku, calculated_price), изображения,
   характеристики (options + values) рендерятся на сервере.
```

### Гостевой checkout (проверенная последовательность, этап 4)

```text
 1. GET  /store/regions                                            → регион/валюта
 2. POST /store/carts {region_id}                                   → корзина (канал из publishable key)
 3. POST /store/carts/:id/line-items {variant_id, quantity} (×N)   → позиции, серверные цены
 4. POST /store/carts/:id/line-items/:line_id {quantity}            → изменение количества
    DELETE /store/carts/:id/line-items/:line_id                     → удаление позиции
 5. POST /store/carts/:id {email, shipping_address}                 → контактные данные и адрес
 6. POST /store/carts/:id/promotions {promo_codes:[...]}            → скидка (активные промоушены)
 7. GET  /store/shipping-options?cart_id=:id                       → доступные способы доставки
    POST /store/carts/:id/shipping-methods {option_id}              → выбранная доставка
  8. GET  /store/payment-providers?region_id=:region                → pp_cod_cash, pp_demo_online
     POST /store/payment-collections {cart_id}                       → collection (amount = total)
     POST /store/payment-collections/:pc/payment-sessions
          {provider_id:"pp_cod_cash"|"pp_demo_online",
           data?:{outcome:"success"|"decline"|"pending"}}           → сессия (pending)
  9. POST /store/carts/:id/complete                                  → {type:"order", order}
     (авторизация техническая: COD всегда authorized; demo — по исходу)
10. GET  /store/orders/:order_id                                   → подтверждение заказа
```

Серверные требования complete: payment collection с сессией и способ доставки для позиций `requires_shipping`; email обязателен только на уровне витрины (шаг 5 рекомендуется выполнять до создания payment collection, чтобы сумма платежа соответствовала финальной корзине).

### Checkout авторизованного покупателя (этап 5)

```text
 0. Регистрация/вход (при необходимости):
    POST /auth/customer/emailpass/register → actorless JWT → POST /store/customers
    POST /auth/customer/emailpass → JWT (или POST /auth/session → cookie)
 1–8. Те же шаги, что и гостевой checkout (выше);
    корзина, созданная под Bearer/cookie, получает customer_id автоматически
    (или явный claim: POST /store/carts/:id/customer — позиции сохраняются)
 9. POST /store/carts/:id/complete {}            → заказ (с customer_id покупателя)
10. GET  /store/orders (Bearer)                   → история: только свои заказы
    GET  /store/orders/:id                        → конкретный заказ: владелец —
                                                    по JWT/сессии (гостевой заказ —
                                                    по праву x-cart-id, этап 5.2.1)
```

Гостевые заказы, оформленные до регистрации (даже с тем же email), в истории не появляются — их переносят штатным transfer (маршрут 53); после accept заказ читает только владелец.

---

## Что будет добавлено на следующих этапах

- Этап 5 — завершен ✅ (5.1–5.4, включая 5.3.1 — серверную защиту платежных коллекций и сессий).
- Этап 6: **6.1 — аудит Payment Module ✅** (28.11.2026; контракт `AbstractPaymentProvider`, жизненный цикл/статусы, Admin API и webhook — маршруты 54–59; решение №41 в [PROGRESS.md](PROGRESS.md) зафиксировано до реализации). **6.2 — демонстрационные провайдеры ✅** (28.11.2026: `pp_cod_cash` — оплата при получении; `pp_demo_online` — тестовая онлайн-оплата с исходами success/decline/pending и подписанным webhook-ом; production-защита — условная регистрация + `validateOptions` + guard `payment-access.ts`; seed синхронизирует способы региона; [docs/payments.md](payments.md) создан). **6.3 — базовые способы доставки ✅** (29.11.2026: три демо-способа — самовывоз 0 ₽ (pickup fulfillment set, зона «Москва»), курьерская 500 ₽ (зона «Россия») и бесплатная при `item_total ≥ 5000 ₽` через штатные условные цены; fulfillment Admin API — маршруты 60–63; аудит и решение №42 в [PROGRESS.md](PROGRESS.md), руководство — [docs/shipping.md](shipping.md)). **6.4 — транзакционные уведомления ✅** (29.11.2026: шесть писем покупателю на штатных событиях ядра в контуре Notification Module 5.2.3 — подписчики, шаблоны, идемпотентность по бизнес-операции, раздельные окна retry; живая эмиссия всех событий проверена, включая no-op capture и мертвый встроенный подписчик ядра; решение №43 и таблица проверок — [PROGRESS.md](PROGRESS.md), каталог — [docs/notifications.md](notifications.md)). **6.4.1 — отслеживание отгрузок покупателем ✅** (29.11.2026: read-only маршрут 64 `GET /store/orders/:id/tracking` — трек-номера/ссылки/товары конкретных отгрузок под guard-ом заказов 5.2.1; повторный аудит Store API и решение №44 — [PROGRESS.md](PROGRESS.md)). **6.5 — стабилизация тестов ✅** (29.11.2026: исправлена потеря уведомлений о частичных capture/refund — уведомление на каждую операцию; санитизация relation `fulfillments` Store API; конкурентные/повторные webhook, перезапуск backend, воспроизводимость остатков, запрет `make test` при `NODE_ENV=production`; итог — [PROGRESS.md](PROGRESS.md)). **6.6 — финальная приемка ✅** (29.11.2026: сверка реализации и документации, контракты composables этапа 9, реестр техдолга 8.5/10 — [PROGRESS.md](PROGRESS.md)). Реальные платежные интеграции и внешние службы доставки исключены из V1.
- Этап 8: **8.1 — аудит SEO-возможностей и архитектура ✅** (30.11.2026; [docs/seo.md](seo.md), итог аудита и решение №49 в [PROGRESS.md](PROGRESS.md)). **8.2 — серверный контракт `metadata.seo` ✅** (30.11.2026: `commerceSeoSchema` + middleware на 7 штатных маршрутах записи товара/категории/коллекции + расширение guard удаления файлов на SEO-ссылки — раздел «[SEO-контракт metadata.seo](#seo-контракт-metadataseo-штатные-admin-маршруты-этап-82-решение-49)»; тесты 585/585). **8.3 — Admin-виджеты SEO ✅** (30.11.2026: карточки-сводки + Drawer в штатных зонах 2.23, коммерческий режим SeoForm, реконструкция metadata категорий; итог — [PROGRESS.md](PROGRESS.md)). **8.4 — публичный SEO API ✅** (30.11.2026: allowlist-маршруты 100–102 «[Публичный SEO API](#публичный-seo-api-store-этап-84)» + контракты composables — [docs/composables.md](composables.md)). Далее: 8.6 — документация (`docs/customization.md`, `docs/events.md`), 8.7 — массовый импорт/экспорт, 8.5 — финальная приемка backend.
- Этапы 9–10: группы Commerce Client/composables и страницы витрины (каталог, корзина, checkout, авторизация, личный кабинет; страницы писем — `/reset-password`, `/account/order-transfer` — контракт ссылок в [docs/notifications.md](notifications.md)).

Каждый новый модуль обязан сопровождаться разделом в этом файле.

---

## Контент: Admin и Store API (модуль content, этап 7.5)

Собственные маршруты Content Module (решение №47 в [PROGRESS.md](PROGRESS.md); модели/сервис — этап 7.4, административные UI — 7.7 [docs/content-admin.md](content-admin.md), Medusa-адаптер витрины — 7.8). Машиночитаемая спецификация — [docs/openapi.yaml](openapi.yaml), разделы `Admin Content` / `Store Content`.

| Семейство | Маршруты | Номера |
|---|---|---|
| Страницы (Admin) | CRUD + publish/unpublish | 65–70 |
| Новости (Admin) | CRUD + publish/unpublish | 71–76 |
| Категории новостей (Admin) | CRUD | 77–79 |
| Баннеры (Admin) | CRUD | 80–82 |
| Главная (Admin) | GET/POST | 83–84 |
| Навигация (Admin) | CRUD | 85–88 |
| Настройки сайта (Admin) | GET/POST | 89–90 |
| Store API контента | 9 read-only маршрутов | 91–98 |

Общие правила, проверенные живыми запросами (30.11.2026):

- **Авторизация Admin API** — штатная Medusa для всех `/admin/*`: `Authorization: Bearer <jwt>` (24 ч, `POST /auth/user/emailpass`) или сессия Medusa Admin (`POST /auth/session` по токену → cookie `connect.sid`). Аноним/невалидный токен/JWT покупателя — **401**; собственный RBAC не создавался. Правка контента применяется сразу; `published_at` фиксируется первой публикацией (не сбрасывается снятием, не меняется повторной публикацией и правками).
- **Store API** требует заголовок `x-publishable-api-key` (глобальный middleware Medusa на всем `/store/*`; без ключа или с неверным — **400**, не 401 — проверено). Ответы — DTO витрины ([storefront/shared/types/content.ts](../storefront/shared/types/content.ts), camelCase): медиа разрешаются в публичный URL, внутренних `file_id` и служебных полей (`id`, `status`, `created_at`, …) в ответах нет.
- **Публикация**: Store API возвращает только `status="published"` — фильтр зашит в запрос сервера и не параметризуется (`?status=draft` → **400**, strict-схемы). Черновик, снятый с публикации, удаленный и несуществующий материал по одному slug — **байт-в-байт одинаковый 404** `{"type":"not_found","message":"Страница \"<slug>\" не найдена"}` (проверено на живом API).
- **Валидация** — zod-схемы модуля (7.4, усилены 7.5) и в middleware (`validateAndTransformBody/Query`), и в сервисе при записи. Отвергаются: сырой HTML в Markdown, опасные схемы URL (`javascript:`, `data:`, `vbscript:`…), protocol-relative `//…`, управляющие символы и пробелы в URL (обход `jav\tascript:` невозможен), адреса ссылок/изображений **внутри** Markdown, зарезервированные slug витрины, неизвестные поля строгих JSON-контрактов, превышение длин, медиа без alt. Ошибки — штатный контракт `{type, message}` (400).
- **Медиа** — штатный File Module/Admin Upload API (`POST /admin/uploads` → `{files:[{id,url}]}`; `GET/DELETE /admin/uploads/:id`). `file_id` проверяется на существование при записи (несуществующий → 400). С этапа 7.6 штатные маршруты защищены собственными middleware (ядро не изменяется), с 8.7.2 защита принимает и CSV импорта (связка расширение+MIME+контент — см. «Защита Upload API (7.6)» ниже): `POST /admin/uploads` — серверная проверка размера/количества/фактического формата (изображения по magic bytes JPEG/PNG/WebP; CSV по контент-проверкам; SVG и подделки расширения/MIME — 400), `DELETE /admin/uploads/:id` — guard удаления используемых контентом файлов (**409** с перечнем мест использования). С этапа 8.7.2.2 файловое хранилище разделено по классу (**решение №54**): изображения — публичный `static` (прямой URL публичен независимо от статуса материала), исходные CSV импорта и все файлы экспортов — приватный каталог вне web-root со ссылкой скачивания `GET /admin/downloads/:fileKey` (см. «Защищенное скачивание (8.7.2.2)» ниже).
- **Сортировки** детерминированы: Admin-списки — `updated_at DESC, id ASC`; Store: страницы/новости — `publishedAt DESC` (при равенстве `slug ASC`), рубрикатор — `rank ASC, slug ASC`, баннеры — `sortOrder ASC, slug ASC`, навигация — `(sort_order, id)`.
- **Удаления** — hard delete MedusaService (запись удаляется целиком; `deleted_at`-колонки и частичные slug-индексы остаются страховкой уникальности): восстановление удаленного материала невозможно, slug освобождается сразу (проверено: повторное создание с тем же slug — 201).

### Защита Upload API (7.6, расширение CSV — 8.7.2) и классификация файлов (8.7.2.2)

Штатные файловые маршруты ядра (`POST /admin/uploads`, `DELETE /admin/uploads/:id`) расширены middleware `upload-protection.ts` / `upload-delete-guard.ts` (правила, мотивация и архитектура — [docs/rich-text.md](rich-text.md); правила CSV — [docs/catalog-import-export.md](catalog-import-export.md) §10/§14.1; ADR файлового хранилища — там же §15). Контракт изменений:

**POST /admin/uploads** — multipart `files[]`; авторизация штатная (`/admin/*`). Проверяется до записи в File Module: имя файла (без управляющих символов, ≤255), количество файлов в запросе (`UPLOAD_MAX_FILES_PER_REQUEST`, по умолчанию 10), размер каждого файла (`UPLOAD_MAX_FILE_SIZE_MB`, по умолчанию 10 МБ), фактический формат по magic bytes (расширение ↔ содержимое; разрешены JPEG/PNG/WebP) — для изображений; **CSV (8.7.2)** — связка «расширение ровно `.csv` + заявленный MIME из allowlist `text/csv`/`application/vnd.ms-excel` + контент-проверки» (строгий UTF-8 с допуском BOM, отсутствие NUL/бинарных байтов, не HTML/SVG/XML-документ, непустой файл). Произвольные `text/*` не разрешаются; подмена расширения/MIME/содержимого → 400.

**Классификация размещения (8.7.2.2, решение №54)**: с этого этапа маршрут обработан проектным переопределением (`backend/src/api/admin/uploads/route.ts`, документированное поведение RoutesLoader), которое сохраняет штатную авторизацию, multer-контракт, лимиты и защиту выше, и назначает `access` по типу: изображения (JPEG/PNG/WebP) — `public` (каталог `static`, прежние URL и `file_id`), CSV импорта и любые неизвестные расширения — `private` (fail-closed; провайдер `file-protected` кладет их в каталог вне web-root, ключ получает префикс `private-`). Ответ для приватных файлов:

```json
HTTP 200
{ "files": [ { "id": "private-1796…-products.csv",
    "url": "http://localhost:9000/admin/downloads/private-1796…-products.csv" } ] }
```

```bash
curl -X POST "http://localhost:9000/admin/uploads" \
  -H "Authorization: Bearer $TOKEN" \
  -F "files=@cover.png"
```

```json
HTTP 200
{ "files": [ { "id": "1764…-cover.png", "url": "http://localhost:9000/static/1764…-cover.png",
    "filename": "cover.png", "mime_type": "image/png", "…" : "…" } ] }
```

Ошибки защиты — предсказуемый контракт `{type, message}` (400):

```json
HTTP 400
{ "type": "invalid_data",
  "message": "Файл «trojan.jpg»: содержимое не соответствует расширению (фактический формат: не изображение); загрузка запрещена" }
```

| Отвергается | Пример сообщения |
|---|---|
| Поддельный MIME/содержимое (изображения) | `содержимое не соответствует расширению (фактический формат: …)` |
| SVG (активный формат без безопасной обработки; доверенные seed-SVG загружаются внутренним workflow и не затрагиваются) | `загрузка SVG не поддерживается…` |
| Превышение размера | `Файл «big.png» (10.1 МБ) превышает лимит 10 МБ` |
| Превышение количества | `Слишком много файлов в одном запросе (лимит 10)` |
| Неизвестное расширение | `формат не поддерживается (разрешены JPEG, PNG, WebP и CSV для импорта товаров)` |
| Имя файла | `Имя файла содержит управляющие символы` |
| Бинарный файл с расширением `.csv` (NUL/UTF-16/EXE) | `CSV-файл содержит бинарные данные (NUL-байты)…` |
| HTML/SVG/XML-документ в файле `.csv` | `файл содержит HTML/SVG/XML-документ, а не табличные данные…` |
| Не-UTF-8 содержимое `.csv` | `CSV-файл не является корректным UTF-8; сохраните файл как «CSV UTF-8»` |
| Произвольный `text/*` или подмененный MIME для CSV | `тип «text/plain» не разрешен для CSV (ожидается text/csv или application/vnd.ms-excel)` |

**DELETE /admin/uploads/:id** — файл, на который ссылается контент Content Module (обложки/баннеры/hero/логотип/favicon/OG по `file_id`, изображения в Markdown — по URL), не удаляется:

```json
HTTP 409
{ "type": "conflict",
  "message": "Файл используется контентом (2): баннер «black-friday» (изображение); страница «about» (изображение в тексте). Сначала удалите или замените его в перечисленных материалах" }
```

Границы: guard покрывает только Content Module Starter Kit (использование файлов товарами и другими модулями ядра не отслеживается — изображения товаров управляются штатным разделом каталога); «удаление ссылки из формы» в админке физический файл не удаляет — только этот маршрут делает это осознанно.

### Защищенное скачивание приватных файлов — GET /admin/downloads/:fileKey (8.7.2.2)

**Маршрут № 103 — собственный маршрут проекта** (решение №54 в [PROGRESS.md](PROGRESS.md); ADR — [catalog-import-export.md](catalog-import-export.md) §15; OpenAPI — [openapi.yaml](openapi.yaml), тег `Admin File Downloads`). Обслуживает только приватные файлы провайдера `file-protected` (ключи `private-*`): исходные CSV импорта, файлы экспортов (товары/заказы/покупатели/остатки), chunk-файлы импорта. Именно эту ссылку возвращает `GET /admin/uploads/:id` и уведомление экспорта в «колокольчике» штатного Admin UI (ссылка открывается как `<a download>` с cookie-сессией — без изменений фронтенда).

- **Авторизация** — штатная auth `/admin`: Admin JWT (Bearer), cookie-сессия Medusa Admin или секретный API key админа. Аноним, **customer JWT и publishable API key → 401** (штатный `authenticate("user")`; собственная проверка прав не создается, RBAC вне V1 — доступ «любой аутентифицированный админ»).
- **404 без раскрытия**: несуществующий ключ, path traversal (`../`, абсолютные пути), ключ без префикса `private-` и symlink escape — единый неотличимый 404 (перечисление файлов недоступно).
- **Выдача**: стриминг (без буферизации в памяти), `Content-Disposition: attachment` (RFC 5987, кириллица сохраняется), `Cache-Control: private, no-store` (не кешируется), `X-Content-Type-Options: nosniff`, `Content-Type` по whitelist расширений (csv/json/txt/jpg/png/webp/svg; прочее — `application/octet-stream`).

```bash
curl "http://localhost:9000/admin/downloads/private-1796…-product-exports.csv" \
  -H "Authorization: Bearer $TOKEN" -o product-exports.csv
```

```json
HTTP 200
Content-Type: text/csv; charset=utf-8
Content-Disposition: attachment; filename="1796…-product-exports.csv"; filename*=UTF-8''1796…-product-exports.csv
Cache-Control: private, no-store
X-Content-Type-Options: nosniff

<стрим CSV-файла>
```

| Отказ | Код |
|---|---|
| Аноним, customer JWT, publishable API key | **401** |
| Несуществующий ключ / path traversal / ключ публичного файла | **404** |

Размещение файлов, переменные (`FILE_PRIVATE_DIR`, `MEDUSA_PUBLIC_URL`), миграция и откат — [docs/configuration.md](configuration.md) и [docs/catalog-import-export.md](catalog-import-export.md) §15.6.

### Штатный импорт/экспорт каталога CSV (маршруты Medusa; этап 8.7.2)

Все маршруты раздела — **штатные Admin API Medusa 2.23.0**, в собственный OpenAPI проекта не входят иiddleware-ами не дублируются; собственное в контуре — upload-защита (выше) и workflow-hooks валидации SEO (см. [seo.md](seo.md)). Авторизация — Admin JWT (`POST /auth/user/emailpass`). Полное руководство, ограничения, upstream-находки и CSV-примеры — [docs/catalog-import-export.md](catalog-import-export.md) §14.

```bash
# 1) Загрузка CSV (та же защита, что и для изображений; MIME text/csv).
#    С 8.7.2.2 CSV сохраняется приватно (решение №54): ключ с префиксом
#    private-, каталог вне web-root, ссылка — авторизованный маршрут.
curl -X POST "http://localhost:9000/admin/uploads" \
  -H "Authorization: Bearer $TOKEN" -F "files=@products.csv;type=text/csv"
# → 200 {"files":[{"id":"private-1796…-products.csv",
#          "url":"http://localhost:9000/admin/downloads/private-1796…-products.csv"}]}

# 2) Запуск импорта: 202 + сводка до подтверждения
curl -X POST "http://localhost:9000/admin/products/imports" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"file_key":"private-1796…-products.csv","originalname":"products.csv","extension":"csv","size":4096,"mime_type":"text/csv"}'
# → 202 {"transaction_id":"auto-01M8…","summary":{"toCreate":2,"toUpdate":0}}

# 3) Подтверждение → фоновая обработка чанков (1000 строк/чанк, атомарность на чанке)
curl -X POST "http://localhost:9000/admin/products/imports/auto-01M8…/confirm" \
  -H "Authorization: Bearer $TOKEN"
# → 202 {}

# 4) Результат — feed-уведомление «колокольчика» (штатный notification-local, 8.7.2)
curl "http://localhost:9000/admin/notifications?channel=feed&fields=%2Bstatus&order=-created_at" \
  -H "Authorization: Bearer $TOKEN"
# → 200 {"notifications":[{"id":"noti_…","channel":"feed","status":"success",
#   "data":{"title":"Product import","description":"Product import of file products.csv completed successfully!"}}]}

# 5) Экспорт каталога → фоново → уведомление с файлом (приватным с 8.7.2.2)
curl -X POST "http://localhost:9000/admin/products/export" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{}'
# → 202 {"transaction_id":"auto-01M8…"}; затем data.file.url в feed-уведомлении:
#   {"file":{"url":"http://localhost:9000/admin/downloads/private-…-product-exports.csv",
#            "filename":"…-product-exports.csv","mimeType":"text/csv"}}
# Скачивание — GET /admin/downloads/:fileKey (маршрут 103 выше); ссылка из
# «колокольчика» штатного Admin UI работает без изменений (cookie-сессия).
```

Ошибки — штатный `MedusaError` `{type, message}`: 400 до подтверждения (`Invalid column name(s) "…"`, `Quote Not Closed …`, ошибки zod, невалидный `metadata.seo` — 400 на HTTP-путях и провал чанка с компенсацией на CSV-пути); после подтверждения ошибки обработки приходят feed-уведомлением «Failed to import products from file …». Отмена до подтверждения в 2.23.0 штатным маршрутом **не работает** (upstream-баг 500 — [catalog-import-export.md](catalog-import-export.md) §14.6); неподтвержденный импорт снимается таймаутом 60 минут.

### 65. Страницы: список (Admin)

| | |
|---|---|
| **Метод** | `GET` · **URL** `/admin/content/pages` |
| **Авторизация** | Admin JWT/сессия |
| **Параметры** | `q` (поиск по title/slug), `status` (`draft\|published`), `limit` (1–100, default 20), `offset` — strict; неизвестные → 400 |
| **Ответ** | `{content_pages: ContentPage[], count, limit, offset}` |

```bash
curl "http://localhost:9000/admin/content/pages?limit=2&status=published" \
  -H "Authorization: Bearer $TOKEN"
```

```json
HTTP 200
{ "content_pages": [
    { "id": "01M8NTKH4M…", "slug": "about", "title": "О компании",
      "body": "## О магазине\n\n…", "status": "published",
      "published_at": "2026-11-01T00:00:00.000Z", "seo": { "metaTitle": "О компании — Demo Store", "…": "…" },
      "created_at": "…", "updated_at": "2026-11-30T08:54:35.916Z", "deleted_at": null } ],
  "count": 5, "limit": 2, "offset": 0 }
```

### 66. Страницы: создание (Admin)

`POST /admin/content/pages` · Admin JWT · тело: `{slug, title, body, status?, published_at?, template?, seo?}` (zod-контракт модуля; slug — kebab-case ≤128, не из зарезервированных; body — Markdown без HTML, ссылки внутри — безопасные URL; `template` — идентификатор из [реестра шаблонов](#99-реестр-шаблонов-страниц-admin-read-only-этап-79), отсутствие = `default`; seo — строгий JSON `{metaTitle?, metaDescription?, h1?, canonicalUrl?, robotsIndex?, robotsFollow?, ogFileId?, ogFileAlt?}`). `ogFileId` проверяется на существование в File Module (пара с `ogFileAlt` обязательна).

```bash
curl -X POST "http://localhost:9000/admin/content/pages" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"slug":"returns","title":"Возврат","body":"## Условия возврата\n\nТекст","status":"published"}'
```

```json
HTTP 201
{ "content_page": { "id": "01M8NWW…", "slug": "returns", "title": "Возврат", "body": "## Условия возврата\n\nТекст",
    "status": "published", "template": "default", "published_at": "2026-11-30T09:32:59.826Z", "seo": null, "…": "…" } }
```

Ошибки: 400 `invalid_data` (slug занят/зарезервирован, HTML в Markdown, опасный URL, неизвестное поле, длина); конфликтные параллельные создания с одинаковым slug — тоже 400 (`slug "…" уже занят`), дубль не создается. `template` вне реестра, null, пустая строка, путь или URL — 400 (`template должен быть идентификатором зарегистрированного шаблона страницы`).

### 67. Страница: чтение (Admin)

`GET /admin/content/pages/{id}` · Admin JWT → `200 {content_page}` (включая `template`; идентификатор, удаленный из реестра, возвращается как есть — предупреждение показывает Admin UI); 404 `not_found` — нет записи.

### 68. Страница: редактирование (Admin)

`POST /admin/content/pages/{id}` (обновление через POST — соглашение Medusa) · Admin JWT · тело: частичное `{slug?, title?, body?, status?, published_at?, template?, seo?}` → `200 {content_page}`. Отсутствие `template` = «не менять» (в т.ч. для шаблона, удаленного из реестра — страницы продолжают ссылаться на исходный идентификатор, он не перезаписывается). Смена `template` не изменяет остальные поля. Правка опубликованной страницы применяется сразу (`updated_at` меняется, `published_at` — нет; предупреждение UI — 7.7). 404 — нет записи; 400 — валидация (в т.ч. `template` вне реестра). SEO передается целиком (JSON-колонка заменяется); пустой SEO-объект `{}` очищает его.

### 69. Страница: публикация/снятие (Admin)

```bash
curl -X POST "http://localhost:9000/admin/content/pages/<id>/publish" -H "Authorization: Bearer $TOKEN"
# → 200 {"content_page": {"status": "published", "published_at": "2026-11-30T09:32:59.826Z", …}}
curl -X POST "http://localhost:9000/admin/content/pages/<id>/unpublish" -H "Authorization: Bearer $TOKEN"
# → 200 {"content_page": {"status": "draft", "published_at": "2026-11-30T09:32:59.826Z", …}}  ← дата сохранена
```

Семантика (проверено): первая публикация фиксирует `published_at`; снятие не сбрасывает дату; повторная публикация возвращает исходную дату (no-op для уже опубликованной); правки меняют только `updated_at`.

### 70. Страница: удаление (Admin)

`DELETE /admin/content/pages/{id}` · Admin JWT → `200 {id, object: "content_page", deleted: true}` — hard delete, slug освобождается. 404 — нет записи.

### 71–76. Новости (Admin)

Полный аналог страниц: `GET/POST /admin/content/news`, `GET/POST/DELETE /admin/content/news/{id}`, `POST …/{id}/publish`, `POST …/{id}/unpublish` · Admin JWT · тела `{slug, title, excerpt?, body, cover_file_id?+cover_alt?, category_id?, status?, published_at?, seo?}` (пара обложки file_id+alt обязательна; `category_id` проверяется — несуществующая → 404). Ответы: `{content_news…}`, `{content_news, count, limit, offset}`. Доп. фильтр списка — `category_id`.

**Обновление (контракт Admin UI 7.7)**: опциональные поля допускают `null` — «очистить значение» (`excerpt: null`, `category_id: null`, `cover_file_id: null` + `cover_alt: null`); `undefined` = «не менять». Односторонний null пары file_id+alt → 400.

Назначение категории сериализуется advisory-локом Locking Module против конкурентного удаления категории (TOCTOU «проверка категории пуста ↔ создание новости» закрыт; гонка была воспроизведена живой пробой до фикса — см. [PROGRESS.md](PROGRESS.md), итог 7.5).

```bash
curl -X POST "http://localhost:9000/admin/content/news" -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"slug":"novaya-kollekciya","title":"Новая коллекция","excerpt":"Анонс","body":"Текст","category_id":"01M8…","status":"published"}'
# → 201 {"content_news": {…}}
```

### 77–79. Категории новостей (Admin)

`GET /admin/content/news-categories` (q, пагинация; ответ `{news_categories, count, limit, offset}`; сортировка `rank ASC, slug ASC`), `POST /admin/content/news-categories` `{slug, title, description?, rank?, is_visible?}` → 201, `GET/POST/DELETE /admin/content/news-categories/{id}` · Admin JWT. Обновление: `description: null` — «очистить» (7.7).

```bash
curl -X DELETE "http://localhost:9000/admin/content/news-categories/<id>" -H "Authorization: Bearer $TOKEN"
# категория с новостями (в т.ч. черновиками) → 400 {"type":"not_allowed","message":"Категория содержит новости (1) — сначала удалите или перенесите их"}
# пустая → 200 {"id":"…","object":"news_category","deleted":true}
```

Удаление непустой категории запрещено (черновики считаются); сама операция сериализована advisory-локом `content:news-category:<id>` против конкурентного создания/переноса новостей в неё.

### 80–82. Баннеры (Admin)

`GET /admin/content/banners` (q, `placement`, `is_active`, пагинация; **все** баннеры, включая неактивные и вне окна — расписание управляет только публичной выборкой), `POST /admin/content/banners`, `GET/POST/DELETE /admin/content/banners/{id}` · Admin JWT.

Тело создания: `{slug, title?, image_file_id, image_alt, mobile_image_file_id?+mobile_image_alt?, text?, link_url?, link_label?, placement? ("home-top"), sort_order?, starts_at?, ends_at?, is_active?}` — изображение обязательно (существование файла проверяется), окно `starts_at ≤ ends_at` (ISO 8601 UTC, включительно).

**Обновление (контракт Admin UI 7.7)**: опциональные поля (`title`, `text`, `link_url`, `link_label`, `mobile_image_file_id`+`mobile_image_alt`, `starts_at`, `ends_at`) допускают `null` — «очистить значение» (расписание снимается, мобильное изображение убирается); основное изображение `image_file_id` обязательно всегда; `undefined` = «не менять».

```bash
curl -X POST "http://localhost:9000/admin/content/banners" -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"slug":"winter-sale","image_file_id":"1796031178476-probe-a.svg","image_alt":"Зимняя распродажа","placement":"home-top","starts_at":"2026-12-01T00:00:00.000Z","ends_at":"2026-12-31T00:00:00.000Z","sort_order":3}'
# → 201 {"banner": {"id":"01M8…","slug":"winter-sale","is_active":true,…}}
```

### 83–84. Главная страница (Admin, singleton)

`GET /admin/content/home` → `{home: row|null}`; `POST /admin/content/home` `{hero?: {title?, subtitle?, imageFileId?+imageAlt?, ctaUrl?, ctaLabel?}, blocks?: [{type:"text",heading?,text}|{type:"image",imageFileId,imageAlt,url?,caption?}|{type:"link",label,url,note?}]}` · Admin JWT. Upsert идемпотентен: фиксированный PK `home` гарантирует единственную строку (id не принимается схемой); **конкурентное первое сохранение** — оба запроса 200 (проигравший дообновляет строку победителя; гонка закрыта ограничением БД — проверено живой пробой). Файлы изображений проверяются на существование.

### 85–88. Навигация (Admin)

`GET /admin/content/navigation` (фильтры `location`, `parent_id` (null — корневые), пагинация; плоский список — `{navigation_items, count, limit, offset}`), `POST /admin/content/navigation` `{location, label, url, sort_order?, is_visible?, parent_id?}`, `GET/POST/DELETE /admin/content/navigation/{id}` · Admin JWT.

Правила (сервис): максимум один уровень вложенности; родитель того же меню; `parent_id: null` снимает родителя; перенос пункта с родителем или родителя с детьми в другое меню → 400; удаление родителя с подпунктами → 400 `not_allowed`. Все структурные изменения сериализованы advisory-локом `content:navigation-structure`.

### 89–90. Настройки сайта (Admin, singleton)

`GET /admin/content/site-settings` → `{site_settings: row|null}`; `POST /admin/content/site-settings` — только презентационные поля (`logo_file_id`+`logo_alt`, `favicon_file_id`+`favicon_alt`, `contacts`, `hours`, `socials`, `legal`, `seo`) · Admin JWT. Контракт строгий: секреты и неизвестные поля → 400; отображаемое имя магазина — из штатного Store Module, здесь не дублируется. Upsert — тот же механизм singleton, что у главной. Медиа и график принимают `null` — «очистить значение» (контракт Admin UI 7.7; `favicon_alt` хранится и возвращается — дефект 7.5 исправлен 7.7). JSON-поля (`contacts`, `socials`, `legal`, `seo`) заменяются целиком: пустой объект `{}`/`[]` очищает их.

### 91. Опубликованные страницы (Store)

| | |
|---|---|
| **Метод** | `GET` · **URL** `/store/content/pages` |
| **Авторизация** | `x-publishable-api-key` (обязателен); JWT покупателя не требуется |
| **Параметры** | `limit` (1–100, default 10), `offset` — strict; `status` не существует (→ 400) |
| **DTO** | `PaginatedContent<ContentPage>` |

```bash
curl "http://localhost:9000/store/content/pages?limit=2" -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY"
```

```json
HTTP 200
{ "items": [
    { "slug": "delivery", "title": "Доставка", "body": "## Способы доставки\n\n…",
      "template": "sidebar",
      "publishedAt": "2026-11-05T00:00:00.000Z", "updatedAt": "2026-11-30T08:54:35.920Z",
      "seo": { "metaTitle": "Доставка и самовывоз — Demo Store", "metaDescription": "…" } } ],
  "total": 5, "limit": 2, "offset": 0 }
```

`template` — идентификатор шаблона отображения из [реестра](#99-реестр-шаблонов-страниц-admin-read-only-этап-79) (этап 7.9): всегда заполнен (`default` — значение по умолчанию). Идентификатор, удаленный из реестра, передается как есть — витрина (этап 10) использует `default` как fallback, данные не меняются. Маршрут не кешируется (7.8).

### 92. Страница по slug (Store)

`GET /store/content/pages/{slug}` · publishable key · → `200` DTO `ContentPage` (с `template`) или **404** (черновик/снятая с публикации/удаленная/несуществующая — неотличимы, см. выше).

```bash
curl "http://localhost:9000/store/content/pages/about" -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY"
# HTTP 200 {"slug":"about","title":"О компании","body":"## О магазине\n\n…","template":"default","publishedAt":"2026-11-01T00:00:00.000Z",…}
curl "http://localhost:9000/store/content/pages/about?status=draft" -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY"
# параметры фильтром не являются — 200 (опубликованная) или 404; выборку не меняют
```

### 93. Опубликованные новости (Store)

`GET /store/content/news` · publishable key · параметры: `category` (slug рубрики), `limit`, `offset` — strict → `PaginatedContent<NewsArticle>`.

Поведение рубрик (зафиксировано): несуществующая/удаленная рубрика → `{items: [], total: 0}`; **скрытая** (`is_visible=false`) рубрика: её новости возвращаются (доступны по решению №47), но `category` в DTO опускается — данные скрытой рубрики не раскрываются; у нерубрицированных новостей `category` тоже отсутствует. `cover` — `{url, alt}` (URL файла File Module; `width/height` модель не хранит). Сортировка `publishedAt DESC, slug ASC`.

### 94. Новость по slug (Store)

`GET /store/content/news/{slug}` · publishable key → `200` DTO `NewsArticle` или одинаковый 404. Новость скрытой рубрики доступна; `category` опускается, если рубрика скрыта/отсутствует.

```bash
curl "http://localhost:9000/store/content/news/chernaya-pyatnitsa-v-demo-store" -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY"
# HTTP 200 {"slug":"chernaya-pyatnitsa…","title":"…","excerpt":"…","body":"Markdown",
#   "cover":{"url":"http://localhost:9000/static/…svg","alt":"…"},
#   "category":{"slug":"promotions","title":"Акции и события"},
#   "publishedAt":"2026-11-24T00:00:00.000Z","updatedAt":"…"}
```

### 95. Рубрикатор новостей (Store)

`GET /store/content/news-categories` · publishable key → `200` массив DTO `NewsCategory` `[{slug, title}]` — **только видимые**, сортировка `rank ASC, slug ASC`. DTO не содержит `id`/`is_visible`/`rank`. Ответ кешируется (Cache Module, инвалидация — `content.news-category.*`; 7.8).

```bash
curl "http://localhost:9000/store/content/news-categories" -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY"
# HTTP 200 [{"slug":"company","title":"Компания"},{"slug":"promotions","title":"Акции и события"}]
```

### 96. Баннеры слота (Store)

`GET /store/content/banners?placement=home-top` · publishable key · `placement` — из закрытого набора слотов витрины; **без параметра — активные баннеры всех слотов** (аддитивное расширение 7.8: контракт ContentSource допускает запрос без слота, как локальный источник 7.2); значение вне набора → 400. Серверный фильтр: `is_active=true` ∧ `starts_at ≤ now` (null — не ограничено) ∧ `now ≤ ends_at` (null — не ограничено) — **границы включительны, UTC** (семантика 7.3–7.4; Scheduled Job не нужен — фильтр точен на каждом запросе). Ответ — массив DTO `Banner`; сортировка `sortOrder ASC, slug ASC`. Баннер с удаленным файлом изображения не показывается.

**Кеш (7.8):** ответ кешируется в штатном Cache Module; TTL записи — `min(CONTENT_CACHE_TTL_SECONDS, время до ближайшей границы расписания любого баннера слота, включая будущие)` — появление/исчезновение баннера по расписанию происходит без события изменения модели, запись кеша истекает ровно к границе. Изменения баннеров инвалидируются подписчиком `content-events` по событиям `content.banner.*`. При недоступности Cache Module маршрут отвечает без кеша (fail-open).

Проверено живыми пробами: будущий баннер скрыт; действующий виден; истекший скрыт; отключенный скрыт; без расписания виден; баннер, начинающийся «сейчас» (граница), виден; появление/исчезновение по расписанию — точно в границу (интеграционный тест 7.8, окно 3 с/9 с).

### 97. Навигация меню (Store)

`GET /store/content/navigation/{location}` · publishable key · `location` ∈ `header|footer` (иначе 400) → DTO `SiteNavigation` `{location, items: [{label, url, children?}]}` — только видимые пункты, вложенность ≤ 1, сортировка `(sort_order, id)`; без `id`/`parent_id`/`sort_order`/`is_visible`. Ответ кешируется по location (Cache Module, инвалидация — `content.navigation-item.*`; 7.8).

```bash
curl "http://localhost:9000/store/content/navigation/header" -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY"
# HTTP 200 {"location":"header","items":[{"label":"Каталог","url":"/catalog"},{"label":"Доставка и оплата","url":"/delivery","children":[…]}]}
```

### 98. Главная и настройки сайта (Store)

`GET /store/content/home` → DTO `HomeContent` (hero с изображением по URL, блоки text/image/link; 404, если никогда не сохранялась). `GET /store/content/site-settings` → DTO `SiteSettings` (logo/favicon `{url, alt}`, contacts, hours, socials, legal, seo; 404, если не заданы). Оба — publishable key; адаптер 7.8 трактует 404 как `null` (семантика отсутствия файлов локального источника). Оба singleton-ответа кешируются (Cache Module, инвалидация — `content.content-home.*`/`content.site-settings.*`; 7.8); 404 «не настроено» не кешируется.

```bash
curl "http://localhost:9000/store/content/home" -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY"
# HTTP 200 {"hero":{"title":"Demo Store","subtitle":"…","image":{"url":"http://localhost:9000/static/…hero-main.svg","alt":"Баннер главной страницы Demo Store"},"ctaUrl":"/catalog","ctaLabel":"Перейти в каталог"},"blocks":[…]}
```

> **Composables этапа 9**: `useContent()` поверх Store API 91–98 через Medusa-адаптер `ContentSource` (7.8, `CONTENT_SOURCE=medusa`); DTO идентичны локальному источнику 7.2 — расширение контракта аддитивное (с этапа 7.9 `ContentPage` несет `template` — идентификатор шаблона отображения). Официальные справочники: [Admin API Medusa](https://docs.medusajs.com/api/admin), [Store API Medusa](https://docs.medusajs.com/api/store); механизм upload — [File Module](https://docs.medusajs.com/resources/commerce-modules/file).

### 99. Реестр шаблонов страниц (Admin, read-only; этап 7.9)

`GET /admin/content/page-templates` · Admin JWT (штатная авторизация `/admin/*`: анонимно и с JWT покупателя — 401) · параметров нет → `200 {page_templates, count}` — записи реестра `[{id, label, description}]`. Источник — единый реестр `backend/src/modules/content/page-templates.ts` (он же валидирует `template` при записи страниц — маршруты 66/68); архитектура, процедуры добавления/удаления шаблонов и контракт витрины — [docs/page-templates.md](page-templates.md).

```bash
curl "http://localhost:9000/admin/content/page-templates" -H "Authorization: Bearer $TOKEN"
```

```json
HTTP 200
{ "page_templates": [
    { "id": "default", "label": "Стандартный", "description": "Обычная информационная страница: заголовок, текст и изображения в контентной колонке. Подходит большинству страниц." },
    { "id": "sidebar", "label": "С боковым меню", "description": "Контентная колонка с боковым меню слева — удобно для длинных страниц с разделами (условия, инструкции, справка)." },
    { "id": "full-width", "label": "На всю ширину", "description": "Контент занимает всю ширину страницы без ограничений колонки — для больших таблиц, галерей и выразительных макетов." },
    { "id": "landing", "label": "Посадочная страница", "description": "Акцент на первый экран: крупный заголовок и призывы к действию. Содержание страницы то же — меняется только представление." } ],
  "count": 4 }
```

Ошибок валидации нет (тело не принимается); 401 — без админ-аутентификации. Статический маршрут не конфликтует с динамическим `/admin/content/pages/:id` (другой первый сегмент, как `pages/create`). Реестр расширяется разработчиком редактированием `page-templates.ts` — без миграций БД и без изменений Admin UI (список читается из этого маршрута).


## SEO-контракт `metadata.seo` (штатные Admin-маршруты; этап 8.2, решение №49)

Серверная валидация SEO-полей товаров, категорий и коллекций в едином типизированном пространстве `metadata.seo` (архитектура и аудит — [docs/seo.md](seo.md)). Своих маршрутов этап 8.2 не добавляет: контракт навешан middleware ([backend/src/api/middlewares/seo-metadata.ts](../backend/src/api/middlewares/seo-metadata.ts)) на **штатные** маршруты записи Medusa 2.23 (ядро не изменяется):

| Маршрут | Тело | Поведение |
|---|---|---|
| `POST /admin/products` | `metadata` опционально | `metadata.seo` строго валидируется при наличии |
| `POST /admin/products/{id}` | то же | то же |
| `POST /admin/products/batch` | `create[]`/`update[]` с `metadata` | каждый элемент с `metadata.seo` валидируется |
| `POST /admin/product-categories` | `metadata` опционально | то же |
| `POST /admin/product-categories/{id}` | то же | то же |
| `POST /admin/collections` | `metadata` опционально | то же |
| `POST /admin/collections/{id}` | то же | то же |

Контракт `metadata.seo` (строгая схема `commerceSeoSchema`, общие поля контентного `contentSeoSchema` 7.5): `metaTitle` ≤255, `metaDescription` ≤512, `h1` ≤255, `canonicalUrl` (http(s) или путь от корня), `robotsIndex`/`robotsFollow` (boolean, отсутствие ≠ false), `ogFileId`+`ogFileAlt` (пары; файл обязан существовать в File Module), `seoText` (Markdown диалекта 7.6, ≤20 000 символов, без сырого HTML, безопасные ссылки), `seoTextPosition` (`before|after`, отсутствие = `after`). Неизвестные SEO-поля → 400.

Семантика значений ключа `seo` (merge-семантика ядра): объект — атомарная замена (глубокий merge отсутствует); `""` — удаление ключа; `null` — явная очистка; отсутствие — не SEO-операция; прочие типы → **400** `invalid_data` с перечнем ошибочных полей (`metadata.seo: <поле>: <причина>`). Чужие ключи `metadata` и `metadata: null`/`{}` **не блокируются** (штатный редактор метаданных Medusa Admin и сторонние расширения работают без изменений; стирание всей колонки metadata — задокументированное поведение ядра, риск Р1 в seo.md §14).

**Особенность маршрута обновления категорий (этап 8.3)**: штатный шаг ядра `updateProductCategoriesStep` в 2.23 **не мержит** metadata (товары и коллекции мержат) — без дополнения SEO-запись стирала бы чужие ключи, а `seo: ""` сохранялась бы литералом. Middleware `seo-metadata.ts` для payload-ов с `metadata.seo` на `POST /admin/product-categories/:id` реконструирует полный metadata из текущего состояния категории (серверное чтение в момент записи): чужие ключи сохраняются, ключи payload имеют приоритет, `seo: ""` удаляет ключ, `seo: null` сохраняется как null — наблюдаемая семантика всех трех сущностей единая. Payload-ы без `metadata.seo` и остальные маршруты не затрагиваются.

Guard удаления файлов (7.6) расширен: `DELETE /admin/uploads/{id}` возвращает **409**, если файл используется как `ogFileId` или его URL встречается в `seoText` любого товара/категории/коллекции (soft-deleted строки не учитываются); после очистки seo удаление проходит штатно.

```bash
# Валидное обновление SEO товара
curl -X POST "http://localhost:9000/admin/products/prod_01M8..." \
  -H "Authorization: Bearer $ADMIN_JWT" -H "Content-Type: application/json" \
  -d '{"metadata":{"seo":{"metaTitle":"Мета-заголовок","robotsIndex":false,"seoTextPosition":"after"}}}'

# 400: неизвестное SEO-поле
# {"type":"invalid_data","message":"metadata.seo: Unrecognized key: \"keywords\""}
```

Metadata **вариантов** товара (`POST /admin/products/{id}/variants…`) SEO-контрактом не покрывается (вариантных SEO-полей этап 8 не предусматривает); CSV-импорт каталога (`POST /admin/products/import`) metadata не переносит (ядро 2.23, аудит 8.1). Административные виджеты SEO реализованы (8.3) — изменение SEO через штатные маршруты выше, собственных маршрутов у виджетов нет.

## Публичный SEO API (Store; этап 8.4)

Read-only allowlist-маршруты выдачи `metadata.seo` витрине — закрывают главный вектор раскрытия (аудит 8.1 §1.2: штатный `fields=+metadata` Store API возвращает **весь** metadata со всеми ключами — служебные/сторонние значения видны по одному query-параметру). Витрина SEO-данных не запрашивает сырой metadata; сущность (товар/категория/коллекция) для отображения читается штатными Store API как раньше — маршруты ниже отдают только SEO-поля и параллельного каталога не создают (источник — `metadata.seo`, новых таблиц/модулей нет).

Общие свойства всех трех маршрутов:

- **Метод/URL**: `GET /store/products/{handle}/seo` · `GET /store/product-categories/{handle}/seo` · `GET /store/collections/{handle}/seo` (маршруты №№ 100–102 ниже).
- **Заголовок**: `x-publishable-api-key` — обязателен, как на всем `/store/*` (глобальный middleware фреймворка; отсутствие/невалидный → **400** `not_allowed`).
- **Параметры**: только путь `{handle}`; query-параметры фильтром не являются и на выборку не влияют.
- **Авторизация покупателя**: не требуется и не влияет (customer JWT не дает ничего лишнего — SEO публичных сущностей одинаков для всех).
- **Ответ 200**: `{ "seo": CommerceSeo | null }` — `null` означает «индивидуального SEO нет» (fallback-цепочка — на витрине, см. ниже); отсутствие/невалидность SEO **не ошибка**.
- **Ошибки**: 404 `not_found` — сущность не существует ИЛИ недоступна по штатным правилам видимости (см. таблицу ниже; ответы байт-в-байт одинаковые — существование скрытых сущностей не раскрывается); 400 `not_allowed` — publishable key; 400 `invalid_data` — publishable key без sales channel-ов (тот же ответ, что у штатного `/store/products`).
- **Данные**: 1 запрос Query API к сущности (поля `id`, `metadata`) + ≤1 вызов File Module (резолв `ogImage` при наличии пары `ogFileId`+`ogFileAlt`); каталог не загружается, кеша нет (см. [docs/seo.md](seo.md) §11).

Проекция (allowlist) — только поля контракта: `metaTitle`, `metaDescription`, `h1`, `canonicalUrl`, `robotsIndex`, `robotsFollow`, `ogImage` (`{url, alt}` — URL резолвится из `ogFileId` штатным File Module; `file_id` наружу не отдается), `seoText` (Markdown — рендер ТОЛЬКО конвейером `renderMarkdown`/sanitize-html 7.6, непроверенный HTML в `v-html` не передается), `seoTextPosition` (материализуется серверно: `before`|`after`, отсутствие значения означает `after`). Правила проекции: пустые значения опускаются; `robotsIndex`/`robotsFollow` передаются только настоящими boolean (явный `false` ≠ отсутствие — витрина различает «запретить» и «наследовать глобальное правило»); `canonicalUrl` проходит серверный allowlist URL (http(s)/путь от корня; legacy-значения до 8.2 с опасными схемами вырезаются из выдачи); `ogImage` при удаленном из File Module файле опускается (ответ не ломается); неизвестные поля и не-объектные формы `seo` (legacy до 8.2) игнорируются без ошибки и без изменения БД. **Весь остальной metadata (служебные и сторонние ключи) не раскрывается** — ограничение платформы: полный metadata остается доступен через штатные Store API (`fields=+metadata`), новые внутренние ключи в metadata писать не поощряется ([docs/seo.md](seo.md) §10.1, риск Р7).

Видимость серверно воспроизводит правила **штатного** Store API Medusa 2.23 (никаких собственных правил не изобретается; изоляция каналов не обходится):

| Сущность | Фильтр маршрута (эквивалент штатного) | Недоступно (одинаковый 404) |
|---|---|---|
| Товар | `status: published` + принадлежность к sales channel-ам publishable key (applyDefaultFilters + filterByValidSalesChannels + cross-module filter ядра) | draft/иные статусы, товар вне каналов ключа, soft-deleted, несуществующий |
| Категория | `is_active: true`, `is_internal: false` (applyCategoryFilters ядра) | неактивная, внутренняя, soft-deleted, несуществующая |
| Коллекция | без скопинга (штатное поведение: у коллекций нет ни статусной модели, ни привязки к каналу) | soft-deleted, несуществующая |

Fallback-цепочка финальных мета-тегов (индивидуальное SEO → штатные поля сущности → глобальные настройки `SiteSettings.seo`) и канонические URL реализуются **витриной** (комposables этапа 9 — [docs/composables.md](composables.md)): backend отдает только данные; canonical не строится из непроверенных `Host`/`X-Forwarded-Host` (маршруты их не читают). `robotsIndex: false` — директива для поисковых систем, а не запрет доступа: маршрут отдает SEO «скрытых» robots-ом сущностей как есть (недоступными по штатным правилам сущностями Store API и так не отвечает).

### 100. SEO товара (Store)

`GET /store/products/{handle}/seo` · publishable key · путь `{handle}` (уникальный handle товара).

```bash
curl "http://localhost:9000/store/products/hudi-polyarnoe/seo" -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY"
# HTTP 200 {"seo":null}   ← индивидуального SEO нет — витрина строит мета из title/description/thumbnail

# Товар с заполненным блоком metadata.seo (виджеты 8.3 / Admin API 8.2):
curl "http://localhost:9000/store/products/seo84doc-…-product/seo" -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY"
```

```json
HTTP 200
{ "seo": {
    "metaTitle": "Худи «Полярное» — купить в Demo Store",
    "metaDescription": "Утепленное худи для холодного сезона. Высокий ворот, плотный трикотаж, размеры S–XL, доставка по России.",
    "h1": "Худи «Полярное»",
    "canonicalUrl": "/product/hudi-polyarnoe",
    "robotsIndex": true,
    "robotsFollow": true,
    "ogImage": { "url": "http://localhost:9000/static/…-seo84og.png", "alt": "Худи «Полярное» — фронтальная проекция" },
    "seoText": "## О модели\n\nПлотное худи с начесом — для холодного сезона. [Таблица размеров](/pages/razmery).",
    "seoTextPosition": "after" } }
```

```json
HTTP 404
{ "type": "not_found", "message": "Product with handle: absent-handle was not found" }
```

### 101. SEO категории (Store)

`GET /store/product-categories/{handle}/seo` · publishable key · путь `{handle}`. Правила видимости — `is_active`/`is_internal` (таблица выше); частично заполненный SEO-блок отдается как есть:

```bash
curl "http://localhost:9000/store/product-categories/hoodies/seo" -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY"
# HTTP 200 {"seo":null}

curl "http://localhost:9000/store/product-categories/seo84doc-…-category/seo" -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY"
```

```json
HTTP 200
{ "seo": { "metaTitle": "Худи — категория Demo Store" } }
```

### 102. SEO коллекции (Store)

`GET /store/collections/{handle}/seo` · publishable key · путь `{handle}`. Коллекции видимы без скопинга (штатное поведение 2.23); штатного поля description у коллекций нет — fallback описания на витрине из глобального шаблона.

```bash
curl "http://localhost:9000/store/collections/medusy/seo" -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY"
# HTTP 200 {"seo":null}
```

**Composables этапа 9**: `useStoreSeo()` поверх маршрутов 100–102 (fetch SEO по `entity`+`handle`), `useSeoContent()` — единая сборка мета-тегов с fallback-цепочкой; контракты — [docs/composables.md](composables.md). Официальные справочники: [Store API Medusa](https://docs.medusajs.com/api/store) (видимость товаров/категорий/коллекций), [Sales Channels](https://docs.medusajs.com/resources/commerce-modules/sales-channel), [Publishable API keys](https://docs.medusajs.com/resources/storefront-development/publishable-api-keys), [File Module](https://docs.medusajs.com/resources/commerce-modules/file).

## Admin API: уведомления (штатный, этапы 5.2.3 и 6.4)

С этапа 5.2.3 в БД появляются строки уведомлений (штатный Notification Module; с этапа 6.4 — также транзакционные письма заказа); их читает штатный Admin API (только администраторы):

- `GET /admin/notifications` (Bearer JWT администратора) — список уведомлений; фильтры `to`, `template`, `trigger_type`, `resource_id`, `channel`; поля по умолчанию включают `data` (в нем хранятся одноразовые токены, необходимые для отправки письма; Store API уведомления не раскрывает — см. «Ограничения безопасности» в [docs/notifications.md](notifications.md)).
- `GET /admin/notifications/{id}` — одно уведомление.

Витрина этот API не использует; публикуется здесь для полноты контракта этапа 5.2.3.

---

## Платежи: Admin API и webhook (штатный, аудит этапа 6.1)

Штатные маршруты управления платежами Medusa 2.23.0, проверенные живыми пробами 28.11.2026 (полный жизненный цикл `pp_system_default` на изолированных тестовых заказах). Витрина (Store API) этих маршрутов не использует: capture/refund/cancel — операции администратора; webhook — внешнего платежного сервиса. Собственных маршрутов проект не добавляет. Уведомления о платежах (6.4), демо-провайдеры (6.2) и `docs/payments.md` (6.6) — этап 6 в [ROADMAP.md](ROADMAP.md). Store-маршруты платежей — [маршрут 37](#37-платежные-коллекции-и-сессии).

### 54. Платежи: список и чтение (Admin)

- `GET /admin/payments` (Bearer JWT администратора) — список платежей; фильтры включают `payment_collection_id`; ответ `{payments, count, offset, limit}`.
- `GET /admin/payments/payment-providers` — зарегистрированные провайдеры (с этапа 6.2): `{"payment_providers":[{"id":"pp_cod_cash","is_enabled":true},{"id":"pp_demo_online","is_enabled":true},{"id":"pp_system_default","is_enabled":true}],"count":3}` (`pp_demo_online` присутствует только вне production; `pp_system_default` — служебный, для покупателя не связывается с регионом).
- `GET /admin/payments/{id}` — платеж (с `captures`, `refunds`). **Дефолтные поля не включают `canceled_at`** — при проверке отмены запрашивайте явно: `?fields=+canceled_at` (найдено живой пробой).

### 55. Capture (Admin)

`POST /admin/payments/{id}/capture` — тело `{ "amount": number }` (положительное; опциональное). Ответ — `{payment}` с обновленными `captures`. RBAC: `capture.create` + `order.update`; операция попадает в audit trail.

Фактическое поведение (проверено):
- **`amount` по умолчанию — вся сумма платежа, а не остаток**: после частичного capture запрос без `amount` завершается 400 `invalid_data` «You cannot capture more than the authorized amount substracted by what is already captured.» — передавайте остаток явно.
- Частичный capture → заказ `payment_status: partially_captured`, `summary.paid_total` растет; полный (сумма остатка) → `captured`, `payment.captured_at` заполняется.
- **Повторный capture после полного идемпотентен: 200 без новой записи** (no-op) — при любом `amount`.
- Сверх авторизации (незавершенный capture) → 400 (сообщение выше); конкурентные capture сериализуются ядром (`SELECT … FOR UPDATE`).
- Письмо покупателю «Оплата получена» отправляется на каждый подтвержденный capture (этап 6.4, [docs/notifications.md](notifications.md)); no-op повтор дубля письма не создает.

### 56. Refund, в том числе частичный (Admin)

`POST /admin/payments/{id}/refund` — тело `{ "amount"?: number, "refund_reason_id"?: string, "note"?: string }`. Ответ — `{payment}` с `refunds`. RBAC: `refund.create` + `order.update`; audit trail. **Upstream-семантика 2.23 (найдена приемкой 6.5):** конкурентные refund-запросы одного платежа ядро отвергает — 400 `invalid_data` `"Order (…) already has an existing active order change"` (refund оформляется через order change; активный order change на заказ один — второй конкурентный запрос не проходит). Последовательные возвраты (частичные, после завершения предыдущего) работают штатно.

Фактическое поведение (проверено):
- `amount` опционален; по умолчанию — вся сумма платежа; частичный refund → заказ `partially_refunded`; возврат остатка → `refunded`.
- Сверх captured → 400: workflow — «You are not allowed to refund more than the captured amount»; модуль — «You cannot refund more than what is captured on the payment.» Повторный полный refund → 400 (двойной возврат невозможен).
- **Идемпотентность повторных операций** (штатная): при передаче `idempotency_key` повторный запрос replay-ится (успешный — no-op), неудачный — resume, конкурентный незавершенный — 409; провайдер получает ключ идемпотентности. Refund-записи проходят статусы `pending → succeeded | failed` (неудачная сохраняется как soft-delete для безопасного retry).
- Refund привязан к заказу через `order_payment_collection` (у платежа без заказа — 404).
- Письмо покупателю «Возврат средств» отправляется на каждый refund, включая авто-возврат при отмене заказа (этап 6.4, [docs/notifications.md](notifications.md)).

### 57. Отмена заказа и авто-отмена/возврат платежа (Admin)

`POST /admin/orders/{id}/cancel` — отмена заказа штатным workflow. Фактически (проверено):
- **uncaptured платежи отменяются автоматически** (`canceled_at`, читается `GET /admin/payments/{id}?fields=+canceled_at`), заказ получает `payment_status: canceled`;
- **captured платежи автоматически возвращаются** (полный refund встроенным под-workflow);
- резервирования инвентаря заказа удаляются ядром; заказ → `status: canceled`.
Отдельного admin-маршрута отмены payment collection в 2.23 нет; `DELETE /admin/payment-collections/{id}` существует, но только для коллекций в статусе `not_paid` (иначе 400).

### 58. Mark-as-paid и авторизация отложенной сессии (Admin)

- `POST /admin/payment-collections/{id}/mark-as-paid` — тело `{ "order_id": string, "provider_id"?: string }` (`order_id` обязателен валидатором). Только для коллекций в статусе `not_paid` (иначе 400 «Can only mark 'not_paid' payment collection as paid»); создает сессию (по умолчанию служебный `pp_system_default`), авторизует и списывает всю сумму. **Upstream-особенность (проверено): `order_id` самим workflow не проверяется** — маршрут принял несуществующий `order_id`; используйте его только на коллекциях заказов. Для обычного заказа коллекция после complete имеет статус `authorized`/`awaiting` → mark-as-paid неприменим; подтверждение получения денег администратором — штатный capture (маршрут 55).
- `POST /admin/orders/{id}/payment-sessions/authorize` — тело `{ "payment_session_id": string }`: повторный вызов провайдера для сессии в `pending_authorization` (отложенная/асинхронная оплата); при успехе создает платеж (и capture, если провайдер подтвердил списание); ответ `{order, is_authorized}`. В Medusa Admin отображается кнопкой «Check status» для таких сессий. Для `pp_system_default` неактуален (всегда авторизуется при complete).

### 59. Webhook провайдера

`POST /hooks/payment/{provider}` — штатный маршрут приема webhook-ов платежных провайдеров (без авторизации по дизайну; publishable key не нужен).

Фактическое поведение (проверено + исходники):
- Провайдер должен быть зарегистрирован и включен: `pp_unknown` → 400 «Webhook Error: Payment provider pp_unknown is not configured»; для `pp_system_default` маршрут принимает что угодно (200) — провайдер возвращает `not_supported`, событие игнорируется.
- Тело сохраняется как raw body; ядро эмитит событие `payment.webhook_received` через Event Bus с **задержкой 5 с и 3 попытками** (опции модуля `webhook_delay`/`webhook_retries`).
- Штатный подписчик вызывает `provider.getWebhookActionAndData(payload)`; **события без `session_id` игнорируются** (защита от чужих событий), как и промежуточные действия (`pending`, `failed`, `canceled`, `requires_more`, `not_supported`); действия `authorized|captured` запускают штатный `processPaymentWorkflow`: автозавершение корзины → заказ, автокапчур, дооформление отложенной авторизации. Повторная доставка безопасна (идемпотентность authorize/capture).
- **Проверка подписи — ответственность провайдера** (`getWebhookActionAndData` получает `rawData` и `headers`); суммы — серверные (capture из webhook ограничен авторизованной суммой).
- **Демо-провайдер онлайн-оплаты (этап 6.2)**: `POST /hooks/payment/pp_demo_online` — тело `{"event_type":"authorized"|"captured","session_id":"payses_…","amount":<основные единицы>}`, подпись HMAC-SHA256 (hex) над raw body в заголовке `x-demo-signature` (секрет `PAYMENT_DEMO_WEBHOOK_SECRET` — только backend). Неверная подпись/формат → событие игнорируется без изменения состояния; `pending`-сессия подтверждается webhook-ом (заказ `awaiting` → `authorized` → `captured`), повторная доставка идемпотентна. Пример вызова и гарантии — [docs/payments.md](payments.md).

## Доставка и fulfillment: Admin API (штатные маршруты, этап 6.3)

Исполнение заказа после оформления — штатный Fulfillment Module Medusa; собственные маршруты не создаются (аудит и решение №42 — [PROGRESS.md](PROGRESS.md), руководство — [docs/shipping.md](shipping.md)). Все маршруты требуют JWT администратора. Полное описание сущностей (Stock Location, Fulfillment Set, Service Zone, Shipping Option) — [docs/shipping.md](shipping.md); настройка — Medusa Admin → Settings → Localization → Location & Shipping.

### 60. Создание fulfillment (отгрузки)

`POST /admin/orders/{id}/fulfillments` — тело:

```json
{
  "location_id": "sloc_01M87JXH1CQ1A8VKZDYFBDMHNK",
  "items": [ { "id": "ordli_01M8KTGZH5VY2XNKW2R6Z0QMDZ", "quantity": 1 } ]
}
```

- `items[]` — **позиции заказа** (`id` = order item id) с отгружаемым количеством → частичная отгрузка (1 из 3) или полная (все позиции с их количеством). `items` обязателен и непуст; `provider_id` передавать нельзя (unrecognized field, 400 — проверено).
- `location_id` — склад отгрузки; `no_notification` — флаг для уведомлений (6.4); `delivery_address`/`metadata` — опционально.
- Ответ — 200 с заказом; `order.fulfillment_status`: `not_fulfilled → partially_fulfilled → fulfilled`.
- Событие workflow: `order.fulfillment_created` `{order_id, fulfillment_id, no_notification}`.

Возможные коды: 200; 400 (валидация, отмена заказа).

### 61. Shipment (отправление с трек-номером)

`POST /admin/orders/{id}/fulfillments/{fulfillment_id}/shipments` — тело:

```json
{
  "items": [ { "id": "ordli_01M8KTGZH5VY2XNKW2R6Z0QMDZ", "quantity": 1 } ],
  "labels": [ {
    "tracking_number": "RU-6300-EXAMPLE",
    "tracking_url": "https://track.example.com/RU-6300-EXAMPLE",
    "label_url": "https://label.example.com/RU-6300-EXAMPLE.pdf"
  } ]
}
```

- `items` обязателен (отгружаемые количества); каждый `label` требует **все три поля**: `tracking_number`, `tracking_url`, `label_url` (safe URL) — без `label_url` → 400 (проверено).
- Результат: у fulfillment заполняется `shipped_at`, метки сохраняются; `order.fulfillment_status` → `shipped` / `partially_shipped`.
- Событие workflow: `shipment.created` `{id, no_notification}`.
- Письмо покупателю «Заказ отправлен» — на shipment **с трек-номером и товарами именно этой отгрузки** (этап 6.4, [docs/notifications.md](notifications.md)); `no_notification: true` подавляет письмо.

Возможные коды: 200; 400 (незавершенный/отмененный fulfillment, валидация).

### 62. Отмена fulfillment

`POST /admin/orders/{id}/fulfillments/{fulfillment_id}/cancel` — тело `{}`. Результат: у fulfillment заполняется `canceled_at`, зарезервированное количество возвращается. **Особенность 2.23 (проверено)**: отмена единственного fulfillment переводит `order.fulfillment_status` в **`canceled`** (не `not_fulfilled`); статус восстанавливается созданием новой отгрузки. Отмена отгруженного/доставленного fulfillment → 400. Событие: `order.fulfillment_canceled`.

Возможные коды: 200; 400.

### 63. Отметка о доставке и чтение fulfillments

`POST /admin/orders/{id}/fulfillments/{fulfillment_id}/mark-as-delivered` — тело `{}` (или `{"no_notification": true}`): заполняет `delivered_at`; `order.fulfillment_status` → `delivered`/`partially_delivered`. Работает и для еще не отгруженного fulfillment (сценарий «самовывоз вручили сразу»). Событие: `delivery.created` `{id}`. Возможные коды: 200; 400.

Чтение: `GET /admin/fulfillments` (список, фильтры) и `GET /admin/orders/{id}?fields=+fulfillment_status,*fulfillments,*fulfillments.labels`. **У fulfillment в 2.23 нет поля `status`** — состояние выражается метками времени `packed_at` / `shipped_at` / `delivered_at` / `canceled_at` (проверено; `packed_at` заполняется при создании).

**Store API (доступная покупателю информация)**: `GET /store/orders/{id}?fields=+fulfillments,+fulfillment_status` (гостевой заказ — с proof `x-cart-id`, маршрут 39) возвращает `fulfillment_status` и `fulfillments[]` с метками времени, но **без `labels` (трек-номеров) и `items` отгрузки** — allowlist Store API 2.23 не раскрывает вложенные поля fulfillments ни одним синтаксисом `fields` (проверено; повторный аудит 6.4.1 — 8 вариантов синтаксиса). Для трек-номеров, ссылок отслеживания и товаров конкретных отгрузок служит собственный маршрут [64. Отслеживание отгрузок покупателем](#64-отслеживание-отгрузок-покупателем-store) (этап 6.4.1); статусы без трека остаются доступными и через штатный маршрут.

### 64. Отслеживание отгрузок покупателем (Store)

**Единственный собственный маршрут этапа 6.4.1** (решение №44 в [PROGRESS.md](PROGRESS.md); read-only, без новых модулей и таблиц; Medusa — единственный источник данных об отгрузках, сборка — штатный Query API через link `order_fulfillment`).

| | |
|---|---|
| **Назначение** | Данные об отгрузках заказа для покупателя: несколько (частичных) отгрузок, товары и отправленные количества каждой, трек-номера и ссылки отслеживания (несколько labels), метки времени и производный статус |
| **Метод** | `GET` |
| **URL** | `/store/orders/{id}/tracking` |
| **Принадлежность** | Собственный маршрут проекта (Store API) |
| **Авторизация** | Publishable API key + право доступа: Bearer JWT/session cookie владельца **или** proof `x-cart-id` для гостевого заказа (guard 5.2.1 — те же правила, что `GET /store/orders/{id}`) |

```bash
curl "http://localhost:9000/store/orders/order_01M8…/tracking" \
  -H "x-publishable-api-key: $MEDUSA_PUBLISHABLE_KEY" \
  -H "x-cart-id: cart_01M8…"   # право доступа гостя (httpOnly-cookie витрины)
# авторизованный владелец — вместо proof: Authorization: Bearer <jwt>
```

Реальный ответ (заказ с одной доставленной отгрузкой, две tracking labels; сокращено):

```json
HTTP 200
{ "order_id": "order_01M8MBZHA1NVC4KQW8VSWAANHR",
  "fulfillments": [
    { "id": "ful_01M8MBZHFJX4G6Z9ZQVCE6JJDX", "status": "delivered",
      "created_at": "2026-11-29T19:19:46.418Z", "packed_at": "2026-11-29T19:19:46.415Z",
      "shipped_at": "2026-11-29T19:19:46.525Z", "delivered_at": "2026-11-29T19:19:46.710Z",
      "canceled_at": null, "requires_shipping": true,
      "items": [ { "line_item_id": "ordli_01M8…", "title": "Стикерпак «Море»",
                   "sku": "STICKER-PACK", "quantity": 1 } ],
      "labels": [ { "tracking_number": "PROBE-641-A-…", "tracking_url": "https://track.example.com/a" },
                  { "tracking_number": "PROBE-641-B-…", "tracking_url": "https://track.example.com/b" } ] } ] }
```

Состав ответа (только разрешенные покупателю поля):

- `order_id` — идентификатор заказа; `fulfillments[]` — поддерживается несколько (частичных) отгрузок;
- `id` — идентификатор отгрузки; `status` — **производный от штатных меток времени Medusa** (поля `status` у fulfillment в 2.23 нет): `canceled` (заполнен `canceled_at`) → `delivered` (`delivered_at`) → `shipped` (`shipped_at`) → `fulfilled` (создана, заполнен `packed_at`); словарь совпадает со штатным `order.fulfillment_status`;
- `created_at` / `packed_at` / `shipped_at` / `delivered_at` / `canceled_at` — даты создания, сборки, отправки, доставки и отмены (`null`, если событие не наступило);
- `requires_shipping` — флаг отгрузки (самовывоз `false`);
- `items[]` — товары конкретной отгрузки: `line_item_id` (позиция заказа), `title` (заголовок позиции заказа), `sku`, `quantity` (отправленное количество); заголовок берется у позиции заказа (title элемента fulfillment у ядра — заголовок варианта, находка 6.4.1);
- `labels[]` — трек-номера и ссылки отслеживания; **несколько labels на одну отгрузку поддерживаются**; `tracking_url` возвращается только с протоколом http/https (иная ссылка → `null` при сохраненном трек-номере; серверных запросов по ссылке не выполняется).

Не возвращаются: `label_url`, внутренние данные провайдера (`data`), `location_id`, `provider_id`, себестоимость, служебные `metadata`. Заказ без отгрузок — 200 с пустым `fulfillments`.

Возможные коды: 200; **404** `not_found` `"Order with id: … was not found"` — нет права доступа (посторонний покупатель, анонимный запрос без proof, гостевой заказ после transfer accept, заказ зарегистрированного покупателя с proof) или заказ не существует — контролируемый отказ, неотличимый от несуществующего (не раскрывает ни существование, ни персональные данные). Draft-заказы (`is_draft_order`) фильтруются, как и штатным маршрутом 39.

> Знание `fulfillment_id` права не дает: право проверяется по заказу ДО чтения данных отгрузок; `cart_id` в URL не передается (только заголовок). Витрина на этапе 9 — `useOrderTracking()`/`useOrders()` (контракты — [docs/auth.md](auth.md), [docs/shipping.md](shipping.md)).

### Жизненный цикл fulfillment и статусы (проверено)

```text
order.fulfillment_status: not_fulfilled → partially_fulfilled → fulfilled
                          → partially_shipped → shipped → partially_delivered → delivered
                          | canceled (после отмены fulfillments — особенность 2.23)
fulfillment (метки времени): packed_at (создан) → shipped_at (shipment)
                            → delivered_at (mark-as-delivered) | canceled_at (отмена)
```

События (штатные workflow, живая эмиссия проверена 29.11.2026): `order.fulfillment_created`, `shipment.created`, `delivery.created`, `order.fulfillment_canceled` — payload см. в маршрутах 60–63; создание заказа — `order.placed` `{id}`; отмена заказа — `order.canceled`. Транзакционные письма покупателю (этап 6.4): «заказ отправлен» (shipment.created, с трек-номером), «заказ доставлен» (delivery.created), «заказ оформлен» (order.placed), «заказ отменен» (order.canceled) — каталог, payload и условия — [docs/notifications.md](notifications.md), [docs/shipping.md](shipping.md).

### Жизненный цикл платежа и статусы (проверено)

```text
payment collection: not_paid → awaiting → (partially_)authorized → partially_captured → completed
                    | canceled | failed        (пересчитывается ядром по сессиям/captures/refunds)
session:           pending → authorized | pending_authorization | requires_more | error | canceled
payment:          создается при authorize (сумма — серверная сумма сессии); captures[]/refunds[];
                  captured_at (полный capture); canceled_at (отмена; в дефолтных полях Admin API его нет)
order.payment_status (агрегируется при чтении из коллекций):
                    authorized → partially_captured → captured → partially_refunded → refunded
                    | canceled (отмена заказа) | awaiting (отложенная авторизация) | not_paid
```

- `payment_status` **отсутствует в Store-ответе complete** — читается `GET /store/orders/:id` (с proof `x-cart-id` для гостя, маршрут 39).
- Событие workflow `payment.captured` / `payment.refunded` — payload `{id}` (id платежа); эмиссия подтверждена живой шиной 29.11.2026: `payment.captured` эмитируется на **каждый** запрос capture (включая no-op повтор после полного), `payment.refunded` — только на новые refund (replay не эмитируется). Письма «оплата получена»/«возврат средств» (этап 6.4) построены на этих событиях с идемпотентностью по id конкретной операции — [docs/notifications.md](notifications.md).
- Гонка «два заказа с одной корзины» закрыта middleware 4.5; авторизация платежа — последний шаг `completeCartWorkflow` (компенсация отменяет платеж при провале дальнейших шагов).
- `pp_system_default` (системный провайдер): всегда `authorized` (отказа/ожидания не бывает), capture/refund/cancel — no-op, webhook — `not_supported`; служебный механизм mark-as-paid и временный провайдер checkout до 6.2.


### 105. Content BFF — чтение ContentSource

Только GET, без приватных credentials. Nitro вызывает существующий server-only ContentSource (`CONTENT_SOURCE=local|medusa`), без нового TTL-кеша. Query параметры численно валидируются источником; отмена клиента передается Medusa-адаптеру. Неизвестный маршрут 404, ContentSourceError invalid_request 400, прочие source/degraded 503; error.data содержит безопасные kind/code/statusCode/message.

| URL | Query | Ответ |
|---|---|---|
| `/api/content/pages` | limit?,offset? | PaginatedContent<ContentPage> |
| `/api/content/pages/:slug` | — | `{page:ContentPage|null,bodyHtml:string|null}` |
| `/api/content/news` | limit?,offset?,category? | PaginatedContent<NewsArticle> |
| `/api/content/news/:slug` | — | `{article:NewsArticle|null,bodyHtml:string|null}` |
| `/api/content/news-categories` | — | `{categories:NewsCategory[]}` |
| `/api/content/banners` | placement? | `{banners:Banner[]}` |
| `/api/content/home` | — | `{home:HomeContent|null}` |
| `/api/content/navigation/:location` | location только header/footer | `{navigation:SiteNavigation|null}` |
| `/api/content/site-settings` | — | `{settings:SiteSettings|null}` |

Типы: storefront/shared/types/content.ts. Detail null — 200, bodyHtml формируется существующим Markdown sanitizer сервером. Контракт источника и Store API: [content.md](content.md). Использование: [composables.md](composables.md).

### 106. Commerce SEO BFF

`GET /api/commerce-seo/:entity/:handle`, entity только product/category/collection. Вызывает существующий CommerceClient.seo → соответствующий Store SEO endpoint, возвращает `{seo:CommerceSeo|null,notFound:boolean,seoTextHtml:string}`. 404 upstream преобразуется в 200 `{seo:null,notFound:true,seoTextHtml:""}`; прочие CommerceError сохраняют статус/безопасный code/message. Неизвестная entity 404. SEO-текст проходит существующий серверный sanitizer, отмена передается транспорту. Коммерческие правила/публикация остаются в Medusa. Контракт: [seo.md](seo.md); composable: useStoreSeo.

### 107. Forms & Submissions (8.9)

Полный контракт и ограничения: [forms.md](forms.md). Admin routes требуют штатный Admin JWT/session, Store routes — publishable key. POST Store ограничен 64KB и 10 запросами/IP/60с через существующий Cache+Locking limiter. Значения/PII не логируются и не выдаются Store API.

| Метод/маршрут | Вход | Ответ |
|---|---|---|
| GET /admin/forms | q?,active?,limit=20,offset=0 | forms[] с counters submissions.total/new, count/limit/offset |
| POST /admin/forms | slug,title,description?,active?,success_message?,fields[],consent?,notification_recipients?,confirmation_email_field? | 201 {form} |
| GET/POST/DELETE /admin/forms/:id | POST: patch того же контракта | {form} / {id,deleted:true}; удаление формы не удаляет исторические ответы |
| GET /admin/forms/:id/submissions | q?,status?,date_from/date_to? ISO datetime,order=created_at|-created_at,limit/offset | submissions[],count,limit,offset |
| GET /admin/forms/:id/submissions/export | те же фильтры, все совпавшие строки | CSV attachment UTF-8 BOM, long format field/value, нейтрализация formula injection |
| GET /admin/forms/:id/stats | те же фильтры | ratings по rating-полям snapshot: count,average,distribution |
| GET/POST/DELETE /admin/form-submissions/:id | POST: status?,manager_comment? | {submission} / {id,deleted:true} |
| GET /store/forms/:slug | — | {form} active-only, без notification/admin data |
| POST /store/forms/:slug/submissions | Idempotency-Key 16–100 ASCII alphanumeric/_/-, {values,consent?,honeypot?} | 202 {success:true,message}; нет ID/values/PII |

Ошибки: 400 схема/ограничения/неизвестные поля/согласие, 401 Admin auth, 404 hidden/missing, 409 slug/idempotency conflict, 429 rate limit + Retry-After. Типы полей: text/textarea/email/tel/number/select/radio/checkbox/rating/date. Полное определение — forms.md. Snapshot фиксирует публичную структуру и согласие; повтор того же ключа проверяется по исходному snapshot. Honeypot возвращает нейтральное подтверждение без записи.

Аддитивное расширение CMS 8.9: Admin create/update страниц и новостей принимают `form_slugs?: string[]` (до 10 уникальных зарегистрированных slug). Неизвестная ссылка → 400. Public ContentSource DTO page/article получает `formSlugs?: string[]`, только если есть ссылки; notification recipients/настройки форм не передаются. Local Markdown frontmatter поддерживает тот же `formSlugs` с проверкой синтаксиса; активность/регистрация проверяется GET формы при отображении. RichText/Markdown не исполняет эти ссылки как HTML/JS/iframe. Компонент отображения — этап 10.

### 108. Product Reviews (8.10)

Контракт: [product-reviews.md](product-reviews.md). Отзывы — отдельный модуль, не ответы форм. Store чтение/отправка проверяют publication/sales channel тем же helper, что Store SEO. Рейтинг и поиск каталога не меняются.

| Метод/маршрут | Вход | Ответ |
|---|---|---|
| GET /admin/product-reviews | product_id?,rating1–5?,status?,q?,date_from/date_to? ISO datetime,limit20/offset0 | reviews[],count,limit,offset |
| GET/POST/DELETE /admin/product-reviews/:id | POST: status pending/published/unpublished/rejected?,store_reply string|null? | {review} / {id,deleted:true} |
| GET /admin/products/:id/review-stats | — | {stats:{count,average,distribution,pending_count,total_count}} |
| GET /store/products/:id/reviews | limit1–100(default20),offset>=0 | {reviews[],count,limit,offset,stats:{count,average,distribution}} published-only |
| POST /store/products/:id/reviews | customer JWT/session + publishable key, {rating:int1–5,title1–150,body1–5000} | 202 {review:{id,status}} |

Публичный review DTO: id/rating/title/body/store_reply/published_at/verified_purchase:true. Нет customer_id/email/order IDs/metadata/pending_count. Pending/rejected/unpublished не читаются публично и не входят в рейтинг. Отправка 16KB, IP30/60с и customer10/24ч через существующий HMAC Cache+Locking limiter; превышение 429 + Retry-After. Одно customer/product pair: идентичный повтор возвращает прежнюю квитанцию, другой payload 409. Персональные и служебные ID из body отвергаются.

Покупка проверяется сервером через собственные заказы и штатный getOrderDetailWorkflow: не draft/canceled, нужный product_id с положительным количеством, native payment_status captured/partially_refunded/refunded либо fulfillment_status delivered. Отсутствие такой покупки → 403 без раскрытия чужих заказов. Admin auth 401; draft/outside channel/missing product → одинаковый 404; схема/пагинация 400. Store reply plain text, публикация только Admin. Повторная публикация сохраняет дату первой публикации.

### 109. Nitro BFF отправки форм и отзывов

Новые разрешенные операции существующего `/api/commerce/[...path]` (№104), без универсального proxy. JSON + точный Origin siteUrl, HttpOnly cookie, private/no-store/Vary Cookie; native backend выполняет бизнес-валидацию.

- POST `/api/commerce/forms/:slug/submissions`: `{values,consent?,honeypot?,idempotency_key}`. Гостевой доступ; BFF переносит idempotency_key в `Idempotency-Key` Medusa и удаляет из body. Ответ `{success,message}`, без ID/ответов/PII. Не передаются browser Authorization/произвольные headers.
- POST `/api/commerce/reviews/:productId`: `{rating,title,body}`. Обязательная сессия покупателя, иначе 401; JWT берется только из HttpOnly cookie. Ответ `{review:{id,status}}`. Нельзя передать customer_id/order_id/status/verified_purchase. Окончательная проверка покупки — backend №108.

Публичные GET остаются прямыми Store API через Commerce Client (forms.get/reviews.list); Nitro не дублирует чтение/рейтинг. Полные типы и примеры — composables.md.

### Файловое поле формы (03.12.2026)

Admin FormDefinition.fields дополнен `type: "file"`, `max_file_size_mb?: integer 1..20` (default5 MiB). POST `/store/forms/:slug/submissions` и разрешенный POST `/api/commerce/forms/:slug/submissions` принимают в values[key] `{filename, content_base64}` вместо строки для file-поля; arbitrary file_id/URL и клиентские MIME/size не принимаются. Existing JSON-only/Origin/auth/rate-limit/idempotency контракт сохранен; body limit только этой Store/BFF операции29 MiB для base64. Максимум5 файлов и20 MiB декодированных bytes на ответ, на поле один файл. Нарушение размера/формата400, общий HTTP body limit413. Backend проверяет расширение, сигнатуру или UTF-8 текст; точный allowlist — modules/forms/utils/files.ts. HTML/SVG/исполняемые файлы и произвольные архивы не разрешены; DOCX/ODT распознаются по сигнатуре контейнера и маркеру формата, не распаковываются. Это не антивирусная проверка.

В FormSubmission.values сохраняются `{type:"file",filename,mime_type,size,sha256,file_id,download_url}`; content_base64 не сохраняется в этой записи. Физические файлы — File Module/private, имена generated UUID. Публичный ответ остается `{success,message}`, без ссылок/IDs. Admin GET/download использует штатную auth; скачивание attachment/no-store/nosniff, без inline preview. DELETE ответа удаляет его файлы перед удалением записи; повтор удаления отсутствующего файла идемпотентен. DELETE /admin/uploads/:id не удаляет используемое вложение (409), удалять через ответ формы. Повтор submit под прежним ключом сравнивает содержимое/имя, не создает новые файлы. Email не содержит файлы/приватные URL.

Уточнение Admin widget 03.12.2026: штатный GET `/admin/products/:id?fields=+categories.id,+categories.name,+categories.handle` возвращает категории товара. Запрос виджета входит в React Query prefix `products/detail/:id` (с отдельной проекцией в ключе), чтобы штатное сохранение Organize обновляло область характеристик. Контракт API, fallback для товара/категории без привязок, объединение категорий и сохранность назначенных значений не изменены.

## Nuxt CMS routes (этап10)

GET /news — SSR список опубликованных новостей; category — slug рубрики, page ≥1, limit 1..100 (default10). GET /news/:slug и GET /:slug — SSR опубликованного материала. Нет/черновик/снят с публикации → HTTP404; ошибка обязательного ContentSource →503. Серверный мост /api/content/* и защищенный BFF форм не дублируются. Зарезервированные пути магазина не перехватываются CMS. bodyHtml поступает только из серверного renderMarkdown; formSlugs разрешаются через существующий StoreForm. CMS SEO присутствует в исходном HTML, индивидуальный metaTitle заменяет глобальный шаблон. Список с рубриками/пагинацией/custom limit — noindex,follow/self-canonical. В Admin опубликованных pages/news ссылка «Открыть на сайте» использует штатный storefrontUrl (NUXT_PUBLIC_SITE_URL), не поле контента. Redirect dependency/фактическая приемка — PROGRESS.md.


### URL Redirects (8.8)

Admin authentication is required for `/admin/url-redirects`: GET lists `{ redirects, count, limit, offset }` with `q`, `target_type` (product/category/collection/page/news), `active` (true/false), `origin` (manual/automatic), limit 1–100 (default20), offset (default0). POST creates `{ from_path, target_type, target_id, active?, comment? }` →201 `{ redirect }`. GET/POST/DELETE `/admin/url-redirects/:id` read, partially update, delete respectively. Unknown body/query fields are rejected. Duplicate/live URL conflicts return409, unsafe paths/missing targets400, missing records404. Native Admin authentication applies; no external destination URL is accepted.

GET `/store/url-redirects/resolve?path=<encoded relative URL>` requires the native publishable API key. Returns200 `{ redirect: null | { from_path, location, status_code: 301 } }`, `Cache-Control: no-store`; this endpoint itself does **not** issue301. Invalid paths return400. Target visibility follows native Store rules (published products in key sales channels, active public categories, published CMS pages/news). No internal entity IDs are exposed. Runtime Nuxt301 handling is specified in docs/seo.md for stage10.

Nuxt runtime middleware URL Redirects: GET/HEAD исторического публичного URL → настоящий301 + относительный Location до SSR, Cache-Control:no-store; null → обычный маршрут/404; недоступный resolver →503. Включается URL_REDIRECTS_ENABLED после миграции/baseline. API/private/assets/static roots не перехватываются; catalog требует ровно один identity query category/collection. Query страницы/новости не входит в исторический ключ и при301 не переносится. В CONTENT_SOURCE=local CMS aliases из Medusa не применяются (локальная страница не должна быть подменена backend-историей); товарные/catalog aliases остаются доступны. HTTP301 в API resolver не появился — это ответственность Nitro.

### Admin Backup CLI adapter (03.12.2026)

Opt-in host runner, native Admin user authentication plus BACKUP_ADMIN_USER_IDS allowlist. Disabled/unconfigured503, operator denied403, anonymous401. GET `/admin/backups` returns `{jobs,archives,count,busy}` (latest20 jobs/archives). POST `/admin/backups` requires JSON `{}`, `Idempotency-Key` UUID, and Origin exactly in ADMIN_CORS;202 `{job}` or200 for same operation,409 busy/CLI lock/unknown operation. No user-supplied path, recipient or command. GET `/admin/backups/jobs/:id` returns `{job}`. GET `/admin/backups/:id/download` streams only a completed encrypted `.tar.gz.age` (archive filename is the ID), private/no-store, attachment. Invalid parameters400, missing404, runner unavailable503. No public Store/Nitro route, restore/delete/schedule API. Jobs: id,state(running/completed/failed/unknown),stage0..4,started_at,finished_at?,archive?,sha256?,safe error code?; archive: id,name,size,created_at. Runner token/host paths/stdout/stderr/private identity never returned. Status metadata is host-side0700/0600, not a commerce model or queue. Backup engine remains infrastructure/scripts/backup.mjs.

03.12.2026 — BackupJob дополнен optional `archive_available:boolean` для completed-операций (GET list/job и повтор POST с тем же key). Значение вычисляется по текущим обычным финальным файлам в каталоге, не сохраняется в истории и не доказывает проверку содержимого/восстановления. `state=completed` означает успешное завершение создания в прошлом; `archive_available=false` — файл сейчас не найден/не допускается к скачиванию. История сохраняется даже при внешнем перемещении/удалении файла; count/archives отражают текущую файловую систему. Скачать отсутствующий архив→404. Новая копия или удаление истории автоматически не выполняются.

### Штатный жизненный цикл Admin accounts (8.5,09.12.2026)

Используется native Medusa2.23, собственных маршрутов не добавлено. Практика и ограничения: [admin-users.md](admin-users.md).

| Метод/маршрут | Назначение/доступ |
|---|---|
|POST /admin/invites|Создать приглашение, user-auth; body email/штатные поля|
|POST /auth/user/emailpass/register|Зарегистрировать identity приглашенного; постоянные Admin-права появляются после accept|
|POST /admin/invites/accept?token=…|Принять invite с Bearer identity token; токен секретный|
|POST /auth/user/emailpass|Вход постоянного администратора|
|GET /admin/users/me|Текущий user, user-auth|
|DELETE /admin/users/:id|Удалить другого пользователя; self-delete400|
|POST /auth/user/emailpass/reset-password|Генерирует native reset event; текущий subscriber не доставляет user-reset письмо|
|POST /auth/user/emailpass/update|Native обновление с проверенным reset token; не обычный Admin JWT|

Приемка invite/accept/login/delete выполнена только на временной учетной записи отдельного тестового проекта. Reset/CLI recovery не объявляются end-to-end принятыми по наличию HTTP201/кода.

### Admin authentication compatibility (8.5, 09.12.2026)

Новых HTTP-маршрутов нет. Native `POST /auth/user/emailpass/reset-password` принимает `{identifier: email}`, возвращает201 (включая неизвестный email), событие auth.password_reset/user теперь доставляется SMTP. Native `POST /auth/user/emailpass/update` с Bearer reset JWT принимает `{password}`, после успешного расходования повтор401. UI: `/app/reset-password?token=…`. Access JWT активного пользователя после смены пароля действует до TTL.

Проектный middleware `/admin/{*splat}` после native authenticate проверяет существование User для actor_type=user/actor_id: удаленный user401, отказ User service503. Invite identities без actor_id и native API-key auth передаются штатной цепочке. Доступ без credentials по-прежнему определяется штатными middleware маршрута. Токены в query/referrer HTTP-журналов редактируются; входящий API-запрос не изменяется.

### Homepage presentation — этап10.2

Существующий GET /api/content/home сохраняет ответ {home: HomeContent | null}. Для blocks с type=text Nitro дополнительно материализует bodyHtml существующим server-only renderMarkdown; text остается исходным Markdown. Для null home возвращается null, порядок/типы остальных блоков и ContentSource local/medusa не меняются. bodyHtml — необязательная frontend-проекция для HomeBlocks, не новый backend endpoint, метод или бизнес-модель SDK. HTML из исходного контента напрямую не выводится. Публикация/расписание баннеров остаются ответственностью существующего ContentSource. Проверки реализации фиксируются в PROGRESS после выполнения.


## Заполненные коллекции каталога

GET /store/available-collections требует publishable API key. Возвращает { collections, count, limit, offset } для коллекций с опубликованными товарами в каналах ключа. limit от 1 до 100, по умолчанию 50, offset от 0. Сортировка по title и id. Наличие на складе не требуется. Пустые и недоступные каналу коллекции исключены до пагинации. Используются два общих запроса Medusa Query API, чтение не зависит от поискового индекса. Текущая реализация читает связи опубликованных товаров на сервере, поэтому при росте каталога следует замерить объём и время запроса.

В фильтре каталога используется `useCollections({ has_products: true, limit: 50 })`. Параметр has_products необязательный boolean. Без него прежний список коллекций остаётся доступен. Для этого режима передавайте только limit и offset. Ответ сохраняет форму StoreCollectionListResponse.
