/**
 * Общий fetch-клиент Admin API для расширений Medusa Admin.
 *
 * Запросы выполняются обычным fetch в том же origin, что и Medusa Admin
 * (бандл расширений исполняется внутри dashboard): аутентификация —
 * session cookie (credentials: "include"), как у штатных страниц админки.
 * Новых зависимостей не требуется (@tanstack/react-query уже входит в
 * backend-зависимости и используется бандлом админки).
 *
 * Выделен из lib/catalog-attributes.ts при этапе 7.7 (второй потребитель —
 * lib/content-api.ts); контракт не менялся.
 */

export type AdminFetchOptions = {
  method?: string
  body?: unknown
  headers?: Record<string, string>
}

/** fetch к Admin API с session-аутентификацией; ошибка — Error с message API. */
export async function adminFetch<T>(
  path: string,
  options: AdminFetchOptions = {}
): Promise<T> {
  const hasBody = options.body !== undefined
  const res = await fetch(path, {
    credentials: "include",
    method: options.method ?? "GET",
    headers: { ...(hasBody ? { "Content-Type": "application/json" } : {}), ...options.headers },
    ...(hasBody ? { body: JSON.stringify(options.body) } : {}),
  })

  if (!res.ok) {
    const error = (await res.json().catch(() => null)) as {
      message?: string
    } | null
    throw new Error(error?.message ?? `Ошибка запроса (HTTP ${res.status})`)
  }

  return (await res.json()) as T
}
