import { Migration } from "@medusajs/framework/mikro-orm/migrations"
export class Migration20261202160100 extends Migration {
  override async up(): Promise<void> {
    this.addSql('alter table "content_page" add column if not exists "form_slugs" jsonb null;')
    this.addSql('alter table "content_news" add column if not exists "form_slugs" jsonb null;')
  }
  override async down(): Promise<void> {
    this.addSql('alter table "content_page" drop column if exists "form_slugs";')
    this.addSql('alter table "content_news" drop column if exists "form_slugs";')
  }
}
