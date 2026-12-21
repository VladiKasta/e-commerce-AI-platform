# Storefront: архитектура и план этапа 10

## 10.10 — Storefront Feature Freeze, 14.12.2026

[Матрица приёмки, измерения, дефекты и условия выпуска](storefront-acceptance.md) актуальнее исторических срезов ниже. [Карта 32 composables](composables.md) содержит примеры для новой темы. Согласованный объём 10.1–10.9 заморожен. Открыты обязательные проверки V1 и 8.5. STOP 8.7 сохранён.

Nitro обслуживает [robots.txt и sitemap.xml](api.md). Источник списка товаров — публичный Store API. На главной Organization использует юридическое наименование из настроек либо имя магазина. В индикаторе входа ожидание общей сессии заменило принудительное повторное обновление. Для некорректных параметров каталога и поиска интерфейс показывает ошибку и ссылку для сброса. Ответ 400 отличается от 503 и от успешной пустой выдачи.

## 10.9 — Личный кабинет, 14.12.2026

Общий родительский маршрут `/account` с middleware `customer` защищает профиль, адреса и заказы. В мобильной версии навигация занимает два ряда. Выход через `useAuth.logout` очищает приватные данные через `useIdentityChange`. Приватные ответы используют прежний режим `private, no-store`.

Профиль обновляет имя, фамилию и телефон через `useCustomer.update`. Email доступен только для чтения. Восстановление пароля ведёт на `/reset-password`. В адресной книге используются `useCustomer.addresses`, поля Checkout и страны регионов магазина. Основные адреса доставки и плательщика выбираются независимо. Checkout сохраняет приоритет адресов корзины.

История использует `useOrders` с limit 10 и offset из страницы `?page=`. Деталь использует `useOrders({}, { detailOnly: true }).get(id)` без загрузки списка и `useOrderTracking(id)`. Цены и статусы поступают с сервера. Для варианта доступен только variant_id. Показываем только HTTP(S)-ссылки из tracking. Операции над заказами, включая transfer, исключены из текущей задачи до согласования.

## 10.8 — Authentication, 14.12.2026

Маршруты: `/login`, `/register`, `/reset-password` (запрос письма и установка нового пароля), `/account` (защищённая страница, расширенная в 10.9). Выход — POST через кнопку Header, отдельного GET logout нет. CustomerIndicator читает прежний useAuth/session, перед SSR ждет refresh; для кабинета middleware customer проверяет ту же сессию. Ошибка сервиса не выдается за успешный вход. Нет нового Auth Store/JWT/кеша/транспорта, backend и SDK не расширялись.

AuthForm использует useAuth.login/register, native required/email, подтверждение пароля и локальный pending до первого await. Пароли очищаются после попытки; ошибок с сырыми ответами/PII нет. Return URL проверяется authReturnPath: только внутренний путь, без protocol-relative/backslash/control characters и перехода обратно на auth-страницы. Форма восстановления отвечает нейтрально для известного/неизвестного email;429 и отказ сервиса различаются без перечисления аккаунтов.

Reset-ссылка соответствует существующему письму `/reset-password?token=…&email=…`. Proof читается только в локальную переменную компонента при mount, email/token удаляются из history через replace. Nuxt payload.path на этой странице очищается от query, чтобы proof не дублировался в SSR HTML. Referrer-Policy/no-referrer и noindex,nofollow; canonical без query. После перезагрузки очищенного URL требуется открыть исходное письмо снова. JWT/session/password/PII в localStorage не сохраняются.

Исправлен интеграционный дефект BFF: native reset-password возвращает пустой201; как официальный sdk.auth.resetPassword, существующий маршрут запрашивает Accept:text/plain вместо попытки JSON.parse. Публичный ответ `{success:true}` не менялся, API/README обновлены. Reset JWT TTL/одноразовость остаются штатными Medusa.

Гостевая корзина привязывается существующим BFF saveLogin/Medusa cart claim. Выход очищает HttpOnly session и прежние приватные данные через useIdentityChange; нового слияния/восстановления прошлой корзины покупателя не добавлено. Checkout читает useCustomer: при пустых данных подставляет профиль/default shipping/default billing; позволяет выбрать сохраненный адрес. Подстановка только в draft, запись по кнопке. Уже сохраненный адрес корзины не перезаписывается профилем. Суммы/доставка — прежний useCart/useShipping. Оплата/complete STOP.

Header дополнительно перекомпонован по замечанию владельца: Cart/вход и кабинет/выход выровнены; регион и валюта собраны вместе. На320px корзина и регион в одном ряду, вход/кабинет ниже, поиск отдельно. Выпадающая desktop-навигация выровнена по центру. Пользовательские страницы каталога/PDP не перезаписывались. Результаты реальной приемки и ограничения — в PROGRESS.md.

Приемка:33/33 целевых unit/SFC,20/20 реальных isolated integration (auth6/checkout4/private-sdk10). Mailpit→BFF reset→новый login, reuse/expired token401, cookie/session/JWT expiry, customer isolation и authorized checkout проверены. Отзыв pending/repeat→Admin API publish→публичный DTO и SSR подтверждены на настоящей проверенной покупке; заказ подготовлен только прежним изолированным demo/COD test flow. В UI витрины payment/complete не подключены. Browser auth/logout/reload/keyboard и320/1440 проверены, без hydration errors; полную browser-отправку нового пароля и новую визуальную приемку Admin не заявляем. Cross-tab live logout не реализован; native access JWT после reset живет до TTL.10.4 остается частичным (Catalog Attributes), полный Checkout не принят.

## 10.7 — Checkout до оплаты, 14.12.2026

Гостевой `/checkout` реализует email, имя/фамилию/телефон в штатном shipping_address, адрес доставки и отдельный billing_address. Страны доставки — из региона корзины; страны плательщика — из настроенных регионов. Регион существующей корзины скрыто не меняется. Нативные required/email-поля показывают ошибки ввода; серверная валидация Medusa остается окончательной. Телефон и индекс необязательны, новых страновых правил нет.

Используются прежние useCart/useShipping/useStore/useCommerce/useSeoContent, usePublicCommerceQuery и Nitro BFF. Компоненты CheckoutAddressFields/CheckoutShipping не создают собственный Store или модель адреса. CartLineItem получил readonly-режим, CartSummary — отключенное окончательное оформление. Общий loader cart-products переиспользуется корзиной и Checkout для подписей товаров в регионе корзины. Суммы, скидки, промокоды, налоги и доставка читаются из серверной корзины.

«Сохранить контакты и адрес» вызывает cart.updateContact. Сохраненное восстанавливается после навигации/reload через HttpOnly session. Несохраненный ввод живет только в компоненте, после reload не обещается. Dirty address блокирует доставку; сохранение обновляет способы через revision корзины. Calculated option проходит calculate, затем select и refresh. Во время выбора адресная форма заблокирована; повторные действия ограничены pending и прежней очередью SDK. Есть ошибки/retry, отсутствие доставки и предупреждение об устаревшем способе. Неизвестная стоимость не называется бесплатной.

**Оплата STOP:** usePayment и useCheckout.complete не вызываются; payment providers/sessions/collections и создание заказа не запрашиваются. Постоянное сообщение и disabled-кнопка объясняют ограничение. Это приемка контактов/адресов/доставки, не полного коммерческого Checkout. Авторизованный сценарий повторно принимается на10.8. Backend/SDK/API и платежные модули не расширялись.

Проверено14.12: 30/30 целевых unit/SFC (4файла), 10/10 реальных интеграционных (cart-storefront6 + checkout-storefront4) в свежем изолированном Compose. Настоящие BFF/Medusa: empty без создания cart, guest contact/billing, email/country400 без потери данных, shipping GET/select/change/unknown400, адрес/quantity reload, SSR/private-no-store, изоляция guest session, пустая payment projection и неизменное число заказов. Браузер/in-memory: PDP→Checkout, сохранение/reload, отдельный плательщик, flat/calculated доставка, dirty address, outage→retry, keyboard Enter,320/1440 без overflow и ошибок hydration. Журнал fixture: payment/complete/orders запросов нет. Итоговые lint/typecheck/status — в PROGRESS.md. Основной магазин не изменялся.

## 10.6 — Cart, 14.12.2026

