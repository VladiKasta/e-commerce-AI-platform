import assert from "node:assert/strict"
import { test } from "node:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { Modules } from "@medusajs/framework/utils"
import { POST } from "../src/api/admin/notifications/feed/delete/route"
import { feedAdminPlugin } from "../src/utils/feed-admin-plugin"

function fixture() {
  const rows = [
    ...Array.from({ length: 205 }, (_, i) => ({ id: String(i), channel: "feed", to: "me" })),
    { id: "shared", channel: "feed", to: "" },
    { id: "other", channel: "feed", to: "another" },
    { id: "email", channel: "email", to: "me" },
  ]
  const service = {
    async listNotifications(filter: { channel: string; to: string; id?: string }, config: { take: number }) {
      return rows.filter(r => r.channel === filter.channel && r.to === filter.to &&
        (!filter.id || r.id === filter.id)).slice(0, config.take)
    },
    async deleteNotifications(ids: string[]) {
      for (const id of ids) rows.splice(rows.findIndex(r => r.id === id), 1)
    },
  }
  async function remove(body: unknown, actor_type = "user") {
    let count = -1
    const req = {
      auth_context: { actor_type, actor_id: "me" }, body,
      scope: { resolve(key: string) { assert.equal(key, Modules.NOTIFICATION); return service } },
    }
    const res = { json(value: { deleted: number }) { count = value.deleted } }
    await POST(req as unknown as Parameters<typeof POST>[0], res as unknown as Parameters<typeof POST>[1])
    return count
  }
  return { rows, remove }
}

test("only personal feed rows can be removed, including beyond the first batch", async () => {
  const { rows, remove } = fixture()
  for (const id of ["shared", "email", "other"]) assert.equal(await remove({ id }), 0)
  assert.equal(await remove({ id: "3" }), 1)
  assert.equal(await remove({ id: "3" }), 0)
  assert.equal(await remove({ all: true }), 204)
  assert.deepEqual(rows.map(r => r.id), ["shared", "other", "email"])
})

test("reject implicit or ambiguous bulk deletion and non-user credentials", async () => {
  const { rows, remove } = fixture()
  for (const input of [{}, { id: "" }, { all: true, id: "1" }, { all: true, to: "other" }]) {
    await assert.rejects(remove(input), /Expected an id/)
  }
  await assert.rejects(remove({ all: true }, "api-key"), /Admin user required/)
  assert.equal(rows.length, 208)
})

test("installed Dashboard drawer accepts both actions without replacing its file preview", () => {
  const dir = join(__dirname, "../node_modules/@medusajs/dashboard/dist")
  const plugin = feedAdminPlugin()
  const matches = readdirSync(dir).filter(f => f.endsWith(".mjs")).flatMap(f => {
    const path = join(dir, f)
    const output = plugin.transform(readFileSync(path, "utf8"), path)
    return output ? [output] : []
  })
  assert.equal(matches.length, 1)
  assert.match(matches[0], /FeedDelete, \{ id: notification.id \}/)
  assert.match(matches[0], /FeedDelete, \{\}/)
  assert.match(matches[0], /FilePreview/)
})
