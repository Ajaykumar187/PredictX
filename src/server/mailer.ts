import nodemailer from 'nodemailer';

const env = (key: string): string => (process.env[key] || '').trim();

export type EmailDeliveryProvider = 'smtp' | 'resend';
export type EmailDeliveryChannel = 'gmail' | 'smtp' | 'resend';

function getSmtpConfig(): {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
} | null {
  const user = env('SMTP_USER');
  const rawPass = env('SMTP_PASS');
  if (!user || !rawPass) return null;
  const host = env('SMTP_HOST') || 'smtp.gmail.com';
  const parsedPort = Number(env('SMTP_PORT'));
  const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 465;
  const secureEnv = env('SMTP_SECURE').toLowerCase();
  const secure = secureEnv === 'true' ? true : secureEnv === 'false' ? false : port === 465;
  const pass = host.toLowerCase().includes('gmail') ? rawPass.replace(/\s+/g, '') : rawPass;
  const from = env('SMTP_FROM') || `PredictX <${user}>`;
  return { host, port, secure, user, pass, from };
}

function getResendConfig(): { apiKey: string; from: string; endpoint: string } | null {
  const apiKey = env('RESEND_API_KEY');
  const from = env('RESEND_FROM');
  if (!apiKey || !from) return null;
  return {
    apiKey,
    from,
    endpoint: env('RESEND_API_URL') || 'https://api.resend.com/emails',
  };
}

export function getEmailDeliveryProvider(): EmailDeliveryProvider | null {
  if (getSmtpConfig()) return 'smtp';
  if (getResendConfig()) return 'resend';
  return null;
}

export function getEmailDeliveryChannel(): EmailDeliveryChannel | null {
  const smtp = getSmtpConfig();
  if (smtp) {
    return smtp.host.toLowerCase().includes('gmail') ? 'gmail' : 'smtp';
  }
  if (getResendConfig()) return 'resend';
  return null;
}

export function isEmailDeliveryConfigured(): boolean {
  return getEmailDeliveryProvider() !== null;
}

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

export interface SendEmailResult {
  ok: boolean;
  configured: boolean;
  provider?: EmailDeliveryProvider;
  errorCode?: 'not_configured' | 'sandbox_restricted' | 'provider_error';
  error?: string;
}

function redactEmails(text: string): string {
  return text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted]');
}

export function formatEmailProviderError(
  status: number,
  rawBody: string
): { errorCode: 'sandbox_restricted' | 'provider_error'; message: string } {
  let providerMessage = '';
  const trimmed = rawBody.trim();
  if (trimmed) {
    try {
      const parsed = JSON.parse(trimmed) as { message?: unknown; error?: unknown };
      if (typeof parsed?.message === 'string') providerMessage = parsed.message;
      else if (typeof parsed?.error === 'string') providerMessage = parsed.error;
    } catch {
      providerMessage = trimmed;
    }
  }

  const normalized = providerMessage.toLowerCase();
  if (
    status === 403 &&
    (normalized.includes('only send testing emails') ||
      (normalized.includes('verify a domain') && normalized.includes('resend.com')))
  ) {
    return {
      errorCode: 'sandbox_restricted',
      message:
        'Resend is in test mode and can only send emails to the Resend account owner. Verify a domain at resend.com/domains and update RESEND_FROM, or configure SMTP_USER and SMTP_PASS (e.g. a Gmail App Password).',
    };
  }

  if (status === 401 || (status === 403 && normalized.includes('api key'))) {
    return {
      errorCode: 'provider_error',
      message: 'Email provider authentication failed. Please check RESEND_API_KEY on the server.',
    };
  }

  if (providerMessage) {
    const clean = redactEmails(providerMessage).replace(/\s+/g, ' ').trim().slice(0, 180);
    return {
      errorCode: 'provider_error',
      message: `Email delivery failed (HTTP ${status}): ${clean}`,
    };
  }

  return {
    errorCode: 'provider_error',
    message: `Email provider returned HTTP ${status}. Please try again shortly.`,
  };
}

export function formatSmtpError(err: unknown): string {
  const rec = (err && typeof err === 'object' ? err : {}) as {
    code?: unknown;
    responseCode?: unknown;
    message?: unknown;
  };
  const code = String(rec.code || '').toUpperCase();
  const responseCode = Number(rec.responseCode || 0);
  const message = String(rec.message || '').toLowerCase();

  if (
    code === 'EAUTH' ||
    responseCode === 535 ||
    responseCode === 534 ||
    message.includes('invalid login') ||
    message.includes('username and password not accepted') ||
    message.includes('authentication failed')
  ) {
    return 'SMTP authentication failed. Check SMTP_USER and SMTP_PASS on the server (for Gmail, enable 2-Step Verification and use a 16-character App Password).';
  }

  if (
    code === 'ECONNECTION' ||
    code === 'ETIMEDOUT' ||
    code === 'ESOCKET' ||
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND'
  ) {
    return 'Could not connect to the SMTP email server. Check SMTP_HOST and SMTP_PORT on the server.';
  }

  return 'Could not send email via SMTP right now. Please try again shortly.';
}

function hasHeaderInjection(value: string): boolean {
  return /[\r\n]/.test(value);
}

export async function sendTransactionalEmail(input: SendEmailInput): Promise<SendEmailResult> {
  if (hasHeaderInjection(input.to) || hasHeaderInjection(input.subject)) {
    return {
      ok: false,
      configured: isEmailDeliveryConfigured(),
      errorCode: 'provider_error',
      error: 'Invalid email header characters.',
    };
  }

  const smtp = getSmtpConfig();
  if (smtp) {
    try {
      const transporter = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.secure,
        auth: {
          user: smtp.user,
          pass: smtp.pass,
        },
        connectionTimeout: 8000,
        greetingTimeout: 8000,
        socketTimeout: 10000,
      });

      await transporter.sendMail({
        from: smtp.from,
        to: input.to.trim(),
        subject: input.subject,
        html: input.html,
        ...(input.text ? { text: input.text } : {}),
      });

      return { ok: true, configured: true, provider: 'smtp' };
    } catch (err) {
      return {
        ok: false,
        configured: true,
        provider: 'smtp',
        errorCode: 'provider_error',
        error: formatSmtpError(err),
      };
    }
  }

  const resend = getResendConfig();
  if (!resend) {
    return {
      ok: false,
      configured: false,
      errorCode: 'not_configured',
      error:
        'Email delivery is not configured (set SMTP_USER and SMTP_PASS for Gmail/SMTP, or RESEND_API_KEY and RESEND_FROM for Resend).',
    };
  }

  try {
    const res = await fetch(resend.endpoint, {
      method: 'POST',
      signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: `Bearer ${resend.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: resend.from,
        to: [input.to.trim()],
        subject: input.subject,
        html: input.html,
        ...(input.text ? { text: input.text } : {}),
      }),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      const formatted = formatEmailProviderError(res.status, detail);
      return {
        ok: false,
        configured: true,
        provider: 'resend',
        errorCode: formatted.errorCode,
        error: formatted.message,
      };
    }

    return { ok: true, configured: true, provider: 'resend' };
  } catch (err: any) {
    return {
      ok: false,
      configured: true,
      provider: 'resend',
      errorCode: 'provider_error',
      error: err?.message ? redactEmails(String(err.message)) : 'Failed to deliver email.',
    };
  }
}

export function escapeHtml(raw: string): string {
  return raw.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
