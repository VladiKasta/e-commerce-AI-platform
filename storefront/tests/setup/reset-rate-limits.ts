/** Only called after the isolated environment guard; never touches Event Bus/cache content. */
export interface TestRateLimitRedis {
  scan(cursor: string, match: 'MATCH', pattern: string, count: 'COUNT', size: number): Promise<[string, string[]]>
  unlink(...keys: string[]): Promise<number>
  quit(): Promise<unknown>
}
export async function resetTestRateLimits(redis: TestRateLimitRedis): Promise<void> {
  try {
    let cursor = '0'
    do {
      const [next, keys] = await redis.scan(cursor, 'MATCH', 'medusa:ratelimit:*', 'COUNT', 100)
      cursor = next
      if (keys.some(key => !key.startsWith('medusa:ratelimit:'))) throw new Error('Unsafe rate-limit key')
      if (keys.length) await redis.unlink(...keys)
    } while (cursor !== '0')
  } finally { await redis.quit() }
}
