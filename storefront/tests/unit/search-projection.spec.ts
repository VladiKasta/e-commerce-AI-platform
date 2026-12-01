import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

type Doc = Record<string, unknown>
type Task = { index: string; status: string; id?: string }
type Provider = {
  upsertDocuments(input: { index: string; definition: unknown; documents: Doc[] }): Promise<Task>
  deleteDocuments(input: { index: string; filters: unknown }): Promise<Task>
}
let ProviderClass: new (...args: unknown[]) => Provider
const backendRoot = process.env.BACKEND_SRC_DIR ?? "/server/repo/backend/src"
beforeAll(async () => {
  ProviderClass = (await import(`${backendRoot}/modules/search-meilisearch/providers/meilisearch/service`)).default
})
const current = { id: "v1__rub", product_id: "p1", price: 10, attributes: { color: ["red", "blue"] } }
const definition = { primary_key: "id", settings: { provider_options: { meilisearch: { replace_by: "product_id" } } } }
let client: {
  fetchDocuments: ReturnType<typeof vi.fn>
  deleteDocumentsByIds: ReturnType<typeof vi.fn>
  deleteDocumentsByFilter: ReturnType<typeof vi.fn>
  addDocuments: ReturnType<typeof vi.fn>
  waitForTask: ReturnType<typeof vi.fn>
}
function provider(): Provider {
  const instance = new ProviderClass({ logger: { warn: vi.fn() } }, { host: "http://unused" })
  Reflect.set(instance, "client", client)
  return instance
}
beforeEach(() => {
  client = {
    fetchDocuments: vi.fn().mockResolvedValue({ results: [current], total: 1 }),
    deleteDocumentsByIds: vi.fn().mockResolvedValue(1),
    deleteDocumentsByFilter: vi.fn().mockResolvedValue(2),
    addDocuments: vi.fn().mockResolvedValue(3),
    waitForTask: vi.fn().mockResolvedValue({ status: "succeeded" }),
  }
})
describe("Подтвержденная проекция Meilisearch", () => {
  it("повторное событие после нового экземпляра провайдера не создает запись", async () => {
    for (let i = 0; i < 2; i++) {
      expect(await provider().upsertDocuments({ index: "test", definition, documents: [{ ...current, attributes: { color: ["blue", "red"] } }] })).toEqual({ index: "test", status: "succeeded" })
    }
    expect(client.addDocuments).not.toHaveBeenCalled()
  })
  it("батч отправляет только изменившиеся документы одним вызовом", async () => {
    const added = Array.from({ length: 100 }, (_, i) => ({ id: `v${i + 2}__rub`, product_id: `p${i + 2}`, price: 20 }))
    const result = await provider().upsertDocuments({ index: "test", definition, documents: [current, ...added] })
    expect(client.addDocuments).toHaveBeenCalledExactlyOnceWith("test", added)
    expect(result).toEqual({ index: "test", status: "enqueued", id: "3" })
    expect(client.waitForTask).not.toHaveBeenCalled() // штатный ingest ожидает возвращенную задачу
  })
  it("исчезнувшие вариант/валюта удаляются без снятия оставшихся документов", async () => {
    client.fetchDocuments.mockResolvedValue({ results: [current, { ...current, id: "removed__rub" }], total: 2 })
    await provider().upsertDocuments({ index: "test", definition, documents: [current] })
    expect(client.deleteDocumentsByIds).toHaveBeenCalledExactlyOnceWith("test", ["removed__rub"])
    expect(client.waitForTask).toHaveBeenCalledExactlyOnceWith(1)
    expect(client.addDocuments).not.toHaveBeenCalled()
  })
  it("страницы документов читаются полностью перед удалением", async () => {
    client.fetchDocuments.mockResolvedValueOnce({ results: [current], total: 2 })
      .mockResolvedValueOnce({ results: [{ ...current, id: "last-page" }], total: 2 })
    await provider().upsertDocuments({ index: "test", definition, documents: [current] })
    expect(client.deleteDocumentsByIds).toHaveBeenCalledWith("test", ["last-page"])
  })
  it("сбой очистки не подтверждается и повторно читается из Meilisearch", async () => {
    client.fetchDocuments.mockResolvedValue({ results: [{ ...current, id: "old" }], total: 1 })
    client.waitForTask.mockResolvedValueOnce({ status: "failed", error: { message: "failure" } })
    await expect(provider().upsertDocuments({ index: "test", definition, documents: [current] })).rejects.toThrow("failure")
    expect(client.addDocuments).not.toHaveBeenCalled()
    await provider().upsertDocuments({ index: "test", definition, documents: [current] })
    expect(client.addDocuments).toHaveBeenCalledOnce()
  })
  it("повторное удаление пустой проекции не ставит задачу", async () => {
    client.fetchDocuments.mockResolvedValue({ results: [], total: 0 })
    expect(await provider().deleteDocuments({ index: "test", filters: { product_id: ["p1"] } })).toEqual({ index: "test", status: "succeeded" })
    expect(client.deleteDocumentsByFilter).not.toHaveBeenCalled()
  })
  it("сетевая ошибка чтения не превращается в успешный пропуск", async () => {
    client.fetchDocuments.mockRejectedValue(new Error("unavailable"))
    await expect(provider().upsertDocuments({ index: "test", definition, documents: [current] })).rejects.toThrow("unavailable")
  })
})
