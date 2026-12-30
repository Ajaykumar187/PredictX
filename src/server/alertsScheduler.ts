import type { Request, Response, Router } from 'express';
import { timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  getAuthenticatedSession,
  getSupabaseConfig,
  supabaseBearer,
  verifyCsrfAndOrigin,
} from './auth.js';
import { batchQuotes } from './batchQuotes.js';
import {
  getEmailDeliveryChannel,
  isEmailDeliveryConfigured,
  sendTransactionalEmail,
  type EmailDeliveryChannel,
} from './mailer.js';
import { getStockInfo } from '../utils/marketData.js';
import type { MarketType } from '../types/index.js';

export interface ServerAlertRecord {
  id: string;
  userEmail: string;
  symbol: string;
  market: MarketType;
  alertType: 'price' | 'dividend_yield';
  direction: 'above' | 'below';
  targetPrice: number;
  targetYield?: number;
  triggered: boolean;
  triggeredAt?: string;
  triggeredPrice?: number;
  notifyEmail: boolean;
  notifyTelegram: boolean;
  createdAt: string;
  telegramChatId?: string;
}

interface LocalAlertsStore {
  alertsByUser: Record<string, ServerAlertRecord[]>;
  telegramByUser: Record<string, string>;
}

const PRIMARY_PATH = process.env.VERCEL
  ? path.join(os.tmpdir(), 'predictx-alerts-store.json')
  : path.resolve(process.cwd(), '.predictx-data', 'alerts-store.json');
const TMP_PATH = path.join(os.tmpdir(), 'predictx-alerts-store.json');
let activePath = PRIMARY_PATH;
let memAlerts: LocalAlertsStore | null = null;
let lastServerCheckAt: string | null = null;
let lastServerCheckSummary = 'Scheduler idle';
let schedulerHandle: ReturnType<typeof setInterval> | null = null;

function env(k: string): string {
  return (process.env[k] || '').trim();
}

function emailConfigured(): boolean {
  return isEmailDeliveryConfigured();
}

function telegramConfigured(): boolean {
  return !!env('TELEGRAM_BOT_TOKEN');
}

function loadLocalAlerts(): LocalAlertsStore {
  if (memAlerts) return memAlerts;
  for (const p of [activePath, TMP_PATH]) {
    try {
      if (fs.existsSync(p)) {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
        memAlerts = {
          alertsByUser: parsed?.alertsByUser && typeof parsed.alertsByUser === 'object' ? parsed.alertsByUser : {},
          telegramByUser: parsed?.telegramByUser && typeof parsed.telegramByUser === 'object' ? parsed.telegramByUser : {},
        };
        return memAlerts;
      }
    } catch {
    }
  }
  memAlerts = { alertsByUser: {}, telegramByUser: {} };
  return memAlerts;
}

function saveLocalAlerts(store: LocalAlertsStore): void {
  memAlerts = store;
  for (const p of [activePath, TMP_PATH]) {
    try {
      const dir = path.dirname(p);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(store, null, 2), { encoding: 'utf-8', mode: 0o600 });
      fs.renameSync(tmp, p);
      activePath = p;
      return;
    } catch {
    }
  }
}

