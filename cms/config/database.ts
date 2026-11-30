// Подключение Strapi к изолированной БД в существующем PostgreSQL проекта.
//
// База данных и пользователь Strapi провижинируются one-shot сервисом
// cms-init (infrastructure/scripts/cms-init-db.sh): отдельная БД
// `${CMS_DB_NAME}` и пользователь `${CMS_DB_USER}` без прав на БД Medusa
// и наоборот (изоляция привилегиями PostgreSQL, этап 7.3).

// Минимальная типизация env-хелперов Strapi (используемые в этом файле).
type Env = {
  (key: string, defaultValue?: string): string
  int(key: string, defaultValue?: number): number
  bool(key: string, defaultValue?: boolean): boolean
}

export default ({ env }: { env: Env }) => ({
  connection: {
    client: 'postgres',
    connection: {
      host: env('DATABASE_HOST', 'postgres'),
      port: env.int('DATABASE_PORT', 5432),
      database: env('DATABASE_NAME', 'strapi'),
      user: env('DATABASE_USERNAME', 'strapi'),
      password: env('DATABASE_PASSWORD'),
      ssl: env.bool('DATABASE_SSL', false),
    },
  },
});
