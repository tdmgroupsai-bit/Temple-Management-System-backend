/* eslint-disable */
/**
 * Sends one test email with the SMTP_* settings, to check that email sending works.
 *
 *   npm run email:test -- you@example.com                     (local, reads .env)
 *   docker compose --env-file .env.production -f docker-compose.prod.yml exec api node scripts/send-test-email.js you@example.com
 */
const nodemailer = require('nodemailer');

try {
  process.loadEnvFile();
} catch {
  // no .env file: use the environment as it is (inside the container)
}

async function main() {
  const to = process.argv[2];
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    console.error('Usage: node scripts/send-test-email.js <to-address>');
    process.exit(1);
  }
  const host = process.env.SMTP_HOST;
  if (!host) {
    console.error('SMTP_HOST is empty: emails are only written to the server log. Fill in the SMTP_* settings first.');
    process.exit(1);
  }
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER;
  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: user ? { user, pass: process.env.SMTP_PASS } : undefined,
  });
  console.log(`Checking the connection to ${host}:${port} ...`);
  await transporter.verify();
  const info = await transporter.sendMail({
    from: process.env.SMTP_FROM || user,
    to,
    subject: 'Temple Management: test email',
    text: 'Email sending works. Password reset links and notifications will be delivered.',
  });
  console.log(`Sent to ${to} (message id ${info.messageId}).`);
}

main().catch((err) => {
  console.error(`Sending failed: ${err.message}`);
  process.exit(1);
});
