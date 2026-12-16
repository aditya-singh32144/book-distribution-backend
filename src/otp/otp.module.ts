import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { MailModule } from '../mail/mail.module';
import { OtpService } from './otp.service';
import { EmailOtp, EmailOtpSchema } from './schemas/email-otp.schema';

@Module({
  imports: [
    MailModule,
    MongooseModule.forFeature([
      { name: EmailOtp.name, schema: EmailOtpSchema },
    ]),
  ],
  providers: [OtpService],
  exports: [OtpService],
})
export class OtpModule {}
