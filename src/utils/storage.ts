import type {
  PortfolioHolding,
  PriceAlert,
  UserProfile,
  PaperAccount,
  WatchlistItem,
  JournalTrade,
  TrackRecordSignal,
  RecentSearchItem,
  MarketType,
} from '../types';
import { setClientSentryUser } from './sentry';

const LEGACY_SESSION_KEY = 'predictx_session';
const PROFILE_CACHE_KEY = 'predictx_profile_cache_v1';
const RECENT_SEARCHES_KEY = 'predictx_recent_searches_v2';
const DEVICE_TOKEN_KEY = 'predictx_device_token_v1';
export const AUTH_CHANGED_EVENT = 'predictx_auth_changed';
export const CLOUD_SYNCED_EVENT = 'predictx_cloud_synced';

const BASE = {
  PORTFOLIO: 'predictx_portfolio',
  WATCHLIST: 'predictx_watchlist',
  ALERTS: 'predictx_alerts',
  PAPER: 'predictx_paper_account',
  PROFILE_EXTRA: 'predictx_profile_extra',
  JOURNAL: 'predictx_journal',
  TRACK_RECORD: 'predictx_track_record',
  OPTION_ORDERS: 'predictx_paper_option_orders',
  OPTION_RISK: 'predictx_paper_option_risk',
  TRADE_FORECASTS: 'predictx_trade_forecasts',
};
const THEME_KEY = 'predictx_theme';

export interface StoredUser {
  id?: string;
  username: string;
  email: string;
  createdAt: string;
  phone?: string;
  telegramChatId?: string;
  emailAlertsEnabled?: boolean;
  smsAlertsEnabled?: boolean;
  emailVerified?: boolean;
  emailVerifiedAt?: string;
  logins?: string[];
}

export interface AuthActionResult {
  ok: boolean;
  error?: string;
  message?: string;
  emailSent?: boolean;
  emailConfigured?: boolean;
  user?: StoredUser;
}

export interface CloudSyncStatus {
  syncing: boolean;
  lastSyncedAt: string | null;
  storageMode: 'supabase' | 'local-server' | 'local-only';
  error: string | null;
}

export interface ServerAlertsPayload {
  ok: boolean;
  alerts: PriceAlert[];
  channels: {
    emailConfigured: boolean;
    emailProvider?: 'gmail' | 'smtp' | 'resend' | null;
    telegramConfigured: boolean;
    userEmail: string;
    emailAlertsEnabled?: boolean;
    telegramChatId?: string;
  };
  scheduler: {
    active: boolean;
    lastCheckAt: string | null;
    lastSummary: string;
  };
}

const norm = (e: string) => e.trim().toLowerCase();

const read = <T,>(k: string, fallback: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
};

const write = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
  }
};

const removeKey = (k: string) => {
  try {
    localStorage.removeItem(k);
  } catch {
  }
};

const GUEST: UserProfile = {
  username: 'Guest',
  email: '',
  phone: '',
  telegramChatId: '',
  twoFactorEnabled: false,
  emailAlertsEnabled: false,
  smsAlertsEnabled: false,
  emailVerified: false,
};

let inMemorySessionToken: string | null = null;
let activeAuthUser: StoredUser | null = (() => {
  const cached = read<StoredUser | null>(PROFILE_CACHE_KEY, null);
  if (
    cached &&
    typeof cached.email === 'string' &&
    cached.email.includes('@') &&
    typeof cached.username === 'string' &&
    cached.username.trim()
  ) {
    return cached;
  }
  return null;
})();

let authHydrated = false;
let authMutationEpoch = 0;
let hydrateInFlight: Promise<StoredUser | null> | null = null;

