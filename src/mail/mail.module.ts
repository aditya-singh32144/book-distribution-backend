import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BrevoMailProvider } from './brevo-mail.provider';
import { MAIL_PROVIDER } from './mail.interface';
import { ResendMailProvider } from './resend-mail.provider';

@Module({
  providers: [
    {
      provide: MAIL_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const provider = config.getOrThrow<'resend' | 'brevo'>('EMAIL_PROVIDER');
        return provider === 'brevo'
          ? new BrevoMailProvider(config)
          : new ResendMailProvider(config);
      },
    },
  ],
  exports: [MAIL_PROVIDER],
})
export class MailModule {}
