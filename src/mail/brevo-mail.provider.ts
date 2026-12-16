import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ErrorCode } from '../common/constants/error-codes';
import { AppException } from '../common/exceptions/app.exception';
import { MailProvider, SendOtpEmailParams } from './mail.interface';
import { buildOtpEmailContent } from './mail.templates';

@Injectable()
export class BrevoMailProvider implements MailProvider {
  private readonly logger = new Logger(BrevoMailProvider.name);
  private readonly apiKey: string;
  private readonly senderEmail: string;
  private readonly senderName: string;

  constructor(private readonly config: ConfigService) {
    this.apiKey = this.config.getOrThrow<string>('BREVO_API_KEY');
    this.senderEmail = this.config.getOrThrow<string>('EMAIL_FROM');
    this.senderName = this.config.getOrThrow<string>('EMAIL_FROM_NAME');
  }

  async sendOtpEmail(params: SendOtpEmailParams): Promise<void> {
    const { subject, text, html } = buildOtpEmailContent({
      fullName: params.fullName,
      otp: params.otp,
      purpose: params.purpose,
    });

    try {
      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': this.apiKey,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({
          sender: { name: this.senderName, email: this.senderEmail },
          to: [{ email: params.to, name: params.fullName }],
          subject,
          htmlContent: html,
          textContent: text,
        }),
      });

      if (!response.ok) {
        this.logger.warn(`Brevo returned HTTP ${response.status}`);
        throw new AppException(
          503,
          ErrorCode.EMAIL_SEND_FAILED,
          'Unable to send verification email right now.',
        );
      }
    } catch (err) {
      if (err instanceof AppException) throw err;
      this.logger.warn('Brevo request failed');
      throw new AppException(
        503,
        ErrorCode.EMAIL_SEND_FAILED,
        'Unable to send verification email right now.',
      );
    }
  }
}