let cloudStatus: CloudSyncStatus = {
  syncing: false,
  lastSyncedAt: null,
  storageMode: 'local-only',
  error: null,
};
let cloudPushTimer: ReturnType<typeof setTimeout> | null = null;
let pendingCloudPatch: Record<string, unknown> = {};
let alertsSyncTimer: ReturnType<typeof setTimeout> | null = null;
let cloudSyncInFlight: Promise<void> | null = null;

export function getOrCreateDeviceToken(): string {
  try {
    const existing = localStorage.getItem(DEVICE_TOKEN_KEY);
    if (existing && /^[A-Za-z0-9_-]{8,80}$/.test(existing)) return existing;
    const rand =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '')
        : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem(DEVICE_TOKEN_KEY, rand);
    return rand;
  } catch {
    return 'browser_guest_device';
  }
}

export function getCloudSyncStatus(): CloudSyncStatus {
  return { ...cloudStatus };
}

function notifyCloudSynced() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CLOUD_SYNCED_EVENT, { detail: getCloudSyncStatus() }));
  }
}

function notifyAuthChanged(user: StoredUser | null) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AUTH_CHANGED_EVENT, { detail: { authenticated: !!user, user } }));
  }
}

function setActiveUser(user: StoredUser | null, sessionToken?: string | null) {
  activeAuthUser = user;
  if (sessionToken !== undefined) {
    inMemorySessionToken = sessionToken;
  } else if (!user) {
    inMemorySessionToken = null;
  }
  removeKey(LEGACY_SESSION_KEY);
  if (user) {
    write(PROFILE_CACHE_KEY, {
      id: user.id,
      username: user.username,
      email: norm(user.email),
      createdAt: user.createdAt,
      phone: user.phone || '',
      telegramChatId: user.telegramChatId || '',
      emailAlertsEnabled: user.emailAlertsEnabled ?? true,
      smsAlertsEnabled: user.smsAlertsEnabled ?? false,
      emailVerified: Boolean(user.emailVerified),
      ...(user.emailVerifiedAt ? { emailVerifiedAt: user.emailVerifiedAt } : {}),
      logins: Array.isArray(user.logins) ? user.logins.slice(0, 20) : [],
    });
    setClientSentryUser({ id: user.id, username: user.username });
  } else {
    removeKey(PROFILE_CACHE_KEY);
    setClientSentryUser(null);
    cloudStatus = { syncing: false, lastSyncedAt: null, storageMode: 'local-only', error: null };
    notifyCloudSynced();
  }
  notifyAuthChanged(user);
}

function migrateGuestDataToUser(email: string) {
  const cleanEmail = norm(email);
  if (!cleanEmail) return;

  const arrayBases = [
    BASE.PORTFOLIO,
    BASE.WATCHLIST,
    BASE.ALERTS,
    BASE.JOURNAL,
    BASE.TRACK_RECORD,
    BASE.OPTION_ORDERS,
    BASE.TRADE_FORECASTS,
  ];
  for (const base of arrayBases) {
    const guestVal = read<unknown[]>(`${base}::guest`, []);
    const userVal = read<unknown[]>(`${base}::${cleanEmail}`, []);
    if (Array.isArray(guestVal) && guestVal.length > 0 && (!Array.isArray(userVal) || userVal.length === 0)) {
      write(`${base}::${cleanEmail}`, guestVal);
    }
  }

  const guestRisk = read<Record<string, unknown>>(`${BASE.OPTION_RISK}::guest`, {});
  const userRisk = read<Record<string, unknown>>(`${BASE.OPTION_RISK}::${cleanEmail}`, {});
  if (Object.keys(guestRisk).length > 0 && Object.keys(userRisk).length === 0) {
    write(`${BASE.OPTION_RISK}::${cleanEmail}`, guestRisk);
  }

  const guestPaper = read<PaperAccount | null>(`${BASE.PAPER}::guest`, null);
  const userPaper = read<PaperAccount | null>(`${BASE.PAPER}::${cleanEmail}`, null);
  const hasGuestPaperActivity =
    guestPaper &&
    (Object.keys(guestPaper.positions || {}).length > 0 || (guestPaper.history || []).length > 0);
  if (hasGuestPaperActivity && !userPaper) {
    write(`${BASE.PAPER}::${cleanEmail}`, guestPaper);
  }
}

