import * as Sentry from '@sentry/node';
import type { NextFunction, Request, Response } from 'express';

let serverSentryInitialized = false;

function readServerDsn(): string {
  return String(process.env.SENTRY_DSN || '').trim();
}

export function isServerSentryEnabled(): boolean {
  return serverSentryInitialized && Boolean(readServerDsn());
}

export function initServerSentry(): boolean {
  if (serverSentryInitialized) return true;
  const dsn = readServerDsn();
  if (!dsn) return false;

  const sampleRateRaw = Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? 0.2);
  const tracesSampleRate = Number.isFinite(sampleRateRaw)
    ? Math.max(0, Math.min(1, sampleRateRaw))
    : 0.2;

  Sentry.init({
    dsn,
    environment:
      String(process.env.SENTRY_ENVIRONMENT || '').trim() ||
      (process.env.VERCEL ? 'vercel-production' : process.env.NODE_ENV || 'development'),
    tracesSampleRate,
    beforeSend(event) {
      if (event.request?.headers) {
        delete event.request.headers.authorization;
        delete event.request.headers.Authorization;
        delete event.request.headers.cookie;
        delete event.request.headers.Cookie;
        delete event.request.headers['x-device-token'];
      }
      return event;
    },
  });

  serverSentryInitialized = true;
  return true;
}

export function captureServerException(error: unknown, context?: Record<string, unknown>): void {
  if (!serverSentryInitialized) return;
  try {
    const err = error instanceof Error ? error : new Error(String(error || 'Unknown server error'));
    Sentry.captureException(err, context ? { extra: context } : undefined);
  } catch {
  }
}

export function captureServerMessage(
  message: string,
  level: 'info' | 'warning' | 'error' = 'warning',
  context?: Record<string, unknown>
): void {
  if (!serverSentryInitialized) return;
  try {
    Sentry.captureMessage(message, {
      level,
      ...(context ? { extra: context } : {}),
    });
  } catch {
  }
}

const SLOW_REQUEST_MS = 8500;

export function sentryRequestMonitorMiddleware() {
  return (req: Request, res: Response, next: NextFunction) => {
    const startMs = Date.now();
    res.on('finish', () => {
      if (!serverSentryInitialized) return;
      const durationMs = Date.now() - startMs;
      const status = res.statusCode;
      if (status >= 500 || status === 504) {
        captureServerMessage(`HTTP ${status} on ${req.method} ${req.originalUrl || req.url}`, 'error', {
          statusCode: status,
          durationMs,
          method: req.method,
          path: req.originalUrl || req.url,
        });
      } else if (durationMs >= SLOW_REQUEST_MS) {
        captureServerMessage(
          `Slow API request (${durationMs}ms) approaching timeout on ${req.method} ${req.originalUrl || req.url}`,
          'warning',
          {
            statusCode: status,
            durationMs,
            method: req.method,
            path: req.originalUrl || req.url,
          }
        );
      }
    });
    next();
  };
}

export function sentryExpressErrorMiddleware() {
  return (err: any, req: Request, res: Response, next: NextFunction) => {
    captureServerException(err, {
      method: req.method,
      path: req.originalUrl || req.url,
    });
    if (res.headersSent) {
      return next(err);
    }
    const status = typeof err?.status === 'number' && err.status >= 400 ? err.status : 500;
    return res.status(status).json({
      ok: false,
      error: status >= 500 ? 'Internal server error.' : err?.message || 'Request failed.',
    });
  };
}

export async function flushServerSentry(timeoutMs = 1500): Promise<void> {
  if (!serverSentryInitialized) return;
  try {
    await Sentry.flush(timeoutMs);
  } catch {
  }
}
