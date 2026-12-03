import { Migration } from "@medusajs/framework/mikro-orm/migrations"
export class Migration20261202200000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`create table if not exists "url_redirect" ("id" text primary key, "from_path" text not null, "target_type" text not null check (target_type in ('product','category','collection','page','news')), "target_id" text not null, "active" boolean not null default true, "origin" text not null default 'manual' check (origin in ('manual','automatic')), "comment" text not null default '', "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null);`)
    this.addSql('create unique index if not exists "url_redirect_from_unique" on "url_redirect" (from_path) where deleted_at is null;')
    this.addSql('create index if not exists "url_redirect_target_idx" on "url_redirect" (target_type,target_id) where deleted_at is null;')
    this.addSql(`create table if not exists "url_snapshot" ("id" text primary key, "entity_type" text not null check (entity_type in ('product','category','collection','page','news')), "entity_id" text not null, "path" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null);`)
    this.addSql('create unique index if not exists "url_snapshot_entity_unique" on "url_snapshot" (entity_type,entity_id) where deleted_at is null;')
    this.addSql('create unique index if not exists "url_snapshot_path_unique" on "url_snapshot" (path) where deleted_at is null;')
  }
  override async down(): Promise<void> { this.addSql('drop table if exists "url_snapshot";'); this.addSql('drop table if exists "url_redirect";') }
}
