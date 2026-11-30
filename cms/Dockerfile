# Strapi 5 CE image (этап 7.3; решение №45 в docs/PROGRESS.md).
#
# Образ ориентирован на dev-режим: устанавливает зависимости приложения cms/
# и запускается с bind-mounted исходниками (см. docker-compose.yml, сервис
# strapi, profile cms). Все секреты приходят переменными окружения из
# корневого .env проекта — собственного .env внутри cms/ нет.

FROM node:24.22.3-alpine3.24

RUN npm install -g pnpm@12.23.0

WORKDIR /srv/app

# Манифесты сначала — слой с зависимостями кэшируется.
COPY cms/package.json cms/pnpm-lock.yaml cms/pnpm-workspace.yaml cms/.npmrc ./

# Зависимости Strapi (~600 пакетов; install-скрипты — allowBuilds
# в cms/pnpm-workspace.yaml).
RUN pnpm install --frozen-lockfile

# Исходники приложения.
COPY cms/ ./

# Отключаем телеметрию Strapi (штатная CLI-команда; пишется в $HOME образа).
RUN pnpm strapi telemetry:disable

EXPOSE 1337
