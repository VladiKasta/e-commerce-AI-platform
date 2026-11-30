#!/bin/sh
# ============================================================================
# Идемпотентный провижининг изолированной БД и пользователя Strapi (этап 7.3).
#
# Выполняется one-shot сервисом cms-init (compose profile cms) в образе
# postgres:17.12-alpine. Требования (решение №45, docs/PROGRESS.md):
#   - отдельная БД и отдельный пользователь Strapi с минимальными правами;
#   - пользователь Strapi не может подключиться к БД Medusa, и наоборот
#     (учтены штатные привилегии PUBLIC: CONNECT отзывается у обеих БД);
#   - сервисные пользователи (Medusa, Strapi) не являются superuser;
#   - повторные запуски ничего не удаляют и не перезаписывают (идемпотентность).
#
# Особенность PostgreSQL 16+ (проверено живьем на 17.11/17.12): bootstrap-
# суперпользователь (роль, созданная initdb — у нас $POSTGRES_USER) не может
# потерять SUPERUSER даже сам (ALTER ROLE ... NOSUPERUSER запрещен), а роль
# нельзя переименовать из собственной сессии. Поэтому единственный штатный
# путь сделать прикладную роль несуперпользователем — «обмен ролей»:
#   1) временная мостовая роль (superuser) переименовывает bootstrap в
#      административную роль `postgres` (пароль сохраняется);
#   2) создается новая сервисная роль $POSTGRES_USER (NOSUPERUSER, тот же
#      пароль из .env — приложения подключаются без изменений);
#   3) владение БД и всеми объектами переносится на новую сервисную роль
#      (транзакционно; shared-объекты PostgreSQL не затрагиваются).
# Все шаги транзакционны и идемпотентны: прерванный запуск дозавершается
# повторным запуском этого же скрипта.
#
# Окружение (передается compose-сервисом cms-init из корневого .env):
#   PGHOST, PGPORT, PGPASSWORD (= POSTGRES_PASSWORD),
#   POSTGRES_USER, POSTGRES_DB — сервисный пользователь и БД Medusa;
#   CMS_DB_NAME, CMS_DB_USER, CMS_DB_PASSWORD — БД и пользователь Strapi.
# ============================================================================

set -eu

: "${PGHOST:?PGHOST не задан}"
: "${PGPORT:?PGPORT не задан}"
: "${PGPASSWORD:?PGPASSWORD не задан}"
: "${POSTGRES_USER:?POSTGRES_USER не задан}"
: "${POSTGRES_DB:?POSTGRES_DB не задан}"
: "${CMS_DB_NAME:?CMS_DB_NAME не задан}"
: "${CMS_DB_USER:?CMS_DB_USER не задан}"
: "${CMS_DB_PASSWORD:?CMS_DB_PASSWORD не задан}"

ADMIN_ROLE="postgres"
BRIDGE_ROLE="cms_init_bridge"

# Идентификаторы PostgreSQL подставляются в SQL без квотинга — разрешаем
# только строчные буквы, цифры и подчеркивание (защита от инъекций).
is_identifier() {
  case "$1" in
    ''|*[!a-z_0-9]*) return 1 ;;
    *) case "$1" in [0-9]*) return 1 ;; *) return 0 ;; esac ;;
  esac
}
for ident in "$POSTGRES_USER" "$POSTGRES_DB" "$CMS_DB_NAME" "$CMS_DB_USER"; do
  is_identifier "$ident" || { echo "✗ '$ident' не является корректным идентификатором PostgreSQL" >&2; exit 1; }
done

# Административное подключение: postgres (повторные запуски и пост-swap
# состояния) или bootstrap-роль $POSTGRES_USER (первый запуск на новом volume,
# где $POSTGRES_USER — единственный superuser, созданный официальным образом).
if psql -h "$PGHOST" -p "$PGPORT" -U "$ADMIN_ROLE" -d postgres -tAc "SELECT 1" >/dev/null 2>&1; then
  ADMIN_USER="$ADMIN_ROLE"
