import type { NextFunction, Request, Response } from 'express';

interface Bucket {
  count: number;
  resetAt: number;
}

export interface RateLimitResult {
  limited: boolean;
  retryAfterSec: number;
  remaining?: number;
  limit?: number;
  backend?: 'redis' | 'memory';
}

export interface RateLimiter {
  hit(key: string): RateLimitResult;
  peek(key: string): RateLimitResult;
  reset(key: string): void;
  hitAsync(key: string): Promise<RateLimitResult>;
  peekAsync(key: string): Promise<RateLimitResult>;
  resetAsync(key: string): Promise<void>;
}

interface RedisRestConfig {
  url: string;
  token: string;
}

export function getRedisRestConfig(): RedisRestConfig | null {
  const url = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '')
    .trim()
    .replace(/\/$/, '');
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '').trim();
  if (!url || !token) return null;
  return { url, token };
}

export function sharedRateLimitConfigured(): boolean {
  return getRedisRestConfig() !== null;
}

async function runRedisPipeline(
  cfg: RedisRestConfig,
  commands: Array<Array<string | number>>
): Promise<Array<{ result?: unknown; error?: string }>> {
  const res = await fetch(`${cfg.url}/pipeline`, {
    method: 'POST',
    signal: AbortSignal.timeout(1500),
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(commands),
  });
  if (!res.ok) {
    throw new Error(`Redis REST HTTP ${res.status}`);
  }
  const data = await res.json();
  if (!Array.isArray(data)) {
    throw new Error('Unexpected Redis REST pipeline response');
  }
  return data;
}

export function createRateLimiter(opts: {
  windowMs: number;
  max: number;
  prefix?: string;
}): RateLimiter {
  const buckets = new Map<string, Bucket>();
  const prefix = opts.prefix ? `${opts.prefix}:` : '';

  function prune(now: number) {
    if (buckets.size < 5000) return;
    for (const [k, b] of buckets) {
      if (b.resetAt <= now) buckets.delete(k);
    }
    if (buckets.size > 20000) buckets.clear();
  }

  function status(b: Bucket | undefined, now: number): RateLimitResult {
    if (!b || b.resetAt <= now) {
      return {
        limited: false,
        retryAfterSec: 0,
        remaining: opts.max,
        limit: opts.max,
        backend: 'memory',
      };
    }
    const limited = b.count > opts.max;
    return {
      limited,
      retryAfterSec: limited ? Math.max(1, Math.ceil((b.resetAt - now) / 1000)) : 0,
      remaining: Math.max(0, opts.max - b.count),
      limit: opts.max,
      backend: 'memory',
    };
  }

  function hitLocal(key: string): RateLimitResult {
    const now = Date.now();
    prune(now);
    let b = buckets.get(key);
    if (!b || b.resetAt <= now) {
      b = { count: 0, resetAt: now + opts.windowMs };
      buckets.set(key, b);
    }
    b.count += 1;
    return status(b, now);
  }

  function peekLocal(key: string): RateLimitResult {
    return status(buckets.get(key), Date.now());
  }

  function resetLocal(key: string): void {
    buckets.delete(key);
  }

  function redisKey(key: string): string {
    return `predictx:rl:${prefix}${key}`;
  }

  return {
    hit: hitLocal,
    peek: peekLocal,
    reset: resetLocal,

    async hitAsync(key: string): Promise<RateLimitResult> {
      const cfg = getRedisRestConfig();
      if (!cfg) return hitLocal(key);
      const fullKey = redisKey(key);
      try {
        const out = await runRedisPipeline(cfg, [
          ['INCR', fullKey],
          ['PEXPIRE', fullKey, opts.windowMs, 'NX'],
          ['PTTL', fullKey],
        ]);
        const count = Number(out?.[0]?.result ?? 0);
        let ttlMs = Number(out?.[2]?.result ?? -1);
        if (!Number.isFinite(count) || count <= 0) {
          return hitLocal(key);
        }
        if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
          await runRedisPipeline(cfg, [['PEXPIRE', fullKey, opts.windowMs]]).catch(() => {});
          ttlMs = opts.windowMs;
        }
        const limited = count > opts.max;
        return {
          limited,
          retryAfterSec: limited ? Math.max(1, Math.ceil(ttlMs / 1000)) : 0,
          remaining: Math.max(0, opts.max - count),
          limit: opts.max,
          backend: 'redis',
        };
      } catch {
        return hitLocal(key);
      }
    },

    async peekAsync(key: string): Promise<RateLimitResult> {
      const cfg = getRedisRestConfig();
      if (!cfg) return peekLocal(key);
      const fullKey = redisKey(key);
      try {
        const out = await runRedisPipeline(cfg, [
          ['GET', fullKey],
          ['PTTL', fullKey],
        ]);
        const count = Number(out?.[0]?.result ?? 0);
        const ttlMs = Number(out?.[1]?.result ?? 0);
        if (!Number.isFinite(count) || count <= 0 || ttlMs <= 0) {
          return {
            limited: false,
            retryAfterSec: 0,
            remaining: opts.max,
            limit: opts.max,
            backend: 'redis',
          };
        }
        const limited = count > opts.max;
        return {
          limited,
          retryAfterSec: limited ? Math.max(1, Math.ceil(ttlMs / 1000)) : 0,
          remaining: Math.max(0, opts.max - count),
          limit: opts.max,
          backend: 'redis',
        };
      } catch {
        return peekLocal(key);
      }
    },

    async resetAsync(key: string): Promise<void> {
      resetLocal(key);
      const cfg = getRedisRestConfig();
      if (!cfg) return;
      try {
        await runRedisPipeline(cfg, [['DEL', redisKey(key)]]);
      } catch {
      }
    },
  };
}

export function clientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function rateLimitByIp(limiter: RateLimiter, scope: string) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await limiter.hitAsync(`${scope}:${clientIp(req)}`);
      if (typeof result.limit === 'number') {
        res.setHeader('X-RateLimit-Limit', String(result.limit));
      }
      if (typeof result.remaining === 'number') {
        res.setHeader('X-RateLimit-Remaining', String(result.remaining));
      }
      if (result.limited) {
        res.setHeader('Retry-After', String(result.retryAfterSec));
        return res.status(429).json({
          ok: false,
          error: `Too many requests. Please try again in ${result.retryAfterSec} seconds.`,
        });
      }
    } catch {
    }
    return next();
  };
}
