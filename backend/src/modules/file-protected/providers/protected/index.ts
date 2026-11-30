import ProtectedFileProviderService from "./service"

/**
 * Регистрация провайдера `file-protected` для штатного File Module Medusa
 * (этап 8.7.2.2, решение №54 в docs/PROGRESS.md; ADR —
 * docs/catalog-import-export.md §15):
 *
 *   modules: [
 *     {
 *       resolve: "@medusajs/medusa/file",
 *       options: {
 *         providers: [
 *           {
 *             resolve: "./src/modules/file-protected/providers/protected",
 *             id: "file-protected",
 *           },
 *         ],
 *       },
 *     },
 *   ]
 *
 * Провайдер регистрируется БЕЗ опций: конфигурация читается из корневого
 * `.env` резолверами `./paths.ts` (`MEDUSA_PUBLIC_URL`, `FILE_PRIVATE_DIR`),
 * которые использует и маршрут скачивания — единственный источник
 * конфигурации. Опции конструктора предназначены только для unit-тестов.
 */
export default {
  services: [ProtectedFileProviderService],
}
