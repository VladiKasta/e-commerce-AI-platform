import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261130085028 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "banner" ("id" text not null, "slug" text not null, "title" text null, "image_file_id" text not null, "image_alt" text not null, "mobile_image_file_id" text null, "mobile_image_alt" text null, "text" text null, "link_url" text null, "link_label" text null, "placement" text check ("placement" in ('home-top')) not null default 'home-top', "sort_order" integer not null default 0, "starts_at" timestamptz null, "ends_at" timestamptz null, "is_active" boolean not null default true, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "banner_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_banner_deleted_at" ON "banner" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "banner_slug_unique" ON "banner" ("slug") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "banner_placement_order_idx" ON "banner" ("placement", "sort_order") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "content_home" ("id" text not null, "hero" jsonb null, "blocks" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "content_home_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_content_home_deleted_at" ON "content_home" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "content_news" ("id" text not null, "slug" text not null, "title" text not null, "excerpt" text null, "body" text not null, "cover_file_id" text null, "cover_alt" text null, "category_id" text null, "status" text check ("status" in ('draft', 'published')) not null default 'draft', "published_at" timestamptz null, "seo" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "content_news_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_content_news_deleted_at" ON "content_news" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "content_news_slug_unique" ON "content_news" ("slug") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "content_news_category_idx" ON "content_news" ("category_id", "status") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "content_news_published_idx" ON "content_news" ("status", "published_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "content_page" ("id" text not null, "slug" text not null, "title" text not null, "body" text not null, "status" text check ("status" in ('draft', 'published')) not null default 'draft', "published_at" timestamptz null, "seo" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "content_page_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_content_page_deleted_at" ON "content_page" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "content_page_slug_unique" ON "content_page" ("slug") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "content_page_published_idx" ON "content_page" ("status", "published_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "navigation_item" ("id" text not null, "location" text check ("location" in ('header', 'footer')) not null, "label" text not null, "url" text not null, "sort_order" integer not null default 0, "is_visible" boolean not null default true, "parent_id" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "navigation_item_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_navigation_item_deleted_at" ON "navigation_item" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "navigation_item_location_order_idx" ON "navigation_item" ("location", "sort_order") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "navigation_item_parent_idx" ON "navigation_item" ("parent_id") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "news_category" ("id" text not null, "slug" text not null, "title" text not null, "description" text null, "rank" integer not null default 0, "is_visible" boolean not null default true, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "news_category_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_news_category_deleted_at" ON "news_category" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "news_category_slug_unique" ON "news_category" ("slug") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "site_settings" ("id" text not null, "logo_file_id" text null, "logo_alt" text null, "favicon_file_id" text null, "contacts" jsonb null, "hours" text null, "socials" jsonb null, "legal" jsonb null, "seo" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "site_settings_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_site_settings_deleted_at" ON "site_settings" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "banner" cascade;`);

    this.addSql(`drop table if exists "content_home" cascade;`);

    this.addSql(`drop table if exists "content_news" cascade;`);

    this.addSql(`drop table if exists "content_page" cascade;`);

    this.addSql(`drop table if exists "navigation_item" cascade;`);

    this.addSql(`drop table if exists "news_category" cascade;`);

    this.addSql(`drop table if exists "site_settings" cascade;`);
  }

}
