# Product Reviews — этап 8.10

Статус 02.12.2026: backend/API/Admin/SDK прошли изолированную функциональную и визуальную приемку; полный make test 833/833. Lint/typecheck, backend/Admin/Nuxt и Docker builds успешны. Основное окружение не активировано; проверенная процедура в forms.md требует отдельного подтверждения. Подробные результаты и ограничения — PROGRESS.md.

## Аудит штатных механизмов и плагинов

[Официальное руководство Medusa](https://docs.medusajs.com/resources/how-to-tutorials/tutorials/product-reviews) описывает отзывы как custom module, не готовую commerce-функцию. Проверены штатные Module/DML, MedusaService, Query API, Workflows/Steps, Locking, Store auth, Admin Routes/Widgets — используются без изменения ядра.

Кандидат [@lambdacurry/medusa-product-reviews](https://medusajs.com/integrations/lambdacurry-product-reviews) 1.4.0: опубликованные [npm metadata](https://registry.npmjs.org/@lambdacurry/medusa-product-reviews/1.4.0), модели, Store routes и workflows прочитаны без установки. Есть отзывы, moderation, responses/stats, изображения и отдельный SDK. Peer MikroORM зафиксирован 6.4.16 (проект 6.6.17), дополнительно zod3, luxon, plugins-sdk; модель содержит name/email/order IDs, но не обязательный customer_id/уникальный customer-product pair. Контракт verified purchase/безопасной проекции и требуемая конкурентная защита не подтверждены этим пакетом. Изменять его ORM/модели/API и отключать лишние возможности сложнее одного собственного ProductReview на стандартном Medusa Framework. Плагин не устанавливается. Основной источник решения — проверенный опубликованный код и контракт текущего V1, не предположение о полной совместимости из диапазона Medusa >=2.5.

## Контракт V1

ProductReview: id, product_id, customer_id (только auth_context), verified_order_id (только сервер), rating integer 1–5, title, body, status pending/published/unpublished/rejected, store_reply?, published_at?, timestamps. Один отзыв на customer/product, включая pending/rejected; public submit не редактирует/не удаляет существующий отзыв. Совпадающий повтор возвращает существующую квитанцию, несовпадающий — конфликт. Администратор может удалить отзыв явно. Нет FormSubmission связи, фото, голосования, рейтинга в Meilisearch/фасетах/сортировке.

Подтвержденная покупка проверяется сервером по собственному неотмененному заказу покупателя, содержащему product_id и подтвержденному оплатой/доставкой; body не принимает customer_id/order_id. Используется штатный getOrderDetailWorkflow с фильтром customer_id/is_draft_order=false: native payment_status captured/partially_refunded/refunded либо fulfillment_status delivered. Отмененный/draft заказ исключен; проверяется положительное количество нужного товара. Исторический возврат не отнимает факт подтвержденной покупки. Собственные агрегаторы оплаты/доставки не создаются. Отсутствие покупки — 403 без раскрытия чужих заказов. Товар должен быть опубликован и доступен sales channel ключа, как штатный Store API.

Admin API: GET /admin/product-reviews (product/rating/status/date/q/limit/offset), GET/POST/DELETE /admin/product-reviews/:id, GET /admin/products/:id/review-stats. Статусы меняет только Admin; store_reply — простой текст. Admin Route «Отзывы» с очередью pending и фильтрами; Widget product.details.after показывает published average/count/distribution, pending_count, ссылку на очередь товара.

Store API: GET /store/products/:id/reviews — только published и публичный DTO {id,rating,title,body,store_reply,published_at,verified_purchase:true}, count/limit/offset + stats; POST там же — обязательная customer auth, {rating,title,body}. customer_id/email/order IDs/metadata не выходят в public DTO. Aggregate только published; computed на сервере, без счетчиков/кеша/поискового индекса, требующих дополнительной синхронизации.

Защита: существующий rate limiter Cache+Locking, unique(customer_id,product_id), серверная проверка покупки, модерация по умолчанию, ограничения длины/HTML, публичные данные без имени/email/customer/order IDs. Общий Locking Module сериализует согласованные изменения/статистику по product. События MedusaService несут только {id}, инфраструктура Event Bus переиспользуется.

## SDK и приемка

Backend принимается до frontend. Затем useProductReviews (публичный read) и useProductReviewSubmission (защищенная отправка через готовый Nitro BFF); HTTP transport/errors/useAsyncData не дублируются. UI витрины/рейтинг/JSON-LD — этап 10.

Isolated tests: pending невидим/не входит в рейтинг, публикация/unpublish/reject/delete и ответ магазина, фильтры/Admin auth, чужой/неоплаченный/отмененный заказ, draft/outside channel товар, forged customer/order fields, concurrent duplicate, repeated abuse/rate limiting, публичная проекция без PII, согласованная статистика и widget/API контракт. Unit — собственная валидация, eligibility, projection/stats. Финал — lint/typecheck/full test. До фактической приемки этап не отмечается завершенным.

## Использование и границы

Admin: «Отзывы» открывает очередь pending; фильтры по товару/рейтингу/статусу/дате/тексту. Карточка позволяет сохранить ответ магазина, опубликовать, снять публикацию, отклонить, удалить. В штатной карточке товара блок «Отзывы» показывает среднее/распределение опубликованных, published/total/pending counts и ссылку на очередь товара.

SDK: [useProductReviews/useProductReviewSubmission](composables.md#формы-и-отзывы-публичные-интерфейсы-и-примеры). Авторизация и закрытый JWT используют готовый Nitro BFF. Публикация принадлежит менеджеру. Новый текст той же пары покупатель/товар конфликтует, включая rejected; возможность пересмотра дает менеджер явным удалением. Срок хранения и удаление PII контролируются вручную. Customer/order IDs доступны только Admin API.

Проверка покупки просматривает собственные заказы покупателя страницами по 100 и использует native getOrderDetailWorkflow для совпавших товаров. Для большой истории возможна дополнительная задержка; нагрузочная приемка не проводилась. Возврат не отменяет исторически подтвержденную покупку, отмененные заказы исключены. Повтор созданного отзыва не перепроверяет оплату, возвращая прежнюю квитанцию.

Перезапуск backend не сбрасывает unique customer/product и модерацию. Advisory lock освобождается PostgreSQL при потере соединения; прямой kill/restart в автоматических сценариях не проводился. Рейтинг не добавлялся в Meilisearch/каталог/сортировку/фасеты. Витринные компоненты и JSON-LD — этап 10. Основной магазин не мигрировался: активация схем — по [ограниченной процедуре Forms/Reviews](forms.md#активация-forms--reviews-в-основном-окружении--только-после-подтверждения) после отдельного подтверждения.
