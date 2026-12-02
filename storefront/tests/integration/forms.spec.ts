import { afterAll, beforeAll, describe, expect, it } from "vitest"
const base = process.env.NUXT_MEDUSA_URL!, key = process.env.NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY!
const stamp = `forms-${Date.now()}`, requestKey = `${stamp}-idempotency`
let token = "", formId = "", submissionId = "", pageId = ""
const payload = { values: { email: `${stamp}@example.test`, score: 4, note: '=HYPERLINK("https://example.test")' }, consent: true }
async function admin(path: string, method = "GET", body?: unknown, authenticated = true) {
  const response = await fetch(`${base}${path}`, { method, headers: { "Content-Type": "application/json", ...(authenticated ? { Authorization: `Bearer ${token}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  return { status: response.status, body: await response.json() }
}
async function submit(body: unknown, idempotency = requestKey) {
  const response = await fetch(`${base}/store/forms/${stamp}/submissions`, { method: "POST", headers: { "x-publishable-api-key": key, "Content-Type": "application/json", "Idempotency-Key": idempotency }, body: JSON.stringify(body) })
  return { status: response.status, body: await response.json() }
}
beforeAll(async () => {
  const auth = await admin("/auth/user/emailpass", "POST", { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }, false)
  expect(auth.status).toBe(200); token = auth.body.token
  const created = await admin("/admin/forms", "POST", { slug: stamp, title: stamp, active: true, success_message: "Ответ сохранен", fields: [{ key: "email", type: "email", label: "Email", required: true }, { key: "score", type: "rating", label: "Оценка", required: true }, { key: "note", type: "textarea", label: "Комментарий" }], consent: { required: true, text: "Согласие v1", version: "1" }, notification_recipients: [`manager-${stamp}@example.test`], confirmation_email_field: "email" })
  expect(created.status).toBe(201); formId = created.body.form.id
})
afterAll(async () => {
  if (pageId) await admin(`/admin/content/pages/${pageId}`, "DELETE")
  if (submissionId) await admin(`/admin/form-submissions/${submissionId}`, "DELETE")
  if (formId) await admin(`/admin/forms/${formId}`, "DELETE")
})
describe("Forms backend — isolated PostgreSQL, native workflows and notifications", () => {
  it("public projection excludes notification settings; admin needs authentication", async () => {
    const response = await fetch(`${base}/store/forms/${stamp}`, { headers: { "x-publishable-api-key": key } })
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.form.fields).toHaveLength(3)
    expect(JSON.stringify(body)).not.toMatch(/notification_recipients|confirmation_email_field|manager-|customer_id/)
    expect((await admin("/admin/forms", "GET", undefined, false)).status).toBe(401)
    expect((await fetch(`${base}/store/forms/missing-${stamp}`, { headers: { "x-publishable-api-key": key } })).status).toBe(404)
    expect((await admin("/admin/forms", "POST", { slug: stamp, title: "Duplicate", fields: [{ key: "answer", type: "text", label: "Answer" }] })).status).toBe(409)
  })
  it("concurrent form renames preserve slug uniqueness with a conflict response", async () => {
    const other = await admin("/admin/forms", "POST", { slug: `${stamp}-other`, title: "Other", fields: [{ key: "note", type: "text", label: "Note" }] })
    expect(other.status).toBe(201)
    try {
      const results = await Promise.all([admin(`/admin/forms/${formId}`, "POST", { slug: `${stamp}-race` }), admin(`/admin/forms/${other.body.form.id}`, "POST", { slug: `${stamp}-race` })])
      expect(results.map(r => r.status).sort()).toEqual([200, 409])
      expect((await admin(`/admin/forms/${formId}`, "POST", { slug: stamp })).status).toBe(200)
    } finally { await admin(`/admin/forms/${other.body.form.id}`, "DELETE") }
  })
  it("validates consent, unknown input and dynamic fields on the server", async () => {
    expect((await submit({ values: payload.values }, `${stamp}-no-consent`)).status).toBe(400)
    expect((await submit({ ...payload, customer_id: "cus_forged" }, `${stamp}-forged`)).status).toBe(400)
  })
  it("concurrent identical submissions persist exactly one row and emit bounded notifications", async () => {
    const results = await Promise.all([submit(payload), submit(payload), submit(payload)])
    expect(results.map(r => r.status)).toEqual([202, 202, 202])
    for (const result of results) expect(result.body).toEqual({ success: true, message: "Ответ сохранен" })
    const rows = await admin(`/admin/forms/${formId}/submissions`)
    expect(rows.status).toBe(200); expect(rows.body.count).toBe(1)
    submissionId = rows.body.submissions[0].id
    expect(rows.body.submissions[0].values).toEqual(payload.values)
    expect(rows.body.submissions[0].consent_snapshot.version).toBe("1")
    const forms = await admin(`/admin/forms?q=${stamp}`)
    expect(forms.body.forms[0].submissions).toEqual({ total: 1, new: 1 })
    const deadline = Date.now() + 3000
    let matches: number
    do {
      const response = await fetch(`${process.env.MAILPIT_HOST}/api/v1/messages?limit=100`)
      const mail = await response.json() as { messages: Array<{ To: Array<{ Address: string }> }> }
      matches = mail.messages.filter(m => m.To.some(to => to.Address.includes(stamp))).length
      if (matches === 2) break
      await new Promise(resolve => setTimeout(resolve, 100))
    } while (Date.now() < deadline)
    expect(matches).toBe(2)
  })
  it("rejects key reuse with another payload, preserves old snapshot across edits and retry", async () => {
    expect((await submit({ ...payload, values: { ...payload.values, score: 5 } })).status).toBe(409)
    const changed = await admin(`/admin/forms/${formId}`, "POST", { fields: [{ key: "message", type: "text", label: "Новый вопрос", required: true }], consent: { required: true, text: "Согласие v2", version: "2" }, confirmation_email_field: null })
    expect(changed.status).toBe(200)
    expect((await submit(payload)).status).toBe(202)
    const stored = await admin(`/admin/form-submissions/${submissionId}`)
    expect(stored.body.submission.form_snapshot.fields[1].label).toBe("Оценка")
    expect(stored.body.submission.consent_snapshot.version).toBe("1")
  })
  it("honeypot creates no response and cannot reveal submissions", async () => {
    expect((await submit({ values: {}, honeypot: "bot" }, `${stamp}-honeypot`)).status).toBe(202)
    expect((await admin(`/admin/forms/${formId}/submissions`)).body.count).toBe(1)
    const response = await fetch(`${base}/store/forms/${stamp}/submissions`, { headers: { "x-publishable-api-key": key } })
    expect(response.status).toBe(404)
  })
  it("manager processing, filters, search, pagination, rating statistics and formula-safe CSV", async () => {
    expect((await admin(`/admin/form-submissions/${submissionId}`, "POST", { status: "processed", manager_comment: "Обработано" })).status).toBe(200)
    const selected = await admin(`/admin/forms/${formId}/submissions?status=processed&q=${stamp}&limit=1&offset=0&order=created_at`)
    expect(selected.body.count).toBe(1); expect(selected.body.submissions).toHaveLength(1)
    expect((await admin(`/admin/forms/${formId}/submissions?status=new`)).body.count).toBe(0)
    expect((await admin(`/admin/forms/${formId}/submissions?offset=1&limit=1`)).body.submissions).toEqual([])
    expect((await admin(`/admin/forms/${formId}/submissions?date_from=2099-01-01T00:00:00.000Z`)).body.count).toBe(0)
    expect((await admin(`/admin/forms/${formId}/stats`)).body.ratings.score).toEqual({ count: 1, average: 4, distribution: { "4": 1 } })
    const exported = await fetch(`${base}/admin/forms/${formId}/submissions/export`, { headers: { Authorization: `Bearer ${token}` } })
    expect(exported.status).toBe(200); expect(exported.headers.get("content-type")).toContain("text/csv")
    expect(await exported.text()).toContain("'=HYPERLINK")
  })
  it("CMS accepts only registered form references and exposes typed slug references", async () => {
    const body = { slug: `${stamp}-page`, title: "Form CMS", body: "Обычный Markdown", status: "published", form_slugs: [stamp] }
    expect((await admin("/admin/content/pages", "POST", { ...body, form_slugs: ["not-registered-form"] })).status).toBe(400)
    const created = await admin("/admin/content/pages", "POST", body)
    expect(created.status).toBe(201); pageId = created.body.content_page.id
    const response = await fetch(`${base}/store/content/pages/${body.slug}`, { headers: { "x-publishable-api-key": key } })
    expect(response.status).toBe(200); expect(((await response.json()) as { formSlugs: string[] }).formSlugs).toEqual([stamp])
  })
  it("inactive forms are hidden; removing a form preserves historical data until explicit PII deletion", async () => {
    expect((await admin(`/admin/forms/${formId}`, "POST", { active: false })).status).toBe(200)
    expect((await fetch(`${base}/store/forms/${stamp}`, { headers: { "x-publishable-api-key": key } })).status).toBe(404)
    expect((await admin(`/admin/forms/${formId}`, "DELETE")).status).toBe(200); formId = ""
    expect((await admin(`/admin/form-submissions/${submissionId}`)).body.submission.form_snapshot.title).toBe(stamp)
    expect((await admin(`/admin/form-submissions/${submissionId}`, "DELETE")).status).toBe(200)
    expect((await admin(`/admin/form-submissions/${submissionId}`)).status).toBe(404); submissionId = ""
  })
})
