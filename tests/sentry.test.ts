import { describe, it, expect, afterEach } from 'vitest';
import {
  initServerSentry,
  isServerSentryEnabled,
  captureServerException,
  captureServerMessage,
  sentryRequestMonitorMiddleware,
} from '../src/server/sentry';
import {
  initClientSentry,
  isClientSentryEnabled,
  captureClientException,
  setClientSentryUser,
} from '../src/utils/sentry';

const ORIG_DSN = process.env.SENTRY_DSN;

afterEach(() => {
  if (ORIG_DSN === undefined) delete process.env.SENTRY_DSN;
  else process.env.SENTRY_DSN = ORIG_DSN;
});

describe('Sentry monitoring helpers', () => {
  it('safely no-ops on server when SENTRY_DSN is not set', () => {
    delete process.env.SENTRY_DSN;
    expect(initServerSentry()).toBe(false);
    expect(isServerSentryEnabled()).toBe(false);
    expect(() => captureServerException(new Error('test'))).not.toThrow();
    expect(() => captureServerMessage('slow route', 'warning')).not.toThrow();
  });

  it('safely no-ops on client when VITE_SENTRY_DSN is not set', () => {
    expect(initClientSentry()).toBe(false);
    expect(isClientSentryEnabled()).toBe(false);
    expect(() => captureClientException(new Error('ui crash'))).not.toThrow();
    expect(() => setClientSentryUser({ id: 'u1', username: 'ajay' })).not.toThrow();
  });

  it('sentryRequestMonitorMiddleware calls next without blocking requests', () => {
    const mw = sentryRequestMonitorMiddleware();
    let called = false;
    const req: any = { method: 'GET', originalUrl: '/api/health' };
    const res: any = { statusCode: 200, on: () => {} };
    mw(req, res, () => {
      called = true;
    });
    expect(called).toBe(true);
  });
});
