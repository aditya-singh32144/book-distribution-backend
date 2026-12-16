import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';
import { ErrorCode } from '../common/constants/error-codes';
import { AppException } from '../common/exceptions/app.exception';
import { MailProvider, SendOtpEmailParams } from './mail.interface';
import { buildOtpEmailContent } from './mail.templates';

@Injectable()
export class ResendMailProvider implements MailProvider {
  private readonly logger = new Logger(ResendMailProvider.name);
  private readonly resend: Resend;
  private readonly from: string;

  constructor(private readonly config: ConfigService) {
    const apiKey = this.config.getOrThrow<string>('RESEND_API_KEY');
    const fromEmail = this.config.getOrThrow<string>('EMAIL_FROM');
    const fromName = this.config.getOrThrow<string>('EMAIL_FROM_NAME');
    this.resend = new Resend(apiKey);
    this.from = `${fromName} <${fromEmail}>`;
  }

  async sendOtpEmail(params: SendOtpEmailParams): Promise<void> {
    const { subject, text, html } = buildOtpEmailContent({
      fullName: params.fullName,
      otp: params.otp,
      purpose: params.purpose,
    });

    try {
      const result = await this.resend.emails.send({
        from: this.from,
        to: params.to,
        subject,
        html,
        text,
      });

      if (result.error) {
        this.logger.warn(`Resend rejected email: ${result.error.message}`);
        throw new AppException(
          503,
          ErrorCode.EMAIL_SEND_FAILED,
          'Unable to send verification email right now.',
        );
      }
    } catch (err) {
      if (err instanceof AppException) throw err;
      this.logger.warn('Resend request failed');
      throw new AppException(
        503,
        ErrorCode.EMAIL_SEND_FAILED,
        'Unable to send verification email right now.',
      );
    }
  }
}