else
  ADMIN_USER="$POSTGRES_USER"
  psql -h "$PGHOST" -p "$PGPORT" -U "$POSTGRES_USER" -d postgres -tAc "SELECT 1" >/dev/null 2>&1 || {
    echo "✗ Подключение к PostgreSQL не удалось (проверьте POSTGRES_PASSWORD)" >&2
    exit 1
  }
fi

psql_admin() { psql -h "$PGHOST" -p "$PGPORT" -U "$ADMIN_USER" -d postgres -v ON_ERROR_STOP=1 "$@"; }
psql_cms_db() { psql -h "$PGHOST" -p "$PGPORT" -U "$ADMIN_USER" -d "$CMS_DB_NAME" -v ON_ERROR_STOP=1 "$@"; }

is_super=$(psql_admin -tAc "SELECT rolsuper FROM pg_roles WHERE rolname = '$ADMIN_USER'")
[ "$is_super" = "t" ] || {
  echo "✗ $ADMIN_USER не является superuser — провижининг невозможен (пароль POSTGRES_PASSWORD изменен? восстановите административную роль вручную)" >&2
  exit 1
}

role_exists() { [ "$(psql_admin -tAc "SELECT 1 FROM pg_roles WHERE rolname = '$1'")" = "1" ]; }
db_exists()   { [ "$(psql_admin -tAc "SELECT 1 FROM pg_database WHERE datname = '$1'")" = "1" ]; }

# Перенос владения объектами $POSTGRES_DB c роли postgres на сервисную роль.
# Используется psql \gexec: команды ALTER ... OWNER генерируются по каталогам
# и выполняются в той же транзакции; shared-объекты (template0/1, табличные
# пространства) не затрагиваются в отличие от REASSIGN OWNED (проверено
# живьем: REASSIGN переносит и базы данных владельца — pg_default/template0).
transfer_db_ownership() {
  psql -h "$PGHOST" -p "$PGPORT" -U "$ADMIN_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 \
    -v old_owner="$ADMIN_ROLE" -v new_owner="$POSTGRES_USER" <<'SQL'
BEGIN;
-- Связанные с таблицами sequence (OWNED BY, deptype='a') переносятся вместе
-- с таблицей через ALTER TABLE — прямой ALTER для них запрещен ядром.
SELECT format('ALTER TABLE %s OWNER TO %I', c.oid::regclass, :'new_owner')
  FROM pg_class c
 WHERE c.relowner = :'old_owner'::regrole
   AND c.relkind IN ('r','p','S','v','m','f')
   AND c.relnamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
   AND NOT EXISTS (
     SELECT 1 FROM pg_depend d
      WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid
        AND d.refclassid = 'pg_class'::regclass AND d.deptype = 'a'
   )
\gexec
SELECT format('ALTER SCHEMA %I OWNER TO %I', n.nspname, :'new_owner')
  FROM pg_namespace n
 WHERE n.nspowner = :'old_owner'::regrole
   AND n.nspname NOT IN ('pg_catalog','information_schema')
\gexec
SELECT format('ALTER FUNCTION %s OWNER TO %I', p.oid::regprocedure, :'new_owner')
  FROM pg_proc p
 WHERE p.proowner = :'old_owner'::regrole AND p.prokind = 'f'
   AND p.pronamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
\gexec
SELECT format('ALTER PROCEDURE %s OWNER TO %I', p.oid::regprocedure, :'new_owner')
  FROM pg_proc p
 WHERE p.proowner = :'old_owner'::regrole AND p.prokind = 'p'
   AND p.pronamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
\gexec
SELECT format('ALTER TYPE %s OWNER TO %I', t.oid::regtype, :'new_owner')
  FROM pg_type t
 WHERE t.typowner = :'old_owner'::regrole AND t.typtype = 'c' AND t.typisdefined AND t.typrelid = 0
   AND t.typnamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
\gexec
COMMIT;
SQL
}

# ────────────────────────────────────────────────────────────────────────────
# Этап 1. Обмен ролей (только пока $POSTGRES_USER — bootstrap superuser)
# ────────────────────────────────────────────────────────────────────────────
medusa_is_super=$(psql_admin -tAc "SELECT rolsuper FROM pg_roles WHERE rolname = '$POSTGRES_USER'")

