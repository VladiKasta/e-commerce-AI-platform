/**
 * Каноническая форма документа для сравнения: ключи объектов и ЭЛЕМЕНТЫ
 * массивов сортируются. Массивы документа (category_ids, значения
 * характеристик) Meilisearch использует как множества для фильтрации и
 * фасетов, порядок элементов не входит в контракт документа и может
 * отличаться между сборками — сравнение множеств исключает ложные
 * «устаревшие» документы и холостые переиндексации.
 *
 * Экспортирована для unit-тестов сверки (storefront/tests/unit).
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null"
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).sort().join(",")}]`
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entryValue]) => entryValue !== undefined)
    .map(
      ([key, entryValue]) => `${JSON.stringify(key)}:${canonicalJson(entryValue)}`
    )
    .sort()
  return `{${entries.join(",")}}`
}

