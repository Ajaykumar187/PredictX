import React, { useEffect, useState } from 'react';
import { AUTH_CHANGED_EVENT, storage } from '../utils/storage';
import type { UserProfile } from '../types';
import { DailyEmailCard } from '../components/DailyEmailCard';
import {
  CheckCircle,
  AlertCircle,
  LogOut,
  UserPlus,
  LogIn,
  ShieldCheck,
  Eye,
  EyeOff,
  Loader2,
  KeyRound,
  MailCheck,
  Send,
  ArrowLeft,
} from 'lucide-react';

const inputCls =
  'w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40';
const btnCls =
  'px-5 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 disabled:cursor-not-allowed text-white font-bold text-xs rounded-xl shadow-md transition-all active:scale-[0.98] inline-flex items-center justify-center gap-2 cursor-pointer';

function getHashQueryParams(): URLSearchParams {
  if (typeof window === 'undefined') return new URLSearchParams();
  const hash = window.location.hash || '';
  const qIdx = hash.indexOf('?');
  if (qIdx >= 0) {
    return new URLSearchParams(hash.slice(qIdx + 1));
  }
  return new URLSearchParams(window.location.search || '');
}

function passwordStrengthLabel(password: string): { label: string; color: string; pct: number } {
  if (!password) return { label: 'Minimum 8 characters', color: 'bg-slate-200 dark:bg-slate-700', pct: 0 };
  let score = 0;
  if (password.length >= 8) score += 1;
  if (password.length >= 12) score += 1;
  if (/[A-Za-z]/.test(password) && /[0-9]/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  if (password.length < 8) {
    return { label: `${password.length}/8 characters (too short)`, color: 'bg-rose-500', pct: Math.min(25, password.length * 3) };
  }
  if (score <= 2) return { label: 'Fair password', color: 'bg-amber-500', pct: 55 };
  if (score === 3) return { label: 'Good password', color: 'bg-blue-500', pct: 80 };
  return { label: 'Strong password', color: 'bg-emerald-500', pct: 100 };
}

interface AuthCardProps {
  onSuccess: (message: string) => void;
}

const AuthCard: React.FC<AuthCardProps> = ({ onSuccess }) => {
  const initialParams = getHashQueryParams();
  const initialResetCode = initialParams.get('resetCode') || '';
  const initialResetEmail = initialParams.get('resetEmail') || '';

  const [mode, setMode] = useState<'register' | 'login' | 'forgot'>(initialResetCode ? 'forgot' : 'register');
  const [forgotStep, setForgotStep] = useState<'request' | 'reset'>(initialResetCode ? 'reset' : 'request');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState(initialResetEmail);
  const [password, setPassword] = useState('');
  const [resetCode, setResetCode] = useState(initialResetCode);
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const strength = passwordStrengthLabel(mode === 'forgot' ? newPassword : password);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setInfoMsg(null);
    setBusy(true);

    if (mode === 'forgot') {
      if (forgotStep === 'request') {
        const res = await storage.forgotPasswordAsync(email);
        setBusy(false);
        if (!res.ok) {
          setError(res.error || 'Could not start password reset.');
          return;
        }
        setForgotStep('reset');
        setInfoMsg(
          res.emailConfigured
            ? res.message || 'Check your email for the 6-digit reset code.'
            : 'Reset code generated. If email delivery is not configured on this server, check server logs or contact the administrator.'
        );
        return;
      }

      const res = await storage.resetPasswordAsync(email, resetCode, newPassword);
      setBusy(false);
      if (!res.ok) {
        setError(res.error || 'Could not reset password.');
        return;
      }
      onSuccess(res.message || 'Password updated! You are now signed in.');
      return;
    }

    const r =
      mode === 'register'
        ? await storage.registerAsync(username, email, password)
        : await storage.loginAsync(email, password);

    setBusy(false);

    if (!r.ok) {
      setError(r.error || 'Something went wrong.');
      return;
    }

    if (mode === 'register') {
      onSuccess(
        r.emailSent
          ? 'Account created! A 6-digit email verification code has been sent to your inbox.'
          : 'Account created! Verify your email below whenever you are ready.'
      );
    } else {
      onSuccess('Welcome back! Your permanent session is active.');
    }
  };

  return (
    <div className="max-w-md mx-auto bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
      {mode !== 'forgot' ? (
        <div className="flex gap-2">
          {(['register', 'login'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMode(m);
                setError(null);
                setInfoMsg(null);
              }}
              className={`flex-1 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                mode === m
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {m === 'register' ? 'Register' : 'Login'}
            </button>
          ))}
        </div>
      ) : (
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
              setInfoMsg(null);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-blue-600 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Login
          </button>
          <span className="text-[11px] font-bold uppercase tracking-wide text-blue-600 dark:text-blue-400">
            Password Recovery
          </span>
        </div>
      )}

      <p className="text-xs text-slate-500 dark:text-slate-400">
        {mode === 'register'
          ? 'Create your permanent PredictX account with a strong password (minimum 8 characters).'
          : mode === 'login'
            ? 'Sign in with your registered email and password.'
            : forgotStep === 'request'
              ? 'Enter your registered email address and we will send a 6-digit password reset code.'
              : 'Enter the 6-digit reset code from your email and choose a new password (min 8 characters).'}
      </p>

      <form onSubmit={submit} className="space-y-3">
        {mode === 'register' && (
          <div>
            <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">
              Username
            </label>
            <input
              className={inputCls}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. ajay_trader"
              autoComplete="username"
              required
            />
          </div>
        )}

        <div>
          <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">
            Email
          </label>
          <input
            type="email"
            className={inputCls}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            required
          />
        </div>

        {mode === 'forgot' && forgotStep === 'reset' && (
          <>
            <div>
              <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">
                6-Digit Reset Code
              </label>
              <input
                type="text"
                inputMode="numeric"
                pattern="\d{6}"
                maxLength={6}
                className={inputCls + ' tracking-[0.25em] text-center font-mono'}
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                required
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">
                New Password (min 8 chars)
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  className={inputCls + ' pr-10'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  autoComplete="new-password"
                  minLength={8}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {newPassword && (
                <div className="mt-1.5 space-y-1">
                  <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div className={`h-full transition-all ${strength.color}`} style={{ width: `${strength.pct}%` }} />
                  </div>
                  <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">{strength.label}</p>
                </div>
              )}
            </div>
          </>
        )}

        {mode !== 'forgot' && (
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Password
              </label>
              {mode === 'login' && (
                <button
                  type="button"
                  onClick={() => {
                    setMode('forgot');
                    setForgotStep('request');
                    setError(null);
                    setInfoMsg(null);
                  }}
                  className="text-[11px] font-bold text-blue-600 hover:text-blue-700 dark:text-blue-400 cursor-pointer"
                >
                  Forgot password?
                </button>
              )}
            </div>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                className={inputCls + ' pr-10'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Enter your password'}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                minLength={mode === 'register' ? 8 : 1}
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {mode === 'register' && password && (
              <div className="mt-1.5 space-y-1">
                <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div className={`h-full transition-all ${strength.color}`} style={{ width: `${strength.pct}%` }} />
                </div>
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">{strength.label}</p>
              </div>
            )}
          </div>
        )}

        {infoMsg && (
          <div className="p-2.5 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-xs text-blue-700 dark:text-blue-300 flex items-center gap-2">
            <CheckCircle className="w-4 h-4 flex-shrink-0" /> <span>{infoMsg}</span>
          </div>
        )}

        {error && (
          <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" /> <span>{error}</span>
          </div>
        )}

        <button type="submit" disabled={busy} className={btnCls + ' w-full'}>
          {busy ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              {mode === 'register'
                ? 'Creating Account...'
                : mode === 'login'
                  ? 'Signing In...'
                  : forgotStep === 'request'
                    ? 'Sending Code...'
                    : 'Updating Password...'}
            </>
          ) : mode === 'register' ? (
            <>
              <UserPlus className="w-4 h-4" /> Create Account & Stay Signed In
            </>
          ) : mode === 'login' ? (
            <>
              <LogIn className="w-4 h-4" /> Login
            </>
          ) : forgotStep === 'request' ? (
            <>
              <Send className="w-4 h-4" /> Send 6-Digit Reset Code
            </>
          ) : (
            <>
              <KeyRound className="w-4 h-4" /> Reset Password & Sign In
            </>
          )}
        </button>

        {mode === 'forgot' && (
          <div className="text-center">
            <button
              type="button"
              onClick={() => {
                setForgotStep((s) => (s === 'request' ? 'reset' : 'request'));
                setError(null);
              }}
              className="text-[11px] font-semibold text-slate-500 hover:text-blue-600 dark:text-slate-400 cursor-pointer"
            >
              {forgotStep === 'request' ? 'Already have a 6-digit code? Enter it here' : 'Request a fresh reset code'}
            </button>
          </div>
        )}
      </form>

      <div className="flex items-start gap-2 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/60 p-3 text-[11px] text-emerald-800 dark:text-emerald-300">
        <ShieldCheck className="w-4 h-4 flex-shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
        <span>
          Your account is saved on the server with a persistent session cookie — refreshing or reopening the app will keep you signed in automatically.
        </span>
      </div>
    </div>
  );
};

export const AccountPage: React.FC = () => {
  const [loggedIn, setLoggedIn] = useState<boolean>(() => storage.isLoggedIn());
  const [checkingSession, setCheckingSession] = useState<boolean>(() => !storage.isAuthHydrated());
  const [user, setUser] = useState<UserProfile>(() => storage.getUser());
  const [history, setHistory] = useState<string[]>(() => storage.getLoginHistory());
  const [tab, setTab] = useState<'Profile' | 'Notifications' | 'Activity'>('Profile');
  const [phone, setPhone] = useState(user.phone);
  const [tgChatId, setTgChatId] = useState(user.telegramChatId || '');
  const [emailOn, setEmailOn] = useState(user.emailAlertsEnabled);
  const [smsOn, setSmsOn] = useState(user.smsAlertsEnabled);
  const [verifyCode, setVerifyCode] = useState(() => getHashQueryParams().get('verifyCode') || '');
  const [verifying, setVerifying] = useState(false);
  const [resendingCode, setResendingCode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [verifyDeliveryWarn, setVerifyDeliveryWarn] = useState<string | null>(null);

  const syncFromStorage = () => {
    const isNowLoggedIn = storage.isLoggedIn();
    const u = storage.getUser();
    setLoggedIn(isNowLoggedIn);
    setUser(u);
    setPhone(u.phone);
    setTgChatId(u.telegramChatId || '');
    setEmailOn(u.emailAlertsEnabled);
    setSmsOn(u.smsAlertsEnabled);
    setHistory(storage.getLoginHistory());
  };

  useEffect(() => {
    let active = true;
    const onAuthChanged = () => {
      if (!active) return;
      syncFromStorage();
      setCheckingSession(false);
    };
    window.addEventListener(AUTH_CHANGED_EVENT, onAuthChanged);

    if (!storage.isAuthHydrated()) {
      storage.hydrateSession().finally(() => {
        if (!active) return;
        syncFromStorage();
        setCheckingSession(false);
      });
    } else {
      syncFromStorage();
      setCheckingSession(false);
    }

    return () => {
      active = false;
      window.removeEventListener(AUTH_CHANGED_EVENT, onAuthChanged);
    };
  }, []);

  if (checkingSession && !loggedIn) {
    return (
      <div className="max-w-md mx-auto bg-white dark:bg-slate-900 p-8 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center justify-center gap-3 text-xs font-semibold text-slate-500 dark:text-slate-400">
        <Loader2 className="w-4 h-4 animate-spin text-blue-600" /> Restoring your session...
      </div>
    );
  }

  if (!loggedIn) {
    return (
      <AuthCard
        onSuccess={(welcomeText) => {
          syncFromStorage();
          setTab('Profile');
          setErrMsg(null);
          setMsg(welcomeText);
        }}
      />
    );
  }

  const save = async (patch: Partial<UserProfile>, text: string) => {
    setSaving(true);
    setErrMsg(null);
    setMsg(null);
    const res = await storage.saveProfileAsync(patch);
    setSaving(false);
    if (!res.ok) {
      setErrMsg(res.error || 'Failed to update profile.');
      return;
    }
    syncFromStorage();
    setMsg(text);
  };

  const handleVerifyEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (verifying) return;
    setVerifying(true);
    setErrMsg(null);
    setMsg(null);
    const res = await storage.verifyEmailAsync(verifyCode, user.email);
    setVerifying(false);
    if (!res.ok) {
      setErrMsg(res.error || 'Could not verify email.');
      return;
    }
    setVerifyCode('');
    syncFromStorage();
    setMsg(res.message || 'Your email address is now verified!');
  };

  const handleResendVerification = async () => {
    if (resendingCode) return;
    setResendingCode(true);
    setErrMsg(null);
    setMsg(null);
    setVerifyDeliveryWarn(null);
    const res = await storage.resendVerificationAsync(user.email);
    setResendingCode(false);
    if (!res.ok) {
      setErrMsg(res.error || 'Could not resend verification code.');
      return;
    }
    if (res.user?.emailVerified) {
      syncFromStorage();
      setMsg(res.message || 'Your email is already verified.');
      return;
    }
    if (res.emailSent) {
      setMsg(res.message || `Verification code sent to ${user.email}. Please check your inbox and spam folder.`);
      return;
    }
    const warning =
      res.message ||
      (res.emailConfigured
        ? 'Could not deliver the verification email right now. Please try again.'
        : 'Email delivery is not configured on this server yet (set SMTP_USER and SMTP_PASS for Gmail/SMTP, or RESEND_API_KEY and RESEND_FROM for Resend).');
    setVerifyDeliveryWarn(warning);
    setErrMsg(warning);
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    await storage.logoutAsync();
    setLoggingOut(false);
    setMsg(null);
    setErrMsg(null);
    syncFromStorage();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {(['Profile', 'Notifications', 'Activity'] as const).map((t) => (
          <button
            key={t}
            onClick={() => {
              setTab(t);
              setMsg(null);
              setErrMsg(null);
            }}
            className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
              tab === t
                ? 'bg-blue-600 text-white shadow-md'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            {t === 'Profile' && 'Profile'}
            {t === 'Notifications' && 'Notifications'}
            {t === 'Activity' && 'Login Activity'}
          </button>
        ))}

        <div className="ml-auto flex items-center gap-2">
          <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
            <ShieldCheck className="w-3.5 h-3.5" /> Permanently Signed In
          </span>
          <button
            onClick={handleLogout}
            disabled={loggingOut}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-50 dark:bg-rose-950/40 text-rose-600 border border-rose-200 dark:border-rose-900 inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {loggingOut ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LogOut className="w-3.5 h-3.5" />}
            Logout
          </button>
        </div>
      </div>

      {msg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle className="w-4 h-4 text-emerald-600 flex-shrink-0" /> <span>{msg}</span>
        </div>
      )}

      {errMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" /> <span>{errMsg}</span>
        </div>
      )}

      {!user.emailVerified && (
        <form
          onSubmit={handleVerifyEmail}
          className="bg-amber-50/70 dark:bg-amber-950/20 p-5 rounded-2xl border border-amber-200 dark:border-amber-900/60 space-y-3 max-w-md"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                <MailCheck className="w-4 h-4 text-amber-600" /> Verify your email address
              </h3>
              <p className="text-xs text-amber-800/80 dark:text-amber-300/80 mt-0.5">
                {verifyDeliveryWarn
                  ? `Verification email could not be sent to ${user.email} yet.`
                  : <>Enter the 6-digit code sent to <span className="font-semibold">{user.email}</span>.</>}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              inputMode="numeric"
              pattern="\d{6}"
              maxLength={6}
              value={verifyCode}
              onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="6-digit code"
              className={
                inputCls +
                ' max-w-[160px] text-center font-mono tracking-[0.2em] placeholder:tracking-normal placeholder:font-sans placeholder:font-medium'
              }
              required
            />
            <button type="submit" disabled={verifying} className={btnCls}>
              {verifying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Verify Email'}
            </button>
            <button
              type="button"
              disabled={resendingCode}
              onClick={handleResendVerification}
              className="px-3.5 py-2.5 rounded-xl text-xs font-bold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer disabled:opacity-60"
            >
              {resendingCode ? 'Sending...' : 'Resend'}
            </button>
          </div>
        </form>
      )}

      {tab === 'Profile' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save({ phone }, 'Profile updated.');
          }}
          className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4 max-w-md"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Profile Details</h3>
            {user.emailVerified ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                <MailCheck className="w-3.5 h-3.5" /> Email Verified
              </span>
            ) : (
              <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">Email Unverified</span>
            )}
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-500 block mb-1">Username</label>
            <input disabled value={user.username} className={inputCls + ' opacity-70 cursor-not-allowed'} />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-500 block mb-1">Email</label>
            <input disabled value={user.email} className={inputCls + ' opacity-70 cursor-not-allowed'} />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-500 block mb-1">Mobile (optional)</label>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} placeholder="+91 ..." />
          </div>
          <button type="submit" disabled={saving} className={btnCls}>
            {saving ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Saving...</> : 'Save'}
          </button>
        </form>
      )}

      {tab === 'Notifications' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save(
              { emailAlertsEnabled: emailOn, smsAlertsEnabled: smsOn, telegramChatId: tgChatId.trim() },
              'Notification preferences saved.'
            );
          }}
          className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4 max-w-md"
        >
          <h3 className="text-base font-bold text-slate-900 dark:text-white">Alert Preferences</h3>
          <label className="flex items-center gap-3 text-xs font-bold">
            <input type="checkbox" checked={emailOn} onChange={(e) => setEmailOn(e.target.checked)} /> Email alerts (
            {user.email})
          </label>
          <label className="flex items-center gap-3 text-xs font-bold">
            <input type="checkbox" checked={smsOn} onChange={(e) => setSmsOn(e.target.checked)} /> SMS alerts
          </label>
          <div>
            <label className="text-xs font-semibold text-slate-500 block mb-1">
              Telegram Chat ID (for background bot alerts)
            </label>
            <input
              value={tgChatId}
              onChange={(e) => setTgChatId(e.target.value)}
              className={inputCls}
              placeholder="e.g. 123456789"
            />
            <p className="text-[11px] text-slate-400 mt-1">
              Message <span className="font-semibold">@userinfobot</span> on Telegram to get your Chat ID, and send /start to your PredictX bot.
            </p>
          </div>
          <button type="submit" disabled={saving} className={btnCls}>
            {saving ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Saving...</> : 'Save'}
          </button>
        </form>
      )}

      {tab === 'Notifications' && (
        <div className="max-w-md">
          <DailyEmailCard />
        </div>
      )}

      {tab === 'Activity' && (
        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">Recent Logins</h3>
          {history.length === 0 ? (
            <p className="text-xs text-slate-500">No login events recorded yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {history.map((h, i) => (
                <li key={i} className="py-2.5 font-semibold">
                  {new Date(h).toLocaleString()}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
