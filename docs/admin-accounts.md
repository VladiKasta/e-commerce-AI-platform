# Управление администраторами

Локальные операторские команды используют Medusa2.23 User/Auth Module, createUsersWorkflow/removeUserAccountWorkflow и native Auth.updateProvider. Ни SQL-записи в таблицы auth, ни собственных хешей, ни новой авторизации нет. Требуются правильный корневой .env, работающие PostgreSQL/Redis/Meilisearch и права Docker/хоста; это эквивалентно полному административному доступу. Команды не являются публичным API.

|Команда|Действие|
|---|---|
|make admin-list|ID/email и количество Admin, без identity metadata/хешей|
|make admin-create|Создать дополнительного постоянного администратора; существующему не меняет пароль|
|make admin-password|Сменить или восстановить пароль существующего email без SMTP; прежний пароль не нужен доверенному оператору|
|make admin-email|Заменить учетную запись: новый email/пароль → проверка Auth → удаление старого native account|
|make admin-remove|Удалить подтвержденный email, если остается хотя бы один Admin|

Пароль вводится скрыто с подтверждением12–256символов. Email удаления вводится повторно. Общий native Locking.execute сериализует эти инструменты; last-admin guard действует в них, не является глобальным изменением Medusa Admin API. Native UI дополнительно запрещает self-delete. Одновременные действия сторонних Admin API вне этой блокировки требуют операторской координации.

## Новый email и первоначальная учетная запись

Native User.email и emailpass entity_id — разные сущности. Простая правка User.email не переносит login identity. Поэтому `admin-email` использует безопасную замену, а не прямую запись Auth таблиц. Создается новый user ID; индивидуальные роли/allowlists/audit-привязки автоматически не переносятся. При настроенном RBAC сначала спланировать native role assignments; backup operator allowlist обновить отдельно. Если индивидуальные grants обязательны, использовать native invite/new account, проверить его реальные права, затем admin-remove старого. Не считать новый login проверкой всех разрешений.

Для замены первоначального оператора: иметь backup и вторую рабочую сессию → создать и проверить второй доступ → выполнить замену/удаление старого → проверить отказ старого login. `make up` больше не воскрешает bootstrap email: Admin credentials отсутствуют в Compose/init. Отдельная неизменяемая initial/demo учетная запись не требуется.

## Восстановление без SMTP

`make admin-password`: email существующего пользователя и новый скрытый пароль. Используется native Auth.updateProvider('emailpass',{entity_id,password}), результат проверяется native authenticate и user binding. Хеши не читаются и не редактируются. При утрате/повреждении identity использовать новый emergency account через admin-create, проверить доступ, затем решать удаление старого; не чинить SQL-хеши вручную.

Password-reset HTTP API Medusa есть, но проектный email-subscriber обслуживает только customer: Admin reset-письмо не доставляется. Эти операторские команды закрывают recovery **без SMTP**. `medusa user -p …` не рекомендуется: пароль попадает в process argv/history. Совместимый pnpm create-admin принимает только stdin JSON, не ADMIN_PASSWORD из .env.

## Автоматизация

`secret-manager-command | make admin-password ADMIN_FLAGS=--non-interactive` (аналогично create/email/remove). JSON:

- create/password: `email`, `password`, `passwordConfirmation`;
- email: те же поля плюс `newEmail`, `confirmEmail` (старый email);
- remove: `email`, `confirmEmail`;
- list: payload не нужен.

Пароли никогда не передаются в Make flags. Ошибки не выводят request/provider error; диагностика — статус операции и безопасные сообщения. Не включать shell xtrace/полный stdin tracing в CI. Нельзя гарантировать тайну от root/Docker operator или записи самой терминальной сессии; ограничить права на хост.

## Ограничения Medusa OSS

В установленной2.23 есть штатные RBAC-aware workflows/routes. Проект не вводит собственную RBAC-политику; разные права менеджеров не подразумеваются автоматически. Парольный update не равен отзыву уже выданных stateless JWT: текущие access tokens действуют до TTL. При компрометации нужны согласованная процедура отзыва/ротации и проверка активных сессий. Runtime проверка отзыва после удаления и необходимый project guard приведены ниже. Работа основных production accounts этой приемкой не менялась.

## Восстановление по email и отзыв доступа — 09.12.2026

В штатной форме Admin «Reset password» вводится email существующего оператора. Native `/auth/user/emailpass/reset-password` генерирует `auth.password_reset` с actor_type=user. Наш `backend/src/subscribers/admin-password-reset.ts` отправляет шаблон `admin-password-reset` через существующий Notification Module. Ссылка — настроенный `MEDUSA_PUBLIC_URL/app/reset-password?token=…`, срок900с, одноразовое применение проверяет native Auth. Запрос HTTP201 сам по себе не подтверждает доставку. Проверить Notification status и Mailpit/SMTP; после длительного отказа запросить новую ссылку. Неизвестный email также получает нейтральный ответ без письма. `make admin-password` остается отдельным аварийным сценарием без SMTP, а не проверкой email-восстановления.

В изоляции подтверждено: ранее выданный JWT после смены пароля продолжает давать200. До исправления после удаления user он тоже давал200. Минимальный middleware `backend/src/api/middlewares/active-admin.ts` после native authenticate проверяет существование User: удаленный user получает401; недоступность User service —503. Native invite registration и API-key auth сохранены. Система токенов и Auth Module не заменялись. Ранее выданный JWT активного user сменой пароля не отзывается.

Native `DELETE /auth/session` завершает сессию вызывающего, а не все выданные access JWT; штатного индивидуального отзыва произвольного JWT здесь нет. При компрометации: создать и проверить второй постоянный доступ → удалить скомпрометированного user через native API/операторский инструмент → убедиться, что старый JWT получает401 → отдельно отозвать его secret API keys штатным `POST /admin/api-keys/:id/revoke`. При необходимости немедленного глобального отзыва согласованно ротировать JWT_SECRET во всех процессах; COOKIE_SECRET для native sessions, NUXT_SESSION_PASSWORD при компрометации BFF sessions. Это завершит и другие затронутые сеансы; смена конфигурации основного магазина требует отдельного решения. Самостоятельной JWT blacklist/нового Auth Module нет.

В текущем medusa-config jwtExpiresIn не переопределен: framework2.23 default —1d. Это срок access JWT, он отличается от900с reset JWT. Изменение срока/ротация основного магазина в текущую изолированную приемку не входят.
