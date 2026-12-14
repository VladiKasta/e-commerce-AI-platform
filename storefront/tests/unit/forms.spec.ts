import { beforeAll, describe, expect, it, vi } from "vitest"
type Definition = { fields: Array<{ key: string; type: string; label: string; required: boolean; order: number }>; consent: { required: boolean; text: string; version: string } }
let logic: { parseForm: (v: unknown) => Definition; validateValues: (f: unknown[], v: { values: Record<string, unknown>; consent?: boolean }, c: Definition["consent"]) => Record<string, unknown>; payloadHash: (v: Record<string, unknown>, c?: boolean) => string; csvCell: (v: unknown) => string; ratingStats: (r: unknown[]) => Record<string, { count: number; average: number }> }
beforeAll(async () => { logic = await import(`${process.env.BACKEND_SRC_DIR ?? "/server/repo/backend/src"}/modules/forms/utils/validation`) })
const field = (type = "text", extra = {}) => ({ key: "answer", type, label: "Ответ", required: true, order: 0, ...extra })
const definition = (fields = [field()]) => ({ slug: "contact", title: "Контакт", active: true, fields })
describe("Forms own validation and data security", () => {
  it("rejects duplicate keys, unknown types, invalid bounds and invalid consent config", () => {
    for (const value of [definition([field(), field()]), definition([field("script")]), definition([field("number", { min: 5, max: 1 })]), { ...definition(), consent: { required: true, text: "", version: "1" } }, definition([field("select")]), definition([field("rating", { max: 6 })])]) expect(() => logic.parseForm(value)).toThrow()
  })
  it("validates each V1 field type", () => {
    for (const [type, value, extra] of [["text", "Hello", {}], ["textarea", "Notes", {}], ["email", "a@example.test", {}], ["tel", "+7 (999) 123-45-67", {}], ["number", 0, { min: 0, max: 1 }], ["select", "a", { options: [{ value: "a", label: "A" }] }], ["radio", "a", { options: [{ value: "a", label: "A" }] }], ["checkbox", true, {}], ["rating", 5, {}], ["date", "2024-02-29", {}]] as const) {
      const form = logic.parseForm(definition([field(type, extra)]))
      expect(logic.validateValues(form.fields, { values: { answer: value } }, form.consent)).toEqual({ answer: value })
    }
  })
  it.each([["email", "not-email"], ["tel", "<script>"], ["number", "10"], ["rating", 5.5], ["rating", 6], ["checkbox", "true"], ["date", "2025-02-29"], ["text", "<img onerror=alert(1)>"], ["radio", "b"]])("rejects invalid %s value", (type, value) => {
    const form = logic.parseForm(definition([field(type, type === "radio" ? { options: [{ value: "a", label: "A" }] } : {})]))
    expect(() => logic.validateValues(form.fields, { values: { answer: value } }, form.consent)).toThrow()
  })
  it("requires consent and does not accept unknown data keys", () => {
    const form = logic.parseForm({ ...definition(), consent: { required: true, text: "Согласен", version: "2" } })
    expect(() => logic.validateValues(form.fields, { values: { answer: "ok" } }, form.consent)).toThrow()
    expect(() => logic.validateValues(form.fields, { values: { answer: "ok", customer_id: "cus_forged" }, consent: true }, form.consent)).toThrow()
    expect(logic.validateValues(form.fields, { values: { answer: "ok" }, consent: true }, form.consent)).toEqual({ answer: "ok" })
  })
  it("preserves false/zero, validates length, canonicalizes hashes", () => {
    const form = logic.parseForm(definition([field("checkbox", { required: false })]))
    expect(logic.validateValues(form.fields, { values: { answer: false } }, form.consent)).toEqual({ answer: false })
    const bounded = logic.parseForm(definition([field("text", { min_length: 2, max_length: 3 })]))
    expect(() => logic.validateValues(bounded.fields, { values: { answer: "long" } }, bounded.consent)).toThrow()
    expect(logic.payloadHash({ a: 0, b: false }, true)).toBe(logic.payloadHash({ b: false, a: 0 }, true))
    expect(logic.payloadHash({ a: 0 }, true)).not.toBe(logic.payloadHash({ a: 0 }, false))
  })
  it("neutralizes CSV formula prefixes and quotes multiline cells", () => {
    for (const value of ["=1+1", "+cmd", "-cmd", "@SUM(A1)", "  =HYPERLINK(x)", "\tcmd", "\r=1"]) expect(logic.csvCell(value).startsWith('"\'')).toBe(true)
    expect(logic.csvCell('a,"b"\nc')).toBe('"a,""b""\nc"')
  })
  it("aggregates ratings from their historical field type, ignoring non-rating snapshots", () => {
    expect(logic.ratingStats([{ form_snapshot: { fields: [field("rating")] }, values: { answer: 4 } }, { form_snapshot: { fields: [field("rating")] }, values: { answer: 2 } }, { form_snapshot: { fields: [field("text")] }, values: { answer: "5" } }]).answer).toMatchObject({ count: 2, average: 3 })
  })
})

it("notification delivery failure never throws back into a persisted form submission", async () => {
  vi.stubEnv("NOTIFICATION_ENABLED", "true")
  const { default: subscriber } = await import(`${process.env.BACKEND_SRC_DIR ?? "/server/repo/backend/src"}/subscribers/form-submission-created`) as { default: (input: unknown) => Promise<void> }
  const saved = { id: "fsub_saved", form_id: "frm_saved", form_snapshot: { title: "Contact", success_message: "Saved" }, values: { email: "customer@example.test" } }
  const delivery = vi.fn(async () => { throw new Error("offline") }), error = vi.fn()
  const services: Record<string, unknown> = {
    forms: { listFormSubmissions: async () => [saved], listStoreForms: async () => [{ notification_recipients: ["manager@example.test"], confirmation_email_field: "email" }] },
    logger: { error }, notification: { createNotifications: delivery, listNotifications: async () => [] },
    locking: { execute: async (_key: string, operation: () => Promise<unknown>) => operation() },
  }
  try {
    await expect(subscriber({ event: { name: "forms.form-submission.created", data: { id: saved.id } }, container: { resolve: (key: string) => services[key] } })).resolves.toBeUndefined()
    expect(delivery).toHaveBeenCalledTimes(2)
    expect(error).toHaveBeenCalledTimes(2)
    expect(saved.values.email).toBe("customer@example.test")
  } finally { vi.unstubAllEnvs() }
})
