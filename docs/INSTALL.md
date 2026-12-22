# Первоначальная установка

**Для одного VPS**: `make install-prod` в отдельной чистой копии после подготовки DNS/TLS — [production.md](production.md#установка-одной-командой). Команды make install и make admin-create, admin-list, admin-password, admin-email, admin-remove ниже относятся к исходному dev Compose с сервисом init. Пароль администратора передаётся через скрытый ввод или stdin. В production запускается тот же скомпилированный manage-admin.js.

### Предложение владельцу по ADMIN_PASSWORD

В основной .env от 14.12.2026 ключ ещё есть. Не запускать повторную установку для его удаления. После согласования проверить admin-list и фактический вход владельца, способ восстановления, наличие защищённого бэкапа и доступ к операторскому CLI. Сменить старый пароль через make admin-password, подтвердить новый вход и отказ старого. Удалить только строку ADMIN_PASSWORD в согласованном окне, убрать копии из CI и профилей shell, проверить валидацию и вход после штатного перезапуска. Учитывать старые encrypted backups и сроки их хранения. При потере доступа использовать повторный сброс через CLI. Изменения основной конфигурации и учётных записей не выполнялись.

Единая точка входа — `make install` (`make init` — совместимый alias). Используются существующие Compose, init/seed и Medusa User/Auth workflows, отдельного установочного сервиса нет.

## Требования

Docker/Compose2, make, bash, openssl, curl, **Node.js≥22.23.4 на хосте**. pnpm и PostgreSQL/Redis/Meilisearch на хосте не нужны. Существующий Compose предназначен для dev/demo runtime: установка сама по себе не настраивает reverse proxy, HTTPS, production worker и публичный DNS. Production-развертывание — [deployment.md](deployment.md).

## С нуля

```bash
make install
```

Будут запрошены название, публичные origins витрины/Medusa, email, скрытый пароль и подтверждение. Пароль12–256символов; поддерживаются пробелы/кавычки/$, кроме переводов строк/NUL. URL — HTTP(S) origin без пути/query/credentials. Название не содержит управляющих символов/кавычек/`$`/backslash (ограничение текущего .env parser). Остальные инфраструктурные параметры имеют значения `.env.example`; при необходимости заранее подготовить .env с собственными портами/адресами/локалью. Пароль администратора туда не помещать.

Ввод проверяется до записи .env/Docker-операций. Недостающие инфраструктурные secrets генерируются один раз; .env создается с0600. Администратор создается native createUsersWorkflow + Auth.emailpass; хеширование выполняет Medusa. Пароль идет только по stdin дочернего процесса: не env/argv/Compose config/image/log. Итоговый вывод содержит URLs и email, пароль не выводится.

Последовательность: prerequisites/validation → Docker build → storage health → migrations → base seed → первый Admin → initial search → API/Nuxt health. В обычной установке demoData=false: демонстрационные товары не создаются. Это не переключает Compose в полноценный production runtime.

## Повторный запуск и продолжение

`.starter-install.json` хранит только checkpoints, не passwords/secrets. Повтор завершенной установки ничего не меняет; запуск сервиса — `make up`. Прерванную установку продолжить тем же `make install`, ввести исходные параметры/пароль. Уже завершенные migrate/seed/admin/search steps пропускаются. При обрыве внутри seed его штатная идемпотентность восстанавливает незавершенную начальную конфигурацию. Успешно созданные credentials не перезаписываются.

`.starter-install.lock` исключает параллельные установки. После SIGKILL он может остаться: сначала убедиться, что установочных процессов нет, сохранить состояние/backup, затем вручную удалить **только этот lock-каталог**. Автоматического удаления чужого lock нет. Не удалять checkpoints ради повторной загрузки demo.

`make up`/`make dev` не запускают setup-profile init и не создают/не меняют пользователей. Миграции и seed остаются явными `make migrate`/`make seed`; выполнять только с пониманием действующего окружения. Инструменты не удаляют Docker volumes.

Если .env уже содержит publishable key без installer checkpoint, автоматическое принятие существующего магазина отклоняется: использовать upgrade/restore процедуру, не сбрасывать настройки. Если обнаружены существующие Admin в БД до initial seed — установка отказывает без изменения аккаунтов. Старый `ADMIN_PASSWORD` в .env не используется; удалить его должен оператор после подтверждения доступа (установщик откажется до изменения конфигурации). Старый `.env` основного проекта автоматически не переписывается.

## Первый вход и управление доступом

Открыть напечатанный Medusa URL `/app`, ввести заданные email/пароль. Список и восстановление без SMTP — [admin-accounts.md](admin-accounts.md). Нет фиксированного demo login/password.

## Автоматизация

```bash
# Secret manager пишет JSON напрямую в stdin; реальные значения не помещать в shell history.
secret-manager-command | make install INSTALL_FLAGS=--non-interactive
```

Контракт JSON: `storeName`, `siteUrl`, `apiUrl`, `adminEmail`, `password`, `passwordConfirmation`; опционально `demoData:boolean` (false по умолчанию). Это stdin-контракт операторского инструмента, не новый HTTP API. Secret manager и способ подачи — ответственность deployment environment; пароль не передается аргументом, env variable или постоянным JSON-файлом. Ошибки валидации не печатают исходный payload. Root/Docker operator технически может читать память процессов — защиты от владельца хоста нет.

## Восстановление

[backup.md](backup.md) и [deployment.md](deployment.md): сначала восстановить конфигурацию/secrets, native DB dump и файлы в отдельном окружении, затем проверить версии/миграции и запустить `make up`. Не выполнять install/seed для «починки» восстановленных аккаунтов. Startup не запускает account bootstrap, поэтому восстановленные пароли/удаленные пользователи не перезаписываются/не воскрешаются. Сохранение прежних JWT/session secrets — отдельное решение политики; backup не включает исходники и private age key.

## Изолированная приемка

`node infrastructure/scripts/install-acceptance.mjs`: fresh copied checkout, project ecommerce-install-acceptance-*, отдельные volumes, ports19090/19300, нет main .env/uploads. Сценарии create/login/repeat/password/email/recovery/last-user/restart/resume/secrets/restore. Применять только при свободных тестовых портах/достаточной памяти Docker; результат и фактически выполненные проверки — PROGRESS.md. Тестовые volumes сохраняются; основная среда не меняется.
