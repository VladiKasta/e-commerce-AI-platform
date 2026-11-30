// Strapi admin panel configuration.
//
// Секреты передаются контейнером из корневого .env проекта:
// STRAPI_ADMIN_JWT_SECRET, STRAPI_API_TOKEN_SALT, STRAPI_TRANSFER_TOKEN_SALT
// (генерируются infrastructure/scripts/generate-secrets.sh).

// Минимальная типизация env-хелпера Strapi (используемые в этом файле).
type Env = (key: string, defaultValue?: string) => string

export default ({ env }: { env: Env }) => ({
  auth: {
    secret: env('ADMIN_JWT_SECRET'),
  },
  apiToken: {
    salt: env('API_TOKEN_SALT'),
  },
  transfer: {
    token: {
      salt: env('TRANSFER_TOKEN_SALT'),
    },
  },
});
