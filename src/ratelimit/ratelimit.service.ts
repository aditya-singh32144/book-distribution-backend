import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  AuthThrottle,
  AuthThrottleDocument,
} from './schemas/auth-throttle.schema';

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds?: number;
}

@Injectable()
export class RateLimitService {
  constructor(
    @InjectModel(AuthThrottle.name)
    private readonly throttleModel: Model<AuthThrottleDocument>,
  ) {}

  async hit(
    key: string,
    limit: number,
    windowSeconds: number,
  ): Promise<RateLimitResult> {
    const now = new Date();
    const windowMs = windowSeconds * 1000;
    const cutoff = new Date(now.getTime() - windowMs);
    const expiresAt = new Date(now.getTime() + windowMs);

    // Try to increment an active window first.
    const existing = await this.throttleModel.findOne({ key }).exec();
    if (!existing || existing.windowStart <= cutoff) {
      await this.throttleModel
        .findOneAndUpdate(
          { key },
          {
            $set: {
              count: 1,
              windowStart: now,
              expiresAt,
            },
          },
          { upsert: true, new: true },
        )
        .exec();
      return { allowed: true };
    }

    if (existing.count >= limit) {
      const retryAfterMs =
        existing.windowStart.getTime() + windowMs - now.getTime();
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
      };
    }

    const updated = await this.throttleModel
      .findOneAndUpdate(
        { key, windowStart: { $gt: cutoff } },
        { $inc: { count: 1 } },
        { new: true },
      )
      .exec();

    if (!updated) {
      return this.hit(key, limit, windowSeconds);
    }

    if (updated.count > limit) {
      const retryAfterMs =
        updated.windowStart.getTime() + windowMs - now.getTime();
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
      };
    }

    return { allowed: true };
  }

  async check(
    key: string,
    limit: number,
    windowSeconds: number,
  ): Promise<RateLimitResult> {
    const now = new Date();
    const windowMs = windowSeconds * 1000;
    const cutoff = new Date(now.getTime() - windowMs);
    const existing = await this.throttleModel.findOne({ key }).exec();

    if (!existing || existing.windowStart <= cutoff) {
      return { allowed: true };
    }
    if (existing.count >= limit) {
      const retryAfterMs =
        existing.windowStart.getTime() + windowMs - now.getTime();
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
      };
    }
    return { allowed: true };
  }

  async clear(key: string): Promise<void> {
    await this.throttleModel.deleteOne({ key }).exec();
  }
}
