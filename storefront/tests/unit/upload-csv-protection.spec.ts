import { describe, expect, it } from "vitest"

/**
 * Unit-тесты расширения защиты загрузок для CSV (этап 8.7.2, решение №53):
 * контент-проверки CSV (у формата нет magic bytes — эквивалент строгая
 * текстовость), связка «расширение + заявленный MIME + содержимое»,
 * регрессия правил изображений/SVG.
 *
 * Проверяется СОБСТВЕННЫЙ middleware (upload-protection.ts), не multer и
 * не File Module ядра. Интеграционное поведение (живой POST /admin/uploads)
 * — tests/integration/admin-uploads-security.spec.ts.
 */

type BackendExports = Record<string, unknown>
async function importBackend(relPath: string): Promise<BackendExports> {
  const backendSrc = process.env.BACKEND_SRC_DIR ?? "/server/repo/backend/src"
  return (await import(`${backendSrc}/${relPath}`)) as BackendExports
}

interface UploadedBuffer {
  originalname: string
  mimetype: string
  size: number
  buffer: Buffer
}

interface UploadProtectionModule {
  csvContentErrorMessage: (buffer: Buffer) => string | null
  expectedTypeForExtension: (filename: string) => string | null
  validateUploadFile: (file: UploadedBuffer) => void
  CSV_MIME_ALLOWLIST: readonly string[]
  sniffImageType: (buffer: Buffer) => string | null
}

async function loadModule(): Promise<UploadProtectionModule> {
  return (await importBackend(
    "api/middlewares/upload-protection"
  )) as unknown as UploadProtectionModule
}

function csvFile(buffer: Buffer, mimetype = "text/csv"): UploadedBuffer {
  return {
    originalname: "probe.csv",
    mimetype,
    size: buffer.length,
    buffer,
  }
}

const VALID_CSV = Buffer.from(
  'Product Handle,Product Title,Product Status\nprobe,Проба 872 «кавычки»,published\n'
)

describe("csvContentErrorMessage: контент-проверки CSV (8.7.2)", () => {
  it("принимает корректный текстовый CSV (UTF-8, кириллица)", async () => {
    const { csvContentErrorMessage } = await loadModule()
    expect(csvContentErrorMessage(VALID_CSV)).toBeNull()
  })

  it("допускает BOM (Excel «CSV UTF-8» пишет utf-8-sig)", async () => {
    const { csvContentErrorMessage } = await loadModule()
    const withBom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), VALID_CSV])
    expect(csvContentErrorMessage(withBom)).toBeNull()
  })

  it("отвергает NUL-байты (бинарная подмена: EXE/UTF-16/PNG)", async () => {
    const { csvContentErrorMessage } = await loadModule()
    const binary = Buffer.from("a,b\n\x001,2\n")
    expect(csvContentErrorMessage(binary)).toMatch(/бинарные данные/)
  })

  it("отвергает некорректный UTF-8 (например, JPEG-байты)", async () => {
    const { csvContentErrorMessage } = await loadModule()
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
    expect(csvContentErrorMessage(jpeg)).toMatch(/UTF-8/)
  })

  it("отвергает HTML-документ в файле .csv", async () => {
    const { csvContentErrorMessage } = await loadModule()
    const html = Buffer.from(
      '<!DOCTYPE html><html><body><script>alert(1)</script></body></html>'
    )
    expect(csvContentErrorMessage(html)).toMatch(/HTML\/SVG\/XML/)
  })

  it("отвергает SVG-документ (в т.ч. с XML-декларацией)", async () => {
    const { csvContentErrorMessage } = await loadModule()
    const svg = Buffer.from(
      '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
    )
    expect(csvContentErrorMessage(svg)).toMatch(/HTML\/SVG\/XML/)
    const bareSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')
    expect(csvContentErrorMessage(bareSvg)).toMatch(/HTML\/SVG\/XML/)
  })

  it("отвергает пустой файл и файл из пробелов", async () => {
    const { csvContentErrorMessage } = await loadModule()
    expect(csvContentErrorMessage(Buffer.alloc(0))).toMatch(/пуст/)
    expect(csvContentErrorMessage(Buffer.from("  \n\t "))).toMatch(/не содержит данных/)
  })
})

