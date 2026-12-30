import { describe, it, expect, vi, afterEach } from 'vitest';
import { createRateLimiter, sharedRateLimitConfigured } from '../src/server/rateLimit';

const ORIG_ENV = {
  UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
  UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
  KV_REST_API_URL: process.env.KV_REST_API_URL,
  KV_REST_API_TOKEN: process.env.KV_REST_API_TOKEN,
};

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const [k, v] of Object.entries(ORIG_ENV)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe('createRateLimiter (in-memory)', () => {
  it('allows up to max hits then limits', () => {
    const l = createRateLimiter({ windowMs: 1000, max: 3 });
    expect(l.hit('a').limited).toBe(false);
    expect(l.hit('a').limited).toBe(false);
    expect(l.hit('a').limited).toBe(false);
    const r = l.hit('a');
    expect(r.limited).toBe(true);
    expect(r.retryAfterSec).toBeGreaterThanOrEqual(1);
  });

  it('tracks keys independently', () => {
    const l = createRateLimiter({ windowMs: 1000, max: 1 });
    l.hit('a');
    l.hit('a');
    expect(l.hit('b').limited).toBe(false);
  });

  it('resets after the window passes', () => {
    vi.useFakeTimers();
    const l = createRateLimiter({ windowMs: 1000, max: 1 });
    l.hit('a');
    l.hit('a');
    expect(l.peek('a').limited).toBe(true);
    vi.advanceTimersByTime(1500);
    expect(l.hit('a').limited).toBe(false);
  });

  it('reset() clears a key', () => {
    const l = createRateLimiter({ windowMs: 1000, max: 1 });
    l.hit('a');
    l.hit('a');
    l.reset('a');
    expect(l.peek('a').limited).toBe(false);
  });
});

describe('createRateLimiter (shared Redis / KV REST)', () => {
  it('uses Redis REST pipeline when UPSTASH_REDIS_REST_URL and TOKEN are set', async () => {
    process.env.UPSTASH_REDIS_REST_URL = 'https://mock-redis.upstash.io';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token';
    expect(sharedRateLimitConfigured()).toBe(true);

    let count = 0;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const commands = JSON.parse(String(init?.body || '[]')) as Array<Array<string | number>>;
      if (commands[0]?.[0] === 'INCR') {
        count += 1;
        return new Response(
          JSON.stringify([{ result: count }, { result: 1 }, { result: 9500 }]),
          { status: 200 }
        );
      }
      if (commands[0]?.[0] === 'DEL') {
        count = 0;
        return new Response(JSON.stringify([{ result: 1 }]), { status: 200 });
      }
      return new Response(JSON.stringify([{ result: count }, { result: 9500 }]), { status: 200 });
    });

    const limiter = createRateLimiter({ windowMs: 10_000, max: 2, prefix: 'test_shared' });
    const first = await limiter.hitAsync('ip:1.2.3.4');
    expect(first.backend).toBe('redis');
    expect(first.limited).toBe(false);
    expect(first.remaining).toBe(1);

    const second = await limiter.hitAsync('ip:1.2.3.4');
    expect(second.limited).toBe(false);
    expect(second.remaining).toBe(0);

    const third = await limiter.hitAsync('ip:1.2.3.4');
    expect(third.backend).toBe('redis');
    expect(third.limited).toBe(true);
    expect(third.retryAfterSec).toBe(10);

    await limiter.resetAsync('ip:1.2.3.4');
    const afterReset = await limiter.peekAsync('ip:1.2.3.4');
    expect(afterReset.limited).toBe(false);
    expect(fetchMock).toHaveBeenCalled();
  });

  it('gracefully falls back to in-memory limiter if Redis REST errors', async () => {
    process.env.KV_REST_API_URL = 'https://kv.example.com';
    process.env.KV_REST_API_TOKEN = 'kv-token';

    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network timeout'));
    const limiter = createRateLimiter({ windowMs: 5000, max: 1, prefix: 'fallback' });

    const r1 = await limiter.hitAsync('u1');
    const r2 = await limiter.hitAsync('u1');
    expect(r1.backend).toBe('memory');
    expect(r1.limited).toBe(false);
    expect(r2.limited).toBe(true);
  });
});
