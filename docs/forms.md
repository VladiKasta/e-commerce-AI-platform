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

## Расширение 03.12.2026: файловые поля (согласовано владельцем)

Владелец расширил прежнюю границу V1 без вложений: поле `file`, 5 MiB по умолчанию, настройка `max_file_size_mb` 1–20 для каждого поля. Один файл на поле, до пяти файлов и 20 MiB исходных байтов суммарно на ответ. Ограничения проверяются сервером, Content-Type браузера не считается доказательством формата. Поддерживаемые семейства: текстовые документы, фото и аудио; точный allowlist расширений/сигнатур фиксируется в коде и API. Скрипты/архивы/активные HTML/SVG не включаются в обещание «все форматы».

Минимальный поток переиспользует существующий JSON submit, Nitro BFF, штатный File Module и file-protected: File в SDK кодируется в base64 только на время отправки; в form_submission.values остаются метаданные/ссылка на приватный файл, не base64. Публичный ответ не содержит file IDs/URL. Вложения сохраняются вместе с ответом, повтор с прежним ключом не создает новые файлы. Скачивание — через существующий авторизованный Admin download с attachment/no-store/nosniff. Email получает уведомление, а не вложения. SQL-модель ответов не меняется (существующий JSON values).

Размещение: любой Nuxt page/component может вызвать useForm(slug) и useFormSubmission(slug) и отрисовать поля. CMS pages/news уже сохраняют form_slugs и возвращают formSlugs, но это ссылки на зарегистрированные формы, не автоматический рендер. StoreForm.vue добавлен 03.12.2026; произвольного CMS page route в текущей витрине нет; их отсутствие не подменяется изменением пользовательского catalog.vue. Рабочий пример размещения приведен ниже.

### Разместить форму на собственной Nuxt-странице

Да, composables доступны в любом app/pages/*.vue или компоненте. Ниже пример страницы для **заранее зарегистрированной активной формы** contact с полями email (email), message (textarea) и attachment (file, необязательное). Эти коды надо создать в Admin либо заменить на свои. Настройки согласия берутся с backend. Это пример, не добавленный маршрут/изменение catalog.vue:

```vue
<script setup lang="ts">
const definition = await useForm('contact')
const sender = useFormSubmission('contact')
const email = ref(''), message = ref(''), consent = ref(false)
const attachment = shallowRef<File>()
const form = computed(() => definition.data.value?.form)
const fileField = computed(() => form.value?.fields.find(f => f.key === 'attachment'))
const accept = computed(() => fileField.value?.accepted_extensions?.map(e => `.${e}`).join(','))
function chooseFile(event: Event) {
  attachment.value = (event.target as HTMLInputElement).files?.[0]
}
async function send() {
  try {
    await sender.submit({ values: {
      email: email.value, message: message.value,
      ...(attachment.value ? { attachment: attachment.value } : {}),
    }, consent: consent.value })
  } catch { /* sender.error содержит нормализованную ошибку */ }
}
const pending = sender.pending, error = sender.error, result = sender.data
</script>
<template>
  <p v-if="definition.pending.value">Загрузка формы...</p>
  <p v-else-if="definition.error.value">Не удалось загрузить форму</p>
  <form v-else-if="form" @submit.prevent="send">
    <h1>{{ form.title }}</h1>
    <label>Email <input v-model="email" type="email" required></label>
    <label>Сообщение <textarea v-model="message" required /></label>
    <label v-if="fileField">Вложение
      <input type="file" :accept="accept" :required="fileField.required" @change="chooseFile">
      До {{ fileField.max_file_size_mb }} MiB
    </label>
    <label v-if="form.consent.required">
      <input v-model="consent" type="checkbox" required>{{ form.consent.text }}
    </label>
    <button :disabled="pending">Отправить</button>
    <p v-if="error">{{ error.message }}</p>
    <p v-if="result">{{ result.message }}</p>
  </form>
  <p v-else>Форма недоступна</p>
