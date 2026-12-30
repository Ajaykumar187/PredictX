import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

let server: http.Server;
let base = '';
let tmp = '';
const originalCwd = process.cwd();
const originalFetch = globalThis.fetch;

const H = { 'content-type': 'application/json', 'x-requested-with': 'PredictX' };
const post = (p: string, body: unknown, headers: Record<string, string> = H) =>
  fetch(base + p, { method: 'POST', headers, body: JSON.stringify(body) });

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'predictx-authsec-'));
  process.chdir(tmp);
  process.env.AUTH_SECRET = 'test-secret-test-secret-test-secret-abcdef';
  process.env.NODE_ENV = 'test';
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_KEY;
  const { default: app } = await import('../src/server/app');
  server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(() => {
  vi.restoreAllMocks();
  globalThis.fetch = originalFetch;
  delete process.env.RESEND_API_KEY;
  delete process.env.RESEND_FROM;
  delete process.env.RESEND_API_URL;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_KEY;
});

afterAll(async () => {
  await new Promise((r) => server.close(r));
  process.chdir(originalCwd);
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('password strength & email verification & forgot/reset password', () => {
  it('enforces minimum 8-character password and rejects weak repeated passwords', async () => {
    const shortRes = await post('/api/auth/register', {
      username: 'short_pw',
      email: 'shortpw@example.com',
      password: '1234567',
    });
    expect(shortRes.status).toBe(400);
    expect((await shortRes.json()).error).toMatch(/8 characters/i);

    const repeatRes = await post('/api/auth/register', {
      username: 'repeat_pw',
      email: 'repeatpw@example.com',
      password: 'aaaaaaaa',
    });
    expect(repeatRes.status).toBe(400);
  });

  it('registers unverified user, sends verification email via Resend, and verifies 6-digit code', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.RESEND_FROM = 'PredictX <noreply@predictx.app>';

    const capturedCodes: string[] = [];
    const origFetch = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (String(url).includes('api.resend.com')) {
        const body = JSON.parse(String(init?.body || '{}'));
        const match = String(body.text || '').match(/\b(\d{6})\b/);
        if (match) capturedCodes.push(match[1]);
        return new Response(JSON.stringify({ id: 'mail_1' }), { status: 200 });
      }
      return origFetch(url as any, init);
    });

    const regRes = await post('/api/auth/register', {
      username: 'verify_user',
      email: 'verifyuser@example.com',
      password: 'StrongPass123',
    });
    expect(regRes.status).toBe(201);
    const regJson = await regRes.json();
    expect(regJson.user.emailVerified).toBe(false);
    expect(regJson.emailSent).toBe(true);
    expect(JSON.stringify(regJson)).not.toContain(capturedCodes[0] || 'NO_CODE');
    expect(capturedCodes.length).toBe(1);

    const cookie = regRes.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');

    const badVerify = await post(
      '/api/auth/verify-email',
      { code: '000000' },
      { ...H, cookie }
    );
    expect(badVerify.status).toBe(400);

    const resendRes = await post('/api/auth/resend-verification', {}, { ...H, cookie });
    expect(resendRes.status).toBe(200);
    expect(capturedCodes.length).toBe(2);

    const goodVerify = await post(
      '/api/auth/verify-email',
      { code: capturedCodes[1] },
      { ...H, cookie }
    );
    expect(goodVerify.status).toBe(200);
    const goodJson = await goodVerify.json();
    expect(goodJson.user.emailVerified).toBe(true);
  });

  it('supports forgot-password without user enumeration and resets password while revoking old sessions', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.RESEND_FROM = 'PredictX <noreply@predictx.app>';

    const emailsSent: Array<{ to: string[]; text: string }> = [];
    const origFetch = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (String(url).includes('api.resend.com')) {
        const body = JSON.parse(String(init?.body || '{}'));
        emailsSent.push({ to: body.to, text: body.text });
        return new Response(JSON.stringify({ id: 'mail_2' }), { status: 200 });
      }
      return origFetch(url as any, init);
    });

    const reg = await post('/api/auth/register', {
      username: 'reset_user',
      email: 'resetuser@example.com',
      password: 'OldPassword99',
    });
    expect(reg.status).toBe(201);
    const oldCookie = reg.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');

    const unknownForgot = await post('/api/auth/forgot-password', { email: 'missing@example.com' });
    expect(unknownForgot.status).toBe(200);
    const unknownJson = await unknownForgot.json();
    expect(unknownJson.ok).toBe(true);
    expect(unknownJson.emailSent).toBe(false);

    const knownForgot = await post('/api/auth/forgot-password', { email: 'resetuser@example.com' });
    expect(knownForgot.status).toBe(200);
    const knownJson = await knownForgot.json();
    expect(knownJson.ok).toBe(true);
    expect(knownJson.emailSent).toBe(true);

    const resetEmail = emailsSent[emailsSent.length - 1];
    const codeMatch = resetEmail.text.match(/\b(\d{6})\b/);
    expect(codeMatch).toBeTruthy();
    const resetCode = codeMatch![1];

    const shortReset = await post('/api/auth/reset-password', {
      email: 'resetuser@example.com',
      code: resetCode,
      newPassword: 'short',
    });
    expect(shortReset.status).toBe(400);

    const validReset = await post('/api/auth/reset-password', {
      email: 'resetuser@example.com',
      code: resetCode,
      newPassword: 'BrandNewPass2026',
    });
    expect(validReset.status).toBe(200);
    const resetJson = await validReset.json();
    expect(resetJson.authenticated).toBe(true);
    expect(resetJson.user.emailVerified).toBe(true);

    const oldMe = await origFetch(base + '/api/auth/me', { headers: { cookie: oldCookie } });
    expect((await oldMe.json()).authenticated).toBeFalsy();

    const oldLogin = await post('/api/auth/login', {
      email: 'resetuser@example.com',
      password: 'OldPassword99',
    });
    expect(oldLogin.status).toBe(401);

    const newLogin = await post('/api/auth/login', {
      email: 'resetuser@example.com',
      password: 'BrandNewPass2026',
    });
    expect(newLogin.status).toBe(200);
  });

  it('resends and verifies email for an authenticated user even if the server store record was wiped', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.RESEND_FROM = 'PredictX <noreply@predictx.app>';

    const capturedCodes: string[] = [];
    const origFetch = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (String(url).includes('api.resend.com')) {
        const body = JSON.parse(String(init?.body || '{}'));
        const match = String(body.text || '').match(/\b(\d{6})\b/);
        if (match) capturedCodes.push(match[1]);
        return new Response(JSON.stringify({ id: 'mail_3' }), { status: 200 });
      }
      return origFetch(url as any, init);
    });

    const regRes = await post('/api/auth/register', {
      username: 'cold_user',
      email: 'colduser@example.com',
      password: 'ColdStartPass99',
    });
    expect(regRes.status).toBe(201);
    const sidCookie = regRes.headers
      .getSetCookie()
      .find((c) => c.startsWith('predictx_sid='))!
      .split(';')[0];

    const storeFile = path.join(tmp, 'data', 'auth-store.json');
    fs.mkdirSync(path.dirname(storeFile), { recursive: true });
    fs.writeFileSync(storeFile, JSON.stringify({ users: {}, sessions: {}, revokedTokens: {} }), 'utf-8');
    const futureTime = new Date(Date.now() + 5000);
    fs.utimesSync(storeFile, futureTime, futureTime);

    const anonResend = await post('/api/auth/resend-verification', { email: 'ghost@example.com' });
    expect(anonResend.status).toBe(200);
    const anonJson = await anonResend.json();
    expect(anonJson.emailSent).toBe(false);
    expect(anonJson.message).toMatch(/If an unverified account exists/i);

    const resendRes = await post(
      '/api/auth/resend-verification',
      { email: 'colduser@example.com' },
      { ...H, cookie: sidCookie }
    );
    expect(resendRes.status).toBe(200);
    const resendJson = await resendRes.json();
    expect(resendJson.emailSent).toBe(true);
    expect(resendJson.message).not.toMatch(/If an unverified account exists/i);
    expect(capturedCodes.length).toBe(2);

    const verifyCookie = resendRes.headers
      .getSetCookie()
      .find((c) => c.startsWith('predictx_verify='))!
      .split(';')[0];

    const verifyRes = await post(
      '/api/auth/verify-email',
      { code: capturedCodes[1], email: 'colduser@example.com' },
      { ...H, cookie: `${sidCookie}; ${verifyCookie}` }
    );
    expect(verifyRes.status).toBe(200);
    const verifyJson = await verifyRes.json();
    expect(verifyJson.user.emailVerified).toBe(true);

    delete process.env.RESEND_API_KEY;
    delete process.env.RESEND_FROM;
    const reg2 = await post('/api/auth/register', {
      username: 'nomail_user',
      email: 'nomail@example.com',
      password: 'NoMailPass99',
    });
    const sid2 = reg2.headers.getSetCookie().find((c) => c.startsWith('predictx_sid='))!.split(';')[0];
    const noMailResend = await post('/api/auth/resend-verification', {}, { ...H, cookie: sid2 });
    const noMailJson = await noMailResend.json();
    expect(noMailJson.emailSent).toBe(false);
    expect(noMailJson.emailConfigured).toBe(false);
    expect(noMailJson.message).toMatch(/RESEND_API_KEY/i);
  });

  it('formats Resend HTTP 403 test-mode restriction cleanly without leaking raw JSON or owner email', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.RESEND_FROM = 'PredictX <onboarding@resend.dev>';
    const realFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).includes('api.resend.com')) {
        return new Response(
          JSON.stringify({
            statusCode: 403,
            name: 'validation_error',
            message:
              'You can only send testing emails to your own email address (owner-private@example.com). To send emails to other recipients, please verify a domain at resend.com/domains.',
          }),
          { status: 403, headers: { 'content-type': 'application/json' } }
        );
      }
      return realFetch(url, init);
    }) as any;

    const reg = await post('/api/auth/register', {
      username: 'sandbox_user',
      email: 'other@example.com',
      password: 'SandboxPass99',
    });
    expect(reg.status).toBe(201);
    const sid = reg.headers.getSetCookie().find((c) => c.startsWith('predictx_sid='))!.split(';')[0];

    const resendRes = await post('/api/auth/resend-verification', {}, { ...H, cookie: sid });
    expect(resendRes.status).toBe(200);
    const resendJson = await resendRes.json();
    expect(resendJson.emailSent).toBe(false);
    expect(resendJson.emailConfigured).toBe(true);
    expect(resendJson.message).toMatch(/resend\.com\/domains/i);
    expect(resendJson.message).toMatch(/RESEND_FROM/);
    expect(resendJson.message).not.toContain('owner-private@example.com');
    expect(resendJson.message).not.toContain('{');
  });

  it('fails loudly instead of creating a phantom account when Supabase auth_users table is missing or key is anon', async () => {
    process.env.SUPABASE_URL = 'https://example-proj.supabase.co/rest/v1/';
    process.env.SUPABASE_SERVICE_KEY = 'sb_secret_test_key';
    const seenUrls: string[] = [];

    globalThis.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const s = String(url);
      if (s.includes('supabase.co')) {
        seenUrls.push(s);
        if (init?.method === 'POST') {
          return new Response(
            JSON.stringify({ code: 'PGRST205', message: "Could not find the table 'public.auth_users' in the schema cache" }),
            { status: 404, headers: { 'content-type': 'application/json' } }
          );
        }
        return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return originalFetch(url, init);
    }) as any;

    const failReg = await post('/api/auth/register', {
      username: 'missing_tbl',
      email: 'missingtbl@example.com',
      password: 'MissingTbl99',
    });
    expect(failReg.status).toBe(503);
    const failJson = await failReg.json();
    expect(failJson.ok).toBe(false);
    expect(failJson.error).toMatch(/auth_users/i);
    expect(failJson.error).toMatch(/schema\.sql/i);
    expect(seenUrls.every((u) => !u.includes('/rest/v1/rest/v1'))).toBe(true);

    process.env.SUPABASE_SERVICE_KEY = 'sb_publishable_wrong_key';
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const s = String(url);
      if (s.includes('supabase.co')) {
        if (init?.method === 'POST') {
          return new Response(
            JSON.stringify({ code: '42501', message: 'new row violates row-level security policy for table "auth_users"' }),
            { status: 401, headers: { 'content-type': 'application/json' } }
          );
        }
        return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return originalFetch(url, init);
    }) as any;

    const anonReg = await post('/api/auth/register', {
      username: 'missing_tbl',
      email: 'missingtbl@example.com',
      password: 'MissingTbl99',
    });
    expect(anonReg.status).toBe(503);
    const anonJson = await anonReg.json();
    expect(anonJson.error).toMatch(/service_role|SUPABASE_SERVICE_KEY/i);
  });

  it('retries Supabase upsert without missing optional columns so user can log in again after cold start', async () => {
    process.env.SUPABASE_URL = 'https://example-proj.supabase.co';
    process.env.SUPABASE_SERVICE_KEY = 'sb_secret_test_key';
    const supaRows = new Map<string, Record<string, unknown>>();
    const supportedCols = new Set([
      'id',
      'email',
      'username',
      'password_hash',
      'password_salt',
      'phone',
      'email_alerts_enabled',
      'sms_alerts_enabled',
      'created_at',
      'logins',
    ]);

    globalThis.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const s = String(url);
      if (!s.includes('supabase.co')) return originalFetch(url, init);

      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body || '{}')) as Record<string, unknown>;
        for (const col of Object.keys(body)) {
          if (!supportedCols.has(col)) {
            return new Response(
              JSON.stringify({
                code: 'PGRST204',
                message: `Could not find the '${col}' column of 'auth_users' in the schema cache`,
              }),
              { status: 400, headers: { 'content-type': 'application/json' } }
            );
          }
        }
        supaRows.set(String(body.email).toLowerCase(), body);
        return new Response('', { status: 201 });
      }

      if (s.includes('email=eq.')) {
        const match = s.match(/email=eq\.([^&]+)/);
        const email = match ? decodeURIComponent(match[1]).toLowerCase() : '';
        const row = supaRows.get(email);
        return new Response(JSON.stringify(row ? [row] : []), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
    }) as any;

    const reg = await post('/api/auth/register', {
      username: 'supa_retry_user',
      email: 'suparetry@example.com',
      password: 'SupaRetryPass99',
    });
    expect(reg.status).toBe(201);
    expect(supaRows.has('suparetry@example.com')).toBe(true);

    const storeFile = path.join(tmp, 'data', 'auth-store.json');
    fs.mkdirSync(path.dirname(storeFile), { recursive: true });
    fs.writeFileSync(storeFile, JSON.stringify({ users: {}, sessions: {}, revokedTokens: {} }), 'utf-8');
    const futureTime = new Date(Date.now() + 8000);
    fs.utimesSync(storeFile, futureTime, futureTime);

    const loginRes = await post('/api/auth/login', {
      email: 'suparetry@example.com',
      password: 'SupaRetryPass99',
    });
    expect(loginRes.status).toBe(200);
    const loginJson = await loginRes.json();
    expect(loginJson.authenticated).toBe(true);
    expect(loginJson.user.email).toBe('suparetry@example.com');
  });
});
