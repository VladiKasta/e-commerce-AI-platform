import { Migration } from "@medusajs/framework/mikro-orm/migrations"
export class Migration20261202170000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`create table if not exists "product_review" ("id" text primary key, "product_id" text not null, "customer_id" text not null, "verified_order_id" text not null, "rating" integer not null check (rating >= 1 and rating <= 5), "title" text not null, "body" text not null, "status" text not null default 'pending' check (status in ('pending','published','unpublished','rejected')), "store_reply" text null, "published_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null);`)
    this.addSql(`create unique index if not exists "product_review_customer_unique" on "product_review" ("product_id", "customer_id") where deleted_at is null;`)
    this.addSql(`create index if not exists "product_review_public_idx" on "product_review" ("product_id", "status", "created_at") where deleted_at is null;`)
    this.addSql(`create index if not exists "IDX_product_review_deleted_at" on "product_review" (deleted_at) where deleted_at is null;`)
  }
  override async down(): Promise<void> { this.addSql('drop table if exists "product_review";') }
}
