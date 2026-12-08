import nodemailer from 'nodemailer';
import {
  MAIL_FROM_ADDRESS,
  MAIL_FROM_NAME,
  SMTP_HOST,
  SMTP_PASS,
  SMTP_PORT,
  SMTP_SECURE,
  SMTP_USER,
} from '../config/env';

function createTransport() {
  if (!SMTP_HOST) {
    throw new Error('SMTP_HOST is not configured in .env');
  }

  return nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_SECURE,
    auth: SMTP_USER
      ? {
          user: SMTP_USER,
          pass: SMTP_PASS,
        }
      : undefined,
  });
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
  const transporter = createTransport();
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

  await transporter.sendMail({
    from: `"${MAIL_FROM_NAME}" <${fromAddress}>`,
    to: params.to,
    subject,
    text,
    html,
  });
}