Реализованы /cart, CartLineItem, CartSummary и CartIndicator в Header. Состояние/операции — только прежние useCart/usePrivateCommerce/usePrivateAction/Nitro session; нового Store/Pinia/хранилища/транспорта нет. Счетчик суммирует quantity подтвержденных позиций, обновляется после add/update/remove из общего AsyncData. GET не создает cart. Header делает страницы с приватным состоянием private/no-store/Vary Cookie по прежнему механизму SDK.

CartItem содержит product_id/variant_id, но не handle/название варианта/его опции. Для отображения используется прежний commerce.products.list пакетами до100ID с region_id корзины через usePublicCommerceQuery. Это только подписи/ссылки/сопоставление ID, не расчет цены/наличия. Недоступные дополнительные данные не скрывают позиции: можно удалить товар, есть retry. Позиция показывает snapshot title/thumbnail/unit_price/quantity/total, ссылку на PDP и опции при доступности. Отдельный item discount не входит в контракт и не вычисляется из разницы subtotal/total; общая скидка показана в итогах.

Исправлен подтвержденный дефект прежнего BFF-чтения: запрос явно включает +items.subtotal,+items.total для уже существующей CartItem-проекции. Реальный integration подтверждает total позиции3000 при quantity3/unit1000, без клиентского умножения для отображения. Totals/subtotal/discount/tax/shipping — исключительно Medusa. Без выбранного shipping method написано «Определяется при оформлении»,0 не выдается за бесплатную доставку. Итог обозначен текущим, стоимость доставки может измениться.

Промокоды применяются/удаляются штатным SDK. UI проверяет факт кода в возвращенной promotions, не воспроизводит условия Promotion Module; ошибки400 и успешное отсутствие применения обрабатываются. Автоматические предложения не имеют кнопки ручного удаления. Все мутации блокируют повторный клик сразу локальным pending, затем используют прежнюю последовательную очередь SDK; это не замена серверным блокировкам. После отказа выполняется read refresh, подтвержденные позиции сохраняются. Header не скрывает корректный счетчик из-за старой ошибки мутации. Повтор add из PDP после временного отказа использует getOrCreate, не блокируется прежним action.error. Регион существующей корзины не меняется скрыто; сведения/суммы корзины показаны в ее валюте/регионе.

Есть initial loading, empty, pending, safe errors/refresh/retry, целое количество, удаление последней позиции. Отдельное предупреждение о разнице текущей публичной региональной цены и unit_price корзины; сами цены не переопределяются на клиенте. Переход на /checkout ведет на сохраненную noindex-заглушку с disabled оплатой; payment sessions/providers/complete не вызываются.

Приемка: **65/65 целевых unit/SFC tests7файлов** вместе с исправлением пагинации; **31/31 реальных integration2файла** (catalog-search25 + cart-storefront6) через существующий test-isolated.sh. Отдельный чистый Compose, PostgreSQL/Redis/Meili/Mailpit/files/secrets, основной магазин не используется. Проверены guest create/add/merge/multiple variants/update/server totals, промокод10%/remove/invalid400, stock400/unknown variant400, сохранение после cookie/SSR reload, private-no-store/HttpOnly/no cart id, последовательные edits, два реальных зарегистрированных customer и guest claim, удаление всех позиций и Checkout200. Ни одного платежного API вызова. Test runner штатно инициализирует/reindex только новый demo-магазин, не рабочий индекс; volumes сохраняет.

Браузер с in-memory upstream: PDP→cart, count2→3→4→0, параметры/ссылка, скидка, invalid code, stock99 error без потери quantity3, повтор после восстановления503, reload, двойной клик отправил один quantity4 запрос, keyboard Enter, Checkout disabled. Адаптивность320/около375/768/около1024/1440 без overflow (учтен масштаб инструмента); чистая консоль при проверке. Исходная ошибка dev-transform Checkout500 один раз не воспроизвелась в двух последующих чистых реальных прогонах и в main/fixture GET200; код заглушки не менялся, причина единичного Vite/OXC сбоя не подтверждена.

make lint/typecheck/status exit0, новых warnings нет; полный suite/production build не запускались. Пользовательские страницы и SDK сохранены; основной .env/бизнес-данные/индекс не менялись. Catalog Attributes отложены,8.5 открыта, STOP8.7/оплата freeze сохранены. Cross-tab live sync не добавлен: гостевая корзина восстанавливается после reload/refresh, в пределах Nuxt app единый источник состояния. Персонализированные price lists/ручные цены могут отличаться от публичной цены; UI не пытается перерассчитывать их.

## Исправление глубокой пагинации — согласовано14.12.2026

Сценарий «Размер=Один»: total11100, но maxTotalHits активного store_products_v7=5000. Meilisearch сам возвращал totalPages925 при фактически пустой странице418; API дополнительно ошибочно обещал hasMore. По отдельному подтверждению владельца изменен минимальный контракт пагинации, не настройки индекса: optional accessibleTotal в backend/SDK mirror и правильный hasMore. Окно определяется объявленным maxTotalHits существующего определения индекса (сверено с активной настройкой), плюс прежний maxOffset API. Дополнительных запросов settings для каждой страницы нет.

usePagination не менялся: каталог/поиск передают ему доступный счетчик, а полное число показывают отдельно. Есть предупреждение об ограничении и предложение уточнить фильтры. После успешного ответа page вне доступных страниц нормализуется302/replace на последнюю с сохранением фильтров/limit/чужих query/hash. offset, превышающий прежнюю валидацию10000, остается400; данная защита API не ослаблена. Совместимость с предыдущим backend: если accessibleTotal отсутствует, сохраняется прежнее поведение по total.

Проверено read-only на основном магазине: последние страницы417/209/105 для12/24/48, по8позиций, hasMore=false; следующий URL302 на последнюю. Браузер подтвердил417из417/недоступную Next и переход418→417. verify-pagination.mjs повторяет каталог и поиск на fixture11100/5000 без массового импорта;3 unit проверяют empty/small/API boundary. Ранжирование/maxTotalHits/индекс/ключи не менялись, reindex рабочей среды не запускался. Это исправление подтвержденного интеграционного дефекта, не возобновление8.7.

## 10.5 — Search, 14.12.2026

Реализован на прежних useSearch/useSearchSuggestions/useFilters/usePagination/useStore/useSeoContent. Header использует SearchField: combobox/listbox, стрелки, Enter (поиск либо выбранная подсказка), Escape, очистка и доступный submit. Debounce200мс/AbortSignal/dedupe/реактивные ключи остаются в SDK; собственного поискового клиента/кеша/таймеров нет. Подсказки — только Store API, Meilisearch из браузера не вызывается.

Страница /search хранит q/фильтры/сортировку/page/limit в URL. Переиспользует ProductCard, CatalogFilters, PageSizeSelector и существующую пагинацию12/24/48; пользовательский каталог и его файлы не менялись. SearchScopeFilters читает категории/коллекции через прежние composables страницами по50. Количество товаров/фасеты/цены приходят с backend, не пересчитываются на клиенте. Общий сброс фильтров сохраняет q и чужие параметры; новый запрос из Header начинает новую выдачу. Есть loading/error/retry/empty; пустой q не вызывает API поиска. Числовые атрибуты range остаются справочными согласно прежнему контракту.

SEO: useSeoContent дает noindex,follow и нормализованный self canonical без tracking, включая первоначальный SSR. В 10.10 добавлен /sitemap.xml. Поисковые URL в него не включаются.

Проверки:42/42 целевых unit/SFC tests5файлов; verify-search.mjs и регрессия verify/verify-catalog/verify-homepage/verify-product прошли в изолированном реальном Nuxt. Основной Store API read-only: название «Медуза»5, SKU STICKER-PACK1, описание «виниловых»1, характеристика «Хлопок»4, заведомо отсутствующий запрос0; подсказки5. По фактическому общему префиксу «Тестовый» проверены вторые SSR-страницы12/24/48; это небольшая проверка существующих товаров, не возобновление нагрузочных проб8.7. Проверены category/collection/size/price0/stockfalse/sort.

