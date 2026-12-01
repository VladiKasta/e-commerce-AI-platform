# Установка backup CLI

1. Извлечь из архива `infrastructure/scripts/backup.mjs`, `infrastructure/scripts/backup.test.mjs`, `docs/backup.md` в одноименные пути корня `headless-template` (исходные файлы новые, существующие не заменяются).
2. Скопировать `integration.patch` в корень временно. Из корня `git apply --check integration.patch` и, только если проверка успешна, `git apply integration.patch`. Патч добавляет `make backup`, ссылку README и изменяет решение №51 в ROADMAP/PROGRESS. При конфликте из-за более свежих локальных правок не форсировать: скрипт можно использовать напрямую, документацию и Makefile согласовать вручную.
3. Проверить `node --check infrastructure/scripts/backup.mjs` и `node --test infrastructure/scripts/backup.test.mjs`.
4. Следовать `docs/backup.md`: отдельный ключ age, окно обслуживания, остановка приложений оператором, backup, проверка расшифровки, запуск прежних контейнеров. Не удалять volumes и не запускать seed.

Проверки в среде подготовки: Node 22.16.0, синтаксис и 9/9 тестов с подменами Docker и age. Версия Node проекта выше; на целевом окружении Docker/age и реальный PostgreSQL dump еще не проверены. Архив поставки содержит только код/тесты/документацию, а не резервную копию магазина. Это не готовый автоматический restore.
