import { feedAdminPlugin } from "./src/utils/feed-admin-plugin"
import { createRequire } from "node:module"
import { configureHttpLogRedaction } from "./src/utils/http-log-redaction"
import { loadEnv, defineConfig } from "@medusajs/framework/utils"

const frameworkRequire = createRequire(require.resolve("@medusajs/framework/http"))
configureHttpLogRedaction(frameworkRequire("morgan"))

loadEnv(process.env.NODE_ENV || "development", process.cwd())

module.exports = defineConfig({
  projectConfig: {
    databaseUrl: process.env.DATABASE_URL,
    // PostgreSQL внутри Docker-сети работает без SSL.
    // Рекомендация из официального руководства Medusa по Docker.
    databaseDriverOptions: {
      ssl: false,
      sslmode: "disable",
    },
    redisUrl: process.env.REDIS_URL,
    http: {
      storeCors: process.env.STORE_CORS!,
      adminCors: process.env.ADMIN_CORS!,
      authCors: process.env.AUTH_CORS!,
      jwtSecret: process.env.JWT_SECRET || "supersecret",
      cookieSecret: process.env.COOKIE_SECRET || "supersecret",
    },
  },
  admin: {
    // URL storefront'а, используется Medusa Admin для ссылок (например,
    // shareable payment links).
    storefrontUrl: process.env.NUXT_PUBLIC_SITE_URL,
    vite: () => {
      // Настройка dev-сервера Medusa Admin для работы внутри Docker.
      // Возвращается ТОЛЬКО дельта: базовую конфигурацию (включая react-
      // плагин) админ-бандлер объединяет сам. Спред входного config
      // дублировал react-плагин и вызывал двойную react-refresh
      // трансформацию файлов src/admin (синтаксическая ошибка
      // "RefreshRuntime has already been declared") — известный баг
      // Docker-развёртываний, исправлен в документации Medusa
      // (medusajs/medusa#14545).
      return {
        plugins: [feedAdminPlugin()],
        optimizeDeps: { rolldownOptions: { plugins: [feedAdminPlugin()] } },
        server: {
          host: "0.0.0.0",
          allowedHosts: ["localhost", ".localhost", "127.0.0.1"],
          hmr: {
            port: 5173,
            clientPort: 5173,
          },
        },
      }
    },
  },
  modules: [
    ...(process.env.URL_REDIRECTS_ENABLED === "true" ? [{ resolve: "./src/modules/url-redirects" }] : []),
    { resolve: "./src/modules/forms" },
    { resolve: "./src/modules/product-reviews" },
    // Штатные Redis-провайдеры инфраструктурных модулей Medusa:
    // кэш, шина событий и движок workflows хранят состояние в Redis,
    // чтобы окружение разработки было максимально близко к production.
    {
      resolve: "@medusajs/medusa/cache-redis",
      options: {
        redisUrl: process.env.REDIS_URL,
      },
    },
    {
      resolve: "@medusajs/medusa/event-bus-redis",
      options: {
        redisUrl: process.env.REDIS_URL,
        // Retry transient subscriber failures through the existing durable queue.
        jobOptions: { attempts: 3, backoff: { type: "exponential", delay: 1000 } },
      },
    },
    {
      resolve: "@medusajs/medusa/workflow-engine-redis",
      options: {
        redis: {
          url: process.env.REDIS_URL,
        },
      },
    },
    // Штатный Locking Module с провайдером PostgreSQL (этап 3.6.2): те же
    // advisory-локи в БД приложения работают между процессами и инстансами.
    // Защищает параллельные запуски сверки индекса (job search-index-reconcile)
    // и конфликты с полной переиндексацией — Search Module берет свои
    // seed-локи из этого же модуля.
    {
      resolve: "@medusajs/medusa/locking",
      options: {
        providers: [
          {
            resolve: "@medusajs/medusa/locking-postgres",
            id: "locking-postgres",
            is_default: true,
          },
        ],
      },
    },
    // Штатный Payment Module Medusa (этап 6.2) с демонстрационными
    // провайдерами по контракту AbstractPaymentProvider (решение №41 в
    // docs/PROGRESS.md; собственный платежный модуль и таблицы не создаются):
    // - payment-cod («Оплата при получении», id pp_cod_cash) — доступен во
    //   всех окружениях: техническая авторизация при complete, получение
    //   денег — штатный Capture администратором;
    // - payment-demo-online («Тестовая онлайн-оплата», id pp_demo_online) —
    //   фиктивный провайдер для development/test: в production НЕ
    //   регистрируется (условие ниже), а validateOptions провайдера
    //   блокирует принудительную регистрацию (fail-fast старта).
    // webhook_delay сокращен с 5 с до 1 с: задержка существует, чтобы webhook
    // не гонялся с завершением корзины; для демо-сценариев и тестов этого
    // достаточно (настраивается, производство может вернуть 5000).
    // Системный pp_system_default остается зарегистрированным (служебный
    // mark-as-paid), но seed не связывает его с регионом — в checkout он
    // не выбирается; прямой выбор фиктивных провайдеров в production
    // блокирует guard в payment-access.ts (этап 6.2).
    {
      resolve: "@medusajs/medusa/payment",
      options: {
        webhook_delay: 1_000,
        providers: [
          {
            resolve: "./src/modules/payment-cod/providers/cod",
            id: "cash",
            options: {},
          },
          ...(process.env.NODE_ENV !== "production"
            ? [
                {
                  resolve: "./src/modules/payment-demo-online/providers/demo",
                  id: "online",
                  options: {
                    webhook_secret: process.env.PAYMENT_DEMO_WEBHOOK_SECRET,
                  },
                },
              ]
            : []),
        ],
      },
    },
    // Штатный File Module Medusa с провайдером file-protected (этап 8.7.2.2,
    // решение №54 в docs/PROGRESS.md; ADR — docs/catalog-import-export.md §15):
    // публичные изображения (access:"public") → static/ с прежними URL и
    // file_id; все прочие файлы (undefined/private — экспорты, chunk-файлы
    // импорта, исходные CSV) → каталог ВНЕ web-root (fail-closed классификация
    // по точке создания); ссылки на приватные файлы — стабильный авторизованный
    // маршрут GET /admin/downloads/:fileKey без секрета в URL. Провайдер —
    // backend/src/modules/file-protected (штатный контракт
    // AbstractFileProviderService, без таблиц/сервисов/зависимостей).
    // Опции не передаются: конфигурация — переменные MEDUSA_PUBLIC_URL и
    // FILE_PRIVATE_DIR в корневом .env (см. docs/configuration.md), те же
    // резолверы использует маршрут скачивания.
    {
      resolve: "@medusajs/medusa/file",
      options: {
        providers: [
          {
            resolve: "./src/modules/file-protected/providers/protected",
            id: "file-protected",
          },
        ],
      },
    },
    // Универсальные характеристики товаров (бренды, материалы, технические
    // параметры) — этап 3. См. backend/src/modules/catalog-attributes.
    {
      resolve: "./src/modules/catalog-attributes",
    },
    // Информационный контент витрины (страницы, новости, рубрики, баннеры,
    // главная, навигация, настройки сайта) — этап 7.4, решение №47 в
    // docs/PROGRESS.md. См. backend/src/modules/content.
    {
      resolve: "./src/modules/content",
    },
    // Официальный Search Module Medusa с провайдером Meilisearch:
    // индексация, синхронизация и версионирование индексов — штатные
    // механизмы модуля; провайдер транслирует запросы к Meilisearch.
    // См. docs/search.md и docs/indexing.md.
    {
      resolve: "@medusajs/medusa/search",
      options: {
        providers: [
          {
            resolve: "./src/modules/search-meilisearch/providers/meilisearch",
            id: "meilisearch",
            options: {
              host: process.env.MEILISEARCH_HOST,
              master_key: process.env.MEILISEARCH_MASTER_KEY,
              request_timeout_ms: 15_000,
            },
          },
        ],
        default_provider: "meilisearch",
        index_prefix: process.env.MEILISEARCH_INDEX_PREFIX || "store",
        reindex: {
          batch_size: 100,
        },
      },
    },
    // Штатный Notification Module Medusa (этап 5.2.3; расширение 8.7.2 —
    // решение №53 в docs/PROGRESS.md). Провайдеры по каналам:
    // - notification-local (штатный, в поставке @medusajs/medusa) для
    //   канала "feed" — уведомления «колокольчика» Medusa Admin о ходе
    //   штатного импорта/экспорта товаров (sendNotificationsStep/
    //   notifyOnFailureStep ядра жестко требуют провайдера этого канала).
    //   Провайдер логирует отправку; само уведомление модуль персистит в
    //   таблицу notification ДО вызова провайдера — Admin UI читает его
    //   через GET /admin/notifications?channel=feed. Модуль регистрируется
    //   ВСЕГДА: feed не зависит от доступности/настроенности SMTP;
    //   модуль включался только при SMTP_HOST, из-за чего штатный экспорт
    //   откатывался компенсацией, а импорт завершался failed (аудит 8.7.1).
    // - notification-smtp (собственный, этап 5.2.3) для канала "email" —
    //   только при SMTP_HOST: транзакционные письма и одноразовые токены
    //   (подписчики + job повторной доставки, NOTIFICATION_ENABLED).
    //   Сбой/отсутствие SMTP не влияет на канал feed и на импорт/экспорт.
    {
      resolve: "@medusajs/medusa/notification",
      options: {
        providers: [
          {
            resolve: "@medusajs/medusa/notification-local",
            id: "notification-local",
            options: {
              channels: ["feed"],
            },
          },
          ...(process.env.SMTP_HOST
            ? [
                {
                  resolve: "./src/modules/notification-smtp/providers/smtp",
                  id: "smtp",
                  options: {
                    channels: ["email"],
                    connection_timeout_ms: Number(process.env.SMTP_CONNECTION_TIMEOUT_MS || 10000),
                    greeting_timeout_ms: Number(process.env.SMTP_GREETING_TIMEOUT_MS || 10000),
                    socket_timeout_ms: Number(process.env.SMTP_SOCKET_TIMEOUT_MS || 30000),
                    host: process.env.SMTP_HOST,
                    port: process.env.SMTP_PORT
                      ? Number.parseInt(process.env.SMTP_PORT, 10)
                      : 587,
                    secure: process.env.SMTP_SECURE === "true",
                    user: process.env.SMTP_USER || undefined,
                    password: process.env.SMTP_PASSWORD || undefined,
                    from_email: process.env.SMTP_FROM_EMAIL,
                    from_name: process.env.SMTP_FROM_NAME || undefined,
                    store_name: process.env.STORE_NAME,
                    site_url: process.env.NUXT_PUBLIC_SITE_URL,
                    admin_url: process.env.MEDUSA_PUBLIC_URL ? `${process.env.MEDUSA_PUBLIC_URL.replace(/\/$/, "")}/app` : undefined,
                  },
                },
              ]
            : []),
        ],
      },
    },
  ],
})
