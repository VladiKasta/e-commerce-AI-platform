import { beforeAll, describe, expect, it } from "vitest"
import { encodeFormFiles } from "../../shared/utils/form-files"
let files: { parseFormFile: (value: { filename: string; content_base64: string }, mb?: number) => { size: number; sha256: string; mime_type: string }; formFileExtensions: string[] }
let forms: { parseForm: (v: unknown) => { fields: unknown[]; consent: unknown }; submissionSchema: { safeParse: (v: unknown) => { success: boolean } }; validateValues: (f: unknown[], v: unknown, c: unknown) => Record<string, unknown>; payloadHash: (v: Record<string, unknown>, c?: boolean) => string }
beforeAll(async () => {
  const root = process.env.BACKEND_SRC_DIR ?? "/server/repo/backend/src"
  files = await import(`${root}/modules/forms/utils/files`)
  forms = await import(`${root}/modules/forms/utils/validation`)
})
const input = (filename: string, value: string | Buffer) => ({ filename, content_base64: Buffer.from(value).toString("base64") })
describe("Form files validation and SDK conversion", () => {
  it.each([["note.txt", "Привет"], ["note.csv", "name,value\na,1"], ["picture.jpg", Buffer.from([255,216,255,1])], ["audio.mp3", "ID3recording"], ["voice.opus", "OggS.......OpusHead"], ["photo.heic", "....ftypheic"]])("accepts %s using server content checks", (name, value) => {
    const result = files.parseFormFile(input(name as string, value as string | Buffer))
    expect(result.size).toBeGreaterThan(0); expect(result.sha256).toMatch(/^[a-f0-9]{64}$/)
  })
  it.each(["file.exe", "file.zip", "file.html", "file.svg", "../photo.jpg", "photo.jpg.exe", "note.txt\r\nX", "a/b.txt", "a\\b.txt"])("rejects forbidden filename %s", name => expect(() => files.parseFormFile(input(name, "x"))).toThrow())
  it("rejects spoofed signatures, binary text, noncanonical base64 and empty files", () => {
    for (const value of [input("photo.jpg", "not JPEG"), input("note.txt", Buffer.from([0,1,2])), { filename: "note.txt", content_base64: "!bad" }, input("note.txt", "")]) expect(() => files.parseFormFile(value)).toThrow()
  })
  it("enforces decoded per-field size and schema bounds", () => {
    expect(() => files.parseFormFile(input("note.txt", Buffer.alloc(1024 * 1024 + 1, 97)), 1)).toThrow(/лимит/)
    for (const max of [0,21,1.5]) expect(() => forms.parseForm({ slug: "upload", title: "Upload", fields: [{ key: "document", type: "file", label: "Document", max_file_size_mb: max }] })).toThrow()
  })
  it("enforces the total file count and total decoded weight", () => {
    const fields = Array.from({ length: 6 }, (_, index) => ({ key: `file_${index}`, type: "file", label: "File", max_file_size_mb: 10 }))
    const f = forms.parseForm({ slug: "many-files", title: "Files", fields })
    expect(() => forms.validateValues(f.fields, { values: Object.fromEntries(fields.map(field => [field.key, input("note.txt", "x")])) }, f.consent)).toThrow(/5 файлов/)
    const content = input("note.txt", Buffer.alloc(7 * 1024 * 1024, 97))
    expect(() => forms.validateValues(f.fields, { values: { file_0: content, file_1: content, file_2: content } }, f.consent)).toThrow(/20 MiB/)
  })
  it("never accepts a caller's private file ID, MIME or URL", () => {
    for (const extra of [{ file_id: "private-other" }, { download_url: "/admin/downloads/other" }, { mime_type: "image/jpeg" }]) expect(forms.submissionSchema.safeParse({ values: { document: { ...input("note.txt", "text"), ...extra } } }).success).toBe(false)
  })
  it("validates required files and hashes metadata/content rather than generated IDs", () => {
    const f = forms.parseForm({ slug: "upload", title: "Upload", fields: [{ key: "document", type: "file", label: "Document", required: true }] })
    expect(() => forms.validateValues(f.fields, { values: {} }, f.consent)).toThrow()
    const values = forms.validateValues(f.fields, { values: { document: input("note.txt", "hello") } }, f.consent)
    const stored = { document: { ...(values.document as object), file_id: "private-generated" } }
    expect(forms.payloadHash(values)).toBe(forms.payloadHash(stored))
    expect(forms.payloadHash(values)).not.toBe(forms.payloadHash({ document: files.parseFormFile(input("note.txt", "changed")) }))
  })
  it("encodes File values without mutating caller data and leaves scalar fields unchanged", async () => {
    const file = new File(["hello"], "note.txt", { type: "text/plain" })
    const value = { values: { note: "hello", document: file } }
    expect(await encodeFormFiles(value)).toEqual({ values: { note: "hello", document: input("note.txt", "hello") } })
    expect(value.values.document).toBe(file)
  })
  it("rejects files exceeding the selected form limit on the client too", async () => {
    await expect(encodeFormFiles({ values: { file: new File([new Uint8Array(5 * 1024 * 1024 + 1)], "note.txt") } })).rejects.toMatchObject({ code: "invalid_file_size" })
  })
})
