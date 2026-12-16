import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type AuthThrottleDocument = HydratedDocument<AuthThrottle>;

@Schema({ collection: 'authThrottles' })
export class AuthThrottle {
  @Prop({ required: true, unique: true })
  key!: string;

  @Prop({ required: true, default: 0 })
  count!: number;

  @Prop({ required: true })
  windowStart!: Date;

  @Prop({ required: true })
  expiresAt!: Date;
}

export const AuthThrottleSchema = SchemaFactory.createForClass(AuthThrottle);
AuthThrottleSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