if [ "$medusa_is_super" = "t" ]; then
  echo "==> [cms-init] Обмен ролей: bootstrap-роль $POSTGRES_USER → админ $ADMIN_ROLE, новая сервисная роль $POSTGRES_USER"

  # Остатки прерванного прогона: временная мостовая роль и созданная нами
  # пустая админ-роль (владеть ничем не может — иначе DROP упадет, транзакция
  # откатится целиком).
  psql_admin -c "DROP ROLE IF EXISTS $BRIDGE_ROLE" >/dev/null

  # Мост: superuser-сессия, из которой можно переименовать bootstrap-роль
  # (bootstrap нельзя переименовать из его собственной сессии — PostgreSQL 16+).
  bridge_pass=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
  psql_admin -v pass="$bridge_pass" <<SQL
CREATE ROLE $BRIDGE_ROLE LOGIN SUPERUSER PASSWORD :'pass'
SQL

  # Транзакция атомарна: между переименованием и созданием новой сервисной
  # роли нет окна, в котором приложение не смогло бы подключиться (имя и
  # пароль неизменны). Подключение моста — его одноразовым паролем.
  PGPASSWORD="$bridge_pass" psql -h "$PGHOST" -p "$PGPORT" -U "$BRIDGE_ROLE" -d postgres -v ON_ERROR_STOP=1 \
    -v pass="$PGPASSWORD" <<SQL
BEGIN;
DROP ROLE IF EXISTS $ADMIN_ROLE;
ALTER ROLE $POSTGRES_USER RENAME TO $ADMIN_ROLE;
CREATE ROLE $POSTGRES_USER LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'pass';
ALTER DATABASE $POSTGRES_DB OWNER TO $POSTGRES_USER;
COMMIT;
SQL

  # После обмена административная роль postgres (переименованный bootstrap,
  # пароль унаследован = POSTGRES_PASSWORD) доступна для подключений.
  ADMIN_USER="$ADMIN_ROLE"

  # Перенос владения объектами БД Medusa на новую сервисную роль.
  transfer_db_ownership

  # Мост больше не нужен.
  psql_admin -c "DROP ROLE $BRIDGE_ROLE" >/dev/null
  echo "✓ [cms-init] Обмен ролей завершен: $POSTGRES_USER — сервисная роль (NOSUPERUSER), $ADMIN_ROLE — административная (superuser)"
else
  echo "==> [cms-init] Обмен ролей не требуется: $POSTGRES_USER уже не superuser"
  psql_admin -c "DROP ROLE IF EXISTS $BRIDGE_ROLE" >/dev/null || true

  # Восстановление после прерывания между транзакциями: объекты БД Medusa
  # все еще принадлежат админ-роли. Идемпотентный целевой признак: postgres
  # не владеет ничем в $POSTGRES_DB.
  stale_objects=$(psql -h "$PGHOST" -p "$PGPORT" -U "$ADMIN_USER" -d "$POSTGRES_DB" -tAc \
    "SELECT count(*) FROM pg_class c WHERE c.relowner = '$ADMIN_ROLE'::regrole AND c.relkind IN ('r','p','S','v','m','f') AND c.relnamespace NOT IN ('pg_catalog'::regnamespace,'information_schema'::regnamespace)")
  if [ "$stale_objects" != "0" ]; then
    echo "==> [cms-init] Восстановление: перенос владения объектами $POSTGRES_DB (прерванный прогон)"
    transfer_db_ownership
  fi
fi

# Пароль административной роли = POSTGRES_PASSWORD (единый админ-секрет
# инстанса, новый секрет не вводится; после обмена пароль унаследован).
psql_admin -v pass="$PGPASSWORD" <<'SQL'
ALTER ROLE postgres PASSWORD :'pass'
SQL

# ────────────────────────────────────────────────────────────────────────────
# Этап 2. Пользователь и БД Strapi
# ────────────────────────────────────────────────────────────────────────────
echo "==> [cms-init] Пользователь и БД Strapi: $CMS_DB_USER / $CMS_DB_NAME"
if role_exists "$CMS_DB_USER"; then
  echo "  • роль $CMS_DB_USER существует — обновляю пароль/флаги"
