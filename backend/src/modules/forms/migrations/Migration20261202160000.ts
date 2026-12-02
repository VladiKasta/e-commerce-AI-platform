import { Migration } from "@medusajs/framework/mikro-orm/migrations"
export class Migration20261202160000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`create table if not exists "store_form" ("id" text primary key, "slug" text not null, "title" text not null, "description" text not null default '', "active" boolean not null default false, "success_message" text not null default 'Спасибо! Ответ сохранен.', "fields" jsonb not null, "consent" jsonb not null, "notification_recipients" jsonb not null, "confirmation_email_field" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null);`)
    this.addSql(`create unique index if not exists "store_form_slug_unique" on "store_form" ("slug") where deleted_at is null;`)
    this.addSql(`create index if not exists "IDX_store_form_deleted_at" on "store_form" (deleted_at) where deleted_at is null;`)
    this.addSql(`create table if not exists "form_submission" ("id" text primary key, "form_id" text not null, "form_snapshot" jsonb not null, "values" jsonb not null, "consent_snapshot" jsonb null, "idempotency_key" text not null, "payload_hash" text not null, "status" text not null default 'new' check (status in ('new','in_progress','processed','spam')), "manager_comment" text not null default '', "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null);`)
    this.addSql(`create unique index if not exists "form_submission_idempotency_unique" on "form_submission" ("form_id", "idempotency_key") where deleted_at is null;`)
    this.addSql(`create index if not exists "form_submission_processing_idx" on "form_submission" ("form_id", "status", "created_at") where deleted_at is null;`)
    this.addSql(`create index if not exists "IDX_form_submission_deleted_at" on "form_submission" (deleted_at) where deleted_at is null;`)
  }
  override async down(): Promise<void> { this.addSql('drop table if exists "form_submission";'); this.addSql('drop table if exists "store_form";') }
}
