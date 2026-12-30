import { captureServerException, captureServerMessage } from './sentry.js';

/**
 * Tiny logger: verbose `debugLog` output is silent in production unless DEBUG_LOGS=1.
 * Warnings and errors always go through.
 */
function debugEnabled(): boolean {
  if (process.env.DEBUG_LOGS === '1' || process.env.DEBUG_LOGS === 'true') return true;
  const prod = Boolean(process.env.VERCEL) || process.env.NODE_ENV === 'production';
  return !prod;
}

export function debugLog(...args: unknown[]): void {
  if (debugEnabled()) console.log(...args);
}

export const warnLog = (...args: unknown[]): void => console.warn(...args);
export const errorLog = (...args: unknown[]): void => {
  console.error(...args);
  const firstErr = args.find((a) => a instanceof Error);
  if (firstErr instanceof Error) {
    captureServerException(firstErr, { source: 'errorLog' });
  } else if (args.length > 0) {
    captureServerMessage(args.map((a) => String(a)).join(' '), 'error', { source: 'errorLog' });
  }
};
