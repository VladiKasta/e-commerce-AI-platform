import Medusa from "@medusajs/js-sdk"
import type { FetchArgs } from "@medusajs/js-sdk"
import { toCommerceError } from "./commerce-error"

/**
 * Транспорт HTTP-запросов к Medusa поверх официального `@medusajs/js-sdk`
 * (этап 7.8): одна инфраструктура для Commerce Client (каталог, корзина,
 * регионы — `useCommerce()`) и MedusaContentSource (Store API контента).
 *
 * SDK добавляет publishable API key ко всем запросам и сериализует
 * query-параметры; транспорт добавляет к нему:
 *
 * - настраиваемый таймаут каждого запроса (реальный `AbortSignal.timeout`);
 * - поддержку отмены запроса (`AbortSignal` вызывающего кода);
 * - единообразную нормализацию ошибок в `CommerceError`.
 *
 * Дублирование слоя HTTP между фасадами исключено: оба потребителя
 * используют `createMedusaTransport`.
 */

const DEFAULT_TIMEOUT_MS = 15_000

export interface MedusaTransportOptions {
  /** Базовый URL Medusa (сервер — внутренняя Docker-сеть, браузер — публичный). */
  baseUrl: string
  /** Publishable API key Store API (публичен по определению). */
  publishableKey?: string
  /** Заголовки по умолчанию для всех запросов. */
  defaultHeaders?: Record<string, string>
  /** Таймаут запроса по умолчанию (мс); `0` отключает. */
  timeoutMs?: number
  /** Отладочный вывод SDK. */
  debug?: boolean
}

export interface MedusaTransportGetOptions {
  /** Query-параметры запроса (сериализуются SDK). */
  query?: Record<string, unknown>
  /** Сигнал отмены запроса вызывающим кодом. */
  signal?: AbortSignal
  /** Таймаут запроса (мс); `0` отключает. */
  timeoutMs?: number
  /** Дополнительные заголовки запроса. */
  headers?: Record<string, string>
}

export interface MedusaTransportRequestOptions extends MedusaTransportGetOptions {
  method?: "GET" | "POST" | "DELETE"
  body?: FetchArgs["body"]
}

export interface MedusaTransport {
  /** GET-запрос к Medusa; ошибки нормализованы в `CommerceError`. */
  get<T>(path: string, options?: MedusaTransportGetOptions): Promise<T>
}

export interface MedusaRequestTransport extends MedusaTransport {
  request<T>(path: string, options?: MedusaTransportRequestOptions): Promise<T>
}

export function createMedusaTransport(options: MedusaTransportOptions): MedusaRequestTransport {
  const sdk = new Medusa({
    baseUrl: options.baseUrl,
    auth: { type: "jwt", jwtTokenStorageMethod: "nostore", fetchCredentials: "omit" },
    publishableKey: options.publishableKey,
    globalHeaders: options.defaultHeaders,
    debug: options.debug ?? false,
  })

  const defaultTimeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS

  async function request<T>(path: string, requestOptions: MedusaTransportRequestOptions = {}): Promise<T> {
    const signals: AbortSignal[] = []
    if (requestOptions.signal) {
      signals.push(requestOptions.signal)
    }

    const effectiveTimeout = requestOptions.timeoutMs ?? defaultTimeoutMs
    if (effectiveTimeout > 0) {
      signals.push(AbortSignal.timeout(effectiveTimeout))
    }

    const signal =
      signals.length === 0
        ? undefined
        : signals.length === 1
          ? signals[0]
          : AbortSignal.any(signals)

    try {
      return await sdk.client.fetch<T>(path, {
        method: requestOptions.method ?? "GET",
        body: requestOptions.body,
        query: requestOptions.query,
        headers: requestOptions.headers,
        ...(signal ? { signal } : {}),
      })
    } catch (error) {
      throw toCommerceError(error)
    }
  }

  return { request, get: <T>(path: string, requestOptions?: MedusaTransportGetOptions) => request<T>(path, requestOptions) }
}

/** Транспортные опции, извлекаемые из параметров фасадных методов. */
export function splitTransportOptions<T extends { signal?: AbortSignal; timeoutMs?: number; headers?: Record<string, string> }>(
  params: T
): {
  init: Pick<FetchArgs, "signal"> & { headers?: Record<string, string> }
  timeoutMs: number | undefined
  query: Omit<T, "signal" | "timeoutMs" | "headers">
} {
  const { signal, timeoutMs, headers, ...query } = params
  return {
    init: { signal, headers },
    timeoutMs,
    query: query as Omit<T, "signal" | "timeoutMs" | "headers">,
  }
}
