import { describe, expect, it, vi } from 'vitest'
import { resetTestRateLimits } from '../setup/reset-rate-limits'
describe('Isolated test rate-limit reset', () => {
  it('scans only rate-limit buckets, never event queues, and closes the connection', async () => {
    const redis = { scan: vi.fn().mockResolvedValueOnce(['1', ['medusa:ratelimit:login:ip:test']]).mockResolvedValueOnce(['0', []]), unlink: vi.fn().mockResolvedValue(1), quit: vi.fn().mockResolvedValue('OK') }
    await resetTestRateLimits(redis)
    expect(redis.scan).toHaveBeenCalledWith('0', 'MATCH', 'medusa:ratelimit:*', 'COUNT', 100)
    expect(redis.unlink).toHaveBeenCalledTimes(1)
    expect(redis.quit).toHaveBeenCalledOnce()
  })
  it('fails closed if an unexpected key is returned', async () => {
    const redis = { scan: vi.fn().mockResolvedValue(['0', ['RedisEventBusService:events-queue:wait']]), unlink: vi.fn(), quit: vi.fn().mockResolvedValue('OK') }
    await expect(resetTestRateLimits(redis)).rejects.toThrow('Unsafe rate-limit key')
    expect(redis.unlink).not.toHaveBeenCalled()
    expect(redis.quit).toHaveBeenCalledOnce()
  })
})
