import {
  BREVO_API_KEY,
  LOADED_ENV_PATH,
  MAIL_FROM_ADDRESS,
  SMTP_HOST,
  SMTP_PORT,
  SMTP_SECURE,
  SMTP_USER,
  getMissingEmailEnvVars,
} from '../config/env';
import { extractSafeSmtpError, verifyAndSendTestEmail } from '../services/emailService';

async function main(): Promise<void> {
  console.log(`Env file: ${LOADED_ENV_PATH ?? 'NOT FOUND (.env missing)'}`);

  const missing = getMissingEmailEnvVars();
  if (missing.length > 0) {
    console.warn(`Warning: missing or placeholder env vars: ${missing.join(', ')}`);
  }

  const recipient = (process.argv[2] || MAIL_FROM_ADDRESS || SMTP_USER || '').trim();
  if (!recipient) {
    console.error('Usage: npm run test-email -- recipient@example.com');
    process.exit(1);
  }

  if (BREVO_API_KEY) {
    console.log(
      `Testing Brevo HTTPS API (sender: ${MAIL_FROM_ADDRESS || '(unset)'}) -> recipient: ${recipient}`
    );
  } else {
    console.log(
      `Testing SMTP connection to ${SMTP_HOST || '(unset)'}:${SMTP_PORT} (secure=${SMTP_SECURE}) -> recipient: ${recipient}`
    );
  }

  try {
    const result = await verifyAndSendTestEmail(recipient);
    console.log(
      `SUCCESS: SMTP verified and test email sent! messageId=${result.messageId}${result.usedFallback ? ` (via fallback: ${result.usedFallback})` : ''}`
    );
    process.exit(0);
  } catch (err) {
    const safe = extractSafeSmtpError(err);
    console.error(
      `FAILED: SMTP check/send failed (code=${safe.code}${safe.responseCode ? `, responseCode=${safe.responseCode}` : ''}${safe.command ? `, command=${safe.command}` : ''}): ${safe.message}`
    );
    process.exit(1);
  }
}

main();
