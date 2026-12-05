import type { NextFunction, Request, Response } from 'express';

interface Bucket {
  count: number;
  resetAt: number;
}

export interface RateLimiter {
  hit(key: string): { limited: boolean; retryAfterSec: number };
  peek(key: string): { limited: boolean; retryAfterSec: number };
  reset(key: string): void;
}

export function createRateLimiter(opts: { windowMs: number; max: number }): RateLimiter {
  const buckets = new Map<string, Bucket>();

  function prune(now: number) {
    if (buckets.size < 5000) return;
    for (const [k, b] of buckets) {
      if (b.resetAt <= now) buckets.delete(k);
    }
    if (buckets.size > 20000) buckets.clear();
  }

  function status(b: Bucket | undefined, now: number) {
    if (!b || b.resetAt <= now) return { limited: false, retryAfterSec: 0 };
    return {
      limited: b.count > opts.max,
      retryAfterSec: Math.max(1, Math.ceil((b.resetAt - now) / 1000)),
    };
  }

  return {
    hit(key) {
      const now = Date.now();
      prune(now);
      let b = buckets.get(key);
      if (!b || b.resetAt <= now) {
        b = { count: 0, resetAt: now + opts.windowMs };
        buckets.set(key, b);
      }
      b.count += 1;
      return status(b, now);
    },
    peek(key) {
      return status(buckets.get(key), Date.now());
    },
    reset(key) {
      buckets.delete(key);
    },
  };
}

export function clientIp(req: Request): string {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function rateLimitByIp(limiter: RateLimiter, scope: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const { limited, retryAfterSec } = limiter.hit(`${scope}:${clientIp(req)}`);
    if (limited) {
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        ok: false,
        error: `Too many requests. Please try again in ${retryAfterSec} seconds.`,
      });
    }
    next();
  };
}
