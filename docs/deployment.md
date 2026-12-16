# Развертывание: чистая машина и production

**Актуальная процедура VPS на 14.12.2026** — [production.md](production.md), [лабораторный manifest](production-lab.json). Отдельный docker-compose.production.yml запускает только собранные приложения, worker, хранилища и Nginx. Не накладывать на dev Compose. Сведения ниже о прошлых проверках и dev-запуске сохранены для истории. Перенос основного магазина требует отдельного решения.

Дата: 03.12.2026. Сверено с текущими Makefile, Dockerfile, Compose, .env.example и исходниками. PDF: [Инструкция развертывания](deployment-guide.pdf).

## 1. Какой сценарий выбрать

- **Новая машина для разработки/demo:** рабочая процедура разделов 2-4, существующий Docker Compose и `make init`.
- **Новый production-магазин:** разделы 5-9. Это порядок подготовки и запуска после реализации/приемки production runtime. Готового production Compose, reverse proxy, TLS и process supervisor в репозитории нет.
- **Перенос существующего магазина:** раздел 10 и [backup.md](backup.md). Пустая установка с seed не заменяет восстановление.

Текущие Dockerfile и Compose запускают `medusa develop` и `nuxt dev`, монтируют исходники; Meilisearch имеет MEILI_ENV=development, Redis не имеет persistent volume. **NODE_ENV=production и make up не превращают этот стек в production.** `make build` собирает dev-oriented образы, а не готовый release с собранными Admin/Nitro. Исполняемая production-инфраструктура в рамках этой документационной задачи не добавлялась и не проверялась.

## 2. Чистая машина: установить инструменты

Пример хоста - Ubuntu Server 24.04 LTS. На macOS используйте Docker Desktop и инструменты хоста; команды apt относятся только к Ubuntu. Доступ к Docker требует соответствующих прав; группа docker дает привилегированный доступ к хосту, не добавляйте в нее случайных пользователей.

```bash
sudo apt-get update
sudo apt-get install -y git make openssl curl ca-certificates
```