const currentEmail = (): string => {
  return activeAuthUser?.email ? norm(activeAuthUser.email) : '';
};

export const userKey = (base: string): string => `${base}::${currentEmail() || 'guest'}`;

const emptyPaper = (): PaperAccount => ({ cash: 1000000, initialCash: 1000000, positions: {}, history: [] });

export function buildAuthHeaders(withJson = true, includeDeviceToken = false): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'PredictX',
  };
  if (withJson) {
    headers['Content-Type'] = 'application/json';
  }
  if (inMemorySessionToken) {
    headers.Authorization = `Bearer ${inMemorySessionToken}`;
  }
  if (includeDeviceToken) {
    headers['X-Device-Token'] = getOrCreateDeviceToken();
  }
  return headers;
}

export async function syncCloudOnLogin(): Promise<void> {
  if (!activeAuthUser?.email || typeof fetch === 'undefined') return;
  if (cloudSyncInFlight) return cloudSyncInFlight;

  cloudSyncInFlight = (async () => {
    cloudStatus = { ...cloudStatus, syncing: true, error: null };
    notifyCloudSynced();
    try {
      const localPayload = {
        paperAccount: read<PaperAccount | null>(userKey(BASE.PAPER), null),
        optionOrders: read<any[]>(userKey(BASE.OPTION_ORDERS), []),
        optionRisk: read<Record<string, any>>(userKey(BASE.OPTION_RISK), {}),
        journalTrades: read<JournalTrade[]>(userKey(BASE.JOURNAL), []),
        portfolio: read<PortfolioHolding[]>(userKey(BASE.PORTFOLIO), []),
        watchlist: read<WatchlistItem[]>(userKey(BASE.WATCHLIST), []),
        tradeForecasts: read<any[]>(userKey(BASE.TRADE_FORECASTS), []),
      };

      const res = await fetch('/api/cloud/sync', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(true, true),
        body: JSON.stringify(localPayload),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        cloudStatus = { ...cloudStatus, syncing: false, error: err?.error || 'Cloud sync failed' };
        notifyCloudSynced();
        return;
      }

      const data = await res.json();
      const state = data?.state;
      if (state) {
        if (state.paperAccount) write(userKey(BASE.PAPER), state.paperAccount);
        if (Array.isArray(state.optionOrders)) write(userKey(BASE.OPTION_ORDERS), state.optionOrders);
        if (state.optionRisk && typeof state.optionRisk === 'object') write(userKey(BASE.OPTION_RISK), state.optionRisk);
        if (Array.isArray(state.journalTrades)) write(userKey(BASE.JOURNAL), state.journalTrades);
        if (Array.isArray(state.portfolio)) write(userKey(BASE.PORTFOLIO), state.portfolio);
        if (Array.isArray(state.watchlist)) write(userKey(BASE.WATCHLIST), state.watchlist);
        if (Array.isArray(state.tradeForecasts)) write(userKey(BASE.TRADE_FORECASTS), state.tradeForecasts);
        if (state.telegramChatId && activeAuthUser && !activeAuthUser.telegramChatId) {
          activeAuthUser = { ...activeAuthUser, telegramChatId: state.telegramChatId };
          write(PROFILE_CACHE_KEY, activeAuthUser);
        }
      }

      // Also sync / fetch server-monitored alerts
      const localAlerts = read<PriceAlert[]>(userKey(BASE.ALERTS), []);
      const srvAlerts = await fetchServerAlerts().catch(() => null);
      if (srvAlerts?.ok) {
        const mergedMap = new Map<string, PriceAlert>();
        for (const a of [...srvAlerts.alerts, ...localAlerts]) {
          if (a?.id && !mergedMap.has(a.id)) mergedMap.set(a.id, a);
        }
        const mergedAlerts = [...mergedMap.values()].slice(0, 150);
        write(userKey(BASE.ALERTS), mergedAlerts);
        if (localAlerts.some((la) => !srvAlerts.alerts.some((sa) => sa.id === la.id))) {
          await syncAlertsToServer(mergedAlerts).catch(() => {});
        }
      } else if (localAlerts.length > 0) {
        await syncAlertsToServer(localAlerts).catch(() => {});
      }

      cloudStatus = {
        syncing: false,
        lastSyncedAt: state?.updatedAt || new Date().toISOString(),
        storageMode: data?.storageMode === 'supabase' ? 'supabase' : 'local-server',
        error: null,
      };
      notifyCloudSynced();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('predictx_paper_orders_updated'));
        window.dispatchEvent(new Event('predictx_trade_forecasts_updated'));
        window.dispatchEvent(new Event('predictx_alerts_updated'));
      }
    } catch (e: any) {
      cloudStatus = { ...cloudStatus, syncing: false, error: e?.message || 'Cloud sync unavailable' };
      notifyCloudSynced();
    } finally {
      cloudSyncInFlight = null;
    }
  })();

  return cloudSyncInFlight;
}

