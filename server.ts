import http from 'http';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function loadLocalEnvFiles() {
  if (typeof (process as any).loadEnvFile !== 'function') return;
  for (const filename of ['.env', '.env.local']) {
    try {
      const envPath = path.resolve(__dirname, filename);
      if (fs.existsSync(envPath)) {
        (process as any).loadEnvFile(envPath);
        console.log(`[PredictX Server] Loaded environment variables from ${filename}`);
      }
    } catch (e: any) {
      console.warn(`[PredictX Server] Notice loading ${filename}:`, e?.message || e);
    }
  }
}

function resolvePort(): number {
  const portArgIndex = process.argv.findIndex((arg) => arg === '--port' || arg === '-p');
  if (portArgIndex !== -1 && process.argv[portArgIndex + 1]) {
    const parsed = parseInt(process.argv[portArgIndex + 1], 10);
    if (!isNaN(parsed) && parsed > 0) return parsed;
  }
  return 3000;
}

const PORT = resolvePort();

if (process.argv.includes('--prod')) {
  process.env.NODE_ENV = 'production';
}

async function startServer() {
  loadLocalEnvFiles();
  const { default: app } = await import('./src/server/app.js');
  const distPath = path.resolve(__dirname, 'dist');
  const hasDist = fs.existsSync(path.resolve(distPath, 'index.html'));
  const isProd = process.env.NODE_ENV === 'production' && hasDist;
  const server = http.createServer(app);

  if (isProd && hasDist) {
    app.use('/api', (_req, res) => res.status(404).json({ success: false, error: 'Not found' }));
    app.use(express.static(distPath));
    app.use((_req: Request, res: Response) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: {
          server,
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);

    app.use(async (req: Request, res: Response, next: NextFunction) => {
      const url = req.originalUrl || req.url;
      if (url.startsWith('/api')) {
        return next();
      }
      try {
        const indexPath = path.resolve(__dirname, 'index.html');
        let template = fs.readFileSync(indexPath, 'utf-8');
        template = await vite.transformIndexHtml(url, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (e) {
        vite.ssrFixStacktrace(e as Error);
        next(e);
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`PredictX Fullstack Server running at:`);
    console.log(`  > Local:   http://localhost:${PORT}/`);
    console.log(`  > Network: http://127.0.0.1:${PORT}/`);
    console.log(`  > Mode:    ${isProd ? 'production' : 'development'}`);
    import('./src/server/alertsScheduler.js')
      .then(({ startServerAlertScheduler }) => {
        startServerAlertScheduler(60_000);
        console.log(`  > Alerts:  Background server alert monitor active (60s interval)`);
      })
      .catch((e) => {
        console.warn('[PredictX Server] Failed to start alert scheduler:', e?.message || e);
      });
  });

  server.on('error', (err: any) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`[PredictX Server Error] Port ${PORT} is already in use.`);
    } else {
      console.error('[PredictX Server Error]:', err);
    }
    process.exit(1);
  });

  process.on('SIGTERM', () => {
    server.close();
    process.exit(0);
  });
  process.on('SIGINT', () => {
    server.close();
    process.exit(0);
  });
}

startServer();