Установите Docker Engine, Buildx и Compose plugin по [официальной инструкции Ubuntu](https://docs.docker.com/engine/install/ubuntu/). На macOS - [Docker Desktop](https://docs.docker.com/desktop/setup/install/mac-install/). Не запускайте случайные install-скрипты. После установки проверьте:

```bash
docker --version
docker compose version
docker info
make --version
openssl version
curl --version
```

PostgreSQL/Redis/Meilisearch и Node.js/pnpm на хосте для обычного Docker-сценария не нужны. Для backup CLI отдельно нужны Node.js и age - [backup.md](backup.md). Репозиторий использует pnpm 12.23.0; Node в Docker 24.22.3. Остальные версии - README и lockfile. Не устанавливайте другой latest вместо зафиксированной версии проекта.

Не задается неподтвержденный минимальный размер VPS. Ресурсы измеряются для конкретного каталога/нагрузки; ранее параллельные dev/test стеки и сборки приводили к OOM в Docker VM около 8 GiB. Выполняйте тяжелые проверки/сборки последовательно, контролируйте диск и память.

## 3. Чистая машина: получить код и запустить demo

**Только новый checkout и отдельные пустые volumes.** Замените URL на реальный адрес своего репозитория; приватные ключи/токены не помещайте в URL команд.

```bash
git clone <URL_ВАШЕГО_РЕПОЗИТОРИЯ> headless-template
cd headless-template
# При необходимости выберите согласованный tag/commit.
cp .env.example .env
```

Откройте `.env`: при необходимости задайте STORE_LOCALE/STORE_CURRENCY, при необходимости свободные MEDUSA_PORT/NUXT_PORT и согласованные URL/CORS. Для локального demo оставьте NODE_ENV=development, MAILPIT_ENABLED=true, SMTP_HOST=mailpit, SEED_DEMO_DATA=true. Секреты оставьте пустыми для генерации, не подставляйте примерные пароли.

```bash
make init
chmod 600 .env
make status
```

make init проверяет зависимости, генерирует отсутствующие секреты, поднимает инфраструктуру, собирает образы, выполняет миграции/seed/создание администратора и запускает приложения. Существующие секреты не перезаписываются. Созданный publishable key записывается в корневой .env. Не публикуйте его содержимое/вывод `docker compose config`: конфигурация содержит секреты.

Адреса по умолчанию: storefront http://localhost:3000; Admin http://localhost:9000/app; backend health http://localhost:9000/health; Mailpit http://localhost:8025. Admin email/password вводятся в make install, пароль не сохраняется. Актуальные установка/recovery — INSTALL.md/admin-accounts.md. PostgreSQL, Redis и Meilisearch доступны только внутри Docker-сети. Dev-порты приложений нельзя открывать в интернет: для удаленного demo ограничьте доступ сетью/SSH-туннелем и проверьте правила Docker port publishing.

## 4. Приемка и повседневные команды

```bash
make status
curl -fsS http://localhost:9000/health
curl -fsS http://localhost:3000/api/health
make lint
make typecheck
make test
```

`make test` создает новый изолированный demo-магазин, не тестирует production и сохраняет тестовые volumes. Проверки не заменяют браузерную приемку: войдите в Admin, проверьте каталог/размеры/цены и сценарий корзины на demo; email должен попадать в Mailpit. Не создавать проверочные заказы в действующем магазине.

`make up` - поднять существующий dev-стек; `make down` - остановить с сохранением volumes; `make logs` - логи. `make up` не запускает setup-profile init и не управляет аккаунтами; Compose остается dev runtime, а не production deploy manifest. `make init`, `make seed` и `make migrate` - операции с данными, а не проверки health. Seed идемпотентен, но может синхронизировать коммерческие настройки/каналы/платежи.

Не используйте `down -v`, `docker volume prune`, удаление .env или новый seed как универсальный способ исправления ошибки. При изменении пароля PostgreSQL в .env существующий volume не обновляет роль автоматически. Исследуйте конкретную причину; сохраняйте данные.

## 5. Production: что подготовить до запуска

Production release должен содержать отдельно собранный backend/Admin и Nuxt Nitro. Нужен утвержденный deployment manifest или service units с restart/health/logging, внедрением env и устойчивыми хранилищами. Таких файлов в текущем дереве нет; **не существует готовой команды make deploy**.

Минимальные требования к runtime:

- Medusa стартует из собранного `.medusa/server` через `pnpm start` (medusa start), а не develop; зависимости соответствуют release и lockfile.
- Nuxt стартует `node .output/server/index.mjs` после build с Node preset, без dev/preview в качестве production runner.
- Исходники и .env не монтируются целиком в публичный runtime; секреты не попадают в image, frontend bundle и логи. Единственный конфигурационный источник - защищенный корневой .env, разрешенные значения передаются процессам launcher/manifest.
- Persistent PostgreSQL, Redis с явно проверенной persistence-политикой, Meilisearch и public/private media. Redis содержит не только кеш, но и workflow/event состояние; текущий Redis без volume непригоден как production-политика сохранности.
- HTTPS reverse proxy с точными доменами, ограниченными входными портами и корректными forwarded headers; 5173/3000/9000 и инфраструктурные порты не публикуются напрямую в интернет.
- Backup/restore, мониторинг health/диска/памяти/очередей, логи и порядок обновления приняты отдельно.

Уточнение10.12: установленный ConfigManager2.23 автоматически читает MEDUSA_WORKER_MODE, если workerMode не задан явно; это проверено recovery server-mode. DISABLE_MEDUSA_ADMIN с admin.disable в текущем конфиге отдельно не связан. Если нужен split/масштабирование - подключить штатный workerMode и admin.disable, затем проверить jobs/subscribers. Не создавать новый Event Bus. До этого нельзя считать несколько копий приложения принятой HA-схемой.

## 6. Production: окружение и домены

Пример доменов: storefront `https://shop.example.com`, API/Admin `https://api.example.com` (Admin на /app). Домены условные; заменить на свои. Корневой .env не копировать в публичную директорию. Секреты для нового магазина - новые, для переноса - сохранить/ротировать осознанно.

```dotenv
NODE_ENV=production
SEED_DEMO_DATA=false
MAILPIT_ENABLED=false
MEDUSA_PUBLIC_URL=https://api.example.com
NUXT_PUBLIC_SITE_URL=https://shop.example.com
STORE_CORS=https://shop.example.com
ADMIN_CORS=https://api.example.com
AUTH_CORS=https://shop.example.com,https://api.example.com
CONTENT_SOURCE=medusa
```

Также требуются настоящие SMTP_HOST/PORT/SECURE/USER/PASSWORD и SMTP_FROM_EMAIL, POSTGRES_* / REDIS_URL / MEILISEARCH_* и секреты JWT_SECRET/COOKIE_SECRET/NUXT_SESSION_PASSWORD. Не переносите SMTP_HOST=mailpit в production. Значение NUXT_SESSION_PASSWORD не короче 32 символов; ротация завершит текущие BFF-сессии. Пустые секреты можно сгенерировать штатным `bash infrastructure/scripts/generate-secrets.sh`, но на переносе сначала восстановить нужную конфигурацию, не генерировать ее заново вслепую.

В текущем Compose DATABASE_URL и часть NUXT_* собираются из корневых переменных. В новом runtime это mapping нужно сохранить явно: MEDUSA_INTERNAL_URL -> NUXT_MEDUSA_URL, MEDUSA_PUBLIC_URL -> NUXT_PUBLIC_MEDUSA_URL, MEDUSA_PUBLISHABLE_KEY -> NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY, CONTENT_SOURCE -> NUXT_CONTENT_SOURCE; STORE_NAME/LOCALE/CURRENCY -> NUXT_PUBLIC_STORE_NAME/LOCALE/CURRENCY. Nitro не подгружает .env автоматически как dev. Передать root .env процессу без mapping недостаточно. Публичный ключ привязать к правильному Sales Channel.

Для backend передать DATABASE_URL/REDIS_URL и остальные зарегистрированные конфигурационные значения. В текущем medusa-config SSL PostgreSQL отключен: managed/external БД с обязательным TLS требует отдельной проверки/адаптации databaseDriverOptions, не только смены URL. Не открывать базу без TLS в интернете.

NUXT_PUBLIC_SITE_URL должен точно совпадать с браузерным Origin: BFF проверяет его на мутациях. HTTPS siteUrl включает Secure cookie. Прокси должен сохранять правильные Host/схему, ограничивать доступ к внутренним слушателям, а AUTH_RATE_LIMIT_TRUST_PROXY можно включить только за прокси, который перезаписывает X-Forwarded-For. CORS не заменяет авторизацию. Настройки доверия проверить через реальные запросы, не включать вслепую.

## 7. Production: сборка release

Команды ниже - для отдельного release/CI checkout с установленными Node/pnpm версий проекта и заранее переданным production env. Это сборка, **не готовое развертывание текущим Compose**. Здесь команды не запускались.

```bash
pnpm install --frozen-lockfile
NODE_ENV=production pnpm --dir backend build
NITRO_PRESET=node-server NODE_ENV=production pnpm --dir storefront build
```

Backend artifact - backend/.medusa/server (с Admin bundle). Подготовить runtime-зависимости из generated manifest в отдельном runtime directory/image, с утвержденным reproducible lock/install для данного pnpm workspace; не предполагать, что пустой artifact уже содержит node_modules. Проверить разрешение custom modules/providers и путь Admin. Официальное руководство отдельно предупреждает про зависимости workspace в .medusa/server.

Nuxt artifact - storefront/.output. Для CONTENT_SOURCE=local дополнительно нужен каталог content в ожидаемом process.cwd; `.output` сам по себе не доказывает наличие читаемых с диска Markdown/JSON. Для medusa проверить доступ к ContentSource API и key. Пользовательские страницы storefront в этой задаче не меняются.

Public upload directory вычисляется относительно process.cwd (`static`), private - FILE_PRIVATE_DIR или cwd/private. При старте backend из .medusa/server это другие пути, чем исходный backend/. Persistent mount должен соответствовать cwd собранного процесса; сохранить URL/IDs файлов, закрыть приватный каталог от статической раздачи. Все необходимые процессы должны видеть одно и то же хранилище.

Штатные start-команды после подготовки runtime и env (два отдельных управляемых процесса):

```bash
# cwd = отдельный runtime собранного backend с зависимостями
NODE_ENV=production pnpm start
# cwd = release storefront с .output
NODE_ENV=production node .output/server/index.mjs
```

Для Nitro управляйте NITRO_HOST/NITRO_PORT (или HOST/PORT) в env только его процесса. Supervisor/container задает пользователей, restart policy и логи. Не запускать фоновые процессы через случайный `&` в SSH-сессии. `make build` не выполняет эти production шаги автоматически.

## 8. Production: база, bootstrap и первое включение

1. Поднять только утвержденную production-инфраструктуру, с пустой БД и правильной сервисной ролью. Проверить сохранность volumes и network policy. Не запускать default dev Compose в качестве production runner.
2. Одним контролируемым predeploy job применить миграции совместимого release: штатный `medusa db:migrate`. Проверить SQL, native scripts, links и search effects до запуска на целевой БД. Не запускать миграции одновременно каждым replica.
3. Для строго schema-only операции есть `medusa db:migrate --skip-scripts --skip-links --skip-search`, но это не универсальная замена полного predeploy. Применяется только при отдельном обосновании; незапущенные scripts/links/search должны быть учтены. Проверять все pending migrations, не только новый модуль.
4. **Только для нового пустого магазина** - согласованный bootstrap через make install (stdin-only credentials), существующий seed и native User/Auth с согласованным production env. SEED_DEMO_DATA=false отключает demo-каталог, но не базовые регион/канал/склад/COD/тарифы доставки и не гарантирует удаление локального demo-контента. Проверить коммерческие настройки вручную. Не считать seed пустым/no-op и не запускать автоматически при каждом рестарте.
5. Проверить publishable key и Sales Channel, locale/валюту, реальные товары published, цены/наличие. Настроить настоящий SMTP. В production pp_demo_online заблокирован; pp_cod_cash не доказывает получение денег. Реальный эквайринг подключается и принимается отдельно.
6. Запустить совместимые собранные процессы за закрытым доступом, принять Admin через браузер. Инициализировать/перестроить поиск только в новом целевом окружении по scripts search-init/search-reindex этого release, проверить counts и события. Текущая инструкция не является разрешением на reindex существующего магазина или возобновление STOP 8.7.
7. До открытия трафика выполнить раздел 9 и проверить backup/изолированное восстановление. Существующие модули, которые не вошли в выбранный commit/release, сами от документации не появятся.

## 9. Production: приемка и открытие трафика

- HTTPS и сертификат корректны. Доступны публичные `/health` backend и `/api/health` storefront. Ответ HTTP200 не заменяет UI-проверку.
- Admin: вход, каталог, операции с контентом, медиа; private files нельзя получить анонимно, public files открываются.
- SSR и браузер: домены/регион/рассчитанные цены/поиск/фасеты; нет повторных ошибок hydration, mixed content и неверных localhost URL.
- BFF: вход/выход/корзина, запрет чужих данных, HttpOnly/SameSite/Secure, правильный Origin. Личные страницы и /api/commerce не попадают в общий CDN-кеш.
- SMTP: реальный контролируемый тест доставки. Оплата/возврат/webhook принимаются в sandbox провайдера; боевые финансовые операции требуют отдельного решения.
- Перезапуск сохраняет БД, файлы и критичное Redis-состояние; очереди/jobs обрабатываются без нежелательных дублей. Backup зашифрован и проверен, restore репетирован отдельно.
- Нагрузка/ресурсы и окончательная storefront/SEO-приемка выполнены отдельно; эта инструкция не закрывает этап 10 или незавершенный объем 8.7/8.5.

После этого оператор открывает трафик. Для production не запускать mutating integration напрямую: существующий make test предназначен для нового отдельного тестового проекта и требует отдельного ресурсного окна/runner.

## 10. Перенос существующего магазина и обновления

Сохранить проверенный encrypted-backup и точную версию исходников, включая dirty-правки. На новой машине не выполнять make init/seed вместо восстановления. Сначала отдельная пустая среда, проверка SHA/расшифровки, restore БД и файлов по [backup.md](backup.md), согласование доменов/env/путей и незавершенных операций; затем поиск и приемка. Backup CLI поддерживает текущий local-file Compose layout; после смены production layout нельзя считать его совместимым без проверки.

Обновление: собрать и принять release в изоляции; подготовить backup; согласовать окно, SQL и порядок predeploy; применить миграции один раз; переключить runtime и выполнить smoke/UI-проверки. Seed не является шагом обычного обновления. Откат кода допустим только при совместимой схеме; не делать destructive down-миграции автоматически. Восстановление backup может потерять новые заказы после снимка и требует отдельного решения.

## 11. Диагностика и честный статус

- `ERR_EMPTY_RESPONSE`/unhealthy: смотреть процесс, Docker OOMKilled и логи; не повышать таймауты вместо устранения причины. Не запускать все dev/test/build стеки одновременно.
- Нет товаров: публикация, Sales Channel ключа, регион и состояние индекса. В production не лечить ошибку demo seed или слепой переиндексацией.
- BFF503 session_not_configured: env NUXT_SESSION_PASSWORD; 403 invalid_origin: siteUrl/Origin/proxy; SMTP fail: реальный host/порт/TLS и credentials.
- Сборка Nuxt в текущем dev-контейнере может получить EBUSY на .output, потому что это mountpoint. Production build выполнять в отдельном release/CI filesystem, а не удалять рабочие volumes.
- Вариант чистой установки сверялся с кодом, но новая VM и боевой deployment при подготовке документа не создавались. Подготовка prod manifest/HTTPS/supervisor/persistence и полноценная deployment-rehearsal остаются отдельной реализацией/приемкой.

Официальные источники (проверены 03.12.2026; версии проекта не обновлялись): [Docker Ubuntu](https://docs.docker.com/engine/install/ubuntu/), [Docker Desktop macOS](https://docs.docker.com/desktop/setup/install/mac-install/), [Medusa deployment](https://docs.medusajs.com/learn/deployment/general), [Nuxt Node deployment](https://nuxt.com/docs/4.x/getting-started/deployment). Онлайн Medusa docs могут показывать версию новее 2.23.0; контракт проекта сверять с lockfile/исходниками. Связанные документы: installation.md, configuration.md, backup.md, testing.md, payments.md, PROGRESS.md.

03.12.2026 — URL Redirects: код модуля8.8/CMS10 доступен, но безопасный default `URL_REDIRECTS_ENABLED=false` не регистрирует новые URL-таблицы/обработку301. Для согласованной активации после backup включите флаг в корневом .env, примените pending schema migrations без seed/search и выполните `pnpm url-redirects:init` до допуска переименований. Команды и ограничения — [seo.md §20.1](seo.md#201-миграция-и-безопасная-активация). Затем перезапустите API/воркеры/Nitro; для CMS из Admin нужен CONTENT_SOURCE=medusa. Эта задача основной магазин не активирует и не применяет его миграции.

## Подготовка активации CMS / URL Redirects — 03.12.2026 (без выполнения)

Проверено read-only основное локальное окружение `ecommerce-starter`, NODE_ENV=development — это текущий основной магазин, не отдельный production-хост. `.env` и работающий Nitro уже используют CONTENT_SOURCE=medusa. URL_REDIRECTS_ENABLED/NUXT_URL_REDIRECTS_ENABLED отсутствуют, значит false. Все сервисы healthy. В БД198 примененных schema migrations; CMS `Migration20261130085028`, `Migration20261130111027`, `Migration20261130131622`, Forms `Migration20261202160000`, CMS forms links `Migration20261202160100`, Reviews `Migration20261202170000` уже применены (последние три03.12.2026). `form_slugs`/`template` существуют. Единственная ожидающая миграция зарегистрируемого состава — **Migration20261202200000**: создание `url_redirect`, `url_snapshot`, трех unique и одного target индекса; никаких UPDATE/DELETE существующих commerce/CMS строк. Формы/отзывы заново не мигрировать. Установленные index/audit/rbac/workflow-engine-inmemory имеют файлы миграций, но в текущую регистрацию не входят: реально используется workflow-engine-redis. Состав подтвержден сопоставлением SQL-журнала, файлов миграций и module map успешной сборки; migrate/dry-run CLI основного магазина не запускался.

Последняя найденная копия: `../headless-template-backups/shop-2026-12-02T16-44-06-575Z-bf1bfc5e.tar.gz.age`, 22 615 624байта, 02.12.2026 19:44МСК. SHA256 `2a4bfda020a89fd456ec59710cadc07132d0f347b40e4fc817ae96987c2b5f81`. Проверены age authenticated decrypt,8/8 внутренних SHA256, pg_restore --list1116 записей. Manifest: PostgreSQL17.12, Medusa2.23.0, Nuxt4.7.0, source a5b7a908/dirty. Копия старше миграций03.12 и новых данных, не подходит как свежая точка отката. Полное восстановление в пустую изолированную БД этим запросом не выполнялось и ранее не было принято. Backup не включает исходники: сохранить точный текущий checkout со всеми пользовательскими/untracked файлами отдельно; HEAD1929a63 сам по себе их не восстанавливает.

Read-only снимок перед активацией: product11216, CMS pages5/news4 (не удаленные); baseline пройдет также категории/коллекции и создаст недостающие snapshots, не aliases. Это операция записи истории URL, а не переиндексация/нагрузочная проба; до подтверждения не выполняется. Redis: pending0 во всех четырех проверяемых очередях, events failed4, остальные failed0; ничего не очищено/перезапущено. Search: active_version6 ready/store_products_v6,11235 документов, isIndexing=false; число документов не равно числу товаров по контракту вариантных документов, сходимость этим сравнением не доказывается. Старые индексы/ошибки очереди не исправляются в этой активации. Если перед реальным запуском появились pending/new search versions/error/empty index — остановить активацию и согласовать отдельно, STOP8.7 сохраняется.

### Команды после отдельного подтверждения

Все команды ниже — подготовленный план, **не выполнены**. Из корня репозитория; остановиться при любой ошибке. Проверить snapshot состояния повторно непосредственно перед окном работ. Сначала свежий backup при работающих Medusa/Nuxt, без изменения медиа/конфигурации и без импорта/миграций:

```bash
cd /Users/vladislav/Documents/headless-template
make status
BACKUP_RECIPIENT="$(age-keygen -y "$HOME/.config/headless-template-backup/identity.txt")" make backup
```

Проверить **только что созданную** копию (новейший собственный архив в защищенном каталоге), не печатать configuration/.env/ключи. Оригинальный архив не менять. Команды создают приватную временную папку с расшифрованными данными; после проверки удалить только эту папку. Полная restore-репетиция на пустой изолированной БД остается отдельной приемкой по backup.md, `pg_restore --list` ее не заменяет.

```bash
umask 077
backup_archive="$(python3 - <<'PY'
from pathlib import Path
root = Path('/Users/vladislav/Documents/headless-template-backups')
print(max(root.glob('shop-*.tar.gz.age'), key=lambda p: p.stat().st_mtime))
PY
)"
verify_dir="$(mktemp -d "${TMPDIR:-/tmp}/cms-activation-verify.XXXXXX")"
age --decrypt -i "$HOME/.config/headless-template-backup/identity.txt" "$backup_archive" > "$verify_dir/backup.tar.gz"
tar -xzf "$verify_dir/backup.tar.gz" -C "$verify_dir"
(cd "$verify_dir" && shasum -a 256 -c checksums.sha256)
docker compose exec -T postgres pg_restore --list < "$verify_dir/database/medusa.dump" > "$verify_dir/dump-list.txt"
```

Требуется успешное завершение каждой команды, проверка времени нового manifest и сохранение копии вне исходной машины. Не запускать pg_restore с подключением к основному магазину. Для принятого отката нужна restore-репетиция и соответствующие исходники; пока это не выполнено, backup имеет только проверку целостности/структуры.

Подготовить образы до остановки приложений; build не является разрешением на миграцию:

```bash
docker compose build init medusa storefront
```

Закрыть окно записи (в текущем compose API/worker объединены в medusa; PostgreSQL/Redis/Meilisearch оставляются запущенными):

```bash
docker compose stop storefront medusa
```

**Только после остановки**, чтобы dev watcher не подхватил регистрацию до миграции, сохранить в корневом `.env`:

```dotenv
CONTENT_SOURCE=medusa
URL_REDIRECTS_ENABLED=true
```

NUXT_PUBLIC_SITE_URL оставить текущим корректным публичным URL; менять его на другой домен без проверки BFF Origin/cookies нельзя. Для текущего основного локального окружения настроен http://localhost:3000. Затем выполнить только schema migration, без scripts/links/search/seed:

```bash
docker compose run --rm --no-deps \
  -e URL_REDIRECTS_ENABLED=true -e MEDUSA_WORKER_MODE=server \
  init pnpm exec medusa db:migrate \
  --skip-scripts --skip-links --skip-search --all-or-nothing
```

В журнале должна быть единственная новая migration `Migration20261202200000`. При неожиданном дополнительном составе/ошибке — остановиться, не запускать приложения и не выполнять rollback автоматически. `make migrate` и `make init` здесь не использовать: они шире согласованной операции.

После успешной миграции создать baseline текущих адресов через существующий native CLI. `MEDUSA_WORKER_MODE=server` поддерживается ConfigManager Medusa2.23 и предотвращает boot seed Search Module/запуск фоновых workers в одноразовом процессе; глобальные события не выключаются, сохраненные очереди не удаляются. CLI загружает штатное приложение, это операция записи и часть согласованной активации:

```bash
docker compose run --rm --no-deps \
  -e URL_REDIRECTS_ENABLED=true -e MEDUSA_WORKER_MODE=server \
  init pnpm url-redirects:init
```

Не открывать редактирование slug до успешного baseline; история до него не восстанавливается. При ошибке оставить maintenance и согласовать причину. Затем запускать только нужные сервисы, **--no-deps обязателен**, чтобы не запустить обычный init с seed/широкими миграциями:

```bash
docker compose up -d --no-deps --force-recreate --wait medusa
docker compose up -d --no-deps --force-recreate --wait storefront
make status
curl --fail --silent --show-error http://localhost:9000/health
curl --fail --silent --show-error --output /dev/null http://localhost:3000/news
```

Проверить в Admin существующую опубликованную страницу/новость, ссылку «Открыть на сайте», SSR title/canonical/body/формы, список редиректов и отсутствие новых ошибок. Автоматическую смену slug/301 и submit формы в основном магазине не проверять изменением реальных материалов без отдельного согласования тестовых записей; эти сценарии уже прошли isolated приемку930/930. Read-only resolver smoke (ключ остается внутри контейнера, в stdout только DTO):

```bash
docker compose exec -T storefront node -e 'fetch(process.env.NUXT_MEDUSA_URL+"/store/url-redirects/resolve?path=%2Fcms-activation-missing-check",{headers:{"x-publishable-api-key":process.env.NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY}}).then(async r=>{console.log("HTTP",r.status);console.log(await r.text());if(!r.ok)process.exitCode=1})'
```

Отсутствующий alias должен дать200/null; это не доказывает301 без реальной истории. Проверить PostgreSQL snapshots/count и сохранность опубликованных материалов/товаров, queue pending/failed и отсутствие search seed в логах. Не запускать search:init/reindex/reconcile, полный integration suite или очистку Redis/индексов.

При неисправности безопасное выключение новой обработки: остановить storefront/medusa, вернуть URL_REDIRECTS_ENABLED=false в `.env`, пересоздать только эти сервисы с `--no-deps`; CMS mode=medusa можно оставить. Это отключение функции, не DB rollback: новые таблицы/история остаются. Не делать db:rollback/down migrations, restore поверх основной БД или удаление volumes автоматически.

### Фактическое выполнение 03.12.2026

По последующему прямому подтверждению владельца план выше выполнен в основном локальном магазине. URL_REDIRECTS_ENABLED=true, CMS=medusa, только Migration20261202200000 применена; baseline11232 (11216товаров/5категорий/2коллекции/5страниц/4новости), пропусков0. Свежий backup17:38МСК проверен (age/SHA256/pg_restore list), source clean a3ef3a1. GET/HEAD301 и отсутствие цепочек проверены на собственной временной странице, затем она/aliases удалены;22 проверенных рабочих таблицы сохранили исходные хэши. Приложения healthy, индекс/очереди сохранены, переиндексации не было. Полный журнал и оставшиеся ограничения — PROGRESS.md, «URL Redirects активирован в основном магазине». Предыдущий раздел остается воспроизводимым планом, а не призывом повторно мигрировать/инициализировать уже активированный магазин.

## Операционная приемка 10.12.2026 и согласование изменений main

Результат: backend production-mode и настоящее восстановление проверены в изолированном проекте, но **8.5 не закрыт**. Подробные counts/fingerprints — [PROGRESS.md](PROGRESS.md). Новых production-сервисов/manifest в этой задаче не добавлено. Текущий основной Compose остается development, его работа не является production acceptance.

В репетиции использованы прежние backend/storefront images с установленными pinned dependencies, собранные .medusa/server и .output, штатный medusa start и Nitro. Generated workspace при pnpm start пытался выполнить verify-deps auto-install; в strict internal network это остановилось. Вместо ослабления сети/таймаутов использован `/server/backend/node_modules/.bin/medusa start` с cwd=/server/backend/.medusa/server. Перед настоящим release требуется отдельно подготовленный frozen dependency layout/immutable image; нельзя рассчитывать на установку из интернета при старте. Данный fixture не объявляется готовым deploy manifest.

Уточнение установленной2.23.0: ConfigManager сам читает MEDUSA_WORKER_MODE, если workerMode не задан явно. Это подтверждено кодом dist/config/config.js и recovery server-mode. Прежняя формулировка ниже/выше про полное отсутствие поддержки этой env неверна. DISABLE_MEDUSA_ADMIN отдельно в текущий admin.disable не подключен; split/HA профиль не развертывался. Server-mode использовался **только для безопасного восстановления без jobs/subscribers**, а не как полноценный коммерческий режим без workers. Новые worker-сервисы при действующем ограничении не добавляются.

### Что подтверждено и что не подтверждено

- Реальный pg_restore без seed/migrate/bootstrap, все168таблиц равны source; все94локальных файла равны; исходный Admin login без смены пароля; demo credentials отвергнуты.
- Native reindex толькоclone: v7/11235, тот же definition hash и SHA256 fingerprint документов, что у mainv6. На main нет задач/переиндексации.
- Admin HTML/assets и API login, Nuxt SSR catalog/news/about, cookie flags/Origin/CORS/CSRF/private downloads и restart прошли. Native Secure cookie проверялась с forwarded HTTPS; это **не настоящий TLS/proxy/browser E2E**. При strict internal network опубликованные loopback-порты host недоступны, функциональные проверки шли внутри Docker.
- Настоящие домены/сертификаты/reverse proxy, публичные forwarded-header trust boundaries и delivery реального SMTP не приняты. Изолированные .test HTTPS URL — только контракт конфигурации. Main использует localhost/Mailpit.
- В clone Redis использовал AOF+volume и пережил restart с native Admin session. **Main Redis этого не имеет**; backup CLI не сохраняет его очереди. Нельзя просто добавить volume и пересоздать Redis: будут потеряны четыре terminal failures/другое состояние. Нужна отдельно проверенная процедура переноса состояния с сохранением fingerprints.

### План main — НЕ ВЫПОЛНЯТЬ без отдельного подтверждения

1. Зафиксировать проверяемый release/source snapshot (с review пользовательских изменений), сохранить его отдельно от backup: текущий HEAD e81434e с dirty=true сам по себе не воспроизводит исходники. Git push запрещен; commit не создавался автоматически.
2. Перед изменениями повторить read-only status/очереди/активный Search hash и проверить свежий backup. Копия10.12 уже расшифрована/восстановлена, но при новых данных/правках нужна новая. Сохранить зашифрованную копию вне этого компьютера, key отдельно.
3. Если нужно обновить **только локальный dev-магазин** текущими app changes, согласовать build и пересоздание только Medusa/Nuxt с сохранением всех business volumes/secret values. Это не production deploy. Пример после согласования:

```sh
# Не выполнялось в main в этой задаче. Не заменять на make up/init.
docker compose build medusa storefront
docker compose up -d --no-deps --force-recreate --renew-anon-volumes --wait medusa storefront
make status
```

До этого подтвердить неизменный Search definition hash `e12445335bd1e2cdee835e4f3559f03b`/активнуюreadyv6 и непустой индекс. Если обнаружено изменение определения/ожидается автоматический seed, остановиться и согласовать отдельно. Native auto events/jobs не отключать глобально. Не запускать init/migrate/seed/search:init/reindex/reconcile или replay. Не пересоздавать PG/Redis/Meili, не использовать down/prune. `--renew-anon-volumes` относится только к app dependency/build caches этих двух выбранных сервисов, не к business storage.

4. Отдельно согласовать удаление **только legacy ADMIN_PASSWORD** из корневого .env после проверенного доступа. Это не смена пароля в Auth. Остальные secrets/URLs/параметры не перегенерировать. Ранее выданные access JWT сменой пароля не отзываются — [admin-accounts.md](admin-accounts.md). Не выполнять SQL-правки auth.
5. Retention оставлять ENABLED=false/DRY_RUN=true. Применение отдельно согласовывается после нового preview; на10.12 было0delete/452token scrub. Для одноразового native CLI использовать server-mode, чтобы bootstrap не запускал workers; даже такой CLI не считать чистым read-only всех модулей (provider sync возможен). Безопасный preview текущей задачи выполнялся текущей функцией в SELECT-only PG READ ONLY snapshot, без app bootstrap.

```sh
# Только после отдельного согласования native CLI; сначала preview.
printf '%s' '{"action":"retention","dryRun":true}' | docker compose run --rm -T --no-deps -e MEDUSA_WORKER_MODE=server init /server/backend/node_modules/.bin/medusa exec ./src/scripts/notifications.ts
# Только после отдельного подтверждения apply (НЕ запускалось):
printf '%s' '{"action":"retention","dryRun":false,"acknowledge":"notification-retention"}' | docker compose run --rm -T --no-deps -e MEDUSA_WORKER_MODE=server init /server/backend/node_modules/.bin/medusa exec ./src/scripts/notifications.ts
```

6. Настоящий production transition — отдельное согласование конкретного manifest/existing TLS proxy/domains/SMTP/worker режима и Redis migration/persistence/DR. Текущий запрос запрещает добавлять сервисы, поэтому отсутствие reverse proxy не обходилось самодельным proxy. До этих проверок stage8.5 остается открытым. Старые4failures и export-products invoking не удалять/не replay; сверить их необходимость с оператором до включения восстановленных workers.