Браузер: реальный поиск/подсказки/SKU→карточка→назад, фильтры/сортировка/размер/страница/back-forward в fixture, Enter/стрелки/Escape/очистка. Быстрые f→fi→fixture создали только итоговый suggestions GET; медленный ответ slow не заменил новый fast. Изолированные503 поиска/подсказок показаны явно, retry после восстановления вернул12карточек, empty и пустой q отличимы. Ширины320/375/768/1024/1440 без overflow и ошибок hydration. На основной dev-навигации замечен один неблокирующий warning H3 о длинном statusMessage; SDK/транспорт ради него не изменялись. Полная регрессия и production build не запускались.

Backend/SDK/индекс/ранжирование/основная.env не изменены; новых API, моделей, миграций, зависимостей нет. Отзывы сохранены, полный auth→review сценарий перенесен на10.8. Оплата отключена, Checkout-заглушка сохранена.8.5 открыта, STOP8.7 сохраняется.

## Catalog Attributes — предложение отложено владельцем14.12.2026

Повторная проверка была ограничена конкретным интеграционным пробелом. Публичный StoreProduct/SDK не возвращает схему и значения характеристик для PDP. Query Graph — серверный механизм, не публичный API. Существующий ProductAttributeValue хранит product_id/variant_id как scalar ID без Module Links; штатный fields не соединяет эти записи с StoreProduct. Admin attribute-values защищен и не подходит витрине. Поисковый attributes представляет выбранный вариант и не заменяет detail DTO. Источники: models/product-attribute-value.ts, service.ts, search/products.ts и store/products/visible-product.ts.

Минимальное предложение (НЕ реализовано): один GET /store/products/:id/attributes, прежний visibleProduct для published/Sales Channel, пакетное чтение существующим сервисом значений/определений/подписей. Allowlist: attributes[{code,name,data_type,unit,values:[{variant_id:null|string,value:string|number|boolean,label:string}]}]. Типы text/number/boolean/select/multi_select, значения0/false сохраняются; вариантные значения/option_title — прежняя семантика collectAttributes, без переопределения привязок категорий и потери назначенных значений. Никаких metadata/служебных row IDs/timestamps; никаких запросов на каждое значение. Один метод products.attributes в существующем SDK; загрузка PDP через прежний usePublicCommerceQuery, без33-го composable. Нет новых моделей/миграций/зависимостей.

Владелец выбрал «Пока только поиск, контракт не реализовывать». Backend/SDK и PDP для характеристик не менялись;10.4 остается частичным. Будущая реализация требует отдельного согласования предложенного контракта и приемки видимости/allowlist/типов/вариантов в изоляции. В реестр действующих API неподтвержденный маршрут не добавляется.

## 10.4 — Product Details & Reviews, 14.12.2026

Статус: **частично реализован, не закрыт** из-за отсутствия публичного detail DTO Catalog Attributes. Backend и SDK не расширялись; существующая PDP-компоновка сохранена, диагностический GET/log и статический AsyncData заменены готовым useProduct. Другие пользовательские страницы, каталог и пагинация не изменены.

| Компонент | Реализация и источник |
|---|---|
| ProductGallery | Изображения/thumbnail StoreProduct, активная миниатюра, кнопки Enter/Space, fallback без изображения |
| ProductPurchase | useProductVariants/useCart/useStore; опции, selected calculated/original price, stock, количество, защищенный addItem |
| ProductReviews | Published list/stats из useProductReviews,20на странице, verified_purchase, store_reply, loading/error/empty |
| ProductReviewForm | useProductReviewSubmission, customer session через useAuth; pending receipt и безопасные ошибки, без публикации на клиенте |
| PDP | useProduct/useStoreSeo/useSeoContent; ContentBreadcrumbs/ContentMarkdown, категории StoreProduct, SSR SEO/JSON-LD |

Выбор/доступность/цена не рассчитываются заново: используются выбранный вариант, price и inStock существующего composable. Единственный вариант подставляется через его selectOption; для нескольких требуется выбор. Отсутствие известного остатка не означает фиктивный InStock, Medusa окончательно валидирует addItem. При добавлении блокируются повторы, проверяются актуальность контекста и регион существующей корзины; его регион не меняется скрыто. Цена и остатки могут измениться между чтением и add — ошибка показывается, оптимистическое подтверждение не рисуется. Ссылка на будущую cart-страницу не добавлена.

Связанные категории запрашиваются через штатный `fields=+*categories`, проверенный на Store API Medusa2.23; `+categories.id,+categories.name,+categories.handle` отношение не возвращает. Это параметр существующего useProduct, не расширение SDK. Catalog Attributes не показываются как product.options: их публичной схемы/продуктовых и вариантных значений в detail DTO нет. Поисковый attributes не используется как подмена. Нужен отдельный согласованный контрактный шаг в рамках freeze; до него данный обязательный пункт открыт.

Product JSON-LD использует только реальный selected calculated_price и stock: до выбора нескольких вариантов Offer отсутствует, при неизвестном stock availability отсутствует. AggregateRating появляется только из непустых published stats, не из отправленного pending отзыва. BreadcrumbList и экранирование jsonLd переиспользованы; SEO HTML — существующий Nitro sanitizer. SSR title/description/canonical/OpenGraph/404/503 проверены. API outage дает видимую ошибку/retry;404 отличается от503.

Форма отзыва доступна только при customer session; гостю показано сообщение без мертвой ссылки на будущий login. Покупку/идемпотентность/модерацию проверяет прежний backend. Receipt отображает pending/published/unpublished/rejected; не меняет публичный рейтинг. Отзывы/описание выводятся текстом. Первоначальный query используется и для SSR stats/JSON-LD, и для списка. Авторизованный submission composable имеет прежнее дополнительное чтение default reviews; инфраструктура SDK не переписывалась.

**Приемка:**69/69 целевых unit/SFC tests,7файлов; изолированный реальный Nuxt+SDK+BFF с in-memory upstream: verify-product.mjs, прежние verify/verify-catalog/verify-homepage. Проверены single/multiple/sold-out/missing, реальные цена/наличие JSON-LD, отсутствие вымышленного рейтинга, категории/SEO, HttpOnly cart cookie, выбранный вариант+quantity2, CSRF403, guest401, authenticated pending receipt, purchase403. Это приемка frontend/BFF-контрактов; тестовый upstream не заменяет PostgreSQL-проверку backend verified purchase. Полные suites с платежами не запускались. Воспроизведение: прежняя fixture10.1, затем из storefront `node tests/fixtures/ui-foundation/verify-product.mjs`. Test-only __fixture-customer создает fake customer cookie только при loopback upstream/host; в основном Nuxt этого маршрута нет.

Браузер: основные реальные stikerpak-more/hudi-polyarnoe/BMW, без записи; изолированные gallery/price change900→1500/discount1200/out-of-stock/add success/review page2/submit pending. Ширины320/375/768/1024/1440 без overflow, клавиатура Enter/Space, console error/warn[] после hydration. make lint/typecheck/status exit0; новых warnings нет. Полный auth→verified review сценарий повторить после10.8, Catalog Attributes заблокированы; не считать10.4 полностью принятым. Оплата и Checkout остаются заглушкой.8.5 открыта, STOP8.7 сохранен.

## 10.3 — завершение основной приемки, 14.12.2026

**Принят.** Диагностика подтвердила доступность Meilisearch, существующего поискового ключа и store_products_v7; причиной503 был rejected searchKeyPromise в памяти Medusa. По отдельному подтверждению владельца выполнен только `docker compose restart medusa`; каталог200,11235документов индекса/11114товаров выдачи. Ключи/данные не менялись; миграции/seed/reindex/Redis cleanup не запускались. Проверены реальные SSR/API категории/коллекции/фасеты/цены/наличие/все5сортировок, page2 при12/24/48, сохранение чужих query и mobile320/375–desktop1440. Коллекции сверены: medusy0/0, eko7/7 в Store API/каталоге. Поведение кеширования backend при повторном таком сбое остается эксплуатационным ограничением; автоматический reset не добавлялся.

## 10.3 — первоначальная реализация до перезапуска (исторический срез)

Каталог использует существующие useCatalog/useFilters/usePagination/useCategories/useCollections/useStoreSeo/useSeoContent/useStore. Сохранены пользовательские12/24/48, middleware limit, пагинация и чужие query-параметры. Изменения размера/фильтров идут через useFilters; usePagination только читает URL. SDK отвечает за region_id, реактивные ключи и отмену устаревших запросов.

