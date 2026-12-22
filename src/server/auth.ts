import type { Request, Response, Router } from 'express';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRateLimiter, rateLimitByIp } from './rateLimit.js';
import { escapeHtml, isEmailDeliveryConfigured, sendTransactionalEmail } from './mailer.js';

export interface ServerUserRecord {
  id: string;
  username: string;
  email: string;
  passwordHash: string;
  passwordSalt: string;
  phone: string;
  telegramChatId?: string;
  emailAlertsEnabled: boolean;
  smsAlertsEnabled: boolean;
  emailVerified?: boolean;
  emailVerifiedAt?: string;
  verificationCodeHash?: string;
  verificationExpiresAt?: number;
  resetCodeHash?: string;
  resetExpiresAt?: number;
  createdAt: string;
  logins: string[];
}

interface ServerSessionRecord {
  tokenHash: string;
  email: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: number;
}

interface AuthStoreData {
  users: Record<string, ServerUserRecord>;
  sessions: Record<string, ServerSessionRecord>;
  revokedTokens: Record<string, number>;
}

export interface PublicAuthUser {
  id: string;
  username: string;
  email: string;
  phone: string;
  telegramChatId: string;
  emailAlertsEnabled: boolean;
  smsAlertsEnabled: boolean;
  emailVerified: boolean;
  emailVerifiedAt?: string;
  createdAt: string;
  logins: string[];
}

interface SignedSessionPayload {
  v: 1;
  id: string;
  u: string;
  e: string;
  p: string;
  tc?: string;
  ea: boolean;
  sa: boolean;
  ev?: boolean;
  ca: string;
  exp: number;
}

interface CompactVaultUser {
  id: string;
  u: string;
  e: string;
  ph: string;
  ps: string;
  p: string;
  tc?: string;
  ea: boolean;
  sa: boolean;
  ev?: boolean;
  ca: string;
  ll?: string;
}

interface SignedVaultPayload {
  v: 1;
  a: CompactVaultUser[];
}

const SESSION_COOKIE_NAME = 'predictx_sid';
const VAULT_COOKIE_NAME = 'predictx_vault';
const VERIFY_COOKIE_NAME = 'predictx_verify';
const SESSION_MAX_AGE_SEC = 30 * 24 * 60 * 60;
const SESSION_TTL_MS = SESSION_MAX_AGE_SEC * 1000;
const LAST_SEEN_TOUCH_MS = 10 * 60 * 1000;
const MAX_VAULT_ACCOUNTS = 3;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[A-Za-z0-9_.-]{3,24}$/;

const EPHEMERAL_FALLBACK_SECRET = randomBytes(32).toString('hex');

function isProduction(): boolean {
  return Boolean(process.env.VERCEL) || process.env.NODE_ENV === 'production';
}

function configuredSecret(): string {
  return (process.env.AUTH_SECRET || '').trim() || (process.env.SESSION_SECRET || '').trim();
}

export function authSecretMissing(): boolean {
  return isProduction() && !configuredSecret();
}

function deriveSigningKey(secret: string): Buffer {
  return createHash('sha256').update(`${secret}:predictx-auth-v1`).digest();
}

function getSigningKey(): Buffer {
  const secret = configuredSecret();
  if (!secret && isProduction()) {
    throw new Error('AUTH_SECRET (or SESSION_SECRET) must be set in production.');
  }
  return deriveSigningKey(secret || EPHEMERAL_FALLBACK_SECRET);
}

function getLegacyVerifyKeys(): Buffer[] {
  const primary = getSigningKey();
  const keys: Buffer[] = [];
  for (const raw of [process.env.CRON_SECRET, process.env.SUPABASE_SERVICE_KEY]) {
    const s = (raw || '').trim();
    if (!s) continue;
    const k = deriveSigningKey(s);
    if (!k.equals(primary) && !keys.some((x) => x.equals(k))) keys.push(k);
  }
  return keys;
}

const AUTH_WINDOW_MS = 15 * 60 * 1000;
const VERIFY_CODE_TTL_MS = 24 * 60 * 60 * 1000;
const RESET_CODE_TTL_MS = 15 * 60 * 1000;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

const loginIpLimiter = createRateLimiter({ windowMs: AUTH_WINDOW_MS, max: 30, prefix: 'login_ip' });
const loginFailLimiter = createRateLimiter({ windowMs: AUTH_WINDOW_MS, max: 8, prefix: 'login_fail' });
const registerIpLimiter = createRateLimiter({ windowMs: 60 * 60 * 1000, max: 10, prefix: 'register_ip' });
const verifyIpLimiter = createRateLimiter({ windowMs: AUTH_WINDOW_MS, max: 20, prefix: 'verify_ip' });
const resendIpLimiter = createRateLimiter({ windowMs: AUTH_WINDOW_MS, max: 10, prefix: 'resend_ip' });
const forgotIpLimiter = createRateLimiter({ windowMs: AUTH_WINDOW_MS, max: 10, prefix: 'forgot_ip' });
const forgotEmailLimiter = createRateLimiter({ windowMs: AUTH_WINDOW_MS, max: 5, prefix: 'forgot_email' });
const resetIpLimiter = createRateLimiter({ windowMs: AUTH_WINDOW_MS, max: 15, prefix: 'reset_ip' });
const resetFailLimiter = createRateLimiter({ windowMs: AUTH_WINDOW_MS, max: 6, prefix: 'reset_fail' });

export function validatePasswordStrength(password: string): string | null {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH || password.trim().length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`;
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return `Password must be ${MAX_PASSWORD_LENGTH} characters or fewer.`;
  }
  if (/^(.)\1+$/.test(password)) {
    return 'Please choose a stronger password (avoid repeating the same character).';
  }
  return null;
}

function generateSixDigitCode(): string {
  return String(randomInt(100000, 1000000));
}

function hashActionCode(purpose: 'verify' | 'reset', email: string, code: string): string {
  return createHash('sha256').update(`${purpose}:${email.toLowerCase()}:${code}`).digest('hex');
}

function safeHexEqual(a: string, b: string): boolean {
  try {
    if (!a || !b) return false;
    const x = Buffer.from(a, 'utf-8');
    const y = Buffer.from(b, 'utf-8');
    return x.length === y.length && timingSafeEqual(x, y);
  } catch {
    return false;
  }
}

function resolveAppBaseUrl(req: Request): string {
  const configured = (process.env.APP_URL || '').trim().replace(/\/$/, '');
  if (configured) return configured;
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000').split(',')[0].trim();
  return `${proto}://${host}`;
}