async function supaFetch(pathAndQuery: string, init: RequestInit = {}) {
  const cfg = getSupabaseConfig();
  if (!cfg) throw new Error('Supabase not configured');
  const res = await fetch(`${cfg.url}/rest/v1/${pathAndQuery}`, {
    ...init,
    signal: AbortSignal.timeout(8000),
    headers: {
      apikey: cfg.key,
      ...supabaseBearer(cfg.key),
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Supabase HTTP ${res.status}: ${txt.slice(0, 200)}`);
  }
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

function rowToAlert(r: any): ServerAlertRecord {
  return {
    id: String(r.id),
    userEmail: String(r.user_email).toLowerCase(),
    symbol: String(r.symbol).toUpperCase(),
    market: (r.market || 'NSE') as MarketType,
    alertType: r.alert_type === 'dividend_yield' ? 'dividend_yield' : 'price',
    direction: r.direction === 'below' ? 'below' : 'above',
    targetPrice: Number(r.target_price || 0),
    targetYield: r.target_yield != null ? Number(r.target_yield) : undefined,
    triggered: Boolean(r.triggered),
    triggeredAt: r.triggered_at ? String(r.triggered_at) : undefined,
    triggeredPrice: r.triggered_price != null ? Number(r.triggered_price) : undefined,
    notifyEmail: r.notify_email !== false,
    notifyTelegram: r.notify_telegram !== false,
    createdAt: String(r.created_at || new Date().toISOString().slice(0, 10)),
  };
}

async function listUserAlerts(email: string): Promise<ServerAlertRecord[]> {
  const cleanEmail = email.trim().toLowerCase();
  if (getSupabaseConfig()) {
    try {
      const rows = await supaFetch(
        `price_alerts?select=*&user_email=eq.${encodeURIComponent(cleanEmail)}&order=updated_at.desc&limit=200`
      );
      if (Array.isArray(rows)) return rows.map(rowToAlert);
    } catch (e: any) {
      console.warn('[PredictX Alerts] Supabase list failed:', e?.message);
    }
  }
  return loadLocalAlerts().alertsByUser[cleanEmail] || [];
}

async function listAllActiveAlerts(): Promise<ServerAlertRecord[]> {
  if (getSupabaseConfig()) {
    try {
      const rows = await supaFetch('price_alerts?select=*&triggered=eq.false&limit=500');
      if (Array.isArray(rows)) return rows.map(rowToAlert);
    } catch (e: any) {
      console.warn('[PredictX Alerts] Supabase active list failed:', e?.message);
    }
  }
  const store = loadLocalAlerts();
  const out: ServerAlertRecord[] = [];
  for (const list of Object.values(store.alertsByUser)) {
    for (const al of list) {
      if (!al.triggered) out.push(al);
    }
  }
  return out;
}

async function lookupTelegramChatId(email: string): Promise<string> {
  const cleanEmail = email.trim().toLowerCase();
  const local = loadLocalAlerts().telegramByUser[cleanEmail];
  if (local) return local;
  if (getSupabaseConfig()) {
    try {
      const rows = await supaFetch(
        `auth_users?select=telegram_chat_id&email=eq.${encodeURIComponent(cleanEmail)}&limit=1`
      );
      const id = Array.isArray(rows) ? rows[0]?.telegram_chat_id : '';
      if (id) return String(id);
    } catch {
    }
  }
  return '';
}

async function saveUserAlerts(email: string, alerts: ServerAlertRecord[], telegramChatId?: string): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  const store = loadLocalAlerts();
  store.alertsByUser[cleanEmail] = alerts;
  if (typeof telegramChatId === 'string') {
    store.telegramByUser[cleanEmail] = telegramChatId.trim();
  }
  saveLocalAlerts(store);

  if (getSupabaseConfig()) {
    try {
      await supaFetch(`price_alerts?user_email=eq.${encodeURIComponent(cleanEmail)}`, {
        method: 'DELETE',
        headers: { Prefer: 'return=minimal' },
      });
      if (alerts.length > 0) {
        await supaFetch('price_alerts?on_conflict=id', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify(
            alerts.map((al) => ({
              id: al.id,
              user_email: cleanEmail,
              symbol: al.symbol,
              market: al.market,
              alert_type: al.alertType,
              direction: al.direction,
              target_price: al.targetPrice,
              target_yield: al.targetYield ?? null,
              triggered: al.triggered,
              triggered_at: al.triggeredAt ?? null,
              triggered_price: al.triggeredPrice ?? null,
              notify_email: al.notifyEmail,
              notify_telegram: al.notifyTelegram,
              created_at: al.createdAt,
              updated_at: new Date().toISOString(),
            }))
          ),
        });
      }
    } catch (e: any) {
      console.warn('[PredictX Alerts] Supabase sync failed:', e?.message);
    }
  }
}

async function markAlertTriggered(al: ServerAlertRecord, livePrice: number): Promise<void> {
  const nowIso = new Date().toISOString();
  const store = loadLocalAlerts();
  const list = store.alertsByUser[al.userEmail] || [];
  const idx = list.findIndex((x) => x.id === al.id);
  if (idx >= 0) {
    list[idx] = { ...list[idx], triggered: true, triggeredAt: nowIso, triggeredPrice: livePrice };
    store.alertsByUser[al.userEmail] = list;
    saveLocalAlerts(store);
  }

  if (getSupabaseConfig()) {
    try {
      await supaFetch(`price_alerts?id=eq.${encodeURIComponent(al.id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          triggered: true,
          triggered_at: nowIso,
          triggered_price: livePrice,
          updated_at: nowIso,
        }),
      });
    } catch (e: any) {
      console.warn('[PredictX Alerts] Supabase trigger update failed:', e?.message);
    }
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

async function sendAlertEmail(
  to: string,
  subject: string,
  html: string,
  text?: string
): Promise<{ ok: boolean; error?: string; provider?: EmailDeliveryChannel }> {
  const result = await sendTransactionalEmail({ to, subject, html, text });
  const channel = result.provider ? getEmailDeliveryChannel() || result.provider : undefined;
  return result.ok ? { ok: true, provider: channel } : { ok: false, error: result.error, provider: channel };
}

async function sendTelegramAlert(chatId: string, text: string): Promise<{ ok: boolean; error?: string }> {
  const token = env('TELEGRAM_BOT_TOKEN');
  if (!token) return { ok: false, error: 'TELEGRAM_BOT_TOKEN not configured on server' };
  if (!chatId.trim()) return { ok: false, error: 'Telegram Chat ID not configured on account' };
  try {
    const r = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
      method: 'POST',
      signal: AbortSignal.timeout(8000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId.trim(),
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    });
    const json: any = await r.json().catch(() => ({}));
    if (!r.ok || !json?.ok) {
      return { ok: false, error: json?.description || `Telegram HTTP ${r.status}` };
    }
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Telegram send failed' };
  }
}

