import { describe, it, expect, afterEach, vi } from 'vitest';
import nodemailer from 'nodemailer';
import {
  formatEmailProviderError,
  formatSmtpError,
  getEmailDeliveryChannel,
  getEmailDeliveryProvider,
  isEmailDeliveryConfigured,
  sendTransactionalEmail,
} from '../src/server/mailer';

const SMTP_KEYS = [
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_SECURE',
  'SMTP_USER',
  'SMTP_PASS',
  'SMTP_FROM',
  'RESEND_API_KEY',
  'RESEND_FROM',
  'RESEND_API_URL',
];

afterEach(() => {
  vi.restoreAllMocks();
  for (const k of SMTP_KEYS) {
    delete process.env[k];
  }
});

describe('mailer (Gmail/SMTP + Resend)', () => {
  it('prefers SMTP over Resend when SMTP_USER and SMTP_PASS are configured', () => {
    expect(isEmailDeliveryConfigured()).toBe(false);
    expect(getEmailDeliveryProvider()).toBeNull();
    expect(getEmailDeliveryChannel()).toBeNull();

    process.env.RESEND_API_KEY = 're_test';
    process.env.RESEND_FROM = 'PredictX <onboarding@resend.dev>';
    expect(getEmailDeliveryProvider()).toBe('resend');
    expect(getEmailDeliveryChannel()).toBe('resend');

    process.env.SMTP_USER = 'owner@gmail.com';
    process.env.SMTP_PASS = 'abcd efgh ijkl mnop';
    expect(getEmailDeliveryProvider()).toBe('smtp');
    expect(getEmailDeliveryChannel()).toBe('gmail');
    expect(isEmailDeliveryConfigured()).toBe(true);

    process.env.SMTP_HOST = 'smtp.mailprovider.example';
    expect(getEmailDeliveryChannel()).toBe('smtp');
  });

  it('sends via Gmail SMTP defaults and strips spaces from App Password', async () => {
    process.env.SMTP_USER = 'owner@gmail.com';
    process.env.SMTP_PASS = 'abcd efgh ijkl mnop';

    const sendMail = vi.fn().mockResolvedValue({ messageId: 'msg-1' });
    const createTransport = vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail } as any);

    const result = await sendTransactionalEmail({
      to: 'recipient@example.com',
      subject: 'Your PredictX Verification Code',
      html: '<p>123456</p>',
      text: '123456',
    });

    expect(result).toEqual({ ok: true, configured: true, provider: 'smtp' });
    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'smtp.gmail.com',
        port: 465,
        secure: true,
        auth: {
          user: 'owner@gmail.com',
          pass: 'abcdefghijklmnop',
        },
      })
    );
    expect(sendMail).toHaveBeenCalledWith({
      from: 'PredictX <owner@gmail.com>',
      to: 'recipient@example.com',
      subject: 'Your PredictX Verification Code',
      html: '<p>123456</p>',
      text: '123456',
    });
  });

  it('formats SMTP auth errors safely without leaking credentials or email addresses', () => {
    const msg = formatSmtpError({
      code: 'EAUTH',
      responseCode: 535,
      message: 'Invalid login: 535-5.7.8 Username and Password not accepted for owner@gmail.com secretpass',
    });
    expect(msg).toMatch(/App Password/i);
    expect(msg).not.toContain('owner@gmail.com');
    expect(msg).not.toContain('secretpass');
  });

  it('rejects CRLF header injection before attempting delivery', async () => {
    process.env.SMTP_USER = 'owner@gmail.com';
    process.env.SMTP_PASS = 'abcdefghijklmnop';
    const createTransport = vi.spyOn(nodemailer, 'createTransport');

    const result = await sendTransactionalEmail({
      to: 'victim@example.com\r\nBcc: attacker@example.com',
      subject: 'Hello',
      html: '<p>Hi</p>',
    });

    expect(result.ok).toBe(false);
    expect(createTransport).not.toHaveBeenCalled();
  });

  it('suggests both domain verification and Gmail/SMTP on Resend test-mode restriction', () => {
    const formatted = formatEmailProviderError(
      403,
      JSON.stringify({
        message:
          'You can only send testing emails to your own email address (private@example.com). To send emails to other recipients, please verify a domain at resend.com/domains.',
      })
    );
    expect(formatted.errorCode).toBe('sandbox_restricted');
    expect(formatted.message).toMatch(/resend\.com\/domains/i);
    expect(formatted.message).toMatch(/SMTP_USER/);
    expect(formatted.message).toMatch(/SMTP_PASS/);
    expect(formatted.message).not.toContain('private@example.com');
  });
});