export function scheduleCloudSync(partial: Record<string, unknown>): void {
  if (!activeAuthUser?.email || typeof fetch === 'undefined') return;
  pendingCloudPatch = { ...pendingCloudPatch, ...partial };
  if (cloudPushTimer) clearTimeout(cloudPushTimer);
  cloudPushTimer = setTimeout(async () => {
    const body = { ...pendingCloudPatch };
    pendingCloudPatch = {};
    cloudPushTimer = null;
    try {
      cloudStatus = { ...cloudStatus, syncing: true, error: null };
      notifyCloudSynced();
      const res = await fetch('/api/cloud/state', {
        method: 'PUT',
        credentials: 'include',
        headers: buildAuthHeaders(true),
        body: JSON.stringify(body),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        cloudStatus = {
          syncing: false,
          lastSyncedAt: data?.state?.updatedAt || new Date().toISOString(),
          storageMode: data?.storageMode === 'supabase' ? 'supabase' : 'local-server',
          error: null,
        };
      } else {
        cloudStatus = { ...cloudStatus, syncing: false, error: 'Failed to save cloud state' };
      }
      notifyCloudSynced();
    } catch {
      cloudStatus = { ...cloudStatus, syncing: false, error: 'Offline — saved locally' };
      notifyCloudSynced();
    }
  }, 400);
}

export async function fetchServerAlerts(): Promise<ServerAlertsPayload | null> {
  if (!activeAuthUser?.email || typeof fetch === 'undefined') return null;
  const res = await fetch('/api/alerts', {
    method: 'GET',
    credentials: 'include',
    headers: buildAuthHeaders(false),
    cache: 'no-store',
  });
  if (!res.ok) return null;
  return res.json();
}

export async function syncAlertsToServer(alerts: PriceAlert[], telegramChatId?: string): Promise<boolean> {
  if (!activeAuthUser?.email || typeof fetch === 'undefined') return false;
  const res = await fetch('/api/alerts/sync', {
    method: 'POST',
    credentials: 'include',
    headers: buildAuthHeaders(true),
    body: JSON.stringify({
      alerts,
      telegramChatId: telegramChatId ?? activeAuthUser.telegramChatId ?? '',
    }),
  });
  return res.ok;
}

export async function checkMyAlertsOnServer(): Promise<{
  ok: boolean;
  checked: number;
  triggered: number;
  notificationsSent: number;
  triggeredAlerts?: Array<{
    id: string;
    symbol: string;
    market: MarketType;
    liveValue: number;
    emailSent: boolean;
    telegramSent: boolean;
  }>;
  alerts?: PriceAlert[];
} | null> {
  if (!activeAuthUser?.email || typeof fetch === 'undefined') return null;
  const res = await fetch('/api/alerts/check-mine', {
    method: 'POST',
    credentials: 'include',
    headers: buildAuthHeaders(true),
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (Array.isArray(data?.alerts)) {
    write(userKey(BASE.ALERTS), data.alerts);
  }
  return data;
}

export async function testAlertChannelsOnServer(telegramChatId?: string): Promise<{
  ok: boolean;
  email: { ok: boolean; error?: string; provider?: 'gmail' | 'smtp' | 'resend' };
  telegram: { ok: boolean; error?: string };
} | null> {
  if (!activeAuthUser?.email || typeof fetch === 'undefined') return null;
  const res = await fetch('/api/alerts/test', {
    method: 'POST',
    credentials: 'include',
    headers: buildAuthHeaders(true),
    body: JSON.stringify({ telegramChatId }),
  });
  return res.json().catch(() => null);
}

export const storage = {
  isLoggedIn(): boolean {
    return !!activeAuthUser && !!activeAuthUser.email;
  },

  isAuthHydrated(): boolean {
    return authHydrated;
  },

  async hydrateSession(force = false): Promise<StoredUser | null> {
    if (!force && authHydrated) {
      return activeAuthUser;
    }
    if (hydrateInFlight) return hydrateInFlight;

    const startEpoch = authMutationEpoch;
    hydrateInFlight = (async () => {
      try {
        const res = await fetch('/api/auth/me', {
          method: 'GET',
          credentials: 'include',
          headers: buildAuthHeaders(false),
          cache: 'no-store',
        });

        if (authMutationEpoch !== startEpoch) {
          return activeAuthUser;
        }

        if (!res.ok) {
          authHydrated = true;
          return activeAuthUser;
        }

        const data = await res.json();
        if (authMutationEpoch !== startEpoch) {
          return activeAuthUser;
        }

        authHydrated = true;
        if (data?.authenticated && data?.user?.email) {
          const nextToken = typeof data.sessionToken === 'string' ? data.sessionToken : inMemorySessionToken;
          setActiveUser(data.user as StoredUser, nextToken);
          void syncCloudOnLogin();
          return data.user as StoredUser;
        }

        if (!inMemorySessionToken) {
          if (activeAuthUser !== null) {
            setActiveUser(null, null);
          } else {
            removeKey(LEGACY_SESSION_KEY);
            removeKey(PROFILE_CACHE_KEY);
            notifyAuthChanged(null);
          }
        }
        return activeAuthUser;
      } catch {
        authHydrated = true;
        return activeAuthUser;
      } finally {
        hydrateInFlight = null;
      }
    })();
    return hydrateInFlight;
  },

  async registerAsync(username: string, email: string, password: string): Promise<AuthActionResult> {
    const u = username.trim();
    const e = norm(email);
    if (u.length < 3 || u.length > 24) {
      return { ok: false, error: 'Username must be 3–24 characters long.' };
    }
    if (!/^[A-Za-z0-9_.-]+$/.test(u)) {
      return { ok: false, error: 'Username can only contain letters, numbers, underscores, dots, and hyphens.' };
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) {
      return { ok: false, error: 'Please enter a valid email address.' };
    }
    if (password.length < 8 || password.trim().length < 8) {
      return { ok: false, error: 'Password must be at least 8 characters long.' };
    }

    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(true),
        body: JSON.stringify({ username: u, email: e, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.user) {
        return { ok: false, error: data?.error || 'Could not create account. Please try again.' };
      }
      authMutationEpoch += 1;
      authHydrated = true;
      migrateGuestDataToUser(data.user.email);
      const nextToken = typeof data.sessionToken === 'string' ? data.sessionToken : null;
      setActiveUser(data.user as StoredUser, nextToken);
      await syncCloudOnLogin();
      return {
        ok: true,
        user: data.user as StoredUser,
        emailSent: Boolean(data.emailSent),
        emailConfigured: Boolean(data.emailConfigured),
      };
    } catch {
      return { ok: false, error: 'Unable to reach the server. Please try again.' };
    }
  },

  async loginAsync(email: string, password: string): Promise<AuthActionResult> {
    const e = norm(email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) {
      return { ok: false, error: 'Please enter a valid email address.' };
    }
    if (!password) {
      return { ok: false, error: 'Please enter your password.' };
    }

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(true),
        body: JSON.stringify({ email: e, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.user) {
        return { ok: false, error: data?.error || 'Invalid email or password.' };
      }
      authMutationEpoch += 1;
      authHydrated = true;
      const nextToken = typeof data.sessionToken === 'string' ? data.sessionToken : null;
      setActiveUser(data.user as StoredUser, nextToken);
      await syncCloudOnLogin();
      return { ok: true, user: data.user as StoredUser };
    } catch {
      return { ok: false, error: 'Unable to reach the server. Please try again.' };
    }
  },

  async resendVerificationAsync(email?: string): Promise<AuthActionResult> {
    try {
      const res = await fetch('/api/auth/resend-verification', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(true),
        body: JSON.stringify(email ? { email: norm(email) } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        return { ok: false, error: data?.error || 'Could not send verification code.' };
      }
      if (data.user) {
        setActiveUser(data.user as StoredUser, inMemorySessionToken);
      }
      return {
        ok: true,
        user: data.user as StoredUser | undefined,
        emailSent: Boolean(data.emailSent),
        emailConfigured: Boolean(data.emailConfigured),
        message: data.message,
      };
    } catch {
      return { ok: false, error: 'Unable to reach the server. Please try again.' };
    }
  },

  async verifyEmailAsync(code: string, email?: string): Promise<AuthActionResult> {
    const cleanCode = code.trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      return { ok: false, error: 'Please enter the 6-digit verification code.' };
    }
    try {
      const res = await fetch('/api/auth/verify-email', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(true),
        body: JSON.stringify({ code: cleanCode, ...(email ? { email: norm(email) } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.user) {
        return { ok: false, error: data?.error || 'Verification failed.' };
      }
      const nextToken = typeof data.sessionToken === 'string' ? data.sessionToken : inMemorySessionToken;
      if (activeAuthUser || data.authenticated) {
        authMutationEpoch += 1;
        authHydrated = true;
        setActiveUser(data.user as StoredUser, nextToken);
      }
      return {
        ok: true,
        user: data.user as StoredUser,
        message: data.message || 'Email verified successfully.',
      };
    } catch {
      return { ok: false, error: 'Unable to reach the server. Please try again.' };
    }
  },

  async forgotPasswordAsync(email: string): Promise<AuthActionResult> {
    const e = norm(email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) {
      return { ok: false, error: 'Please enter a valid email address.' };
    }
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(true),
        body: JSON.stringify({ email: e }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        return { ok: false, error: data?.error || 'Could not process password reset request.' };
      }
      return {
        ok: true,
        emailSent: Boolean(data.emailSent),
        emailConfigured: Boolean(data.emailConfigured),
        message: data.message,
      };
    } catch {
      return { ok: false, error: 'Unable to reach the server. Please try again.' };
    }
  },

  async resetPasswordAsync(email: string, code: string, newPassword: string): Promise<AuthActionResult> {
    const e = norm(email);
    const cleanCode = code.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) {
      return { ok: false, error: 'Please enter a valid email address.' };
    }
    if (!/^\d{6}$/.test(cleanCode)) {
      return { ok: false, error: 'Please enter the 6-digit reset code.' };
    }
    if (newPassword.length < 8 || newPassword.trim().length < 8) {
      return { ok: false, error: 'New password must be at least 8 characters long.' };
    }
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(true),
        body: JSON.stringify({ email: e, code: cleanCode, newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.user) {
        return { ok: false, error: data?.error || 'Could not reset password.' };
      }
      authMutationEpoch += 1;
      authHydrated = true;
      const nextToken = typeof data.sessionToken === 'string' ? data.sessionToken : null;
      setActiveUser(data.user as StoredUser, nextToken);
      await syncCloudOnLogin();
      return {
        ok: true,
        user: data.user as StoredUser,
        message: data.message || 'Password reset complete.',
      };
    } catch {
      return { ok: false, error: 'Unable to reach the server. Please try again.' };
    }
  },

  async logoutAsync(): Promise<void> {
    authMutationEpoch += 1;
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(true),
      });
    } catch {
    }
    authHydrated = true;
    setActiveUser(null, null);
  },

  logout() {
    void storage.logoutAsync();
  },

  getUser(): UserProfile {
    if (!activeAuthUser) return GUEST;
    const extra = read<Partial<UserProfile>>(userKey(BASE.PROFILE_EXTRA), {});
    return {
      ...GUEST,
      emailAlertsEnabled: activeAuthUser.emailAlertsEnabled ?? true,
      smsAlertsEnabled: activeAuthUser.smsAlertsEnabled ?? false,
      ...extra,
      username: activeAuthUser.username,
      email: activeAuthUser.email,
      emailVerified: Boolean(activeAuthUser.emailVerified),
      emailVerifiedAt: activeAuthUser.emailVerifiedAt,
      phone: activeAuthUser.phone ?? extra.phone ?? '',
      telegramChatId: activeAuthUser.telegramChatId ?? extra.telegramChatId ?? '',
    };
  },

  async saveProfileAsync(patch: Partial<UserProfile>): Promise<AuthActionResult> {
    const current = storage.getUser();
    const updated: UserProfile = { ...current, ...patch };
    storage.saveUser(updated);

    if (!activeAuthUser) {
      return { ok: false, error: 'Not signed in.' };
    }

    try {
      const res = await fetch('/api/auth/profile', {
        method: 'PATCH',
        credentials: 'include',
        headers: buildAuthHeaders(true),
        body: JSON.stringify({
          phone: updated.phone,
          telegramChatId: updated.telegramChatId,
          emailAlertsEnabled: updated.emailAlertsEnabled,
          smsAlertsEnabled: updated.smsAlertsEnabled,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.user) {
        return { ok: false, error: data?.error || 'Could not save profile to server.' };
      }
      authMutationEpoch += 1;
      const nextToken = typeof data.sessionToken === 'string' ? data.sessionToken : inMemorySessionToken;
      setActiveUser(data.user as StoredUser, nextToken);
      if (patch.telegramChatId !== undefined) {
        scheduleCloudSync({ telegramChatId: updated.telegramChatId || '' });
        void syncAlertsToServer(storage.getAlerts(), updated.telegramChatId || '').catch(() => {});
      }
      return { ok: true, user: data.user as StoredUser };
    } catch {
      return { ok: true, user: activeAuthUser };
    }
  },

  saveUser(user: UserProfile) {
    if (activeAuthUser) {
      activeAuthUser = {
        ...activeAuthUser,
        phone: user.phone,
        telegramChatId: user.telegramChatId,
        emailAlertsEnabled: user.emailAlertsEnabled,
        smsAlertsEnabled: user.smsAlertsEnabled,
      };
      write(PROFILE_CACHE_KEY, activeAuthUser);
    }
    write(userKey(BASE.PROFILE_EXTRA), {
      twoFactorEnabled: user.twoFactorEnabled,
      emailAlertsEnabled: user.emailAlertsEnabled,
      smsAlertsEnabled: user.smsAlertsEnabled,
      telegramChatId: user.telegramChatId,
      smtpHost: user.smtpHost,
    });
  },

  getLoginHistory(): string[] {
    return activeAuthUser?.logins || [];
  },

  getPortfolio(): PortfolioHolding[] {
    return read(userKey(BASE.PORTFOLIO), []);
  },
  savePortfolio(h: PortfolioHolding[]) {
    write(userKey(BASE.PORTFOLIO), h);
    scheduleCloudSync({ portfolio: h });
  },

  getWatchlist(): WatchlistItem[] {
    return read(userKey(BASE.WATCHLIST), []);
  },
  saveWatchlist(w: WatchlistItem[]) {
    write(userKey(BASE.WATCHLIST), w);
    scheduleCloudSync({ watchlist: w });
  },

  getAlerts(): PriceAlert[] {
    return read(userKey(BASE.ALERTS), []);
  },
  saveAlerts(a: PriceAlert[]) {
    write(userKey(BASE.ALERTS), a);
    if (activeAuthUser?.email) {
      if (alertsSyncTimer) clearTimeout(alertsSyncTimer);
      alertsSyncTimer = setTimeout(() => {
        void syncAlertsToServer(a).catch(() => {});
      }, 250);
    }
  },

  getPaperAccount(): PaperAccount {
    return read(userKey(BASE.PAPER), emptyPaper());
  },
  savePaperAccount(a: PaperAccount) {
    write(userKey(BASE.PAPER), a);
    scheduleCloudSync({ paperAccount: a });
  },

  getJournalTrades(): JournalTrade[] {
    return read(userKey(BASE.JOURNAL), []);
  },
  saveJournalTrades(t: JournalTrade[]) {
    write(userKey(BASE.JOURNAL), t);
    scheduleCloudSync({ journalTrades: t });
  },

  getCustomTrackRecord(): TrackRecordSignal[] {
    return read(userKey(BASE.TRACK_RECORD), []);
  },
  saveCustomTrackRecord(s: TrackRecordSignal[]) {
    write(userKey(BASE.TRACK_RECORD), s);
  },

  getTheme(): 'Light' | 'Dark' {
    try {
      return (localStorage.getItem(THEME_KEY) as 'Light' | 'Dark') || 'Light';
    } catch {
      return 'Light';
    }
  },
  saveTheme(t: 'Light' | 'Dark') {
    try {
      localStorage.setItem(THEME_KEY, t);
    } catch {
    }
  },

  getRecentSearches(): RecentSearchItem[] {
    const raw = read<any[]>(RECENT_SEARCHES_KEY, []);
    return raw
      .map((item) => {
        if (typeof item === 'string') {
          return { symbol: item.toUpperCase(), market: 'NSE' as MarketType };
        }
        return {
          symbol: String(item.symbol || '').toUpperCase(),
          market: (item.market || 'NSE') as MarketType,
          timestamp: typeof item.timestamp === 'number' ? item.timestamp : undefined,
        };
      })
      .filter((item) => item.symbol)
      .slice(0, 12);
  },

  addRecentSearch(symbol: string, market: MarketType = 'NSE'): RecentSearchItem[] {
    const cleanSym = symbol.trim().toUpperCase();
    if (!cleanSym) return storage.getRecentSearches();
    const current = storage.getRecentSearches();
    const filtered = current.filter((item) => item.symbol !== cleanSym);
    const updated: RecentSearchItem[] = [
      { symbol: cleanSym, market, timestamp: Date.now() },
      ...filtered,
    ].slice(0, 12);
    write(RECENT_SEARCHES_KEY, updated);
    return updated;
  },

  removeRecentSearch(symbol: string): RecentSearchItem[] {
    const cleanSym = symbol.trim().toUpperCase();
    const current = storage.getRecentSearches();
    const updated = current.filter((item) => item.symbol !== cleanSym);
    write(RECENT_SEARCHES_KEY, updated);
    return updated;
  },

  clearRecentSearches() {
    removeKey(RECENT_SEARCHES_KEY);
  },
};