async function dispatchServerNotifications(
  al: ServerAlertRecord,
  liveVal: number
): Promise<{ emailSent: boolean; telegramSent: boolean; errors: string[] }> {
  const cur = al.market === 'US' ? '$' : '₹';
  const isDiv = al.alertType === 'dividend_yield';
  const targetLabel = isDiv ? `${al.targetYield ?? 0}% yield` : `${cur}${al.targetPrice.toLocaleString()}`;
  const liveLabel = isDiv ? `${liveVal}%` : `${cur}${liveVal.toLocaleString()}`;
  const dirWord = al.direction === 'above' ? 'crossed above (≥)' : 'dropped below (≤)';
  const errors: string[] = [];
  let emailSent = false;
  let telegramSent = false;

  if (al.notifyEmail && al.userEmail.includes('@')) {
    const subject = `PredictX Alert: ${al.symbol} ${dirWord} ${targetLabel}`;
    const appUrl = env('APP_URL').replace(/\/$/, '');
    const html = `
      <div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:16px;border:1px solid #e2e8f0;border-radius:12px">
        <h2 style="margin:0 0 8px;color:#0f172a">🎯 Price Alert Triggered: ${escapeHtml(al.symbol)}</h2>
        <p style="color:#334155;font-size:14px;line-height:1.5">
          <strong>${escapeHtml(al.symbol)}</strong> (${escapeHtml(al.market)}) has <strong>${escapeHtml(dirWord)}</strong> your target of <strong>${escapeHtml(targetLabel)}</strong>.
        </p>
        <div style="background:#f8fafc;padding:12px;border-radius:8px;margin:12px 0;font-size:14px">
          <div>Live Value: <strong>${escapeHtml(liveLabel)}</strong></div>
          <div>Triggered At: ${new Date().toUTCString()}</div>
        </div>
        ${appUrl ? `<p><a href="${escapeHtml(appUrl)}/#alerts" style="color:#2563eb;font-weight:bold">Open PredictX Alerts</a></p>` : ''}
        <p style="color:#94a3b8;font-size:11px;margin-top:16px">Automated background alert from PredictX. Not financial advice.</p>
      </div>
    `;
    const text =
      `Price Alert Triggered: ${al.symbol} (${al.market})\n` +
      `${al.symbol} has ${dirWord} your target of ${targetLabel}.\n` +
      `Live Value: ${liveLabel}\n` +
      `Triggered At: ${new Date().toUTCString()}` +
      (appUrl ? `\nOpen PredictX Alerts: ${appUrl}/#alerts` : '');
    const r = await sendAlertEmail(al.userEmail.trim(), subject, html, text);
    if (r.ok) emailSent = true;
    else if (r.error) errors.push(r.error);
  }

  if (al.notifyTelegram) {
    const chatId = al.telegramChatId || (await lookupTelegramChatId(al.userEmail));
    if (chatId) {
      const msg =
        `🎯 <b>PredictX Alert Triggered</b>\n` +
        `<b>${escapeHtml(al.symbol)}</b> (${escapeHtml(al.market)}) ${escapeHtml(dirWord)} <b>${escapeHtml(targetLabel)}</b>\n` +
        `Live Value: <b>${escapeHtml(liveLabel)}</b>`;
      const r = await sendTelegramAlert(chatId, msg);
      if (r.ok) telegramSent = true;
      else if (r.error) errors.push(r.error);
    }
  }

  return { emailSent, telegramSent, errors };
}