async function sendVerificationCodeEmail(
  req: Request,
  user: Pick<ServerUserRecord, 'email' | 'username'>,
  code: string
) {
  const base = resolveAppBaseUrl(req);
  const verifyLink = `${base}/#account?verifyEmail=${encodeURIComponent(user.email)}&verifyCode=${encodeURIComponent(code)}`;
  if (!isProduction() && process.env.NODE_ENV !== 'test') {
    console.info(`[PredictX Auth Dev] Verification code for ${user.email}: ${code}`);
  }
  return sendTransactionalEmail({
    to: user.email,
    subject: 'PredictX: Verify your email address',
    text: `Hi ${user.username}, your PredictX email verification code is ${code} (valid for 24 hours). Verify link: ${verifyLink}`,
    html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:16px">
      <h2 style="margin:0 0 8px;color:#0f172a">Verify your PredictX account</h2>
      <p style="color:#475569;font-size:14px">Hi ${escapeHtml(user.username)}, enter the 6-digit code below on the Account page to verify your email address (valid for 24 hours):</p>
      <div style="margin:18px 0;padding:14px 20px;background:#f1f5f9;border-radius:10px;text-align:center;font-size:28px;font-weight:800;letter-spacing:6px;color:#1d4ed8">${escapeHtml(code)}</div>
      <p style="font-size:13px;color:#475569">Or click here to verify directly: <a href="${escapeHtml(verifyLink)}">Verify Email</a></p>
      <p style="color:#94a3b8;font-size:12px;margin-top:20px">If you did not create a PredictX account, you can safely ignore this email.</p>
    </div>`,
  });
}

async function sendPasswordResetCodeEmail(
  req: Request,
  user: Pick<ServerUserRecord, 'email' | 'username'>,
  code: string
) {
  const base = resolveAppBaseUrl(req);
  const resetLink = `${base}/#account?resetEmail=${encodeURIComponent(user.email)}&resetCode=${encodeURIComponent(code)}`;
  if (!isProduction() && process.env.NODE_ENV !== 'test') {
    console.info(`[PredictX Auth Dev] Password reset code for ${user.email}: ${code}`);
  }
  return sendTransactionalEmail({
    to: user.email,
    subject: 'PredictX: Password reset code',
    text: `Hi ${user.username}, your PredictX password reset code is ${code} (expires in 15 minutes). Reset link: ${resetLink}`,
    html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:16px">
      <h2 style="margin:0 0 8px;color:#0f172a">Reset your PredictX password</h2>
      <p style="color:#475569;font-size:14px">Hi ${escapeHtml(user.username)}, use the 6-digit reset code below to choose a new password (expires in 15 minutes):</p>
      <div style="margin:18px 0;padding:14px 20px;background:#fef2f2;border-radius:10px;text-align:center;font-size:28px;font-weight:800;letter-spacing:6px;color:#be123c">${escapeHtml(code)}</div>
      <p style="font-size:13px;color:#475569">Or open the reset form directly: <a href="${escapeHtml(resetLink)}">Reset Password</a></p>
      <p style="color:#94a3b8;font-size:12px;margin-top:20px">If you did not request a password reset, you can safely ignore this message.</p>
    </div>`,
  });
}

const SUPABASE_TIMEOUT_MS = 8000;
const CORE_AUTH_COLUMNS = new Set(['id', 'email', 'username', 'password_hash', 'password_salt']);

export interface SupabaseSaveResult {
  ok: boolean;
  configured: boolean;
  status?: number;
  conflict?: boolean;
  error?: string;
}

function stripOuterQuotes(raw: string): string {
  const t = raw.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1).trim();
  }
  return t;
}

function isAnonSupabaseKey(key: string): boolean {
  if (key.startsWith('sb_publishable_')) return true;
  if (!key.startsWith('eyJ')) return false;
  try {
    const part = key.split('.')[1];
    if (!part) return false;
    const payload = JSON.parse(Buffer.from(part, 'base64url').toString('utf-8')) as { role?: string };
    return payload?.role === 'anon';
  } catch {
    return false;
  }
}

function extractMissingColumn(rawBody: string): string | null {
  const pgrstMatch = rawBody.match(/Could not find the '([a-z0-9_]+)' column/i);
  if (pgrstMatch?.[1]) return pgrstMatch[1];
  const pgMatch = rawBody.match(
    /column\s+(?:[a-z0-9_]+\.)?"?([a-z0-9_]+)"?\s+(?:of relation\s+"?[a-z0-9_]+"?\s+)?does not exist/i
  );
  return pgMatch?.[1] || null;
}

function formatSupabaseSaveError(status: number, rawBody: string, key: string): { conflict?: boolean; error: string } {
  const lower = rawBody.toLowerCase();
  let code = '';
  try {
    const parsed = JSON.parse(rawBody) as { code?: unknown };
    if (typeof parsed?.code === 'string') code = parsed.code;
  } catch {
  }

  if (status === 409 || code === '23505') {
    if (lower.includes('username')) {
      return { conflict: true, error: 'This username is already taken. Please choose another.' };
    }
    return { conflict: true, error: 'This email is already registered — please log in instead.' };
  }
  if (
    status === 404 ||
    code === 'PGRST205' ||
    code === '42P01' ||
    (lower.includes('auth_users') && (lower.includes('does not exist') || lower.includes('could not find the table')))
  ) {
    return {
      error:
        'Could not save your account to Supabase because the auth_users table is missing. Run supabase/schema.sql in your Supabase SQL Editor and try again.',
    };
  }
  if (isAnonSupabaseKey(key) || status === 401 || status === 403 || code === '42501') {
    return {
      error:
        'Supabase rejected the server key. Set SUPABASE_SERVICE_KEY to your project service_role / secret key (not the anon or publishable key) and try again.',
    };
  }
  if (status === 400 && (code === 'PGRST204' || code === '42703' || lower.includes('column'))) {
    return {
      error:
        'Could not save your account to Supabase because the auth_users table schema is outdated. Run supabase/schema.sql in your Supabase SQL Editor and try again.',
    };
  }
  return {
    error: `Could not save your account to Supabase right now (HTTP ${status}). Please check SUPABASE_URL, SUPABASE_SERVICE_KEY, and run supabase/schema.sql.`,
  };
}

export function supabaseBearer(key: string): Record<string, string> {
  return key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {};
}

export function getSupabaseConfig(): { url: string; key: string } | null {
  const rawUrl = stripOuterQuotes(process.env.SUPABASE_URL || '')
    .replace(/\/+$/, '')
    .replace(/\/rest\/v1$/i, '')
    .replace(/\/+$/, '');
  const key = stripOuterQuotes(process.env.SUPABASE_SERVICE_KEY || '');
  if (!rawUrl || !key) return null;
  return { url: rawUrl, key };
}

// Fail loudly (once, at startup) when a serverless deploy has no durable user store.
if (process.env.VERCEL && !getSupabaseConfig()) {
  console.warn(
    '[PredictX Auth] SUPABASE_URL / SUPABASE_SERVICE_KEY not set on Vercel: accounts live only in an ' +
      'ephemeral /tmp file and the encrypted browser vault cookie. Configure Supabase for durable accounts.'
  );
} else {
  const startupCfg = getSupabaseConfig();
  if (startupCfg && isAnonSupabaseKey(startupCfg.key)) {
    console.error(
      '[PredictX Auth] SUPABASE_SERVICE_KEY appears to be an anon/publishable key. ' +
        'Row-Level Security will block auth_users reads/writes. Use the service_role / secret key instead.'
    );
  }
}

async function logSupabaseFailure(
  action: string,
  status: number,
  detail: string
): Promise<void> {
  console.error(`[PredictX Auth] Supabase ${action} failed: HTTP ${status} ${detail.slice(0, 300)}`);
}

async function supabaseFindUserByEmail(email: string): Promise<ServerUserRecord | null> {
  const cfg = getSupabaseConfig();
  if (!cfg) return null;
  try {
    const res = await fetch(
      `${cfg.url}/rest/v1/auth_users?select=*&email=eq.${encodeURIComponent(email)}&limit=1`,
      {
        signal: AbortSignal.timeout(SUPABASE_TIMEOUT_MS),
        headers: {
          apikey: cfg.key,
          ...supabaseBearer(cfg.key),
          'Content-Type': 'application/json',
        },
      }
    );
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      await logSupabaseFailure('user lookup', res.status, detail);
      return null;
    }
    const rows = (await res.json()) as any[];
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row || !row.email || !row.password_hash || !row.password_salt) return null;
    return {
      id: String(row.id || randomBytes(12).toString('hex')),
      username: String(row.username || ''),
      email: String(row.email).toLowerCase(),
      passwordHash: String(row.password_hash),
      passwordSalt: String(row.password_salt),
      phone: String(row.phone || ''),
      telegramChatId: String(row.telegram_chat_id || ''),
      emailAlertsEnabled: Boolean(row.email_alerts_enabled ?? true),
      smsAlertsEnabled: Boolean(row.sms_alerts_enabled ?? false),
      emailVerified: Boolean(row.email_verified ?? false),
      emailVerifiedAt: row.email_verified_at ? String(row.email_verified_at) : undefined,
      verificationCodeHash: row.verification_token_hash ? String(row.verification_token_hash) : undefined,
      verificationExpiresAt: row.verification_expires_at ? Date.parse(String(row.verification_expires_at)) : undefined,
      resetCodeHash: row.reset_token_hash ? String(row.reset_token_hash) : undefined,
      resetExpiresAt: row.reset_expires_at ? Date.parse(String(row.reset_expires_at)) : undefined,
      createdAt: String(row.created_at || new Date().toISOString()),
      logins: Array.isArray(row.logins) ? row.logins.slice(0, 20) : [],
    };
  } catch (err) {
    console.error('[PredictX Auth] Supabase user lookup error:', (err as Error)?.message);
    return null;
  }
}

async function supabaseFindUserByUsername(username: string): Promise<boolean> {
  const cfg = getSupabaseConfig();
  if (!cfg) return false;
  try {
    const res = await fetch(
      `${cfg.url}/rest/v1/auth_users?select=email&username=ilike.${encodeURIComponent(username)}&limit=1`,
      {
        signal: AbortSignal.timeout(SUPABASE_TIMEOUT_MS),
        headers: {
          apikey: cfg.key,
          ...supabaseBearer(cfg.key),
          'Content-Type': 'application/json',
        },
      }
    );
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      await logSupabaseFailure('username lookup', res.status, detail);
      return false;
    }
    const rows = (await res.json()) as any[];
    return Array.isArray(rows) && rows.length > 0;
  } catch (err) {
    console.error('[PredictX Auth] Supabase username lookup error:', (err as Error)?.message);
    return false;
  }
}

async function supabaseUpsertUser(user: ServerUserRecord): Promise<SupabaseSaveResult> {
  const cfg = getSupabaseConfig();
  if (!cfg) return { ok: false, configured: false };
  if (!user.passwordHash || !user.passwordSalt) {
    return { ok: false, configured: true, error: 'Missing password credentials for account sync.' };
  }

  const body: Record<string, unknown> = {
    id: user.id,
    email: user.email.trim().toLowerCase(),
    username: user.username,
    password_hash: user.passwordHash,
    password_salt: user.passwordSalt,
    phone: user.phone || '',
    telegram_chat_id: user.telegramChatId || '',
    email_alerts_enabled: Boolean(user.emailAlertsEnabled),
    sms_alerts_enabled: Boolean(user.smsAlertsEnabled),
    created_at: user.createdAt,
    logins: (user.logins || []).slice(0, 20),
    email_verified: Boolean(user.emailVerified),
    email_verified_at: user.emailVerifiedAt || null,
    verification_token_hash: user.verificationCodeHash || null,
    verification_expires_at: user.verificationExpiresAt ? new Date(user.verificationExpiresAt).toISOString() : null,
    reset_token_hash: user.resetCodeHash || null,
    reset_expires_at: user.resetExpiresAt ? new Date(user.resetExpiresAt).toISOString() : null,
  };

  try {
    const droppedCols: string[] = [];
    for (let attempt = 0; attempt < 8; attempt++) {
      const res = await fetch(`${cfg.url}/rest/v1/auth_users?on_conflict=email`, {
        method: 'POST',
        signal: AbortSignal.timeout(SUPABASE_TIMEOUT_MS),
        headers: {
          apikey: cfg.key,
          ...supabaseBearer(cfg.key),
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify(body),
      });

      if (res.ok) {
        if (droppedCols.length > 0) {
          console.warn(
            `[PredictX Auth] Saved user to Supabase without missing optional columns (${droppedCols.join(', ')}). ` +
              'Run supabase/schema.sql in your Supabase SQL Editor to enable all columns.'
          );
        }
        return { ok: true, configured: true };
      }

      const detail = await res.text().catch(() => '');
      if (res.status === 400) {
        const missingCol = extractMissingColumn(detail);
        if (missingCol && !CORE_AUTH_COLUMNS.has(missingCol) && missingCol in body) {
          delete body[missingCol];
          droppedCols.push(missingCol);
          continue;
        }
      }

      await logSupabaseFailure('user save', res.status, detail);
      const formatted = formatSupabaseSaveError(res.status, detail, cfg.key);
      return {
        ok: false,
        configured: true,
        status: res.status,
        conflict: formatted.conflict,
        error: formatted.error,
      };
    }

    return {
      ok: false,
      configured: true,
      status: 400,
      error:
        'Could not save your account to Supabase because the auth_users table schema is outdated. Run supabase/schema.sql in your Supabase SQL Editor and try again.',
    };
  } catch (err) {
    console.error('[PredictX Auth] Supabase user save error:', (err as Error)?.message);
    return {
      ok: false,
      configured: true,
      error: 'Could not reach Supabase to save your account right now. Please try again shortly.',
    };
  }
}

function resolveStorePath(): string {
  if (process.env.VERCEL) {
    return path.join(os.tmpdir(), 'predictx-auth-store.json');
  }
  return path.resolve(process.cwd(), '.predictx-data', 'auth-store.json');
}

const PRIMARY_STORE_PATH = resolveStorePath();
const TMP_STORE_PATH = path.join(os.tmpdir(), 'predictx-auth-store.json');
let activeStorePath = PRIMARY_STORE_PATH;
let storeCache: AuthStoreData | null = null;
let storeCacheMtimeMs = 0;

function emptyStore(): AuthStoreData {
  return { users: {}, sessions: {}, revokedTokens: {} };
}

function readStoreFile(filePath: string): { data: AuthStoreData; mtimeMs: number } | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const stat = fs.statSync(filePath);
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw);
    return {
      mtimeMs: stat.mtimeMs,
      data: {
        users: parsed && typeof parsed.users === 'object' && parsed.users ? parsed.users : {},
        sessions: parsed && typeof parsed.sessions === 'object' && parsed.sessions ? parsed.sessions : {},
        revokedTokens: parsed && typeof parsed.revokedTokens === 'object' && parsed.revokedTokens ? parsed.revokedTokens : {},
      },
    };
  } catch {
    return null;
  }
}

function loadStore(): AuthStoreData {
  try {
    if (fs.existsSync(activeStorePath)) {
      const mtimeMs = fs.statSync(activeStorePath).mtimeMs;
      if (storeCache && mtimeMs === storeCacheMtimeMs) {
        return storeCache;
      }
      const fresh = readStoreFile(activeStorePath);
      if (fresh) {
        storeCache = fresh.data;
        storeCacheMtimeMs = fresh.mtimeMs;
        return storeCache;
      }
    }
  } catch {
  }

  if (storeCache) return storeCache;
  const fallback = readStoreFile(TMP_STORE_PATH);
  if (fallback) {
    storeCache = fallback.data;
    storeCacheMtimeMs = fallback.mtimeMs;
    return storeCache;
  }
  storeCache = emptyStore();
  return storeCache;
}

function writeStoreAtomically(filePath: string, store: AuthStoreData): boolean {
  try {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmpPath, filePath);
    try {
      storeCacheMtimeMs = fs.statSync(filePath).mtimeMs;
    } catch {
      storeCacheMtimeMs = Date.now();
    }
    return true;
  } catch {
    return false;
  }
}

function persistStore(store: AuthStoreData): void {
  storeCache = store;
  if (writeStoreAtomically(activeStorePath, store)) return;
  if (activeStorePath !== TMP_STORE_PATH && writeStoreAtomically(TMP_STORE_PATH, store)) {
    activeStorePath = TMP_STORE_PATH;
  }
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function signPayload<T>(payload: T): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = createHmac('sha256', getSigningKey()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySignedPayload<T>(token: string): T | null {
  if (!token || typeof token !== 'string') return null;
  const dotIdx = token.lastIndexOf('.');
  if (dotIdx <= 0) return null;
  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encoded || !sig) return null;

  const gotBuf = Buffer.from(sig);
  const signatureValid = [getSigningKey(), ...getLegacyVerifyKeys()].some((key) => {
    const expBuf = Buffer.from(createHmac('sha256', key).update(encoded).digest('base64url'));
    return gotBuf.length === expBuf.length && timingSafeEqual(gotBuf, expBuf);
  });
  if (!signatureValid) return null;

  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as T;
  } catch {
    return null;
  }
}

function hashPassword(password: string, salt: string): string {
  return scryptSync(password, salt, 64).toString('hex');
}

function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  try {
    if (!salt || !storedHash) return false;
    const derived = Buffer.from(hashPassword(password, salt), 'hex');
    const expected = Buffer.from(storedHash, 'hex');
    return derived.length === expected.length && timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function sanitizeUser(
  u: Pick<
    ServerUserRecord,
    | 'id'
    | 'username'
    | 'email'
    | 'phone'
    | 'telegramChatId'
    | 'emailAlertsEnabled'
    | 'smsAlertsEnabled'
    | 'emailVerified'
    | 'emailVerifiedAt'
    | 'createdAt'
    | 'logins'
  >
): PublicAuthUser {
  return {
    id: u.id,
    username: u.username,
    email: u.email,
    phone: u.phone || '',
    telegramChatId: u.telegramChatId || '',
    emailAlertsEnabled: Boolean(u.emailAlertsEnabled),
    smsAlertsEnabled: Boolean(u.smsAlertsEnabled),
    emailVerified: Boolean(u.emailVerified),
    ...(u.emailVerifiedAt ? { emailVerifiedAt: u.emailVerifiedAt } : {}),
    createdAt: u.createdAt,
    logins: Array.isArray(u.logins) ? u.logins.slice(0, 20) : [],
  };
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header || typeof header !== 'string') return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const origin = String(req.headers.origin || '').trim().toLowerCase();
  const referer = String(req.headers.referer || '').trim().toLowerCase();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
  const isLocalHost = host.startsWith('localhost') || host.startsWith('127.0.0.1') || host.startsWith('[::1]');
  if (req.secure || forwardedProto === 'https' || origin.startsWith('https://') || referer.startsWith('https://')) {
    return true;
  }
  if (!isLocalHost && Boolean(process.env.VERCEL || process.env.K_SERVICE || process.env.CLOUD_RUN_JOB)) {
    return true;
  }
  return false;
}

function formatCookie(name: string, value: string, maxAgeSec: number, secure: boolean): string {
  return [
    `${name}=${value}`,
    'Path=/',
    `Max-Age=${maxAgeSec}`,
    'HttpOnly',
    secure ? 'Secure' : '',
    secure ? 'SameSite=None' : 'SameSite=Lax',
    secure ? 'Partitioned' : '',
  ]
    .filter(Boolean)
    .join('; ');
}

function unpackVaultUser(c: CompactVaultUser): ServerUserRecord {
  return {
    id: c.id,
    username: c.u,
    email: c.e,
    passwordHash: c.ph,
    passwordSalt: c.ps,
    phone: c.p || '',
    telegramChatId: c.tc || '',
    emailAlertsEnabled: Boolean(c.ea),
    smsAlertsEnabled: Boolean(c.sa),
    emailVerified: Boolean(c.ev),
    createdAt: c.ca,
    logins: c.ll ? [c.ll] : [],
  };
}

function packVaultUser(u: ServerUserRecord): CompactVaultUser {
  return {
    id: u.id,
    u: u.username,
    e: u.email,
    ph: u.passwordHash,
    ps: u.passwordSalt,
    p: u.phone || '',
    tc: u.telegramChatId || '',
    ea: Boolean(u.emailAlertsEnabled),
    sa: Boolean(u.smsAlertsEnabled),
    ev: Boolean(u.emailVerified),
    ca: u.createdAt,
    ll: u.logins?.[0] || u.createdAt,
  };
}

const VAULT_ENC_PREFIX = 'v2.';

function getVaultEncryptionKey(): Buffer {
  const secret = configuredSecret();
  if (!secret && isProduction()) {
    throw new Error('AUTH_SECRET (or SESSION_SECRET) must be set in production.');
  }
  return createHash('sha256')
    .update(`${secret || EPHEMERAL_FALLBACK_SECRET}:predictx-vault-enc-v2`)
    .digest();
}

function encryptVault(payload: SignedVaultPayload): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getVaultEncryptionKey(), iv);
  const ct = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf-8'), cipher.final()]);
  return VAULT_ENC_PREFIX + Buffer.concat([iv, cipher.getAuthTag(), ct]).toString('base64url');
}

function decryptVault(value: string): SignedVaultPayload | null {
  try {
    const buf = Buffer.from(value.slice(VAULT_ENC_PREFIX.length), 'base64url');
    if (buf.length < 12 + 16 + 2) return null;
    const decipher = createDecipheriv('aes-256-gcm', getVaultEncryptionKey(), buf.subarray(0, 12));
    decipher.setAuthTag(buf.subarray(12, 28));
    const plain = Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf-8');
    return JSON.parse(plain) as SignedVaultPayload;
  } catch {
    return null;
  }
}

function readVaultAccounts(req: Request): ServerUserRecord[] {
  const cookies = parseCookies(req);
  const rawVault = cookies[VAULT_COOKIE_NAME];
  if (!rawVault) return [];
  const parsed = rawVault.startsWith(VAULT_ENC_PREFIX)
    ? decryptVault(rawVault)
    : verifySignedPayload<SignedVaultPayload>(rawVault);
  if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.a)) return [];
  return parsed.a
    .filter(
      (c) =>
        c &&
        typeof c.e === 'string' &&
        typeof c.u === 'string' &&
        typeof c.ph === 'string' &&
        typeof c.ps === 'string' &&
        c.ph.length > 0 &&
        c.ps.length > 0
    )
    .map(unpackVaultUser);
}

function buildVaultCookieValue(req: Request, upsertedUser: ServerUserRecord): string {
  const existing = readVaultAccounts(req)
    .filter((a) => a.email !== upsertedUser.email)
    .map(packVaultUser);
  const payload: SignedVaultPayload = {
    v: 1,
    a: [packVaultUser(upsertedUser), ...existing].slice(0, MAX_VAULT_ACCOUNTS),
  };
  return encryptVault(payload);
}

function buildSignedSessionToken(user: ServerUserRecord): string {
  const payload: SignedSessionPayload = {
    v: 1,
    id: user.id,
    u: user.username,
    e: user.email,
    p: user.phone || '',
    tc: user.telegramChatId || '',
    ea: Boolean(user.emailAlertsEnabled),
    sa: Boolean(user.smsAlertsEnabled),
    ev: Boolean(user.emailVerified),
    ca: user.createdAt,
    exp: Date.now() + SESSION_TTL_MS,
  };
  return signPayload(payload);
}

function setVerifyChallengeCookie(req: Request, res: Response, email: string, codeHash: string, expiresAt: number): void {
  const secure = isHttpsRequest(req);
  const payload = {
    v: 1,
    e: email.toLowerCase(),
    h: codeHash,
    exp: expiresAt,
  };
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getVaultEncryptionKey(), iv);
  const ct = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf-8'), cipher.final()]);
  const token = VAULT_ENC_PREFIX + Buffer.concat([iv, cipher.getAuthTag(), ct]).toString('base64url');
  const maxAgeSec = Math.max(60, Math.floor((expiresAt - Date.now()) / 1000));
  res.append('Set-Cookie', formatCookie(VERIFY_COOKIE_NAME, token, maxAgeSec, secure));
}

function readVerifyChallengeCookie(req: Request): { email: string; codeHash: string; expiresAt: number } | null {
  try {
    const raw = parseCookies(req)[VERIFY_COOKIE_NAME];
    if (!raw || !raw.startsWith(VAULT_ENC_PREFIX)) return null;
    const buf = Buffer.from(raw.slice(VAULT_ENC_PREFIX.length), 'base64url');
    if (buf.length < 12 + 16 + 2) return null;
    const decipher = createDecipheriv('aes-256-gcm', getVaultEncryptionKey(), buf.subarray(0, 12));
    decipher.setAuthTag(buf.subarray(12, 28));
    const plain = Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf-8');
    const parsed = JSON.parse(plain) as { v?: number; e?: string; h?: string; exp?: number };
    if (
      parsed?.v !== 1 ||
      typeof parsed.e !== 'string' ||
      typeof parsed.h !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    return { email: parsed.e.toLowerCase(), codeHash: parsed.h, expiresAt: parsed.exp };
  } catch {
    return null;
  }
}

function clearVerifyChallengeCookie(req: Request, res: Response): void {
  const secure = isHttpsRequest(req);
  res.append('Set-Cookie', formatCookie(VERIFY_COOKIE_NAME, '', 0, secure));
}

function setAuthCookies(
  req: Request,
  res: Response,
  sessionToken: string,
  user: ServerUserRecord,
  cloudPersisted = true
): void {
  const secure = isHttpsRequest(req);
  const sidCookie = formatCookie(SESSION_COOKIE_NAME, sessionToken, SESSION_MAX_AGE_SEC, secure);
  const hasSupa = Boolean(getSupabaseConfig());
  if ((!hasSupa || !cloudPersisted) && user.passwordHash && user.passwordSalt) {
    const vaultCookie = formatCookie(VAULT_COOKIE_NAME, buildVaultCookieValue(req, user), SESSION_MAX_AGE_SEC, secure);
    res.setHeader('Set-Cookie', [sidCookie, vaultCookie]);
  } else if (hasSupa && cloudPersisted) {
    res.setHeader('Set-Cookie', [sidCookie, formatCookie(VAULT_COOKIE_NAME, '', 0, secure)]);
  } else {
    res.setHeader('Set-Cookie', sidCookie);
  }
}

function setSessionOnlyCookie(req: Request, res: Response, sessionToken: string): void {
  const secure = isHttpsRequest(req);
  res.setHeader('Set-Cookie', formatCookie(SESSION_COOKIE_NAME, sessionToken, SESSION_MAX_AGE_SEC, secure));
}

function clearSessionCookie(req: Request, res: Response): void {
  const secure = isHttpsRequest(req);
  res.setHeader('Set-Cookie', [
    formatCookie(SESSION_COOKIE_NAME, '', 0, secure),
    formatCookie(VERIFY_COOKIE_NAME, '', 0, secure),
  ]);
}

function normalizeHost(raw: string): string {
  return raw.trim().toLowerCase().replace(/:(80|443)$/, '');
}

export function isSameOriginRequest(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin || typeof origin !== 'string') return true;
  try {
    const parsed = new URL(origin);
    const originHost = normalizeHost(parsed.host);
    const forwardedHost = normalizeHost(String(req.headers['x-forwarded-host'] || '').split(',')[0] || '');
    const directHost = normalizeHost(String(req.headers.host || ''));
    return (
      (!!forwardedHost && originHost === forwardedHost) ||
      (!!directHost && originHost === directHost)
    );
  } catch {
    return false;
  }
}

export function verifyCsrfAndOrigin(req: Request, res: Response): boolean {
  if (!isSameOriginRequest(req)) {
    res.status(403).json({ ok: false, error: 'Cross-origin auth requests are not permitted.' });
    return false;
  }
  const hasOrigin = typeof req.headers.origin === 'string' && req.headers.origin.length > 0;
  const xrw = String(req.headers['x-requested-with'] || '').trim();
  if (!hasOrigin && xrw !== 'PredictX') {
    res.status(403).json({ ok: false, error: 'Missing required X-Requested-With header.' });
    return false;
  }
  return true;
}

function extractSessionToken(req: Request): string {
  const cookies = parseCookies(req);
  if (cookies[SESSION_COOKIE_NAME]) {
    return cookies[SESSION_COOKIE_NAME];
  }
  const authHeader = String(req.headers.authorization || '').trim();
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  return '';
}

function pruneExpiredSessions(store: AuthStoreData): void {
  const now = Date.now();
  for (const [hash, sess] of Object.entries(store.sessions)) {
    if (!sess || typeof sess.expiresAt !== 'number' || sess.expiresAt <= now) {
      delete store.sessions[hash];
    }
  }
  if (store.revokedTokens) {
    for (const [hash, exp] of Object.entries(store.revokedTokens)) {
      if (typeof exp !== 'number' || exp <= now) {
        delete store.revokedTokens[hash];
      }
    }
  }
}

function issueSession(store: AuthStoreData, user: ServerUserRecord): string {
  pruneExpiredSessions(store);
  const signedToken = buildSignedSessionToken(user);
  const tokenHash = sha256(signedToken);
  const nowIso = new Date().toISOString();
  store.sessions[tokenHash] = {
    tokenHash,
    email: user.email,
    createdAt: nowIso,
    lastSeenAt: nowIso,
    expiresAt: Date.now() + SESSION_TTL_MS,
  };
  return signedToken;
}

export interface ResolvedAuth {
  store: AuthStoreData;
  rawToken: string;
  user: ServerUserRecord;
  session?: ServerSessionRecord;
}

export async function getAuthenticatedSession(req: Request): Promise<ResolvedAuth | null> {
  const rawToken = extractSessionToken(req);
  if (!rawToken || rawToken.length < 24) return null;

  const store = loadStore();
  const tokenHash = sha256(rawToken);
  if (store.revokedTokens && store.revokedTokens[tokenHash]) {
    return null;
  }
  const vaultUsers = readVaultAccounts(req);

  const storedSession = store.sessions[tokenHash];
  if (storedSession) {
    if (Date.now() > storedSession.expiresAt) {
      delete store.sessions[tokenHash];
      persistStore(store);
      return null;
    }
    let user = store.users[storedSession.email];
    if (!user) {
      const fromVault = vaultUsers.find((a) => a.email === storedSession.email);
      if (fromVault) {
        store.users[fromVault.email] = fromVault;
        user = fromVault;
      } else {
        const fromSupa = await supabaseFindUserByEmail(storedSession.email);
        if (fromSupa) {
          store.users[fromSupa.email] = fromSupa;
          user = fromSupa;
        }
      }
    }
    if (user) {
      return { store, rawToken, user, session: storedSession };
    }
  }

  const verified = verifySignedPayload<SignedSessionPayload>(rawToken);
  if (!verified || verified.v !== 1 || !verified.e || Date.now() > verified.exp) {
    return null;
  }

  let user = store.users[verified.e];
  if (!user) {
    const fromVault = vaultUsers.find((a) => a.email === verified.e);
    if (fromVault) {
      user = {
        ...fromVault,
        phone: verified.p || fromVault.phone,
        telegramChatId: verified.tc ?? fromVault.telegramChatId ?? '',
        emailAlertsEnabled: verified.ea,
        smsAlertsEnabled: verified.sa,
        emailVerified: Boolean(verified.ev ?? fromVault.emailVerified),
      };
      store.users[user.email] = user;
    } else {
      const fromSupa = await supabaseFindUserByEmail(verified.e);
      if (fromSupa) {
        user = fromSupa;
        store.users[user.email] = user;
      } else {
        user = {
          id: verified.id,
          username: verified.u,
          email: verified.e,
          passwordHash: '',
          passwordSalt: '',
          phone: verified.p || '',
          telegramChatId: verified.tc || '',
          emailAlertsEnabled: Boolean(verified.ea),
          smsAlertsEnabled: Boolean(verified.sa),
          emailVerified: Boolean(verified.ev),
          createdAt: verified.ca || new Date().toISOString(),
          logins: [],
        };
      }
    }
  }

  return { store, rawToken, user };
}

export function registerAuth(router: Router): void {
  if (authSecretMissing()) {
    console.error(
      '[PredictX Auth] AUTH_SECRET is not set. Login and registration are DISABLED until you set ' +
        'AUTH_SECRET (a long random string, e.g. `openssl rand -hex 32`) in your environment.'
    );
  }
  router.use('/auth', (_req, res, next) => {
    if (authSecretMissing()) {
      return res.status(503).json({
        ok: false,
        error: 'Authentication is not configured on this server (missing AUTH_SECRET).',
      });
    }
    next();
  });

  router.use('/auth', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && isSameOriginRequest(req)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
    } else {
      res.removeHeader('Access-Control-Allow-Origin');
      res.removeHeader('Access-Control-Allow-Credentials');
    }
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
      return res.status(204).end();
    }
    next();
  });

  router.get('/auth/me', async (req, res) => {
    const auth = await getAuthenticatedSession(req);
    if (!auth) {
      return res.json({ ok: true, authenticated: false, user: null });
    }

    const { store, session, user, rawToken } = auth;
    if (session) {
      const lastSeenMs = Date.parse(session.lastSeenAt) || 0;
      if (Date.now() - lastSeenMs > LAST_SEEN_TOUCH_MS) {
        session.lastSeenAt = new Date().toISOString();
        session.expiresAt = Date.now() + SESSION_TTL_MS;
        persistStore(store);
      }
    }

    setSessionOnlyCookie(req, res, rawToken);

    return res.json({
      ok: true,
      authenticated: true,
      user: sanitizeUser(user),
      sessionToken: rawToken,
    });
  });

  router.post('/auth/register', rateLimitByIp(registerIpLimiter, 'register'), async (req, res) => {
    if (!verifyCsrfAndOrigin(req, res)) return;

    const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';

    if (rawUsername.length < 3 || rawUsername.length > 24 || !USERNAME_RE.test(rawUsername)) {
      return res.status(400).json({
        ok: false,
        error: 'Username must be 3–24 characters using only letters, numbers, underscores, dots, or hyphens.',
      });
    }
    if (!EMAIL_RE.test(rawEmail)) {
      return res.status(400).json({ ok: false, error: 'Please enter a valid email address.' });
    }
    const passwordErr = validatePasswordStrength(rawPassword);
    if (passwordErr) {
      return res.status(400).json({ ok: false, error: passwordErr });
    }

    const store = loadStore();
    const vaultUsers = readVaultAccounts(req);
    const supaExisting = await supabaseFindUserByEmail(rawEmail);

    if (store.users[rawEmail] || supaExisting || vaultUsers.some((a) => a.email === rawEmail)) {
      return res.status(409).json({
        ok: false,
        error: 'This email is already registered — please log in instead.',
      });
    }
    const usernameTaken =
      Object.values(store.users).some((u) => u.username.toLowerCase() === rawUsername.toLowerCase()) ||
      vaultUsers.some((u) => u.username.toLowerCase() === rawUsername.toLowerCase()) ||
      (await supabaseFindUserByUsername(rawUsername));
    if (usernameTaken) {
      return res.status(409).json({
        ok: false,
        error: 'This username is already taken. Please choose another.',
      });
    }

    const nowIso = new Date().toISOString();
    const salt = randomBytes(16).toString('hex');
    const verifyCode = generateSixDigitCode();
    const user: ServerUserRecord = {
      id: randomBytes(12).toString('hex'),
      username: rawUsername,
      email: rawEmail,
      passwordHash: hashPassword(rawPassword, salt),
      passwordSalt: salt,
      phone: '',
      telegramChatId: '',
      emailAlertsEnabled: true,
      smsAlertsEnabled: false,
      emailVerified: false,
      verificationCodeHash: hashActionCode('verify', rawEmail, verifyCode),
      verificationExpiresAt: Date.now() + VERIFY_CODE_TTL_MS,
      createdAt: nowIso,
      logins: [nowIso],
    };

    const supaSave = await supabaseUpsertUser(user);
    if (supaSave.configured && !supaSave.ok) {
      return res.status(supaSave.conflict ? 409 : 503).json({
        ok: false,
        error: supaSave.error || 'Could not save your account to Supabase. Please try again.',
      });
    }

    store.users[rawEmail] = user;
    const sessionToken = issueSession(store, user);
    persistStore(store);
    const emailResult = await sendVerificationCodeEmail(req, user, verifyCode);

    setAuthCookies(req, res, sessionToken, user, supaSave.ok);
    setVerifyChallengeCookie(req, res, rawEmail, user.verificationCodeHash!, user.verificationExpiresAt!);
    return res.status(201).json({
      ok: true,
      authenticated: true,
      user: sanitizeUser(user),
      sessionToken,
      emailSent: emailResult.ok,
      emailConfigured: emailResult.configured,
    });
  });

  router.post('/auth/login', rateLimitByIp(loginIpLimiter, 'login'), async (req, res) => {
    if (!verifyCsrfAndOrigin(req, res)) return;

    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!EMAIL_RE.test(rawEmail) || rawPassword.length < 1) {
      return res.status(400).json({ ok: false, error: 'Please enter your email and password.' });
    }

    const failKey = `fail:${rawEmail}`;
    const locked = await loginFailLimiter.peekAsync(failKey);
    if (locked.limited) {
      res.setHeader('Retry-After', String(locked.retryAfterSec));
      return res.status(429).json({
        ok: false,
        error: `Too many failed attempts. Please try again in ${Math.ceil(locked.retryAfterSec / 60)} minutes.`,
      });
    }

    const store = loadStore();
    let user = store.users[rawEmail];

    if (!user || !user.passwordHash || !user.passwordSalt) {
      const fromSupa = await supabaseFindUserByEmail(rawEmail);
      if (fromSupa) {
        user = fromSupa;
        store.users[rawEmail] = user;
      }
    }

    if (!user || !user.passwordHash || !user.passwordSalt) {
      const vaultMatch = readVaultAccounts(req).find((a) => a.email === rawEmail);
      if (vaultMatch) {
        user = { ...vaultMatch };
        store.users[rawEmail] = user;
      }
    }

    if (!user || !user.passwordHash || !user.passwordSalt || !verifyPassword(rawPassword, user.passwordSalt, user.passwordHash)) {
      await loginFailLimiter.hitAsync(failKey);
      return res.status(401).json({ ok: false, error: 'Invalid email or password.' });
    }
    await loginFailLimiter.resetAsync(failKey);

    user.logins = [new Date().toISOString(), ...(user.logins || [])].slice(0, 20);
    const sessionToken = issueSession(store, user);
    persistStore(store);
    const supaSave = await supabaseUpsertUser(user);

    setAuthCookies(req, res, sessionToken, user, supaSave.ok);
    return res.json({
      ok: true,
      authenticated: true,
      user: sanitizeUser(user),
      sessionToken,
    });
  });

  router.post('/auth/resend-verification', rateLimitByIp(resendIpLimiter, 'resend'), async (req, res) => {
    if (!verifyCsrfAndOrigin(req, res)) return;
    const auth = await getAuthenticatedSession(req);
    const bodyEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const targetEmail = auth?.user.email || bodyEmail;

    if (!EMAIL_RE.test(targetEmail)) {
      return res.status(400).json({ ok: false, error: 'Please provide a valid email address.' });
    }

    const store = auth?.store || loadStore();
    let user = store.users[targetEmail];
    if (!user || !user.passwordHash) {
      const fromSupa = await supabaseFindUserByEmail(targetEmail);
      if (fromSupa) {
        user = fromSupa;
        store.users[targetEmail] = user;
      }
    }
    if (!user) {
      const vaultMatch = readVaultAccounts(req).find((a) => a.email === targetEmail);
      if (vaultMatch) {
        user = { ...vaultMatch };
        store.users[targetEmail] = user;
      }
    }
    if (!user && auth && auth.user.email === targetEmail) {
      user = { ...auth.user };
    }

    if (!user) {
      return res.json({
        ok: true,
        emailSent: false,
        emailConfigured: isEmailDeliveryConfigured(),
        message: 'If an unverified account exists for that email, a verification code has been sent.',
      });
    }

    if (user.emailVerified) {
      return res.json({
        ok: true,
        alreadyVerified: true,
        user: sanitizeUser(user),
        message: 'Email is already verified.',
      });
    }

    const verifyCode = generateSixDigitCode();
    const verifyCodeHash = hashActionCode('verify', targetEmail, verifyCode);
    const verifyExpiresAt = Date.now() + VERIFY_CODE_TTL_MS;
    user.verificationCodeHash = verifyCodeHash;
    user.verificationExpiresAt = verifyExpiresAt;
    if (user.passwordHash && user.passwordSalt) {
      store.users[targetEmail] = user;
      persistStore(store);
      await supabaseUpsertUser(user);
    }

    setVerifyChallengeCookie(req, res, targetEmail, verifyCodeHash, verifyExpiresAt);

    const emailResult = await sendVerificationCodeEmail(req, user, verifyCode);
    return res.json({
      ok: true,
      emailSent: emailResult.ok,
      emailConfigured: emailResult.configured,
      message: emailResult.ok
        ? `Verification code sent to ${targetEmail}. Please check your inbox and spam folder.`
        : emailResult.configured
          ? emailResult.error || 'Could not send verification email right now. Please try again shortly.'
          : 'Email delivery is not configured on this server yet (set SMTP_USER and SMTP_PASS for Gmail/SMTP, or RESEND_API_KEY and RESEND_FROM for Resend).',
    });
  });

  router.post('/auth/verify-email', rateLimitByIp(verifyIpLimiter, 'verify'), async (req, res) => {
    if (!verifyCsrfAndOrigin(req, res)) return;
    const auth = await getAuthenticatedSession(req);
    const bodyEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const targetEmail = auth?.user.email || bodyEmail;
    const rawCode = typeof req.body?.code === 'string' ? req.body.code.trim() : '';

    if (!EMAIL_RE.test(targetEmail) || !/^\d{6}$/.test(rawCode)) {
      return res.status(400).json({ ok: false, error: 'Please enter a valid 6-digit verification code and email.' });
    }

    const store = auth?.store || loadStore();
    let user = store.users[targetEmail];
    if (!user || !user.verificationCodeHash) {
      const fromSupa = await supabaseFindUserByEmail(targetEmail);
      if (fromSupa) {
        user = fromSupa;
        store.users[targetEmail] = user;
      }
    }
    if (!user) {
      const vaultMatch = readVaultAccounts(req).find((a) => a.email === targetEmail);
      if (vaultMatch) {
        user = { ...vaultMatch };
      }
    }
    if (!user && auth && auth.user.email === targetEmail) {
      user = { ...auth.user };
    }

    if (user?.emailVerified) {
      clearVerifyChallengeCookie(req, res);
      return res.json({
        ok: true,
        authenticated: Boolean(auth),
        user: sanitizeUser(user),
        ...(auth?.rawToken ? { sessionToken: auth.rawToken } : {}),
        message: 'Your email is already verified.',
      });
    }

    if (!user) {
      return res.status(400).json({ ok: false, error: 'Verification code is invalid or has expired.' });
    }

    const cookieChallenge = readVerifyChallengeCookie(req);
    const hasStoreChallenge =
      Boolean(user.verificationCodeHash) &&
      Boolean(user.verificationExpiresAt) &&
      Date.now() <= user.verificationExpiresAt!;
    const hasCookieChallenge =
      Boolean(cookieChallenge) &&
      cookieChallenge!.email === targetEmail &&
      Date.now() <= cookieChallenge!.expiresAt;

    if (!hasStoreChallenge && !hasCookieChallenge) {
      return res.status(400).json({ ok: false, error: 'Verification code is invalid or has expired.' });
    }

    const candidateHash = hashActionCode('verify', targetEmail, rawCode);
    const matchesStore = hasStoreChallenge && safeHexEqual(candidateHash, user.verificationCodeHash!);
    const matchesCookie = hasCookieChallenge && safeHexEqual(candidateHash, cookieChallenge!.codeHash);
    if (!matchesStore && !matchesCookie) {
      return res.status(400).json({ ok: false, error: 'Incorrect verification code.' });
    }

    user.emailVerified = true;
    user.emailVerifiedAt = new Date().toISOString();
    delete user.verificationCodeHash;
    delete user.verificationExpiresAt;

    let sessionToken = auth?.rawToken;
    if (auth) {
      delete store.sessions[sha256(auth.rawToken)];
      sessionToken = issueSession(store, user);
    }
    let supaPersisted = false;
    if (user.passwordHash && user.passwordSalt) {
      store.users[targetEmail] = user;
      supaPersisted = (await supabaseUpsertUser(user)).ok;
    }
    persistStore(store);

    if (sessionToken) {
      setAuthCookies(req, res, sessionToken, user, supaPersisted);
    }
    clearVerifyChallengeCookie(req, res);

    return res.json({
      ok: true,
      authenticated: Boolean(sessionToken),
      user: sanitizeUser(user),
      ...(sessionToken ? { sessionToken } : {}),
      message: 'Email verified successfully.',
    });
  });

  router.post('/auth/forgot-password', rateLimitByIp(forgotIpLimiter, 'forgot'), async (req, res) => {
    if (!verifyCsrfAndOrigin(req, res)) return;
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!EMAIL_RE.test(rawEmail)) {
      return res.status(400).json({ ok: false, error: 'Please enter a valid email address.' });
    }

    const emailQuota = await forgotEmailLimiter.hitAsync(`forgot_email:${rawEmail}`);
    if (emailQuota.limited) {
      res.setHeader('Retry-After', String(emailQuota.retryAfterSec));
      return res.status(429).json({
        ok: false,
        error: `Too many reset requests for this email. Please wait ${Math.ceil(emailQuota.retryAfterSec / 60)} minutes.`,
      });
    }

    const store = loadStore();
    let user = store.users[rawEmail];
    if (!user || !user.passwordHash) {
      const fromSupa = await supabaseFindUserByEmail(rawEmail);
      if (fromSupa) {
        user = fromSupa;
        store.users[rawEmail] = user;
      }
    }
    if (!user || !user.passwordHash) {
      const vaultMatch = readVaultAccounts(req).find((a) => a.email === rawEmail);
      if (vaultMatch) {
        user = { ...vaultMatch };
        store.users[rawEmail] = user;
      }
    }

    let emailSent = false;
    if (user && user.passwordHash && user.passwordSalt) {
      const resetCode = generateSixDigitCode();
      user.resetCodeHash = hashActionCode('reset', rawEmail, resetCode);
      user.resetExpiresAt = Date.now() + RESET_CODE_TTL_MS;
      store.users[rawEmail] = user;
      persistStore(store);
      await supabaseUpsertUser(user);
      const result = await sendPasswordResetCodeEmail(req, user, resetCode);
      emailSent = result.ok;
    }

    return res.json({
      ok: true,
      emailConfigured: isEmailDeliveryConfigured(),
      emailSent,
      message: 'If an account matches that email, a 6-digit password reset code has been sent.',
    });
  });

  router.post('/auth/reset-password', rateLimitByIp(resetIpLimiter, 'reset'), async (req, res) => {
    if (!verifyCsrfAndOrigin(req, res)) return;
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const rawCode = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!EMAIL_RE.test(rawEmail) || !/^\d{6}$/.test(rawCode)) {
      return res.status(400).json({ ok: false, error: 'Please enter your email and the 6-digit reset code.' });
    }
    const passwordErr = validatePasswordStrength(newPassword);
    if (passwordErr) {
      return res.status(400).json({ ok: false, error: passwordErr });
    }

    const failKey = `reset_fail:${rawEmail}`;
    const locked = await resetFailLimiter.peekAsync(failKey);
    if (locked.limited) {
      res.setHeader('Retry-After', String(locked.retryAfterSec));
      return res.status(429).json({
        ok: false,
        error: `Too many invalid reset attempts. Please try again in ${Math.ceil(locked.retryAfterSec / 60)} minutes.`,
      });
    }

    const store = loadStore();
    let user = store.users[rawEmail];
    if (!user || !user.resetCodeHash) {
      const fromSupa = await supabaseFindUserByEmail(rawEmail);
      if (fromSupa) {
        user = fromSupa;
        store.users[rawEmail] = user;
      }
    }

    if (!user || !user.resetCodeHash || !user.resetExpiresAt || Date.now() > user.resetExpiresAt) {
      await resetFailLimiter.hitAsync(failKey);
      return res.status(400).json({ ok: false, error: 'Reset code is invalid or has expired.' });
    }

    const candidateHash = hashActionCode('reset', rawEmail, rawCode);
    if (!safeHexEqual(candidateHash, user.resetCodeHash)) {
      await resetFailLimiter.hitAsync(failKey);
      return res.status(400).json({ ok: false, error: 'Reset code is invalid or has expired.' });
    }

    await resetFailLimiter.resetAsync(failKey);
    await loginFailLimiter.resetAsync(`fail:${rawEmail}`);

    const newSalt = randomBytes(16).toString('hex');
    user.passwordSalt = newSalt;
    user.passwordHash = hashPassword(newPassword, newSalt);
    user.emailVerified = true;
    user.emailVerifiedAt = user.emailVerifiedAt || new Date().toISOString();
    delete user.resetCodeHash;
    delete user.resetExpiresAt;
    delete user.verificationCodeHash;
    delete user.verificationExpiresAt;
    user.logins = [new Date().toISOString(), ...(user.logins || [])].slice(0, 20);

    // Revoke all existing server sessions for this email before issuing a fresh session
    store.revokedTokens = store.revokedTokens || {};
    for (const [hash, sess] of Object.entries(store.sessions)) {
      if (sess?.email === rawEmail) {
        store.revokedTokens[hash] = Date.now() + SESSION_TTL_MS;
        delete store.sessions[hash];
      }
    }

    store.users[rawEmail] = user;
    const sessionToken = issueSession(store, user);
    persistStore(store);
    const supaSave = await supabaseUpsertUser(user);

    setAuthCookies(req, res, sessionToken, user, supaSave.ok);
    return res.json({
      ok: true,
      authenticated: true,
      user: sanitizeUser(user),
      sessionToken,
      message: 'Password has been reset and you are now signed in.',
    });
  });

  router.patch('/auth/profile', async (req, res) => {
    if (!verifyCsrfAndOrigin(req, res)) return;
    const auth = await getAuthenticatedSession(req);
    if (!auth) {
      return res.status(401).json({ ok: false, error: 'Please log in to update your profile.' });
    }

    const { store, user, rawToken } = auth;
    const existingDiskUser = store.users[user.email];
    const targetUser: ServerUserRecord = existingDiskUser && existingDiskUser.passwordHash
      ? existingDiskUser
      : user;

    if (typeof req.body?.phone === 'string') {
      targetUser.phone = req.body.phone.trim().slice(0, 32);
    }
    if (typeof req.body?.telegramChatId === 'string') {
      targetUser.telegramChatId = req.body.telegramChatId.trim().slice(0, 64);
    }
    if (typeof req.body?.emailAlertsEnabled === 'boolean') {
      targetUser.emailAlertsEnabled = req.body.emailAlertsEnabled;
    }
    if (typeof req.body?.smsAlertsEnabled === 'boolean') {
      targetUser.smsAlertsEnabled = req.body.smsAlertsEnabled;
    }

    const oldHash = sha256(rawToken);
    delete store.sessions[oldHash];
    let supaPersisted = false;
    if (targetUser.passwordHash && targetUser.passwordSalt) {
      store.users[targetUser.email] = targetUser;
      supaPersisted = (await supabaseUpsertUser(targetUser)).ok;
    }
    const nextToken = issueSession(store, targetUser);
    persistStore(store);

    setAuthCookies(req, res, nextToken, targetUser, supaPersisted);

    return res.json({
      ok: true,
      authenticated: true,
      user: sanitizeUser(targetUser),
      sessionToken: nextToken,
    });
  });

  router.post('/auth/logout', (req, res) => {
    if (!verifyCsrfAndOrigin(req, res)) return;
    const rawToken = extractSessionToken(req);
    if (rawToken) {
      const store = loadStore();
      const tokenHash = sha256(rawToken);
      delete store.sessions[tokenHash];
      store.revokedTokens = store.revokedTokens || {};
      store.revokedTokens[tokenHash] = Date.now() + SESSION_TTL_MS;
      persistStore(store);
    }
    clearSessionCookie(req, res);
    return res.json({ ok: true, authenticated: false });
  });
}
