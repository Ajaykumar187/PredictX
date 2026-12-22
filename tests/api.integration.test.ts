import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

let server: http.Server;
let base = '';
let tmp = '';
const originalCwd = process.cwd();

const H = { 'content-type': 'application/json', 'x-requested-with': 'PredictX' };
const post = (p: string, body: unknown, headers: Record<string, string> = H) =>
  fetch(base + p, { method: 'POST', headers, body: JSON.stringify(body) });

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'predictx-test-'));
  process.chdir(tmp); 
  process.env.AUTH_SECRET = 'test-secret-test-secret-test-secret-123456';
  process.env.NODE_ENV = 'test';
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_KEY;
  const { default: app } = await import('../src/server/app');
  server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((r) => server.close(r));
  process.chdir(originalCwd);
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('health', () => {
  it('GET /api/health is ok', async () => {
    const res = await fetch(base + '/api/health');
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.status).toBe('ok');
  });
});

describe('auth flow', () => {
  const user = { username: 'tester_one', email: 'Tester@Example.com', password: 'correct-horse-9' };
  let cookie = '';

  it('rejects registration without the CSRF header', async () => {
    const res = await post('/api/auth/register', user, { 'content-type': 'application/json' });
    expect(res.status).toBe(403);
  });

  it('rejects cross-origin registration', async () => {
    const res = await post('/api/auth/register', user, { ...H, origin: 'https://evil.example' });
    expect(res.status).toBe(403);
  });

  it('validates username, email and password', async () => {
    expect((await post('/api/auth/register', { ...user, username: 'a' })).status).toBe(400);
    expect((await post('/api/auth/register', { ...user, email: 'nope' })).status).toBe(400);
    expect((await post('/api/auth/register', { ...user, password: '123' })).status).toBe(400);
  });

  it('registers, sets a cookie and never leaks the password hash', async () => {
    const res = await post('/api/auth/register', user);
    expect(res.status).toBe(201);
    const j = await res.json();
    expect(j.ok).toBe(true);
    expect(j.user.email).toBe('tester@example.com');
    expect(JSON.stringify(j)).not.toMatch(/passwordHash|passwordSalt/);
    const setCookie = res.headers.getSetCookie().join('\n');
    expect(setCookie).toMatch(/predictx_sid=/);
    expect(setCookie).toMatch(/HttpOnly/i);
    cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  });

  it('rejects duplicate email and duplicate username', async () => {
    expect((await post('/api/auth/register', user)).status).toBe(409);
    expect((await post('/api/auth/register', { ...user, email: 'other@example.com' })).status).toBe(409);
  });

  it('/auth/me returns the user with the session cookie, and not without', async () => {
    const ok = await fetch(base + '/api/auth/me', { headers: { cookie } });
    expect((await ok.json()).authenticated).toBe(true);
    const anon = await fetch(base + '/api/auth/me');
    expect((await anon.json()).authenticated).toBeFalsy();
  });

  it('login rejects a wrong password and accepts the right one', async () => {
    const bad = await post('/api/auth/login', { email: user.email, password: 'wrong-password' });
    expect(bad.status).toBe(401);
    const good = await post('/api/auth/login', { email: user.email, password: user.password });
    expect(good.status).toBe(200);
  });

  it('logout invalidates the session', async () => {
    const out = await fetch(base + '/api/auth/logout', { method: 'POST', headers: { ...H, cookie } });
    expect(out.status).toBe(200);
    const me = await fetch(base + '/api/auth/me', { headers: { cookie } });
    expect((await me.json()).authenticated).toBeFalsy();
  });
});

describe('api hardening', () => {
  it('does not send CORS allow headers to foreign origins', async () => {
    const res = await fetch(base + '/api/health', { headers: { origin: 'https://evil.example' } });
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });
});
