import app from '../src/server/app.js';
import { debugLog } from '../src/server/logger.js';
import { flushServerSentry, isServerSentryEnabled } from '../src/server/sentry.js';

export default function handler(req: any, res: any) {
  const isVercel = !!process.env.VERCEL;
  debugLog(`[PredictX Vercel Entry] >>> Incoming HTTP ${req.method} ${req.url} (isVercel=${isVercel})`);

  if (isServerSentryEnabled() && typeof res?.once === 'function') {
    res.once('finish', () => {
      void flushServerSentry(1000);
    });
  }

  if (req.query && req.query.__path) {
    const rawPathVal = Array.isArray(req.query.__path) ? req.query.__path[0] : req.query.__path;
    const rawPath = String(rawPathVal || '');
    const restParams = new URLSearchParams();
    for (const [k, v] of Object.entries(req.query)) {
      if (k === '__path' || v == null) continue;
      if (Array.isArray(v)) {
        v.forEach((item) => restParams.append(k, String(item)));
      } else {
        restParams.set(k, String(v));
      }
    }
    const cleanPath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
    const qs = restParams.toString();
    const rewritten = `/api${cleanPath}${qs ? `?${qs}` : ''}`;
    debugLog(`[PredictX Vercel Entry] Rewriting URL from "${req.url}" to "${rewritten}"`);
    req.url = rewritten;
  } else if (req.headers && req.headers['x-matched-path'] && (req.url === '/api' || req.url === '/')) {
    const matched = Array.isArray(req.headers['x-matched-path'])
      ? req.headers['x-matched-path'][0]
      : req.headers['x-matched-path'];
    if (matched && matched !== '/api' && matched !== '/') {
      debugLog(`[PredictX Vercel Entry] Normalizing URL using x-matched-path: "${matched}"`);
      req.url = matched;
    }
  }

  return app(req, res);
}
