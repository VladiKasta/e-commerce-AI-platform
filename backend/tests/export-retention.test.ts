import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, writeFile, utimes, symlink, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { cleanExports, expiredExport } from "../src/jobs/export-retention"

test("only old native private CSV exports qualify", async () => {
  const now = Date.now(), old = now - 31 * 86400000
  const key = `private-${old}-${old}-product-exports.csv`
  assert.equal(expiredExport(key, old, now), true)
  assert.equal(expiredExport(key, now, now), false)
  assert.equal(expiredExport(key, now - 30 * 86400000, now), false)
  const dir = await mkdtemp(join(tmpdir(), "export-retention-"))
  try {
    const keep = ["image.jpg", "upload.csv", `private-${old}-product-exports.csv`, key.replace(".csv", ".png")]
    for (const name of [key, ...keep]) {
      await writeFile(join(dir, name), "data")
      await utimes(join(dir, name), old / 1000, old / 1000)
    }
    const link = key.replace("product", "order")
    await symlink(join(dir, key), join(dir, link))
    const removed: string[] = []
    assert.equal(await cleanExports(dir, async name => { removed.push(name); await rm(join(dir, name)) }, now), 1)
    assert.deepEqual(removed, [key])
    assert.equal((await readdir(dir)).length, 5)
  } finally { await rm(dir, { recursive: true, force: true }) }
})