export async function checkAllServerAlerts(filterEmail?: string): Promise<{
  checked: number;
  triggered: number;
  notificationsSent: number;
  triggeredAlerts: Array<{ id: string; symbol: string; market: MarketType; liveValue: number; emailSent: boolean; telegramSent: boolean }>;
}> {
  const active = filterEmail
    ? (await listUserAlerts(filterEmail)).filter((a) => !a.triggered)
    : await listAllActiveAlerts();

  lastServerCheckAt = new Date().toISOString();
  if (active.length === 0) {
    lastServerCheckSummary = 'No active pending alerts';
    return { checked: 0, triggered: 0, notificationsSent: 0, triggeredAlerts: [] };
  }

  const pricePairs = new Map<string, { symbol: string; market: string }>();
  for (const al of active) {
    if (al.alertType === 'price') {
      pricePairs.set(`${al.symbol}|${al.market}`, { symbol: al.symbol, market: al.market });
    }
  }

  const quotes = pricePairs.size > 0 ? await batchQuotes([...pricePairs.values()]) : [];
  const priceMap = new Map<string, number>();
  for (const q of quotes) {
    if (q.price > 0) priceMap.set(`${q.symbol.toUpperCase()}|${q.market}`, q.price);
  }

  const triggeredAlerts: Array<{
    id: string;
    symbol: string;
    market: MarketType;
    liveValue: number;
    emailSent: boolean;
    telegramSent: boolean;
  }> = [];
  let notificationsSent = 0;

  for (const al of active) {
    let liveVal = 0;
    if (al.alertType === 'dividend_yield') {
      liveVal = getStockInfo(al.symbol, al.market).dividendYield || 0;
    } else {
      liveVal = priceMap.get(`${al.symbol.toUpperCase()}|${al.market}`) || 0;
    }
    if (!(liveVal > 0)) continue;

    const target = al.alertType === 'dividend_yield' ? (al.targetYield ?? 2.0) : al.targetPrice;
    const isMet = al.direction === 'above' ? liveVal >= target : liveVal <= target;
    if (!isMet) continue;

    await markAlertTriggered(al, liveVal);
    const notif = await dispatchServerNotifications(al, liveVal);
    if (notif.emailSent || notif.telegramSent) notificationsSent++;
    triggeredAlerts.push({
      id: al.id,
      symbol: al.symbol,
      market: al.market,
      liveValue: liveVal,
      emailSent: notif.emailSent,
      telegramSent: notif.telegramSent,
    });
  }

  lastServerCheckSummary = `Checked ${active.length} alert(s), triggered ${triggeredAlerts.length}`;
  return {
    checked: active.length,
    triggered: triggeredAlerts.length,
    notificationsSent,
    triggeredAlerts,
  };
}

export function startServerAlertScheduler(intervalMs = 60_000): void {
  if (schedulerHandle) return;
  schedulerHandle = setInterval(() => {
    checkAllServerAlerts().catch((e) => {
      console.warn('[PredictX AlertScheduler] Background check error:', e?.message || e);
    });
  }, intervalMs);
  if (typeof (schedulerHandle as any).unref === 'function') {
    (schedulerHandle as any).unref();
  }
}

