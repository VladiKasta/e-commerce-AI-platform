# Forms & Submissions — этап 8.9

Статус 02.12.2026: backend/API/Admin/SDK прошли изолированную функциональную и визуальную приемку; полный make test 833/833. Lint/typecheck, backend/Admin/Nuxt и Docker builds успешны. Основное окружение не активировано; проверенная процедура в forms.md требует отдельного подтверждения. Подробные результаты и ограничения — PROGRESS.md.

## Активация Forms / Reviews в основном окружении — только после подтверждения

На 02.12.2026 основной PostgreSQL не содержит новых таблиц/колонок. Репетиция выполнена на восстановленной копии свежего backup в отдельном PostgreSQL, без API/воркеров на восстановленной БД. Применились ровно три миграции:

- Migration20261202160000 — новые store_form / form_submission и индексы/ограничения;
- Migration20261202160100 — nullable JSONB form_slugs у content_page / content_news; существующие значения остаются NULL, без backfill;
- Migration20261202170000 — новая product_review и индексы/ограничения.

Количество и отпечатки строк product, product_variant, price, order, customer, inventory_level, content_page, content_news до/после совпали (для CMS исключены только новые nullable-колонки). Новые таблицы пусты. ALTER TABLE требует кратковременной DDL-блокировки CMS; поэтому выделить окно обслуживания. Down-миграции удаляют новые данные — автоматический rollback ими запрещен.

Проверенный backup: `../headless-template-backups/shop-2026-12-02T16-44-06-575Z-bf1bfc5e.tar.gz.age`, 02.12.2026 19:44 МСК. Расшифровка и все SHA256 проверены, дамп восстановлен в пустой тестовой БД. SHA256 шифротекста: `2a4bfda020a89fd456ec59710cadc07132d0f347b40e4fc817ae96987c2b5f81`. Это проверка БД и целостности архива, не полный disaster-recovery приложения/файлов/очередей. Backup содержит dirty=true и исключает исходный код: сохранить незакоммиченные правки отдельно до активации. Если после копии появились новые записи, повторить backup по [backup.md](backup.md).

В manifest рабочей Redis-очереди events-queue: pending 0/failed 4. Очереди не очищались и не воспроизводились. Перед открытием магазина оператор отдельно разбирает failed-события; backup не содержит Redis.

Команды ниже **подготовлены, но не выполнялись на основном окружении**. Сборку и проверку backup завершить до окна обслуживания. Выполнять из корня проекта, при ошибке остановиться. Новые переменные/seed/очистка volumes не требуются:

```bash
cd /Users/vladislav/Documents/headless-template
docker compose stop medusa storefront
docker compose run --rm --no-deps init pnpm exec medusa db:migrate --skip-scripts --skip-links --skip-search
docker compose run --rm --no-deps init pnpm search:reindex
docker compose up -d --no-deps --force-recreate --wait medusa storefront
make status
make search-status
```

Флаги подтверждены в CLI Medusa 2.23.0; именно с ними прошла репетиция. Обычный make migrate дополнительно запускает native migration scripts, link sync и search migrations, поэтому для этой ограниченной активации не используется. Поисковая переиндексация нужна из-за исправления фасетов: filterable id и distinct по первичному ключу при перечислении вариантов. Она использует прежний Search Module с атомарным переключением версии; это не нагрузочная проба 8.7.6/8.7.7. До обновления настроек используется прежний facet-query: hash активной ready-версии сравнивается со штатным definition_hash. Новый distinct=primary_key включается только после совпадения. Это сохраняет чтение старого индекса без его изменения; исправление потери значений полностью активируется после reindex.

После запуска проверить реальный вход/действия Admin, доступность активной формы, published-only reviews и каталог с размерами S/M. Не создавать проверочные заказы/ответы в основном магазине: мутации приемки уже выполнены в изоляции. До успешных проверок внешний трафик не открывать. При сбое не выполнять db:rollback/down -v/seed; сохранить новые таблицы и согласовать откат кода/восстановление отдельно.

## Аудит и решение