CatalogFilters выводит backend facets/counts: checkbox/select/radio/color/boolean; цвета показаны текстовыми подписями без произвольного CSS. Цена применяется по submit после проверки границ; пустые значения снимают фильтр,0/false сохраняются. Наличие false означает «есть отсутствующие варианты», а не «полностью распродан». Числовые характеристики и цена используют CatalogRangeFields. Можно ввести одну или обе границы, в том числе дробные значения. Для характеристик разрешены отрицательные числа. Диапазон сохраняется в URL, например `filter[power]=280..300`. Категории/коллекции читаются страницами по50; выбранный handle не теряется при переключении справочника. Выбранные фильтры удаляются по одному, общий сброс сохраняет чужие query.

ProductCard принимает минимальные presentation поля title/handle/thumbnail/optional images, структурно совместимые с StoreProduct и CatalogProduct. Native карточки главной и их цены сохранены; каталог использует amount/currency_code проекции без unsafe casts. Детальная карточка по-прежнему загружает штатный StoreProduct.

Desktop: sidebar и сетка; mobile: native details/summary с клавиатурой, адаптивные контролы. Loading/error/retry/empty различаются; отказ поиска на SSR дает503/noindex (ошибка запроса400 остается400), без native-list fallback. SEO категории/коллекции приходит из прежних composables и безопасного HTML renderer. Базовый каталог/одна категория или коллекция могут индексироваться согласно SEO. Фильтры, поиск, сортировка, нестандартный limit, page>1 и category+collection: noindex, canonical на нормализованный собственный URL без tracking; индивидуальный nofollow сохраняется. При пересечении приоритет meta категории; SEO-текст показывается только без дополнительных параметров. Новые SEO-посадочные страницы не создаются.

**Оплата отложена по решению владельца14.12.2026.** /checkout реализован до контактов/адресов/доставки (10.7 выше). Сохранены noindex и disabled-оформление; платежи и complete не вызываются. Полная покупка не принята. Backend и SDK оплаты не менялись.

Проверено:47/47 целевых unit/SFC tests6файлов; реальные SSR verify.mjs/verify-homepage.mjs/verify-catalog.mjs в изолированной fixture; браузер320/375/768/1024/1440 без overflow, реальные page/size/filter/sort/reset/back/forward, сохранение utm,0/false, неправильная цена, category SEO, клавиатура и disabled-оплата. Финальная чистая вкладка console error/warn[], гидратация проверена действиями. Для повторения запустить прежнюю fixture10.1 и после Ready выполнить из storefront `node tests/fixtures/ui-foundation/verify-catalog.mjs`. Test-only control меняет только память upstream.

Основная среда: существующий Meilisearch отдельно запущен без init/reindex; make statusexit0,5сервисов healthy, сеть Medusa→Meili health200. Но реальный /store/catalog503: прежний MeiliClient сохраняет rejected searchKeyPromise после запроса при недоступном Meilisearch. Не исправлялся в рамках frontend/freeze, Medusa не перезапускалась. Изолированная приемка пройдена; сквозная приемка основной выдачи открыта до безопасного восстановления backend поиска. Миграции/seed/reconcile/reindex/replay и изменения.env не выполнялись. STOP8.7 и открытая8.5 сохранены.

Дата: 14.12.2026. Архитектура и визуальное направление согласованы владельцем; фундамент10.1 реализован и проверен. Исходная инвентаризация и план ниже сохранены как основание, текущая реализация и приемка — в конце документа. Будущие доменные компоненты не считаются реализованными.

## Содержание