export function registerAlertsScheduler(router: Router): void {
  router.get('/alerts', async (req: Request, res: Response) => {
    const auth = await getAuthenticatedSession(req);
    if (!auth) {
      return res.status(401).json({ ok: false, error: 'Sign in to view server-monitored alerts.' });
    }
    const alerts = await listUserAlerts(auth.user.email);
    const storedTg = await lookupTelegramChatId(auth.user.email);
    return res.json({
      ok: true,
      alerts,
      channels: {
        emailConfigured: emailConfigured(),
        emailProvider: getEmailDeliveryChannel(),
        telegramConfigured: telegramConfigured(),
        userEmail: auth.user.email,
        emailAlertsEnabled: auth.user.emailAlertsEnabled,
        telegramChatId: auth.user.telegramChatId || storedTg || '',
      },
      scheduler: {
        active: !!schedulerHandle,
        lastCheckAt: lastServerCheckAt,
        lastSummary: lastServerCheckSummary,
      },
    });
  });

  router.post('/alerts/sync', async (req: Request, res: Response) => {
    if (!verifyCsrfAndOrigin(req, res)) return;
    const auth = await getAuthenticatedSession(req);
    if (!auth) {
      return res.status(401).json({ ok: false, error: 'Sign in to sync alerts for background monitoring.' });
    }
    const rawList = Array.isArray(req.body?.alerts) ? req.body.alerts : [];
    const telegramChatId =
      typeof req.body?.telegramChatId === 'string'
        ? req.body.telegramChatId.trim().slice(0, 64)
        : auth.user.telegramChatId || (await lookupTelegramChatId(auth.user.email));

    const cleanAlerts: ServerAlertRecord[] = rawList
      .filter((a: any) => a && typeof a.symbol === 'string' && a.symbol.trim())
      .slice(0, 150)
      .map((a: any) => ({
        id: String(a.id || `al-${Date.now()}`),
        userEmail: auth.user.email.toLowerCase(),
        symbol: String(a.symbol).toUpperCase().trim(),
        market: (['NSE', 'BSE', 'US', 'INDEX'].includes(a.market) ? a.market : 'NSE') as MarketType,
        alertType: a.alertType === 'dividend_yield' ? 'dividend_yield' : 'price',
        direction: a.direction === 'below' ? 'below' : 'above',
        targetPrice: Number(a.targetPrice || 0),
        targetYield: a.targetYield != null ? Number(a.targetYield) : undefined,
        triggered: Boolean(a.triggered),
        triggeredAt: typeof a.triggeredAt === 'string' ? a.triggeredAt : undefined,
        triggeredPrice: a.triggeredPrice != null ? Number(a.triggeredPrice) : undefined,
        notifyEmail: a.notifyEmail !== false,
        notifyTelegram: a.notifyTelegram !== false,
        createdAt: String(a.createdAt || new Date().toISOString().slice(0, 10)),
        telegramChatId,
      }));

    await saveUserAlerts(auth.user.email, cleanAlerts, telegramChatId);
    return res.json({ ok: true, count: cleanAlerts.length, alerts: cleanAlerts });
  });

  router.post('/alerts/check-mine', async (req: Request, res: Response) => {
    if (!verifyCsrfAndOrigin(req, res)) return;
    const auth = await getAuthenticatedSession(req);
    if (!auth) {
      return res.status(401).json({ ok: false, error: 'Sign in required.' });
    }
    const result = await checkAllServerAlerts(auth.user.email);
    const updated = await listUserAlerts(auth.user.email);
    return res.json({ ok: true, ...result, alerts: updated });
  });

  router.post('/alerts/test', async (req: Request, res: Response) => {
    if (!verifyCsrfAndOrigin(req, res)) return;
    const auth = await getAuthenticatedSession(req);
    if (!auth) {
      return res.status(401).json({ ok: false, error: 'Sign in required to test notifications.' });
    }
    const chatId =
      typeof req.body?.telegramChatId === 'string' && req.body.telegramChatId.trim()
        ? req.body.telegramChatId.trim()
        : auth.user.telegramChatId || (await lookupTelegramChatId(auth.user.email));

    const emailRes = await sendAlertEmail(
      auth.user.email.trim(),
      'PredictX: Test Background Alert',
      `<p>Your PredictX background alert notifications are working! You will receive emails here even when your browser is closed.</p>`,
      'Your PredictX background alert notifications are working! You will receive emails here even when your browser is closed.'
    );
    const tgRes = chatId
      ? await sendTelegramAlert(
          chatId,
          `🔔 <b>PredictX Test Notification</b>\nBackground price alerts are connected to this Telegram chat!`
        )
      : { ok: false, error: 'Telegram Chat ID not provided' };

    return res.json({
      ok: emailRes.ok || tgRes.ok,
      email: emailRes,
      telegram: tgRes,
    });
  });

  router.get('/alerts/check', async (req: Request, res: Response) => {
    const secret = env('CRON_SECRET');
    if (secret) {
      const authHeader = String(req.headers.authorization || '');
      const want = Buffer.from(`Bearer ${secret}`);
      const got = Buffer.from(authHeader);
      if (want.length !== got.length || !timingSafeEqual(want, got)) {
        const session = await getAuthenticatedSession(req);
        if (!session) return res.status(401).json({ ok: false, error: 'Unauthorized' });
      }
    }
    const result = await checkAllServerAlerts();
    return res.json({ ok: true, checkedAt: lastServerCheckAt, ...result });
  });
}
