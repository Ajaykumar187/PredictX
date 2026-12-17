const env = (key: string): string => (process.env[key] || '').trim();

export function isEmailDeliveryConfigured(): boolean {
  return !!(env('RESEND_API_KEY') && env('RESEND_FROM'));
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
  error?: string;
}

export async function sendTransactionalEmail(input: SendEmailInput): Promise<SendEmailResult> {
  if (!isEmailDeliveryConfigured()) {
    return {
      ok: false,
      configured: false,
      error: 'Email delivery is not configured (missing RESEND_API_KEY or RESEND_FROM).',
    };
  }

  try {
    const endpoint = env('RESEND_API_URL') || 'https://api.resend.com/emails';
    const res = await fetch(endpoint, {
      method: 'POST',
      signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: `Bearer ${env('RESEND_API_KEY')}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env('RESEND_FROM'),
        to: [input.to],
        subject: input.subject,
        html: input.html,
        ...(input.text ? { text: input.text } : {}),
      }),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      return {
        ok: false,
        configured: true,
        error: `Email provider returned HTTP ${res.status}${detail ? `: ${detail.slice(0, 180)}` : ''}`,
      };
    }

    return { ok: true, configured: true };
  } catch (err: any) {
    return {
      ok: false,
      configured: true,
      error: err?.message || 'Failed to deliver email.',
    };
  }
}

export function escapeHtml(raw: string): string {
  return raw.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