В установленных Medusa 2.23.0 нет готового commerce-модуля динамических форм. Используем штатные Module/DML, MedusaService, Workflows, Event Bus, Locking/Cache, API middleware, Admin Routes и Medusa UI. Notification Module/SMTP/templates/retry уже реализованы в проекте и переиспользуются.

Рассмотрен [medusa-plugin-forms](https://pevey.com/medusa-plugin-forms/) 0.2.5 ([npm metadata](https://registry.npmjs.org/medusa-plugin-forms/0.2.5), опубликованные модели/validators проверены без установки). Peer @medusajs/framework/medusa/js-sdk ^2.18.0 допускает 2.23.0. Плагин дает динамические поля, ответы и событие, но его FormSubmission хранит data/ip_address/user_agent/status; не содержит снимка структуры, версии согласия, payload fingerprint/уникальной идемпотентности и комментария менеджера. Form каскадно удаляет ответы; нужные radio/rating отсутствуют в enum. Эти требования нельзя получить конфигурацией. Подключение с последующим переопределением моделей/API и миграций сложнее небольшого собственного доменного модуля; зависимость не добавляется. Это оценка пригодности для данного V1, а не утверждение о качестве плагина.

## Контракт V1

Две модели: `StoreForm` (таблица store_form) и `FormSubmission`. Поля формы — валидируемый JSON-массив, отдельная модель FormField не требуется. Формы и отзывы — независимые домены.

Форма: id, slug (unique), title, description, active, success_message, fields[], consent {required,text,version}, notification_recipients[], confirmation_email_field?, timestamps. Public DTO исключает адреса получателей и все административные настройки.

Поле: key (уникальный стабильный код), type text/textarea/email/tel/number/select/radio/checkbox/rating/date, label, required, order, placeholder?, hint?, min?/max?, min_length?/max_length?, options[{value,label}]?. Ограничения конфигурации проверяются сервером: 1–50 полей, конечные числа, min<=max, уникальные коды/варианты, варианты нужны select/radio, rating целый 1–5, дата YYYY-MM-DD. checkbox — boolean, number/rating — JSON number. HTML/JS не являются форматом данных. Публичный payload не может назначить customer_id/order_id или менять структуру формы.

Ответ: id, form_id, form_snapshot (полный публичный контракт в момент отправки), values, consent_snapshot, payload_hash, idempotency_key, status new/in_progress/processed/spam, manager_comment, timestamps. Сохраняются только валидные известные поля, произвольные metadata/HTML/файлы не принимаются. Snapshot сохраняется независимо от будущей правки или удаления формы. PII доступна только Admin API; публичных списков/чтения ответов нет. При удалении формы ответы не каскадируются; для удаления PII предусмотрено отдельное административное удаление ответа. Политика V1 — ручной контроль срока хранения оператором; автоматического бессрочного архивирования вне PostgreSQL нет.

## Маршруты V1

- GET/POST /admin/forms — пагинация, поиск, active; создание; counters total/new.
- GET/POST/DELETE /admin/forms/:id — карточка/настройки/поля; удаление определения.
- GET /admin/forms/:id/submissions — q, status, date_from/date_to, order, limit/offset.
- GET /admin/forms/:id/submissions/export — CSV тех же отфильтрованных строк, защита =,+,-,@ и управляющих префиксов, RFC4180 escaping; только Admin auth.
- GET /admin/forms/:id/stats — распределение/средняя rating-полей, вычисляется по снимкам ответов.
- GET/POST/DELETE /admin/form-submissions/:id — просмотр, статус/комментарий, удаление PII.
- GET /store/forms/:slug — только активная форма, безопасный DTO; одинаковый 404 для скрытой/несуществующей.
- POST /store/forms/:slug/submissions — {values,consent?,honeypot?}, Idempotency-Key обязателен. Успех 202 {success,message}; повтор того же payload возвращает тот же результат, другой payload с тем же key — 409. Никаких ответов/email/внутренних ID в публичном результате.

## Атомарность и безопасность

Штатный PostgreSQL Locking Module сериализует запись формы/отправку; unique(form_id,idempotency_key) — окончательный DB guard. Сначала сохранение PostgreSQL, затем штатное событие MedusaService для Notification subscriber; неуспех email не отменяет сохранение. Event payload только {id}. Notification idempotency_key привязан к submission/получателю, существующий retry Notification Module переиспользуется. Snapshot/контактные данные читаются подписчиком из БД, не переносятся в payload Event Bus. Нет новой очереди/сервиса/провайдера SMTP.

Rate limiting расширяет существующий Cache+Locking middleware, honeypot имеет нейтральный успешный ответ без создания записи. Лимиты тела/числа полей/длин действуют на сервере; явное согласие требуется только когда включено в форме, в snapshot сохраняются текст/версия. Значения выводятся как текст с экранированием, не исполняются как HTML. Для писем и CSV используются серверные escaping/neutralization. Не логируются values/email/IP; для rate keys используются HMAC. Idempotency-Key не позволяет читать ответ или определить чужие данные.

## Admin и CMS

Список форм с counters, карточка с вкладками «Поля», «Ответы», «Настройки». Поля редактируются штатными Input/Select/Switch/Textarea, порядок числом и кнопками, без drag-and-drop конструктора. Ответы — пагинация/фильтры/поиск/просмотр snapshot/статус/комментарий/CSV/статистика.

CMS получает отдельный валидируемый список form_slugs у страниц/новостей; при сохранении проверяется реестр форм. Никаких HTML/iframe/JS/import shortcodes. Публичный ContentSource передает только slug; удаленная/выключенная форма не раскрывается. Вставка и отображение StoreForm.vue — этап 10; rich text pipeline не начинает исполнять произвольные конструкции.

## Приемка

Unit: конфигурация/все типы и ограничения, согласие, канонический payload, CSV injection, snapshot/rating statistics. Isolated integration: Admin auth/CRUD/UI contract, public allowlist/404/валидация/honeypot/rate limit, конкурирующий повтор/409, правки/удаление формы не меняют snapshot, manager filters/comment/CSV, persisted submission при notification failure, CMS зарегистрированные ссылки. После приемки backend — Frontend SDK useForm/useFormSubmission, затем общий lint/typecheck/full test. До фактических проверок этап не завершен.

## Использование и ограничения V1

Admin: «Формы» → «Создать форму» → настройки и вкладка «Поля». В карточке «Ответы» доступны фильтры, CSV, исторические значения, статус и комментарий менеджера. CMS принимает зарегистрированные slug форм. Деактивация скрывает форму публично. Перед удалением определения экспортируйте/обработайте ответы: после удаления они сохраняются и доступны по административным ID/API, но отдельного UI общего архива удаленных форм нет. Для удаления PII — DELETE /admin/form-submissions/:id.

SDK и примеры: [useForm/useFormSubmission](composables.md#формы-и-отзывы-публичные-интерфейсы-и-примеры). После перезагрузки браузера для продолжения той же попытки нужен явно переданный прежний неприватный ключ; автоматического хранения ответов/ключа нет. PostgreSQL сохраняет ключи при перезапуске backend.

Обычный список использует PostgreSQL pagination. Поиск по JSON, CSV и статистика просматривают данные страницами по 100, без дополнительного поискового индекса. Нагрузочная приемка больших объемов ответов не проводилась. Лимит 10/IP/60с общий для форм; за Nitro при недоверенном proxy backend видит IP BFF. Перед production требуется настройка доверенного proxy; произвольный X-Forwarded-For не принимается. Существующий limiter fail-open при сбое Cache/Locking.

Job повторяет созданные failure-уведомления, но не восстанавливает событие, потерянное до создания Notification; ответ остается источником истины. Фактическая изолированная проба отключения Mailpit: Store POST 202, PostgreSQL count=1, Notification status=failure. Оператор задает адреса, текст согласия и срок хранения. Новых env-переменных нет. Основной магазин не мигрировался: активация схем — по ограниченной процедуре в разделе активации после отдельного подтверждения.

Контекст отправки V1 — форма/исторический snapshot/согласие/дата. Владелец подтвердил достаточность 02.12.2026; отдельный URL страницы не хранится.
