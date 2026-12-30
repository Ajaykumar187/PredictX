import * as Sentry from '@sentry/react';

let clientSentryInitialized = false;

function readClientDsn(): string {
  try {
    return String(import.meta.env?.VITE_SENTRY_DSN || '').trim();
  } catch {
    return '';
  }
}

export function isClientSentryEnabled(): boolean {
  return clientSentryInitialized && Boolean(readClientDsn());
}

export function initClientSentry(): boolean {
  if (clientSentryInitialized) return true;
  const dsn = readClientDsn();
  if (!dsn) return false;

  const sampleRateRaw = Number(import.meta.env?.VITE_SENTRY_TRACES_SAMPLE_RATE ?? 0.2);
  const tracesSampleRate = Number.isFinite(sampleRateRaw)
    ? Math.max(0, Math.min(1, sampleRateRaw))
    : 0.2;

  Sentry.init({
    dsn,
    environment: String(import.meta.env?.MODE || 'production'),
    tracesSampleRate,
    beforeSend(event) {
      if (event.request?.headers) {
        delete event.request.headers.authorization;
        delete event.request.headers.Authorization;
        delete event.request.headers.cookie;
        delete event.request.headers.Cookie;
      }
      return event;
    },
  });

  clientSentryInitialized = true;
  return true;
}

export function captureClientException(error: unknown, context?: Record<string, unknown>): void {
  if (!clientSentryInitialized) return;
  try {
    const err = error instanceof Error ? error : new Error(String(error || 'Unknown client error'));
    Sentry.captureException(err, context ? { extra: context } : undefined);
  } catch {
  }
}

export function captureClientMessage(
  message: string,
  level: 'info' | 'warning' | 'error' = 'warning',
  context?: Record<string, unknown>
): void {
  if (!clientSentryInitialized) return;
  try {
    Sentry.captureMessage(message, {
      level,
      ...(context ? { extra: context } : {}),
    });
  } catch {
  }
}

export function setClientSentryUser(user: { id?: string; username?: string } | null): void {
  if (!clientSentryInitialized) return;
  try {
    if (!user) {
      Sentry.setUser(null);
      return;
    }
    Sentry.setUser({
      id: user.id || undefined,
      username: user.username || undefined,
    });
  } catch {
  }
}
