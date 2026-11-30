// Strapi server configuration.
//
// Значения приходят из переменных окружения контейнера (корневой .env проекта,
// см. docker-compose.yml): собственный .env внутри cms/ не используется
// (решение №45 п. 3, docs/configuration.md).

// Минимальная типизация env-хелперов Strapi (используемые в этом файле).
type Env = {
  (key: string, defaultValue?: string): string
  int(key: string, defaultValue?: number): number
  array(key: string, defaultValue?: string[]): string[]
}

export default ({ env }: { env: Env }) => ({
  host: env('HOST', '0.0.0.0'),
  port: env.int('PORT', 1337),
  app: {
    keys: env.array('APP_KEYS'),
  },
  // Первый администратор Strapi Admin создается идемпотентно в bootstrap
  // (src/index.ts) из этих значений — пока администраторов нет.
  cms: {
    adminEmail: env('CMS_ADMIN_EMAIL', ''),
    adminPassword: env('CMS_ADMIN_PASSWORD', ''),
    adminLocale: env('CMS_ADMIN_LOCALE', ''),
  },
});
