/**
 * Unit-тесты валидатора конфигурации (infrastructure/scripts/validate-env.mjs),
 * секция CMS Strapi (этап 7.3).
 *
 * Тестируется СОБСТВЕННАЯ конфигурационная логика (принцип Test Our Code,
 * Not Dependencies): условная обязательность секретов Strapi — при
 * CMS_ENABLED=false секреты не требуются, при CMS_ENABLED=true — валидируются
 * состав APP_KEYS, длины солей, идентификаторы БД и учетная запись
 * администратора. Валидатор запускается реальным процессом node с fixture-ами
 * .env во временных каталогах (medusa-стек не затрагивается).
 */

import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

const repoDir = process.env.REPO_DIR ?? "/server/repo"
const validator = path.join(repoDir, "infrastructure", "scripts", "validate-env.mjs")

// Минимальный ВАЛИДНЫЙ конфиг commerce-стека (без переменных CMS).
// Валидатор объединяет process.env с .env-файлом (приоритет у процесса) —
// для детерминизма дочернему процессу передается пустое окружение.
const BASE_ENV = `NODE_ENV=development
STORE_NAME=Demo Store
STORE_LOCALE=ru-RU
STORE_CURRENCY=rub
POSTGRES_HOST=postgres
POSTGRES_PORT=5432
POSTGRES_DB=medusa
POSTGRES_USER=medusa
POSTGRES_PASSWORD=0123456789abcdef
REDIS_URL=redis://redis:6379
MEDUSA_PORT=9000
MEDUSA_INTERNAL_URL=http://medusa:9000
MEDUSA_PUBLIC_URL=http://localhost:9000
JWT_SECRET=${"a".repeat(64)}
COOKIE_SECRET=${"b".repeat(64)}
STORE_CORS=http://localhost:3000
ADMIN_CORS=http://localhost:9000
AUTH_CORS=http://localhost:3000
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=0123456789abcdef
NUXT_PORT=3000
NUXT_PUBLIC_SITE_URL=http://localhost:3000
MEILISEARCH_HOST=http://meilisearch:7700
MEILISEARCH_MASTER_KEY=0123456789abcdef0123
MEILISEARCH_INDEX_PREFIX=store
MAILPIT_ENABLED=true
SMTP_HOST=mailpit
SMTP_FROM_EMAIL=no-reply@localhost
SEED_DEMO_DATA=true
PAYMENT_DEMO_WEBHOOK_SECRET=0123456789abcdef0123
`

// Полный валидный набор CMS (при CMS_ENABLED=true).
const VALID_CMS_ENV = `CMS_ENABLED=true
STRAPI_INTERNAL_URL=http://strapi:1337
STRAPI_PUBLIC_URL=http://localhost:1337
STRAPI_PORT=1337
CMS_DB_NAME=strapi
CMS_DB_USER=strapi
CMS_DB_PASSWORD=${"c".repeat(32)}
CMS_ADMIN_EMAIL=cms-admin@example.com
CMS_ADMIN_PASSWORD=${"d".repeat(16)}
STRAPI_APP_KEYS=${"e1".repeat(16)},${"e2".repeat(16)},${"e3".repeat(16)},${"e4".repeat(16)}
STRAPI_API_TOKEN_SALT=${"f".repeat(32)}
STRAPI_ADMIN_JWT_SECRET=${"a1".repeat(32)}
STRAPI_TRANSFER_TOKEN_SALT=${"b1".repeat(32)}
`

let workDir: string

function runValidator(envContent: string): { status: number | null; stdout: string; stderr: string } {
  const envFile = path.join(workDir, `.env-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  writeFileSync(envFile, envContent, "utf8")
  const res = spawnSync(process.execPath, [validator, "--file", envFile], {
    encoding: "utf8",
    env: {},
  })
  return { status: res.status, stdout: res.stdout, stderr: res.stderr }
}

beforeAll(() => {
  workDir = mkdtempSync(path.join(tmpdir(), "validate-env-cms-"))
})

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true })
})

describe("validate-env.mjs: секция CMS (этап 7.3)", () => {
  it("CMS_ENABLED=false: секреты Strapi не обязательны, конфигурация валидна", () => {
    const res = runValidator(`${BASE_ENV}CMS_ENABLED=false\n`)
    expect(res.status).toBe(0)
  })

  it("CMS_ENABLED=false: заполненные секреты CMS не ошибка", () => {
    const res = runValidator(`${BASE_ENV}${VALID_CMS_ENV.replace("CMS_ENABLED=true", "CMS_ENABLED=false")}\n`)
    expect(res.status).toBe(0)
  })

  it("CMS_ENABLED=true при пустых секретах: ошибка с перечислением всех обязательных переменных", () => {
    const res = runValidator(
      `${BASE_ENV}CMS_ENABLED=true
STRAPI_INTERNAL_URL=http://strapi:1337
STRAPI_PUBLIC_URL=http://localhost:1337
STRAPI_PORT=1337
CMS_DB_NAME=strapi
CMS_DB_USER=strapi
CMS_ADMIN_EMAIL=cms-admin@example.com
`
    )
    expect(res.status).toBe(1)
    for (const name of [
      "CMS_DB_PASSWORD",
      "CMS_ADMIN_PASSWORD",
      "STRAPI_APP_KEYS",
      "STRAPI_API_TOKEN_SALT",
      "STRAPI_ADMIN_JWT_SECRET",
      "STRAPI_TRANSFER_TOKEN_SALT",
    ]) {
      expect(res.stderr).toContain(name)
    }
  })

  it("CMS_ENABLED=true с полным валидным набором: конфигурация валидна", () => {
    const res = runValidator(`${BASE_ENV}${VALID_CMS_ENV}\n`)
    expect(res.status).toBe(0)
  })

  it("CMS_ENABLED=true: APP_KEYS из трех ключей отклоняется", () => {
    const badKeys = VALID_CMS_ENV.replace(
      /STRAPI_APP_KEYS=.*/,
      `STRAPI_APP_KEYS=${"e1".repeat(16)},${"e2".repeat(16)},${"e3".repeat(16)}`
    )
    const res = runValidator(`${BASE_ENV}${badKeys}\n`)
    expect(res.status).toBe(1)
    expect(res.stderr).toContain("STRAPI_APP_KEYS должен содержать ровно 4 ключа")
  })

  it("CMS_ENABLED=true: короткая соль API-токенов отклоняется", () => {
    const badSalt = VALID_CMS_ENV.replace(/STRAPI_API_TOKEN_SALT=.*/, `STRAPI_API_TOKEN_SALT=short`)
    const res = runValidator(`${BASE_ENV}${badSalt}\n`)
    expect(res.status).toBe(1)
    expect(res.stderr).toContain("STRAPI_API_TOKEN_SALT должен содержать минимум 16 символов")
  })

  it("CMS_ENABLED принимает только true/false", () => {
    const res = runValidator(`${BASE_ENV}CMS_ENABLED=maybe\n`)
    expect(res.status).toBe(1)
    expect(res.stderr).toContain("CMS_ENABLED должен быть true или false")
  })

  it("CMS_ENABLED=true: имя БД Strapi проверяется как идентификатор PostgreSQL", () => {
    const badName = VALID_CMS_ENV.replace("CMS_DB_NAME=strapi", "CMS_DB_NAME=Strapi-DB")
    const res = runValidator(`${BASE_ENV}${badName}\n`)
    expect(res.status).toBe(1)
    expect(res.stderr).toContain("идентификатором PostgreSQL")
  })
})
