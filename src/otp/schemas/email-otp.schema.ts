import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type OtpPurpose = 'register' | 'reset';
export type OtpStatus = 'pending' | 'verified' | 'locked';

export type EmailOtpDocument = HydratedDocument<EmailOtp>;

@Schema({ collection: 'emailOtps', timestamps: { createdAt: true, updatedAt: false } })
export class EmailOtp {
  @Prop({ required: true, lowercase: true, trim: true })
  email!: string;

  @Prop({ required: true, enum: ['register', 'reset'] })
  purpose!: OtpPurpose;

  @Prop({ type: String, default: null })
  otpHash!: string | null;

  @Prop({
    required: true,
    enum: ['pending', 'verified', 'locked'],
    default: 'pending',
  })
  status!: OtpStatus;

  @Prop({ required: true, default: 0 })
  attempts!: number;

  @Prop({ required: true, default: 0 })
  resendCount!: number;

  @Prop({ required: true })
  resendWindowStartedAt!: Date;

  @Prop({ required: true })
  lastSentAt!: Date;

  @Prop({ type: Date, default: null })
  verifiedAt!: Date | null;

  @Prop({ required: true })
  expiresAt!: Date;
}

export const EmailOtpSchema = SchemaFactory.createForClass(EmailOtp);
EmailOtpSchema.index({ email: 1, purpose: 1 }, { unique: true });
EmailOtpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
