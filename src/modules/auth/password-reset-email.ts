/** The "reset your password" email: plain text plus a simple, email-client-safe HTML version. */

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function passwordResetEmail(input: { firstName: string; orgName: string | null; link: string; minutes: number }) {
  const where = input.orgName ? ` for ${input.orgName}` : '';
  const title = 'Reset your password';
  const text = [
    `Namaste ${input.firstName},`,
    '',
    `We received a request to reset the password of your Temple Management account${where}.`,
    `Open this link to choose a new password (valid for ${input.minutes} minutes, works once):`,
    '',
    input.link,
    '',
    'If you did not ask for this, ignore this email: your password stays the same.',
  ].join('\n');

  const name = escapeHtml(input.firstName);
  const org = input.orgName ? ` for <strong>${escapeHtml(input.orgName)}</strong>` : '';
  const link = escapeHtml(input.link);
  const html = `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:0;background:#f6efe6;font-family:Georgia,'Times New Roman',serif;color:#2b1a12;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6efe6;padding:32px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fffaf4;border:1px solid #ead9c6;border-radius:16px;overflow:hidden;">
        <tr><td style="background:linear-gradient(135deg,#1d120c,#5a2410 55%,#8a1c2b);background-color:#5a2410;padding:28px 32px;">
          <p style="margin:0;font-size:12px;letter-spacing:3px;text-transform:uppercase;color:#f5c26b;font-family:Arial,sans-serif;">Jain Temple Platform</p>
          <p style="margin:6px 0 0;font-size:22px;color:#ffffff;">Temple Management</p>
        </td></tr>
        <tr><td style="padding:32px;">
          <h1 style="margin:0 0 16px;font-size:24px;font-weight:normal;color:#2b1a12;">${title}</h1>
          <p style="margin:0 0 12px;font-size:16px;line-height:1.6;font-family:Arial,sans-serif;">Namaste ${name},</p>
          <p style="margin:0 0 24px;font-size:16px;line-height:1.6;font-family:Arial,sans-serif;">We received a request to reset the password of your account${org}. Click below to choose a new one.</p>
          <table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:10px;background:#c2410c;">
            <a href="${link}" style="display:inline-block;padding:14px 28px;font-size:16px;font-family:Arial,sans-serif;font-weight:bold;color:#ffffff;text-decoration:none;">Choose a new password</a>
          </td></tr></table>
          <p style="margin:24px 0 0;font-size:13px;line-height:1.6;color:#7a6253;font-family:Arial,sans-serif;">The link is valid for ${input.minutes} minutes and works once. If the button does not open, copy this address into your browser:<br><a href="${link}" style="color:#c2410c;word-break:break-all;">${link}</a></p>
          <p style="margin:20px 0 0;font-size:13px;line-height:1.6;color:#7a6253;font-family:Arial,sans-serif;">If you did not ask for this, ignore this email: your password stays the same.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
  return { title, text, html };
}
