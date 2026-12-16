import { OtpPurpose } from '../otp/schemas/email-otp.schema';

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildOtpEmailContent(params: {
  fullName: string;
  otp: string;
  purpose: OtpPurpose;
}): { subject: string; text: string; html: string } {
  const safeName = escapeHtml(params.fullName);

  const isRegister = params.purpose === 'register';
  const subject = isRegister
    ? 'Your Book Distribution App - Email Verification Code'
    : 'Your Book Distribution App - Password Reset Code';

  const introText = isRegister
    ? 'Thank you for registering with Book Distribution App.\nYour email verification code is:'
    : 'We received a request to reset your password for Book Distribution App.\nYour password reset code is:';

  const text = [
    `Hello ${params.fullName},`,
    introText,
    params.otp,
    'This code is valid for 5 minutes.',
    'Please do not share this code with anyone.',
    'If you did not request this verification, please ignore this email.',
    'Regards,',
    'Book Distribution App Team',
  ].join('\n');

  const htmlIntro = isRegister
    ? 'Thank you for registering with Book Distribution App.<br/>Your email verification code is:'
    : 'We received a request to reset your password for Book Distribution App.<br/>Your password reset code is:';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#FFF3E3;font-family:Arial,Helvetica,sans-serif;color:#3F2415;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FFF3E3;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;background-color:#FFFAF2;border:1.5px solid #C9A45C;border-radius:14px;overflow:hidden;">
          <tr>
            <td style="height:6px;background-color:#E4A11B;font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:28px 24px;color:#3F2415;font-size:16px;line-height:1.55;">
              <p style="margin:0 0 14px 0;">Hello ${safeName},</p>
              <p style="margin:0 0 20px 0;">${htmlIntro}</p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px 0;">
                <tr>
                  <td align="center" style="background-color:#FFF3E3;border:2px solid #E4A11B;border-radius:10px;padding:16px 12px;">
                    <span style="font-size:32px;font-weight:700;letter-spacing:8px;color:#3F2415;font-family:Courier,monospace;">${escapeHtml(params.otp)}</span>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 10px 0;">This code is valid for 5 minutes.</p>
              <p style="margin:0 0 10px 0;">Please do not share this code with anyone.</p>
              <p style="margin:0 0 20px 0;color:#7A5C48;font-size:14px;">If you did not request this verification, please ignore this email.</p>
              <p style="margin:0;">Regards,<br/><strong>Book Distribution App Team</strong></p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, text, html };
}
