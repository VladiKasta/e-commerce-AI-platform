// Точка входа Strapi (штатные хуки register/bootstrap).
// Контентные модели — этап 7.4; здесь только минимальный каркас приложения.

import type { Core } from '@strapi/strapi';

interface CmsAdminConfig {
  adminEmail: string
  adminPassword: string
  adminLocale: string
}

export default {
  /**
   * Регистрация приложения. Расширений нет (каркас этапа 7.3).
   */
  register(/* { strapi }: { strapi: Core.Strapi } */) {},

  /**
   * Bootstrap. Идемпотентное создание первого администратора Strapi Admin
   * из конфигурации (config/server.ts → CMS_ADMIN_EMAIL / CMS_ADMIN_PASSWORD
   * из корневого .env): используется штатный сервис admin::user
   * (createFirstAdmin сам сериализует создание транзакцией и отказывает,
   * если администратор уже существует — hardcoded credentials отсутствуют).
   * Ошибка создания не роняет сервер: администратор может быть создан
   * вручную через /admin.
   */
  async bootstrap({ strapi }: { strapi: Core.Strapi }) {
    const adminConfig = strapi.config.get<CmsAdminConfig>('server.cms');
    const adminEmail = adminConfig?.adminEmail?.trim();
    const adminPassword = adminConfig?.adminPassword?.trim();

    if (!adminEmail || !adminPassword) {
      strapi.log.info(
        '[cms] CMS_ADMIN_EMAIL/CMS_ADMIN_PASSWORD не заданы — администратор Strapi создается вручную через /admin'
      );
      return;
    }

    try {
      const userService = strapi.admin.services.user;
      if (await userService.exists()) {
        strapi.log.info('[cms] Администратор Strapi уже существует — создание пропущено');
        return;
      }
      await userService.createFirstAdmin({
        email: adminEmail,
        password: adminPassword,
        firstname: 'CMS',
        lastname: 'Admin',
        preferedLanguage: adminConfig.adminLocale?.trim() || undefined,
      });
      strapi.log.info(`[cms] Создан первый администратор Strapi: ${adminEmail}`);
    } catch (error) {
      strapi.log.error(`[cms] Не удалось создать администратора Strapi: ${error}`);
      strapi.log.error('[cms] Создайте администратора вручную через /admin (регистрация первого пользователя)');
    }
  },
};
