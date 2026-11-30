import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261130111027 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "site_settings" add column if not exists "favicon_alt" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "site_settings" drop column if exists "favicon_alt";`);
  }

}
