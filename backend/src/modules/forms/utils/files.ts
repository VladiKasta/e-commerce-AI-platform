import { createHash } from "node:crypto"
import { TextDecoder } from "node:util"
import { MedusaError } from "@medusajs/framework/utils"
export const MAX_FORM_FILE_BYTES = 20 * 1024 * 1024
export const MAX_FORM_FILES = 5
export const MAX_FORM_REQUEST_BYTES = 29 * 1024 * 1024
export type FormFileValue = { type: "file"; filename: string; mime_type: string; size: number; sha256: string; content_base64?: string; file_id?: string; download_url?: string }
const textExtensions = ["txt", "md", "csv", "tsv", "log", "json", "xml", "yaml", "yml", "ini", "cfg", "conf"]
const formats: Record<string, { mime: string; matches: (b: Buffer) => boolean }> = {
  pdf: { mime: "application/pdf", matches: b => b.subarray(0, 5).toString() === "%PDF-" },
  rtf: { mime: "application/rtf", matches: b => b.subarray(0, 5).toString() === "{\\rtf" },
  jpg: { mime: "image/jpeg", matches: b => b[0] === 255 && b[1] === 216 && b[2] === 255 },
  png: { mime: "image/png", matches: b => b.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) },
  gif: { mime: "image/gif", matches: b => ["GIF87a", "GIF89a"].includes(b.subarray(0, 6).toString()) },
  webp: { mime: "image/webp", matches: b => b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP" },
  bmp: { mime: "image/bmp", matches: b => b.subarray(0, 2).toString() === "BM" },
  tif: { mime: "image/tiff", matches: b => ["49492a00", "4d4d002a"].includes(b.subarray(0, 4).toString("hex")) },
  heic: { mime: "image/heic", matches: b => b.subarray(4, 8).toString() === "ftyp" && /^(heic|heix|hevc|hevx|mif1|msf1)$/.test(b.subarray(8, 12).toString()) },
  avif: { mime: "image/avif", matches: b => b.subarray(4, 8).toString() === "ftyp" && /^(avif|avis)$/.test(b.subarray(8, 12).toString()) },
  mp3: { mime: "audio/mpeg", matches: b => b.subarray(0, 3).toString() === "ID3" || (b[0] === 255 && (b[1] & 0xe0) === 0xe0) },
  wav: { mime: "audio/wav", matches: b => b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WAVE" },
  ogg: { mime: "audio/ogg", matches: b => b.subarray(0, 4).toString() === "OggS" && (b.subarray(0, 256).includes(Buffer.from("OpusHead")) || b.subarray(0, 256).includes(Buffer.from("vorbis"))) },
  flac: { mime: "audio/flac", matches: b => b.subarray(0, 4).toString() === "fLaC" },
  m4a: { mime: "audio/mp4", matches: b => b.subarray(4, 8).toString() === "ftyp" && /^(M4A |M4B )$/.test(b.subarray(8, 12).toString()) },
  aac: { mime: "audio/aac", matches: b => b[0] === 255 && (b[1] & 0xf6) === 0xf0 },
  amr: { mime: "audio/amr", matches: b => b.subarray(0, 6).toString() === "#!AMR\n" },
  webm: { mime: "audio/webm", matches: b => b.subarray(0, 4).toString("hex") === "1a45dfa3" && b.subarray(0, 128).includes(Buffer.from("webm")) },
}
formats.jpeg = formats.jpg; formats.tiff = formats.tif; formats.opus = formats.ogg; formats.heif = formats.heic
formats.doc = { mime: "application/msword", matches: b => b.subarray(0, 8).toString("hex") === "d0cf11e0a1b11ae1" }
formats.docx = { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", matches: b => b.subarray(0, 4).toString("hex") === "504b0304" && b.includes(Buffer.from("word/document.xml")) }
formats.odt = { mime: "application/vnd.oasis.opendocument.text", matches: b => b.subarray(0, 4).toString("hex") === "504b0304" && b.includes(Buffer.from("application/vnd.oasis.opendocument.text")) }
formats.aiff = { mime: "audio/aiff", matches: b => b.subarray(0, 4).toString() === "FORM" && ["AIFF", "AIFC"].includes(b.subarray(8, 12).toString()) }
formats.aif = formats.aiff
export const formFileExtensions = [...textExtensions, ...Object.keys(formats)]
const bad = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message)
export function isFormFile(value: unknown): value is FormFileValue { return value !== null && typeof value === "object" && (value as { type?: string }).type === "file" }
export function parseFormFile(value: { filename: string; content_base64: string }, maxMb = 5): FormFileValue {
  if (!value.filename || value.filename.length > 150 || /[\\/\u0000-\u001f\u007f<>:]/.test(value.filename) || value.filename.startsWith(".")) throw bad("Некорректное имя файла")
  const ext = value.filename.split(".").pop()?.toLowerCase() ?? ""
  if (!formFileExtensions.includes(ext)) throw bad("Формат файла не поддерживается")
  if (!value.content_base64 || value.content_base64.length > Math.ceil(MAX_FORM_FILE_BYTES / 3) * 4 || value.content_base64.length % 4 !== 0) throw bad("Некорректное содержимое файла")
  const bytes = Buffer.from(value.content_base64, "base64")
  if (bytes.toString("base64") !== value.content_base64) throw bad("Некорректный base64")
  if (!bytes.length || bytes.length > Math.min(20, maxMb) * 1024 * 1024) throw bad(`Файл превышает лимит ${maxMb} MiB или пуст`)
  let mime: string
  if (textExtensions.includes(ext)) {
    try { new TextDecoder("utf-8", { fatal: true }).decode(bytes) } catch { throw bad("Текстовый файл должен быть UTF-8") }
    if (bytes.includes(0) || bytes.subarray(0, 2).toString() === "MZ") throw bad("Содержимое не соответствует текстовому файлу")
    mime = "text/plain"
  } else {
    if (!formats[ext].matches(bytes)) throw bad("Содержимое не соответствует расширению файла")
    mime = formats[ext].mime
  }
  return { type: "file", filename: value.filename, mime_type: mime, size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"), content_base64: value.content_base64 }
}
