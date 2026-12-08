import tls from 'tls';
import nodemailer from 'nodemailer';
import type SMTPTransport from 'nodemailer/lib/smtp-transport';
import {
  MAIL_FROM_ADDRESS,
  MAIL_FROM_NAME,
  SMTP_HOST,
  SMTP_PASS,
  SMTP_PORT,
  SMTP_SECURE,
  SMTP_USER,
} from '../config/env';

interface SafeSmtpErrorInfo {
  code: string;
  responseCode?: number;
  command?: string;
  message: string;
}

export function extractSafeSmtpError(err: unknown): SafeSmtpErrorInfo {
  const e = err as {
    code?: unknown;
    responseCode?: unknown;
    command?: unknown;
    message?: unknown;
  };
  return {
    code: typeof e?.code === 'string' && e.code ? e.code : 'SMTP_ERROR',
    responseCode: typeof e?.responseCode === 'number' ? e.responseCode : undefined,
    command: typeof e?.command === 'string' ? e.command : undefined,
    message: typeof e?.message === 'string' ? e.message : 'Unknown SMTP error',
  };
}

function isConnectionOrTimeoutError(err: unknown): boolean {
  const info = extractSafeSmtpError(err);
  const connCodes = new Set(['ETIMEDOUT', 'ESOCKET', 'ECONNREFUSED', 'ECONNRESET', 'ENETUNREACH', 'EHOSTUNREACH']);
  return connCodes.has(info.code) || /timeout|timed out|socket|connect/i.test(info.message);
}

function getTrustedCaCertificates(): string[] | undefined {
  const tlsWithSystem = tls as unknown as {
    getCACertificates?: (type?: 'default' | 'system' | 'bundled' | 'extra') => string[];
  };
  if (typeof tlsWithSystem.getCACertificates !== 'function') {
    return undefined;
  }
  try {
    const defaultCas = tlsWithSystem.getCACertificates('default');
    const systemCas = tlsWithSystem.getCACertificates('system');
    return Array.from(new Set([...defaultCas, ...systemCas]));
  } catch {
    return undefined;
  }
}

function createTransport(overrides?: { port?: number; secure?: boolean; family?: 4 | 6 }) {
  if (!SMTP_HOST) {
    throw new Error('SMTP_HOST is not configured in .env');
  }

  const ca = getTrustedCaCertificates();

  const options: SMTPTransport.Options & { family?: number } = {
    host: SMTP_HOST,
    port: overrides?.port ?? SMTP_PORT,
    secure: overrides?.secure ?? SMTP_SECURE,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    tls: ca ? { ca, minVersion: 'TLSv1.2' } : { minVersion: 'TLSv1.2' },
    auth: SMTP_USER
      ? {
          user: SMTP_USER,
          pass: SMTP_PASS,
        }
      : undefined,
  };

  if (overrides?.family) {
    options.family = overrides.family;
  }

  return nodemailer.createTransport(options);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function sendVerificationEmail(params: {
  to: string;
  fullName: string;
  code: string;
}): Promise<void> {
  const safeName = escapeHtml(params.fullName);
  const safeCode = escapeHtml(params.code);
  const fromAddress = MAIL_FROM_ADDRESS || SMTP_USER || 'no-reply@meshly.local';
  const subject = `${params.code} is your Meshly verification code`;

  const text = [
    `Hi ${params.fullName},`,
    '',
    'Welcome to Meshly — Bring what matters together.',
    '',
    `Your verification code is: ${params.code}`,
    '',
    'This code expires in 10 minutes.',
    "If you didn't request this, ignore this email.",
  ].join('\n');

  const html = `
<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#18181b;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e4e4e7;">
            <tr>
              <td style="background:#2B2B2B;padding:24px 28px;text-align:left;">
                <div style="font-size:22px;font-weight:800;color:#ffffff;letter-spacing:-0.3px;">Meshly</div>
                <div style="font-size:13px;color:#a1a1aa;margin-top:4px;">Bring what matters together.</div>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;">
                <p style="margin:0 0 12px;font-size:15px;line-height:1.5;">Hi ${safeName},</p>
                <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#52525b;">
                  Enter the 6-digit verification code below to finish creating your Meshly account:
                </p>
                <div style="background:#f0fdfa;border:1px solid #99f6e4;border-radius:12px;padding:18px;text-align:center;margin:0 0 20px;">
                  <span style="font-family:monospace;font-size:32px;font-weight:800;letter-spacing:8px;color:#1F7A7A;">${safeCode}</span>
                </div>
                <p style="margin:0 0 12px;font-size:13px;line-height:1.5;color:#52525b;">
                  This code expires in <strong>10 minutes</strong>.
                </p>
                <p style="margin:0;font-size:12px;line-height:1.5;color:#71717a;">
                  If you didn't request this, ignore this email.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>
  `.trim();

  const mailOptions = {
    from: `"${MAIL_FROM_NAME}" <${fromAddress}>`,
    to: params.to,
    subject,
    text,
    html,
  };

  try {
    const transporter = createTransport();
    await transporter.sendMail(mailOptions);
  } catch (err) {
    const info = extractSafeSmtpError(err);
    console.error(
      `[EmailService] Primary SMTP send failed (code=${info.code}${info.responseCode ? `, responseCode=${info.responseCode}` : ''}): ${info.message}`
    );

    if (isConnectionOrTimeoutError(err) && SMTP_HOST !== '127.0.0.1') {
      console.warn('[EmailService] Retrying SMTP over port 465 (secure=true, IPv4)...');
      try {
        const fallbackTransporter = createTransport({ port: 465, secure: true, family: 4 });
        await fallbackTransporter.sendMail(mailOptions);
        console.log('[EmailService] Fallback SMTP send (port 465, secure=true, IPv4) succeeded.');
        return;
      } catch (fallbackErr) {
        const fbInfo = extractSafeSmtpError(fallbackErr);
        console.error(
          `[EmailService] Fallback SMTP send failed (code=${fbInfo.code}${fbInfo.responseCode ? `, responseCode=${fbInfo.responseCode}` : ''}): ${fbInfo.message}`
        );
        throw fallbackErr;
      }
    }

    throw err;
  }
}

export async function verifyAndSendTestEmail(recipient: string): Promise<{
  messageId: string;
  usedFallback?: string;
}> {
  const fromAddress = MAIL_FROM_ADDRESS || SMTP_USER || 'no-reply@meshly.local';
  const mailOptions = {
    from: `"${MAIL_FROM_NAME}" <${fromAddress}>`,
    to: recipient,
    subject: 'Meshly SMTP Test Email',
    text: 'Meshly SMTP connection verified! Bring what matters together.',
    html: '<p><strong>Meshly SMTP connection verified!</strong></p><p>Bring what matters together.</p>',
  };

  try {
    const transporter = createTransport();
    await transporter.verify();
    const info = await transporter.sendMail(mailOptions);
    return { messageId: info.messageId };
  } catch (err) {
    if (isConnectionOrTimeoutError(err) && SMTP_HOST !== '127.0.0.1') {
      const firstInfo = extractSafeSmtpError(err);
      console.warn(
        `Primary SMTP failed (${firstInfo.code}: ${firstInfo.message}). Trying port 465 with secure=true and IPv4...`
      );
      const fallback = createTransport({ port: 465, secure: true, family: 4 });
      await fallback.verify();
      const info = await fallback.sendMail(mailOptions);
      return { messageId: info.messageId, usedFallback: 'port=465, secure=true, family=4 (IPv4)' };
    }
    throw err;
  }
}
