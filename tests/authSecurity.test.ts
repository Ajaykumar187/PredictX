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
  delete process.env.RESEND_API_KEY;
  delete process.env.RESEND_FROM;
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
    // Secret code must NEVER be exposed in the HTTP response
    expect(JSON.stringify(regJson)).not.toContain(capturedCodes[0] || 'NO_CODE');
    expect(capturedCodes.length).toBe(1);

    const cookie = regRes.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');

    // Wrong verification code fails
    const badVerify = await post(
      '/api/auth/verify-email',
      { code: '000000' },
      { ...H, cookie }
    );
    expect(badVerify.status).toBe(400);

    // Resend generates a new code
    const resendRes = await post('/api/auth/resend-verification', {}, { ...H, cookie });
    expect(resendRes.status).toBe(200);
    expect(capturedCodes.length).toBe(2);

    // Latest 6-digit code succeeds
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

    // Unknown email returns generic 200 response (anti-enumeration)
    const unknownForgot = await post('/api/auth/forgot-password', { email: 'missing@example.com' });
    expect(unknownForgot.status).toBe(200);
    const unknownJson = await unknownForgot.json();
    expect(unknownJson.ok).toBe(true);
    expect(unknownJson.emailSent).toBe(false);

    // Known email dispatches reset code email
    const knownForgot = await post('/api/auth/forgot-password', { email: 'resetuser@example.com' });
    expect(knownForgot.status).toBe(200);
    const knownJson = await knownForgot.json();
    expect(knownJson.ok).toBe(true);
    expect(knownJson.emailSent).toBe(true);

    const resetEmail = emailsSent[emailsSent.length - 1];
    const codeMatch = resetEmail.text.match(/\b(\d{6})\b/);
    expect(codeMatch).toBeTruthy();
    const resetCode = codeMatch![1];

    // Rejects short new password (< 8 chars)
    const shortReset = await post('/api/auth/reset-password', {
      email: 'resetuser@example.com',
      code: resetCode,
      newPassword: 'short',
    });
    expect(shortReset.status).toBe(400);

    // Succeeds with >= 8 char new password
    const validReset = await post('/api/auth/reset-password', {
      email: 'resetuser@example.com',
      code: resetCode,
      newPassword: 'BrandNewPass2026',
    });
    expect(validReset.status).toBe(200);
    const resetJson = await validReset.json();
    expect(resetJson.authenticated).toBe(true);
    expect(resetJson.user.emailVerified).toBe(true);

    // Old session cookie from before reset is now revoked
    const oldMe = await origFetch(base + '/api/auth/me', { headers: { cookie: oldCookie } });
    expect((await oldMe.json()).authenticated).toBeFalsy();

    // Old password no longer works, new password works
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
});
