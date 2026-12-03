import { afterAll, beforeAll, describe, expect, it } from "vitest"
const base = process.env.NUXT_MEDUSA_URL!, key = process.env.NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY!, stamp = `files-${Date.now()}`
let token = "", formId = "", submissionId = "", fileId = ""
async function admin(path: string, method = "GET", body?: unknown, auth = true) {
  const r = await fetch(`${base}${path}`, { method, headers: { "Content-Type": "application/json", ...(auth ? { Authorization: `Bearer ${token}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); return { status: r.status, body: await r.json() }
}
const attachment = { filename: "answer.txt", content_base64: Buffer.from("private answer content").toString("base64") }
async function send(values: Record<string, unknown>, attempt = `${stamp}-attempt`) {
  const r = await fetch(`${base}/store/forms/${stamp}/submissions`, { method: "POST", headers: { "x-publishable-api-key": key, "Content-Type": "application/json", "Idempotency-Key": attempt }, body: JSON.stringify({ values }) }); return { status: r.status, body: await r.json() }
}
beforeAll(async () => {
  const auth = await admin("/auth/user/emailpass", "POST", { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }, false); expect(auth.status).toBe(200); token = auth.body.token
  const created = await admin("/admin/forms", "POST", { slug: stamp, title: "Files", active: true, fields: [{ key: "document", label: "Document", type: "file", required: true, max_file_size_mb: 1 }] }); expect(created.status).toBe(201); formId = created.body.form.id
})
afterAll(async () => { if (submissionId) await admin(`/admin/form-submissions/${submissionId}`, "DELETE"); if (formId) await admin(`/admin/forms/${formId}`, "DELETE") })
describe("File fields: private File Module, persistent answers and idempotency", () => {
  it("validates bytes/size and denies caller-owned file IDs before persistence", async () => {
    for (const value of [{ filename: "bad.exe", content_base64: attachment.content_base64 }, { filename: "fake.jpg", content_base64: attachment.content_base64 }, { file_id: "private-other" }, { filename: "huge.txt", content_base64: Buffer.alloc(1024 * 1024 + 1, 97).toString("base64") }]) expect((await send({ document: value }, `${stamp}-invalid-${Math.random()}`.replaceAll(".", ""))).status).toBe(400)
    expect((await admin(`/admin/forms/${formId}/submissions`)).body.count).toBe(0)
  })
  it("concurrent retries store one answer, one file, and no file bytes in PostgreSQL values", async () => {
    const results = await Promise.all([send({ document: attachment }), send({ document: attachment })]); expect(results.map(r => r.status)).toEqual([202,202])
    for (const r of results) expect(Object.keys(r.body).sort()).toEqual(["message","success"])
    const rows = await admin(`/admin/forms/${formId}/submissions`); expect(rows.body.count).toBe(1)
    const row = rows.body.submissions[0]; submissionId = row.id; const file = row.values.document; fileId = file.file_id
    expect(file).toMatchObject({ type: "file", filename: "answer.txt", size: 22, mime_type: "text/plain" }); expect(fileId).toMatch(/^private-.*-form-/)
    expect(file).not.toHaveProperty("content_base64")
    const changed = await send({ document: { ...attachment, content_base64: Buffer.from("different").toString("base64") } }); expect(changed.status).toBe(409)
    expect((await admin(`/admin/forms/${formId}/submissions`)).body.submissions[0].values.document.file_id).toBe(fileId)
  })
  it("downloads only under Admin auth and blocks generic deletion of a referenced file", async () => {
    const path = `/admin/downloads/${encodeURIComponent(fileId)}`
    expect((await fetch(`${base}${path}`)).status).toBe(401)
    expect((await fetch(`${base}/static/${encodeURIComponent(fileId)}`)).status).toBe(404)
    const r = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${token}` } }); expect(r.status).toBe(200); expect(await r.text()).toBe("private answer content")
    expect(r.headers.get("content-disposition")).toContain("attachment"); expect(r.headers.get("x-content-type-options")).toBe("nosniff")
    expect((await admin(`/admin/uploads/${encodeURIComponent(fileId)}`, "DELETE")).status).toBe(409)
  })
  it("removes private bytes when the manager deletes the answer", async () => {
    expect((await admin(`/admin/form-submissions/${submissionId}`, "DELETE")).status).toBe(200); submissionId = ""
    expect((await fetch(`${base}/admin/downloads/${encodeURIComponent(fileId)}`, { headers: { Authorization: `Bearer ${token}` } })).status).toBe(404)
  })
  it("passes File JSON through the existing Nitro BFF with normal Origin checks", async () => {
    const r = await fetch(`${process.env.TEST_STOREFRONT_URL}/api/commerce/forms/${stamp}/submissions`, { method: "POST", headers: { "Content-Type": "application/json", Origin: process.env.NUXT_PUBLIC_SITE_URL! }, body: JSON.stringify({ values: { document: attachment }, idempotency_key: `${stamp}-bff-attempt` }) }); expect(r.status).toBe(200)
    const rows = await admin(`/admin/forms/${formId}/submissions`); expect(rows.body.count).toBe(1); submissionId = rows.body.submissions[0].id
  })
})