</template>
```

Для произвольного набора динамических полей используйте StoreForm.vue (см. раздел ниже) либо собственные контролы по field.type. CMS страницы/новости уже позволяют зарегистрировать slug формы в form_slugs, а публичный DTO возвращает formSlugs. Нужен renderer страницы/компонента, который читает эти slugs и отображает соответствующие формы: одна настройка в Admin сама HTML-форму не вставляет. Файловое поле в Store DTO дополнительно содержит accepted_extensions и эффективный max_file_size_mb.

Точный список: txt/md/csv/tsv/log/json/xml/yaml/yml/ini/cfg/conf (UTF-8), pdf/rtf/doc/docx/odt, jpg/jpeg/png/gif/webp/bmp/tif/tiff/heic/heif/avif, mp3/wav/ogg/opus/flac/m4a/aac/amr/webm/aiff/aif. HTML/SVG, исполняемые расширения и общие архивы не принимаются; все существующие форматы в мире не обещаются. Сигнатуры не являются антивирусом; сервер не открывает/конвертирует содержимое и не распаковывает документы. Download принудительно attachment; менеджер должен обращаться с полученным файлом как с недоверенным.

Границы хранения: в обычной ошибке сохранения новые файлы удаляются; принудительное завершение процесса между записью File Module и PostgreSQL может оставить приватный orphan (распределенной транзакции FS/DB нет). Такая очистка требует отдельной контролируемой проверки; отдельные очереди/GC/антивирусные сервисы этой задачей не создавались. Удаление ответа удаляет его файлы, затем запись; при ошибке можно повторить. Хранилище ограничено размером запроса и действующим rate limit формы, но глобальная дисковая квота/antivirus не добавлены. В reverse proxy нужен соответствующий body limit для JSON/base64 (29 MiB), не глобальное ослабление остальных маршрутов.

## StoreForm: готовый компонент по slug (03.12.2026)

Компонент `storefront/app/components/StoreForm.vue` доступен через Nuxt auto-import на любой странице/в компоненте:

```vue
<template>
  <StoreForm slug="contact" submit-label="Отправить заявку" @success="onSaved" />
</template>
<script setup lang="ts">
import type { FormSubmissionResult } from '#shared/types/forms'
function onSaved(result: FormSubmissionResult) {
  console.info(result.success) // не логируйте содержимое ответа/персональные данные
}
</script>
```

Сначала создайте активную форму с таким slug в Medusa Admin. `slug: string` обязателен и реактивен; `submitLabel?: string` по умолчанию «Отправить». События: `success(FormSubmissionResult)` после подтвержденной отправки и `error(CommerceErrorData)` при ошибке отправки. Ошибка загрузки показывается внутри с кнопкой повтора; отсутствующая/неактивная форма — «Форма недоступна». Никакой отправки при SSR: useForm обеспечивает серверное чтение/hydration, запись — только submit через существующий защищенный Nitro BFF.

Отображаются все типы backend: text/textarea/email/tel/number/select/radio/checkbox/rating/date/file, порядок, label/placeholder/hint/required и ограничения. Rating — select с целыми значениями min..max (по умолчанию 1..5); checkbox — одно булево значение. Файловое поле — один файл, accept из backend, локальная проверка пустоты/размера, затем существующий SDK/сервер проверяют совокупный лимит и содержимое. Согласие отображается при required или непустом тексте, обязательность задает backend. Текст выводится через Vue interpolation, без HTML.

При отправке поля блокируются, отображаются pending/error/success. После ошибки значения сохраняются для повтора с прежним ключом идемпотентности; редактирование начинает новую попытку. После успеха личные значения/File освобождаются, кнопка «Заполнить еще раз» очищает результат и начинает новый ответ. Смена slug/покупателя очищает локальные значения, включая native file input; запоздалая ошибка старого контекста не показывается в новом. Уже подтвержденную сервером запись это не отменяет. Личные значения не используют useState/localStorage. Несколько экземпляров формы имеют уникальные SSR-совместимые ID/имена radio-групп через Vue useId.

Стили компонента scoped, задают только расположение/отступы, без изменений дизайна существующих страниц. Для CMS используйте зарегистрированные ссылки, например `<StoreForm v-for="slug in page.formSlugs" :key="slug" :slug="slug" />` внутри собственного renderer страницы. Сам CMS renderer/новые страницы задачей не добавлены.

Тестовая Nuxt-layer `tests/fixtures/store-form` не подключается в production: визуальная/функциональная проверка выполняется только с изолированным Medusa и тестовой формой `store-form-component-preview`. Никаких новых production API, миграций, зависимостей или инфраструктуры.

03.12.2026: новые CMS-маршруты Nuxt используют ContentForms → StoreForm по зарегистрированным page/article.formSlugs; произвольные HTML-формы/динамические компоненты из Markdown не исполняются. Контент и форма поступают в SSR, submit остается явным клиентским действием через прежний BFF. Обязательное согласие/файлы/лимиты/идемпотентность не менялись. Пример привязки остается в Medusa Admin form_slugs; новая страница не требует изменения исходников или пересборки. Приемка и зависимость 301 — PROGRESS.md.
