import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261130131622 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "content_page" add column if not exists "template" text not null default 'default';`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "content_page" drop column if exists "template";`);
  }

}
