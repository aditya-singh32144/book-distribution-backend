import { OtpPurpose } from '../otp/schemas/email-otp.schema';

export interface SendOtpEmailParams {
  to: string;
  fullName: string;
  otp: string;
  purpose: OtpPurpose;
}

export const MAIL_PROVIDER = Symbol('MAIL_PROVIDER');

export interface MailProvider {
  sendOtpEmail(params: SendOtpEmailParams): Promise<void>;
}
