import { Global, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { RateLimitService } from './ratelimit.service';
import {
  AuthThrottle,
  AuthThrottleSchema,
} from './schemas/auth-throttle.schema';

@Global()
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AuthThrottle.name, schema: AuthThrottleSchema },
    ]),
  ],
  providers: [RateLimitService],
  exports: [RateLimitService],
})
export class RateLimitModule {}