else
  psql_admin -c "CREATE ROLE $CMS_DB_USER LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE"
fi
psql_admin -v pass="$CMS_DB_PASSWORD" <<SQL
ALTER ROLE $CMS_DB_USER NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'pass'
SQL

# БД Strapi (схему создает сам Strapi при первом старте — решение №45 п. 4).
if db_exists "$CMS_DB_NAME"; then
  echo "  • база $CMS_DB_NAME существует — не трогаю"
else
  psql_admin -c "CREATE DATABASE $CMS_DB_NAME OWNER $CMS_DB_USER"
fi

# ────────────────────────────────────────────────────────────────────────────
# Этап 3. Изоляция БД (штатные привилегии PUBLIC)
# ────────────────────────────────────────────────────────────────────────────
echo "==> [cms-init] Изоляция БД (штатные привилегии PUBLIC)"
# PUBLIC по умолчанию имеет CONNECT на каждую новую БД — отзыв у обеих
# прикладных БД закрывает кросс-доступ в обе стороны:
#   - Strapi не подключится к БД Medusa, Medusa не подключится к БД Strapi;
#   - владельцам БД права сохраняются явными GRANT (проверено живьем:
#     CONNECT владельца не зависит от PUBLIC).
psql_admin -c "REVOKE CONNECT ON DATABASE $POSTGRES_DB FROM PUBLIC"
psql_admin -c "GRANT CONNECT ON DATABASE $POSTGRES_DB TO $POSTGRES_USER"
psql_admin -c "REVOKE CONNECT ON DATABASE $CMS_DB_NAME FROM PUBLIC"
psql_admin -c "GRANT CONNECT, TEMP ON DATABASE $CMS_DB_NAME TO $CMS_DB_USER"

# Схема public БД Strapi: документированный паттерн Strapi (GRANT ALL ON
# SCHEMA public). БД принадлежит $CMS_DB_USER, грант оставлен для
# воспроизводимости паттерна.
psql_cms_db -c "GRANT USAGE, CREATE ON SCHEMA public TO $CMS_DB_USER"

# ────────────────────────────────────────────────────────────────────────────
# Этап 4. Самопроверка изоляции (фактическая, а не декларативная)
# ────────────────────────────────────────────────────────────────────────────
echo "==> [cms-init] Самопроверка изоляции"
fail=""
check() {
  actual=$(psql_admin -tAc "$2")
  if [ "$actual" != "$1" ]; then
    echo "✗ проверка не пройдена: $2 = '$actual' (ожидалось '$1')" >&2
    fail=1
  fi
}
check f "SELECT rolsuper FROM pg_roles WHERE rolname = '$POSTGRES_USER'"
check f "SELECT rolsuper FROM pg_roles WHERE rolname = '$CMS_DB_USER'"
check t "SELECT rolsuper FROM pg_roles WHERE rolname = '$ADMIN_ROLE'"
check f "SELECT has_database_privilege('$CMS_DB_USER', '$POSTGRES_DB', 'CONNECT')"
check f "SELECT has_database_privilege('$POSTGRES_USER', '$CMS_DB_NAME', 'CONNECT')"
check t "SELECT has_database_privilege('$CMS_DB_USER', '$CMS_DB_NAME', 'CONNECT')"
check t "SELECT has_database_privilege('$POSTGRES_USER', '$POSTGRES_DB', 'CONNECT')"
check t "SELECT has_database_privilege('$CMS_DB_USER', '$CMS_DB_NAME', 'CREATE')"
check 0 "SELECT count(*) FROM pg_class c WHERE c.relowner = '$ADMIN_ROLE'::regrole AND c.relkind IN ('r','p','S','v','m','f') AND c.relnamespace NOT IN ('pg_catalog'::regnamespace,'information_schema'::regnamespace)"

[ -z "$fail" ] || exit 1
echo "✓ [cms-init] Изоляция PostgreSQL подтверждена: сервисные роли $POSTGRES_USER/$CMS_DB_USER без SUPERUSER, кросс-доступ БД закрыт в обе стороны, админ — $ADMIN_ROLE"