- [Границы](#границы)
- [Инвентаризация](#инвентаризация)
- [Архитектура и компоненты](#архитектура-и-компоненты)
- [Карта страниц](#карта-страниц)
- [Карта SDK](#карта-sdk)
- [UI Foundation](#ui-foundation)
- [Layout](#layout)
- [План 10.1–10.10](#план-1011010)
- [Необходимые изменения и решения](#необходимые-изменения-и-решения)

## Границы

Backend Feature Freeze и STOP оставшегося 8.7 действуют. Используются существующие API, ContentSource, публичный Commerce Client, Nitro BFF и **32 composables**. Backend, SDK, модели, зависимости, инфраструктура, основная БД и `.env` на этом проходе не меняются. Этап 8.5 остается обязательным до выпуска V1, даже после завершения интерфейса.

Исходники витрины не переписываются ради каталогов. Пользовательские изменения `catalog.vue`, `usePagination.ts`, `PageSizeSelector.vue`, `utils/page-size.ts`, `StoreForm.vue` и соответствующие тесты сохраняются; изменение их поведения позже требует адресного diff в согласованном подэтапе. Массовое форматирование и очистка посторонних файлов не входят в работу.

Опорные контракты: [composables](composables.md), [Commerce Client](commerce-client.md), [API](api.md), [CMS](content.md), [SEO](seo.md), [формы](forms.md), [отзывы](product-reviews.md), [checkout](checkout.md), [авторизация](auth.md), [архитектура](ARCHITECTURE.md). При расхождении старых описаний статус устанавливается по фактическому коду и более поздним записям PROGRESS, не по заголовку «завершен».

## Инвентаризация

Срез первого прохода до реализации фундамента; актуальные изменения10.1 перечислены в конце документа.

| Область | Фактическая реализация | Переиспользование / недостающее |
|---|---|---|
| `app/app.vue` | Инициализация региона через `callOnce`, глобальный titleTemplate из `useSiteSettings`; встроенные Header/Footer, ссылка каталога, название/регион/валюта | Сохранить bootstrap/SEO; выделить layout после согласования. CMS header navigation, мобильного меню, поиска, корзины и аккаунта в шапке нет |
| `app/layouts`, `app/middleware` | Каталогов нет | Default layout нужен для shell; auth middleware добавлять только при появлении защищенных страниц |
| `app/pages` | **6 маршрутов**: `/`, `/catalog`, `/product/:handle`, `/news`, `/news/:slug`, `/:slug` | Коммерческие страницы пока демонстрационные; CMS имеет отдельную реализацию |
| `/` | 6 последних товаров через Commerce Client + ручной `useAsyncData`; форматирование цены/региона | `useHomeContent`/`useBanners` не подключены. Есть диагностический запрос с фиксированным category ID и `console.log`; убрать при согласованной интеграции 10.2 |
| `/catalog` | Штатный список товаров, региональные цены, URL page/limit, размеры 12/24/48, skeleton/error/empty, ProductCard | `useCatalog`, фасеты и сортировка не подключены. Текущие пользовательские пагинация и селектор сохраняются |
| `/product/:handle` | Штатный lookup, 404, изображения/миниатюры, описание, список вариантов/цен; собственные breadcrumbs | Нет выбора варианта, добавления в корзину, отзывов и коммерческого SEO. `product.options` подписаны «Характеристики»; это опции вариантов, не Catalog Attributes. Есть лишний диагностический lookup/log |
| CMS | `/:slug`, `/news`, `/news/:slug`: ContentSource local/medusa, публикация, формы, пагинация/рубрики, SSR SEO и JSON-LD | Сохранить работающий поток. Глобальные header/footer еще не используют CMS navigation/settings полностью |
| `app/components` | **13 Vue-компонентов**: ProductCard, PageSizeSelector, StoreForm и 10 Content-компонентов | Нет общей библиотеки UI, доменных компонентов корзины/checkout/аккаунта/поиска |
| `components/content` | ContentBreadcrumbs, Category, Date, Forms, Heading, Image, Layout, Markdown, Navigation, Pagination | Переиспользовать; ContentNavigation сейчас сам запрашивает footer, это не универсальное меню Header. ContentPagination имеет aria-label новостей |
| StoreForm | Все реализованные типы, file, consent/honeypot, ограничения поля, loading/empty/error/success, BFF submission | Не создавать вторую систему форм. Файл по умолчанию 5 MiB, максимум определяется серверной схемой до 20 MiB; форматы/валидация — существующий контракт |
| `app/error.vue` | Общий экран 404/прочих ошибок, возврат на главную | Позже согласовать с UI Foundation, сохранить настоящие HTTP-статусы |
| `app/assets/css/main.css` | Только `@import "tailwindcss";` | Нет собственных семантических tokens, шрифтовых подключений или reset поверх Tailwind |
| `nuxt.config.ts` | Nuxt 4.7.0 / Vue 3.5.46, strict TS, Tailwind 4.3.5 через Vite, Nuxt ESLint; приватный/public runtimeConfig; devtools | Не добавлять UI-библиотеку/плагины. Production-настройки относятся к 8.5/приемке, этот config не равен принятому production deployment |
| `shared/types`, `shared/utils` | Типы commerce/catalog/content/forms/reviews/private-commerce/Medusa; клиент, транспорт, ошибки, файлы форм | Сохранить границу DTO, не создавать второй клиент/модель магазина |
| `app/utils` | Общие public/content loaders, stable keys/cancel, private actions/session invalidation, цены, URL-фильтры, CMS/SEO helpers | Переиспользовать; `usePublicCommerceQuery` — внутренний helper в utils, не дополнительный публичный composable |
| `server` | 4 API route-файла: content, commerce-seo, commerce allowlist BFF, health; redirect middleware; ContentSource, sanitizer, session и DTO projections | Сохранить Origin/JSON guards, HttpOnly cookie и private/no-store. Нового универсального proxy не нужно |
| Тесты | Public/private SDK, CMS storefront, StoreForm, SEO/redirects, price/filters/pagination, security/isolation; fixtures Nuxt | Есть база контрактных проверок; полного E2E коммерческой витрины пока нет. Перечень файлов не означает, что они запущены сегодня |

Компоненты CMS уже имеют нейтральное оформление, а каталог и ProductCard — рабочие заготовки. Это не «витрина с нуля» и не готовый коммерческий интерфейс.

## Архитектура и компоненты

Существующая цепочка сохраняется:

```text
Page (маршрут, SEO, композиция секций)
  -> domain composables
     -> public Commerce Client -> MedusaTransport -> Medusa JS SDK -> API
     -> private helpers -> Nitro BFF -> тот же transport -> API
     -> content helpers -> Nitro -> ContentSource local | medusa
  -> компоненты отображения (typed props / emits / slots)
```

Страница связывает URL, composables и секции, но не делает собственный HTTP, не пересчитывает цену/фасеты/рейтинги/остатки и не реализует владение ресурсами. Компонент выбора опции получает/передает данные; `useProductVariants` остается источником выбора варианта. Бизнес-валидация остается в Medusa.

### Предлагаемые группы

Это **карта размещения при реализации**, а не указание создать пустые директории/файлы. Имена в новых группах — предложения; добавлять компонент только вместе с реальным использованием.

| Группа | Состав / ответственность | Когда |
|---|---|---|
| `components/ui/` | UiButton, UiContainer, UiFeedback для реально повторяемых элементов; UiField при первой новой форме | 10.1 после согласования для реально используемых примитивов; поля позже. Input/select/textarea внутри UiField остаются нативными. Не строить универсальную систему полей |
| `components/layout/` | StoreHeader, StoreFooter, StoreNavigation, StoreMobileNavigation | 10.1; один набор NavItem для desktop/mobile |
| `components/catalog/` | CatalogToolbar, CatalogFilters, выбранные фильтры, grid, представление CatalogProduct | 10.3; выводить готовые backend facets/counts |
| `components/product/` | ProductGallery, VariantPicker, ProductPurchase, Reviews/Rating/ReviewForm | 10.4; мутации только через существующие composables |
| `components/search/` | SearchField/Suggestions, результаты используют catalog presentation | 10.5; debounce/cancel не дублировать |
| `components/cart/` | CartItem, CartSummary, CartIndicator | 10.6; общие totals можно переиспользовать в checkout при фактической потребности |
| `components/checkout/` | CheckoutAddressFields, CheckoutShipping; прежние CartLineItem/CartSummary | 10.7; без отдельного state machine/собственной очереди; оплата STOP |
| `components/account/` | Формы входа/регистрации/reset, профиль/адреса, список/деталь заказа, tracking | 10.8–10.9; защищенные страницы под существующим BFF |
| `components/content/` | Существующие Content-компоненты; HomeHero/HomeBlocks/Banner при подключении главной | 10.2; без визуального конструктора |
| Существующие root components | ProductCard, PageSizeSelector, StoreForm | Сохранять текущие пути/имена на первом шаге; перенос только при реальной необходимости и без изменения контракта |

`app.vue` после согласования содержит bootstrap/глобальное SEO и `<NuxtLayout><NuxtPage /></NuxtLayout>`. `layouts/default.vue` содержит shell (Header, slot, Footer); страницы и ContentLayout сохраняют единственный `<main>`. UiContainer — контейнер без второго `<main>`. Skip-link указывает на фокусируемый контейнер main-content перед slot страницы. У него нет role=main: существующие страницы/ContentLayout сохраняют единственный main без правки исходников.

Новые layout/компоненты получают явные типизированные props/emits; локальные open/selected состояния — обычные ref. Не вводить Pinia, UI registry, новую модель CommerceStore, дополнительный fetch/cache или composables «на будущее».

### Два разных DTO карточки

`ProductCard.vue` сейчас требует `HttpTypes.StoreProduct` и `priceText`; `useCatalog/useSearch` возвращают `CatalogProduct` с другой формой price/thumbnail/attributes. На 10.1 существующий контракт не трогать. При 10.3 выбрать минимальную явную presentation-проекцию карточки по реально используемым полям, переиспользуемую главной/каталогом/поиском. Не приводить CatalogProduct к StoreProduct через `as` и не достраивать фиктивный объект Medusa. Итоговый небольшой diff компонента/его вызовов согласовать вместе с 10.3; универсальный adapter layer не нужен.

## Карта страниц

Предлагаемые новые URL используют уже зарезервированные магазином префиксы из `app/utils/cms.ts`; не создавать отдельные category/collection routes, пока хватает существующих query-фильтров. Смена текущих URL не предлагается.

| URL | Сейчас | План / доступ |
|---|---|---|
| `/` | Demo | 10.2: CMS hero/blocks/banner + товары; публичный SSR |
| `/news`, `/news/:slug`, `/:slug` | Реализованы | 10.2: регрессия в новом shell, оба ContentSource, forms/SEO/301/404/503 |
| `/catalog?category=…&collection=…&filter[code]=…&page=…` | Список, page/limit | 10.3: facets/sort/URL, цены региона; category/collection SEO через существующий useStoreSeo |
| `/product/:handle` | Demo | 10.4: варианты, корзина, отзывы, SEO |
| `/search?q=…` | Нет | 10.5: результаты и подсказки, query/pagination; не отдельная поисковая инфраструктура |
| `/cart` | Нет | 10.6: текущая гостевая/покупательская сессия; GET не создает корзину |
| `/checkout` | Реализован до оплаты | 10.7: контакты, адреса, доставка; оплата/complete STOP |
| `/order/:id` | Нет | 10.7: подтверждение заказа; ID не является credentials, нужен существующий guest proof текущей сессии либо разрешенный backend доступ покупателя |
| `/login`, `/register` | Реализованы | 10.8: BFF auth; безопасный внутренний return path без open redirect |
| `/reset-password` | Реализован | 10.8: запрос письма и установка пароля; token/email из существующей ссылки удаляются после захвата, не сериализуются в SSR payload |
| `/account`, `/account/addresses` | Нет | 10.9: профиль и адреса покупателя, SSR session guard + backend authorization |
| `/account/orders`, `/account/orders/:id` | Нет | 10.9: история/деталь/tracking, только свои заказы |
| `/account/order-transfer` | Нет | Отложено до согласования: token/order_id из существующего email, accept/decline через useOrders.transfer; не переименовывать ссылку и не требовать auth для операций, где контракт допускает подтверждение токеном |

Пути новых страниц — предложение. Единственный специально зафиксированный внешний контракт здесь — существующие ссылки `/reset-password` и `/account/order-transfer` из SMTP; их нужно обслужить без изменения backend. Новая публичная форма поиска заказа по номеру/email, OTP или доступ по одному ID не предлагаются.

## Карта SDK

Реестр сверяется с 32 файлами `app/composables`; ниже перечислены все, новые composables не предлагаются. Подробные аргументы/методы остаются в [composables.md](composables.md), а не дублируются в этом плане.

| Группа | Composables | Использование |
|---|---|---|
| Основа (3) | useCommerce, useStore, usePagination | Существующая фабрика/регион/цены; пагинация новостей, каталога, поиска, заказов, отзывов |
| Каталог/товары (7) | useProducts, useCatalog, useProduct, useProductVariants, useCategories, useCollections, useFilters | Главная, каталог с facets, PDP; категории/коллекции как navigation/filter choices |
| Поиск (2) | useSearch, useSearchSuggestions | `/search` и поле в Header; debounce уже внутри suggestions |
| Корзина/checkout (4) | useCart, useCheckout, useShipping, usePayment | Добавление выбранного варианта, контакты, промокоды, доставка/оплата и complete |
| Покупатель/заказы (4) | useAuth, useCustomer, useOrders, useOrderTracking | Auth/reset, профиль/адреса, история/деталь/tracking/transfer |
| CMS/SEO (8) | useContent, useNews, useBanners, useHomeContent, useNavigation, useSiteSettings, useSeoContent, useStoreSeo | CMS, главная, shell, коммерческое и контентное SEO |
| Формы (2) | useForm, useFormSubmission | Существующие StoreForm/ContentForms |
| Отзывы (2) | useProductReviews, useProductReviewSubmission | Published stats/list + защищенная отправка с серверной проверкой покупки |

Правила интеграции:

- Публичные запросы — готовые domain composables с реактивными параметрами. Они используют stable AsyncData keys по параметрам/региону и `dedupe: cancel`; не повторять manual watch/fetch и не задавать один постоянный ключ всем товарам.
- В каталоге/поиске URL управляет `useFilters`; не запускать параллельно два независимых writer для page/limit. `usePagination` можно применять для вычисления страниц/других списков, но writer URL у конкретного списка один. Сохранить 12/24/48, посторонние query, back/forward и сброс страницы при изменении фильтров/размера.
- Цена — calculated_price/каталожный price из ответа, `useStore.formatPrice`; не делить автоматически суммы на 100. Неизвестный stock — неизвестный, не «0»; окончательный availability/complete проверяет backend.
- Переключение региона уже есть в useStore, но его долгосрочное сохранение между перезагрузками не реализовано этим useState. Не обещать persistence и не добавлять storage. В cart/checkout учитывать cart.region_id, при явной смене использовать существующий cart.update и обновлять доставку/оплату, не показывать противоречивые цены.
- Приватные операции — только domain composables → allowlist BFF. JWT/cart_id/payment IDs не уходят в localStorage, URL или SSR payload. Sealed HttpOnly cookie, Origin/JSON checks, allowlist DTO и private/no-store/Vary Cookie сохраняются. Очередь действий SDK — UX-механизм, не замена серверным блокировкам.
- Публичные CMS/коммерческие SEO данные присутствуют в SSR. Персональные routes — SSR текущей сессии, без общего кеша. Приватные индикаторы Header можно загружать клиентским компонентом внутри ClientOnly: это не переводит всю публичную страницу в private SSR и не влияет на индексируемый контент. Не вызывать getOrCreate автоматически в Header.
- Markdown HTML приходит только из существующего серверного renderMarkdown/sanitizeHtml; `v-html` принимает его результат, а не произвольное поле CMS. Robots/canonical/OG и JSON-LD остаются в существующих helpers; индивидуальный meta title не оборачивается шаблоном повторно.

## UI Foundation

**Согласованное направление:** светлая нейтральная витрина, графитовые основные действия, белые карточки, тонкие границы, умеренные радиусы. Это продолжение существующего оформления, без нового брендбука, шрифтов, иконного пакета, темизации или анимационной библиотеки. Семантические tokens и общий shell реализованы; оформление доменных секций/полей выполняется в следующих подэтапах.

| Переменные | Предложение |
|---|---|
| Цвета поверхности | canvas `#fafafa`, surface `#ffffff`, subtle `#f5f5f5` |
| Текст / линии | ink `#171717`, muted `#525252`, border `#d4d4d4` |
| Основное действие | primary `#171717`, hover `#262626`, текст `#ffffff`; secondary белый с границей |
| Статусы | success `#047857`, warning `#92400e`, error `#b91c1c`; светлая подложка и текст/иконка, не только цвет |
| Типографика | Существующий system sans. Body 16px/1.5, small 14px/1.5, H1 30–36px/1.2, H2 24px/1.3, label 14px/medium |
| Отступы | Шаг 4px; используем 4/8/12/16/24/32/48/64px. Поля 8–12px, секции 24–48px |
| Границы / радиусы | Линии 1px; radius 8px для controls, 12px для карточек; не добавлять тени везде |
| Контейнер | Сохранить текущий max-w-5xl = 64rem; gutters 16px, от 640px — 24px. Читаемый CMS-текст до 65ch внутри; full-width template сохраняет текущую семантику |
| Адаптивность | Mobile first; целевые пороги 640/768/1024/1280px. Каталог 1/2/3 колонки как сейчас; sidebar после 1024px, на мобильном раскрываемый блок фильтров |
| Hover/focus | Hover не единственный способ открыть действие. Видимый focus-visible outline 2px с offset 2px; проверка контраста на белой/темной поверхности |
| Disabled/pending | Нативный disabled у controls, aria-disabled у недоступных ссылок; не только opacity/pointer-events. На время мутации запрет повторной отправки и доступный текст статуса |

Реализовать после согласования через существующий Tailwind 4 и небольшой `@theme`/CSS слой в `main.css`, только реально используемые tokens. Не создавать JSON token engine, отдельную тему для каждого домена или обертки над всеми HTML-элементами.

### Состояния и доступность

| Состояние | Представление и поведение |
|---|---|
| Начальная загрузка | Skeleton той же геометрии, aria-busy и текст role=status; не выдавать загрузку за пустую корзину/нет товаров |
| Обновление GET | По возможности сохранить текущий контент, показать обновление, не сдвигать layout; cancellation не превращать в ошибку пользователя |
| Empty | Контекстная причина и одно действие: сбросить фильтры / открыть каталог. Не показывать покупателю команды seed или внутренние адреса API |
| Error | Короткое безопасное сообщение, retry через существующий refresh; поля формы связаны с ошибками через aria-describedby, фокус к первой ошибке |
| Success | role=status, подтверждение результата; checkout/order и форма не отправляются повторно автоматически |
| 404 / 503 | Отсутствие сущности и недоступность источника различаются, сохраняются реальные HTTP-статусы; никаких soft 404 |

Приемочные цели: клавиатура и видимый focus, подписи полей, aria-current для страницы/активной навигации, без вложенных интерактивных элементов; touch targets около 44px; читаемость и отсутствие горизонтального overflow на 320/375/768/1024/1440px. Контраст текста проверяется фактически до приемки, а не считается выполненным по выбору hex. Уважать prefers-reduced-motion. Новая desktop/mobile компоновка не должна менять первый SSR кадр из-за чтения window ширины: использовать CSS media queries.

## Layout

- **Header:** Store name из текущего useStore (сейчас runtimeConfig), logo из useSiteSettings с текстовым fallback; меню из useNavigation('header'), каталог всегда доступен даже при пустом меню. Не вводить второй источник коммерческого имени магазина. Пустые optional настройки не ломают shell; ошибку загрузки не считать пустым успешным ответом.
- **Desktop/mobile navigation:** единые NavItem[] с текущей вложенностью (верхний уровень + children). Desktop nav и мобильное раскрытие через button с aria-expanded/aria-controls. Предлагается немодальный блок, без overlay/focus-trap инфраструктуры; Escape и переход по ссылке закрывают его, фокус возвращается к trigger при закрытии клавиатурой. Внешние ссылки сохраняют существующие правила безопасных URL.
- **Footer:** useNavigation('footer'), contacts/hours/socials/legal из useSiteSettings, отсутствие demo-технических пояснений в коммерческом представлении. Не придумывать реквизиты/контакты при пустых данных.
- **Контейнер/семантика:** header/nav/main/footer, skip-link, единый предел ширины. ContentLayout остается шаблоном тела CMS, не вторым глобальным shell; поддержка default/sidebar/full-width/landing сохраняется.
- **Breadcrumbs:** существующий ContentBreadcrumbs пригоден для коммерческих страниц по своему контракту ContentCrumb[]. Сохранить JSON-LD helper breadcrumbData, не создавать отдельную библиотеку breadcrumbs. Нейтральное имя компонента можно обсуждать позже, перенос ради имени не нужен.
- **SEO/settings:** app bootstrap/title template не удалять при извлечении layout. CMS compose использует titleTemplate=null для готового title; коммерческое SEO подключить через useStoreSeo + useSeoContent, а не прямое чтение metadata. Favicon/контакты/логотип сейчас не выведены глобально, запланированы при layout-интеграции.
- **Search/cart/account:** показывать рабочие ссылки/индикаторы по мере появления соответствующих страниц; не добавлять кнопки с мертвыми href и не создавать корзину при просмотре каталога.

## План 10.1–10.10

Этапы 10.1–10.9 реализованы в зафиксированных границах. Для 10.10 действуют [материалы приёмки](storefront-acceptance.md). Перед выпуском требуется повторная проверка утверждённого артефакта на целевом окружении.

| Подэтап | Уже есть | Недостающий объем и SDK | Критерии приемки |
|---|---|---|---|
| **10.1 Architecture & UI Foundation** | Tailwind, shell в app.vue, 13 компонентов, текущие SDK/CMS | После согласования: tokens, default layout/Header/Footer/navigation и минимальные повторяемые UI. useStore, useSiteSettings, useNavigation | Согласованы структура и визуальное направление; затем клавиатура/mobile, один main, SSR без mismatch, старые страницы/CMS и пользовательские правки сохранены. Первый проход сам по себе этап не закрывает |
| **10.2 Homepage & CMS** | Demo '/', готовые CMS/news/templates/StoreForm/SSR SEO | useHomeContent/useBanners (существующий slot home-top; дополнительные слоты пока не нужны), товары через useProducts, CMS/settings/navigation/SEO | Hero/поддержанные blocks/баннеры из CMS; опубликованное меняется без rebuild; local/medusa; пустые настройки/нет баннера; безопасный Markdown; forms/file/consent/errors; CMS404/503/301/SEO regression, без diagnostic ID/log fetch |
| **10.3 Catalog & Filters** | Native product list, 12/24/48, ProductCard, useFilters/useCatalog готовы | Facets, selected filters, sort/range/in-stock, category/collection choices через useCategories/useCollections, URL и presentation карточки, useStoreSeo | Deep-link/back-forward/clear/page reset/регион; counts только backend, запросы cancel; 0/false сохраняются; keyboard/mobile; unavailable search ≠ пустой результат; сохранена пользовательская пагинация |
| **10.4 Product Details & Reviews** | Lookup/изображения/описание/список вариантов; SDK variants/reviews/form готов | useProduct/useProductVariants/useCart, useProductReviews/useProductReviewSubmission, useStoreSeo/useSeoContent; галерея, выбор опций, покупка, published reviews/stats | 404/503, новый handle/регион не показывают старую цену; неизвестный stock не выдумывается; вариант нужен до add; опции не называются Catalog Attributes; reviews только published, покупку проверяет сервер; Product/Offer/BreadcrumbList и AggregateRating лишь при реальных published stats |
| **10.5 Search** | API/SDK поиска и suggestions, UI нет | `/search`, Header field, useSearch/useSearchSuggestions/useFilters; переиспользование catalog presentation | Пустой q не делает поиск; debounce/cancel уже SDK; старые suggestions не всплывают; Enter/Escape/клавиатура, URL q/page, clear; 503/empty различаются, без клиентского пересчета фасетов |
| **10.6 Cart** | useCart/BFF, UI нет | `/cart`, item quantity/remove, promotions, totals, индикатор | Просмотр не создает cart; guest/customer изолированы; quantity/ошибки остатка — backend; promo add/remove, refresh/reload; pending защищает UX, приватные IDs не видны в storage/URL/HTML; мутации только в isolated tests |
| **10.7 Checkout** | Реализованы guest contact/address/shipping через useCart/useShipping/BFF | `/checkout`, contact/addresses, shipping/options/calculate/select, server totals; оплата/complete STOP | Сохранение/reload, серверная валидация, доставка/смена адреса, ошибки/retry, SSR/no-store и изоляция сессий проверены. Полная покупка не принята; auth на10.8, оплата только по отдельному решению |
| **10.8 Authentication** | Реализованы useAuth/BFF страницы и CustomerIndicator, middleware customer | `/login`, `/register`, `/reset-password`, начальный `/account`; auth Checkout и отзывы | Регистрация/вход/выход/reset через существующий контракт; safe return path, noindex/private SSR, очищенный reset query/payload. Реальная изолированная приемка — PROGRESS.md; профиль/заказы10.9, оплата STOP |
| **10.9 Customer Account & Orders** | useCustomer/useOrders/useOrderTracking | Реализованы профиль, адреса, история/деталь/tracking, SSR route guard | Неавторизованный доступ закрыт до показа личных данных; чужой заказ/адрес недоступен даже по прямому URL; logout очищает прежние данные; пагинация, пустая история, backend статусы; отложен transfer по существующей email-ссылке, без нового guest lookup/OTP |
| **10.10 Storefront Acceptance** | CMS/SDK тестовая база, error.vue, SSR/redirect helpers | Общая изолированная регрессия/E2E, a11y/mobile/SSR/SEO, robots/sitemap в существующем frontend Nitro, build; useContent/useProducts/useCategories/useCollections и SEO helpers по существующим контрактам | Полный путь каталог → вариант → cart → checkout → order, auth/account/forms/reviews/CMS; private no-store, публичные метаданные в SSR, published-only sitemap и согласованный canonical/noindex; ошибки backend не soft404; production builds и фактический deployment приняты, 8.5 закрыт и нет P0/P1. Нагрузочный STOP8.7 не возобновляется этим пунктом |

Зависимости внутри порядка: в 10.4 SDK уже позволяет добавить товар в корзину, но ссылка на страницу корзины появляется только в 10.6. Чтение отзывов реализуется в 10.4; полноценный пользовательский сценарий отправки отзыва после входа проверяется после 10.8 (до этого только авторизованная isolated fixture). В 10.7 возможен гостевой checkout, покупательский сценарий повторно проверяется после auth/account. Не объявлять весь путь покупки принятым до 10.10 и не показывать мертвые ссылки на будущие страницы.

В 10.10 публичные robots.txt/sitemap.xml являются предусмотренным ранее frontend SEO-объемом, не новым backend-модулем; точный маршрут/проекция документируются при реализации в api.md. Не добавлять для этого новый SDK/кеш/очередь. Исчерпывающий sitemap нельзя объявить реализованным без проверки доступных пагинированных публичных данных и noindex-контрактов.

## Необходимые изменения и решения

### После согласования 10.1

1. В `main.css` добавить только выбранные tokens и базовые focus/typography правила; не переписывать классы всех страниц разом.
2. Извлечь Header/Footer в default layout, сохранить store initialize/titleTemplate; подключить существующие navigation/settings и мобильное раскрытие. Создать только реально используемые UI-компоненты.
3. Проверить существующие CMS и demo-страницы в новом shell, не подменять это рефакторингом каталога. Записать результаты и ограничения.
4. Продолжить 10.2–10.10 по таблице; до этого никакие папки cart/checkout/account и заглушки не создавать.

### Подтвержденные интеграционные вопросы

- **Главная и Markdown — решено в10.2:** прежний /api/content/home сохраняет Markdown text и дополняет text blocks полем bodyHtml через существующий server-only renderer. Типы/методы SDK и backend не расширены; детали frontend-проекции/приемки ниже.
- **PDP Catalog Attributes:** текущий useProduct/StoreProduct не предоставляет отдельного гарантированного DTO со схемой и значениями Catalog Attributes для детали товара; attributes в поисковом DTO этого контракта не заменяют. Не использовать Admin API или выдавать product.options за свойства. Перед 10.4 уточнить доступную публичную проекцию на конкретном сценарии; при нехватке зафиксировать контрактный блокер в разрешенном порядке freeze, не добавлять API/SDK автоматически.
- **Card DTO:** явно согласовать небольшую presentation-проекцию для StoreProduct/CatalogProduct в 10.3; без unsafe casts и глобальной архитектуры adapters.
- **Регион:** сохранить текущую семантику useStore; потребность в persistence и поведение смены региона при уже существующей cart не считать автоматически решенными. В 10.6–10.7 согласовать UX на основе готовых cart.update/refresh.
- **Canonical/filter policy:** CMS уже имеет правила; для коммерческих category/collection/filter/search URL выбрать и протестировать canonical/noindex на 10.3/10.5, не вводить новые SEO-посадочные страницы V1.1.
- **Auth/order ссылки:** UI должен обслужить готовые email URL. Guest access ограничен существующим lastOrder proof текущей сессии; перенос и сброс пароля нельзя заменить «доступом по ID».

### Согласованное направление

Предлагается сохранить светлую нейтральную палитру и ширину 64rem, system font, графитовые CTA, Header с desktop/mobile меню и Footer из CMS, без новой UI-библиотеки и без модальных menu/filter frameworks. Фундамент10.1 реализован; это не финальный дизайн всех коммерческих страниц. Остальной UI выполняется отдельными подэтапами.


## Реализация и приемка 10.1 — 14.12.2026

Архитектура и визуальное направление согласованы владельцем. Фундамент реализован; таблицы первого прохода выше описывают состояние до реализации, а будущие доменные компоненты не созданы.

- app.vue сохраняет region callOnce, загрузку settings и глобальный SEO-шаблон; добавлен favicon из CMS. Settings передаются в NuxtLayout через props без лишнего третьего запроса. Существующие consumers page SEO/settings и ContentNavigation/footer остаются штатными вызовами SDK, нового кеша нет.
- default layout содержит Header/Footer, публичное CMS-меню и фокусируемый div main-content вокруг slot. Это не второй main: исходники страниц и ContentLayout сохранены. Глобальные приватные auth/cart запросы не добавлены.
- Добавлены StoreHeader, StoreFooter, StoreNavigation, StoreMobileNavigation. Desktop submenu — нативный details/summary; mobile — button/aria-expanded/aria-controls. Escape возвращает фокус, клик/смена маршрута закрывают меню. При пустом/ошибочном меню доступен каталог; ошибки optional CMS видимы, реквизиты/контакты не выдумываются.
- Добавлены только используемые UiContainer, UiButton, UiFeedback. UiContainer — div/64rem/gutters16–24px. UiButton: type=button по умолчанию, variant=primary|secondary, disabled/pending нативно блокируют действие, expose focus для меню. UiFeedback: tone=info|success|warning|error, role=status или alert для error. Пример: `<UiButton :pending="pending" @click="refresh">Повторить</UiButton>`. UiField отложен до первой новой формы.
- Tailwind semantic tokens/focus/skip-link/reduced-motion реализованы в main.css. Явный @source сканирует app/ и при подключении как тестового Nuxt layer. Legacy-классы страниц не переписывались; адаптация всех полей/карточек/отступов доменных секций остается в следующих подэтапах. Теперь20компонентов, 1default layout, прежние6routes/32composables.

| Проверка | Фактический результат |
|---|---|
| make lint / make typecheck | exit0 / exit0; существующие предупреждения, новых ошибок нет |
| Целевые unit/SFC regression | 64/64 в6файлах: ui-foundation, cms-presentation, store-form, content-page-templates, public-composables, private-content-composables |
| Изолированный реальный Nuxt с Medusa-shaped GET fixture | SSR CMS/индивидуальный title/зарегистрированная форма/один main; пустые настройки/меню; видимый outage fallback; каталог и настоящая404 — passed |
| CONTENT_SOURCE=local на отдельном loopback Nuxt | /about,/catalog,/news200, header/footer/один main, SSR title/canonical/BreadcrumbList — passed |
| localhost:3000 после разрешения владельца | Те же SSR GET200, отсутствующая CMS404, реальные CMS и каталог11114; только чтение |
| Browser localhost:3000 | Desktop dropdown/Escape, mobile open/Escape/focus return/переход в каталог и закрытие, skip-link focus в main-content; console error/warn при проверенных переходах пуст |
| Адаптивность | Фактические CSS widths320/375/768/1024/1440, scrollWidth=innerWidth, один main; desktop nav от1024, mobile ниже. Масштаб browser-инструмента учтен по измеренному innerWidth |
| Сохранность исходников | Из92существовавших app/shared/server/config файлов изменены только app.vue и assets/css/main.css; остальные90совпали SHA256, включая пользовательские страницы/SDK/StoreForm/пагинацию |

Тесты: `pnpm --dir storefront exec vitest run tests/unit/ui-foundation.spec.ts`. SSR fixture: из storefront запустить `node tests/fixtures/ui-foundation/upstream.mjs` и `pnpm exec nuxt dev tests/fixtures/ui-foundation --host 127.0.0.1 --port 19306`; после Ready — `node tests/fixtures/ui-foundation/verify.mjs`. Порты19096/19306 должны быть свободны. Fixture не содержит БД/credentials/почты и не подключена к production Nuxt. Ее POST control меняет только оперативную память заглушки. После test config изменений дождаться Ready, иначе Nuxt временно отдаст503. Визуальная приемка не подменялась HTTP200.

Ограничения: Meilisearch предоставленного основного окружения не запущен, make status отметил недоступный сервис; поиск/backend целиком не принимались. Docker запускал владелец, рабочих POST/seed/migrations/reindex не выполнялось. Полный интеграционный набор/production build не запускались в этом объеме; 8.5/10.10 обязательны до выпуска, STOP8.7 сохранен. Home Markdown, PDP attributes, card DTO и прочие последующие вопросы не реализованы этим фундаментом.

Контраст основных текстовых tokens относительно белого surface вычислен по фактическим hex main.css: ink/primary17.93:1, muted7.81:1, success5.48:1, warning7.09:1, danger6.47:1. Это проверка палитры, не заявление о полном a11y-аудите всех состояний.

## Реализация и приемка 10.2 — 14.12.2026

Главная использует прежние useHomeContent/useBanners({placement:'home-top'})/useProducts({limit:6,order:'-created_at'})/useSeoContent и useStore. HomeHero выводит CMS hero с fallback названия/каталога; HomeBlocks поддерживает существующие text/image/link, ContentBanner — image/mobileImage/title/text/link. Никаких carousel/новых block types/форм в HomeContent/конструктора не добавлено. ProductCard и прочие страницы переиспользуются без изменения. Редактирование главной и баннеров остается в существующем CMS Admin; новые поля в backend не нужны.

Markdown home blocks теперь материализуется существующим серверным sanitizer в том же GET /api/content/home: text остается Markdown, рядом появляется bodyHtml. Это optional frontend presentation prop HomeBlocks, не изменение методов или типов SDK/HomeContent и не новый API. Null home остается null, порядок блоков сохраняется. Старый ответ без bodyHtml безопасно выводится как обычный текст, не через сырой v-html. Для единственного H1 используйте hero title, в тексте блоков — заголовки начиная с ##.

Состояния: primary home недоступен → HTTP503; home отсутствует → простая главная с магазином/каталогом и товарами; нет баннеров → нет пустой секции; баннеры/товары недоступны → безопасный warning/error/retry, пустые товары → нейтральное сообщение. Расписание баннеров и publication фильтрует существующий источник. SEO главной берет глобальные настройки через useSeoContent, canonical '/', без добавления несуществующих индивидуальных SEO-полей HomeContent. Регистрация форм на pages/news и их существующий StoreForm остаются неизменными.

Проверено:91/91 unit/SFC tests8файлов, SSR fixture verify-homepage.mjs + прежний verify.mjs, Medusa-shaped и local ContentSource, read-only localhost:3000 и browser320–1440 без overflow/ошибок hydration. Проверена смена fixture hero без rebuild, все типы блоков, безопасный Markdown, мобильный source картинки, nullable content/отказы. Изменять основной CMS через Admin ради теста не пришлось; проверка настоящего Admin publish flow была принята ранее и заново не заявляется. Working forms submission не выполнялась в основной БД.

Воспроизведение: запустить fixture как в10.1 и после Ready выполнить `node tests/fixtures/ui-foundation/verify-homepage.mjs` (из storefront). Контрольные режимы доступны только в test-only loopback upstream и меняют только его память. Существующий SDK, auth/BFF, API backend, данные и .env не менялись. Финальные make lint/typecheck exit0, новых warnings нет (остались9прежних); git diff --check и сохранность96прочих исходников подтверждены. Нагрузочный STOP8.7 не возобновлен; поиск/полный storefront/production приемка не закрываются этим подэтапом.