describe("validateUploadFile: связка расширение + MIME + содержимое (8.7.2)", () => {
  it("принимает .csv с заявленным text/csv", async () => {
    const { validateUploadFile } = await loadModule()
    expect(() => validateUploadFile(csvFile(VALID_CSV))).not.toThrow()
  })

  it("принимает .csv с заявленным application/vnd.ms-excel (Windows/Excel)", async () => {
    const { validateUploadFile } = await loadModule()
    expect(() =>
      validateUploadFile(csvFile(VALID_CSV, "application/vnd.ms-excel"))
    ).not.toThrow()
  })

  it("отвергает .csv с произвольным text/* (text/plain) — allowlist закрыт", async () => {
    const { validateUploadFile } = await loadModule()
    expect(() => validateUploadFile(csvFile(VALID_CSV, "text/plain"))).toThrow(
      /не разрешен для CSV/
    )
  })

  it("отвергает подмену MIME: .csv с заявленным image/png", async () => {
    const { validateUploadFile } = await loadModule()
    expect(() => validateUploadFile(csvFile(VALID_CSV, "image/png"))).toThrow(
      /не разрешен для CSV/
    )
  })

  it("отвергает бинарное содержимое с расширением .csv", async () => {
    const { validateUploadFile } = await loadModule()
    const exe = Buffer.concat([
      Buffer.from([0x4d, 0x5a, 0x90, 0x00]),
      Buffer.alloc(64, 0),
    ])
    expect(() => validateUploadFile(csvFile(exe))).toThrow(/бинарные данные/)
  })

  it("отвергает HTML-содержимое с расширением .csv", async () => {
    const { validateUploadFile } = await loadModule()
    const html = Buffer.from("<html><script>alert(1)</script></html>")
    expect(() => validateUploadFile(csvFile(html))).toThrow(/HTML\/SVG\/XML/)
  })

  it("MIME-allowlist совпадает с клиентским списком штатного Admin UI", async () => {
    const { CSV_MIME_ALLOWLIST } = await loadModule()
    expect([...CSV_MIME_ALLOWLIST].sort()).toEqual([
      "application/vnd.ms-excel",
      "text/csv",
    ])
  })

  it("расширение .csv распознается (в т.ч. верхний регистр); двойное расширение — нет", async () => {
    const { expectedTypeForExtension } = await loadModule()
    expect(expectedTypeForExtension("products.csv")).toBe("csv")
    expect(expectedTypeForExtension("products.CSV")).toBe("csv")
    expect(expectedTypeForExtension("evil.csv.exe")).toBeNull()
  })

  it("регрессия изображений: magic bytes по-прежнему обязательны", async () => {
    const { validateUploadFile, sniffImageType } = await loadModule()
    const png = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ])
    expect(sniffImageType(png)).toBe("png")
    expect(() =>
      validateUploadFile({
        originalname: "probe.png",
        mimetype: "image/png",
        size: png.length,
        buffer: png,
      })
    ).not.toThrow()
    // EXE-содержимое с расширением .jpg остается под запретом.
    const exe = Buffer.concat([Buffer.from([0x4d, 0x5a, 0x90, 0x00]), Buffer.alloc(64, 0)])
    expect(() =>
      validateUploadFile({
        originalname: "probe.jpg",
        mimetype: "image/jpeg",
        size: exe.length,
        buffer: exe,
      })
    ).toThrow(/не соответствует расширению/)
  })

  it("SVG остается запрещенным независимо от содержимого", async () => {
    const { validateUploadFile } = await loadModule()
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')
    expect(() =>
      validateUploadFile({
        originalname: "probe.svg",
        mimetype: "image/svg+xml",
        size: svg.length,
        buffer: svg,
      })
    ).toThrow(/SVG/)
  })

  it("размер CSV ограничен UPLOAD_MAX_FILE_SIZE_MB (лимиты не ослаблены)", async () => {
    const { validateUploadFile } = await loadModule()
    const prev = process.env.UPLOAD_MAX_FILE_SIZE_MB
    try {
      process.env.UPLOAD_MAX_FILE_SIZE_MB = "1"
      const big = Buffer.concat([VALID_CSV, Buffer.alloc(1024 * 1024 + 1, 0x20)])
      expect(() => validateUploadFile(csvFile(big))).toThrow(/превышает лимит/)
    } finally {
      if (prev === undefined) delete process.env.UPLOAD_MAX_FILE_SIZE_MB
      else process.env.UPLOAD_MAX_FILE_SIZE_MB = prev
    }
  })
})
