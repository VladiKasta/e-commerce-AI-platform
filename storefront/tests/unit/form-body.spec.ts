import { Readable } from "node:stream"
import type { IncomingMessage } from "node:http"
import type { H3Event } from "h3"
import { describe, expect, it } from "vitest"
import { readFormSubmissionBody } from "../../server/utils/commerce/form-body"
function event(chunks: string[], length?: string): H3Event {
  const req = Readable.from(chunks.map(s => Buffer.from(s))) as IncomingMessage
  req.headers = length ? { "content-length": length } : {}
  return { node: { req } } as H3Event
}
describe("Form BFF bounded JSON on installed H3 1.x", () => {
  it("parses a bounded request split across chunks", async () => {
    expect(await readFormSubmissionBody(event(['{"values":', '{} }']), 100)).toEqual({ values: {} })
  })
  it("rejects an oversized Content-Length before reading", async () => {
    await expect(readFormSubmissionBody(event([], "100"), 10)).rejects.toMatchObject({ statusCode: 413 })
  })
  it("enforces the actual byte limit without Content-Length", async () => {
    await expect(readFormSubmissionBody(event(['{"values":', '"oversized"}']), 10)).rejects.toMatchObject({ statusCode: 413 })
  })
  it("returns a safe invalid-json error", async () => {
    await expect(readFormSubmissionBody(event(["not-json"]), 100)).rejects.toMatchObject({ statusCode: 400, statusMessage: "invalid_json" })
  })
})
