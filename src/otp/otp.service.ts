import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import * as crypto from 'crypto';
import { ClientSession, Model } from 'mongoose';
import { ErrorCode } from '../common/constants/error-codes';
import { AppException } from '../common/exceptions/app.exception';
import { normalizeEmail } from '../common/validation/validation.constants';
import { MAIL_PROVIDER, MailProvider } from '../mail/mail.interface';
import { RateLimitService } from '../ratelimit/ratelimit.service';
import {
  EmailOtp,
  EmailOtpDocument,
  OtpPurpose,
} from './schemas/email-otp.schema';

const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const VERIFIED_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
const HOURLY_WINDOW_MS = 60 * 60 * 1000; // 1 hour
const MAX_EMAIL_SENDS_PER_HOUR = 5;
const MAX_IP_SENDS_PER_HOUR = 10;
const MAX_ATTEMPTS = 5;

@Injectable()
export class OtpService {
  private readonly hmacSecret: string;

  constructor(
    @InjectModel(EmailOtp.name)
    private readonly otpModel: Model<EmailOtpDocument>,
    @Inject(MAIL_PROVIDER)
    private readonly mailProvider: MailProvider,
    private readonly rateLimitService: RateLimitService,
    config: ConfigService,
  ) {
    this.hmacSecret = config.getOrThrow<string>('OTP_HASH_SECRET');
  }

  private generateOtp(): string {
    return crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
  }

  private hashOtp(email: string, purpose: OtpPurpose, otp: string): string {
    return crypto
      .createHmac('sha256', this.hmacSecret)
      .update(`${email}:${purpose}:${otp}`)
      .digest('hex');
  }

  private timingSafeCompareHex(a: string, b: string): boolean {
    const bufA = Buffer.from(a, 'hex');
    const bufB = Buffer.from(b, 'hex');
    if (bufA.length !== bufB.length || bufA.length === 0) {
      return false;
    }
    return crypto.timingSafeEqual(bufA, bufB);
  }

  async sendOtp(params: {
    email: string;
    fullName: string;
    purpose: OtpPurpose;
    ip: string;
    actuallySend?: boolean;
  }): Promise<void> {
    const email = normalizeEmail(params.email);
    const now = new Date();
    const ipKey = `otp:ip:${params.ip}`;

    const ipCheck = await this.rateLimitService.check(
      ipKey,
      MAX_IP_SENDS_PER_HOUR,
      3600,
    );
    if (!ipCheck.allowed) {
      throw new AppException(
        429,
        ErrorCode.TOO_MANY_REQUESTS,
        'Too many OTP requests from this IP. Please try again later.',
        { retryAfterSeconds: ipCheck.retryAfterSeconds },
      );
    }

    const existing = await this.otpModel
      .findOne({ email, purpose: params.purpose })
      .exec();

    if (existing) {
      const sinceLastMs = now.getTime() - existing.lastSentAt.getTime();
      if (sinceLastMs < RESEND_COOLDOWN_MS) {
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((RESEND_COOLDOWN_MS - sinceLastMs) / 1000),
        );
        throw new AppException(
          429,
          ErrorCode.RESEND_COOLDOWN,
          'Please wait before requesting another OTP.',
          { retryAfterSeconds },
        );
      }

      const windowElapsedMs =
        now.getTime() - existing.resendWindowStartedAt.getTime();
      if (
        windowElapsedMs < HOURLY_WINDOW_MS &&
        existing.resendCount >= MAX_EMAIL_SENDS_PER_HOUR
      ) {
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((HOURLY_WINDOW_MS - windowElapsedMs) / 1000),
        );
        throw new AppException(
          429,
          ErrorCode.TOO_MANY_REQUESTS,
          'Too many OTP requests for this email. Please try again later.',
          { retryAfterSeconds },
        );
      }
    }

    const withinHourWindow =
      existing &&
      now.getTime() - existing.resendWindowStartedAt.getTime() <
        HOURLY_WINDOW_MS;

    const nextResendCount = withinHourWindow ? existing.resendCount + 1 : 1;
    const nextWindowStart = withinHourWindow
      ? existing.resendWindowStartedAt
      : now;

    // For forgot-password on unknown email, enforce same cooldown/limits without sending email.
    if (params.actuallySend === false) {
      await this.otpModel
        .findOneAndUpdate(
          { email, purpose: params.purpose },
          {
            $set: {
              email,
              purpose: params.purpose,
              otpHash: null,
              status: 'pending',
              attempts: 0,
              resendCount: nextResendCount,
              resendWindowStartedAt: nextWindowStart,
              lastSentAt: now,
              verifiedAt: null,
              expiresAt: new Date(now.getTime() + OTP_TTL_MS),
            },
          },
          { upsert: true },
        )
        .exec();
      await this.rateLimitService.hit(ipKey, MAX_IP_SENDS_PER_HOUR, 3600);
      return;
    }

    const previousSnapshot = existing ? existing.toObject() : null;
    const otp = this.generateOtp();
    const otpHash = this.hashOtp(email, params.purpose, otp);

    await this.otpModel
      .findOneAndUpdate(
        { email, purpose: params.purpose },
        {
          $set: {
            email,
            purpose: params.purpose,
            otpHash,
            status: 'pending',
            attempts: 0,
            resendCount: nextResendCount,
            resendWindowStartedAt: nextWindowStart,
            lastSentAt: now,
            verifiedAt: null,
            expiresAt: new Date(now.getTime() + OTP_TTL_MS),
          },
        },
        { upsert: true, new: true },
      )
      .exec();

    try {
      await this.mailProvider.sendOtpEmail({
        to: email,
        fullName: params.fullName,
        otp,
        purpose: params.purpose,
      });
    } catch (err) {
      // Roll back the OTP record so failed email sends don't count against cooldown/hourly limit.
      if (previousSnapshot) {
        await this.otpModel
          .replaceOne(
            { email, purpose: params.purpose },
            previousSnapshot,
            { upsert: true },
          )
          .exec();
      } else {
        await this.otpModel.deleteOne({ email, purpose: params.purpose }).exec();
      }
      if (err instanceof AppException) {
        throw err;
      }
      throw new AppException(
        503,
        ErrorCode.EMAIL_SEND_FAILED,
        'Could not send verification email. Please try again.',
      );
    }

    await this.rateLimitService.hit(ipKey, MAX_IP_SENDS_PER_HOUR, 3600);
  }

  async verifyRegisterOtp(rawEmail: string, otp: string): Promise<void> {
    const email = normalizeEmail(rawEmail);
    const now = new Date();
    const record = await this.otpModel
      .findOne({ email, purpose: 'register' })
      .exec();

    if (!record || record.status === 'verified') {
      throw new AppException(
        400,
        ErrorCode.OTP_NOT_REQUESTED,
        'No pending OTP request found for this email.',
      );
    }

    if (record.status === 'locked') {
      throw new AppException(
        429,
        ErrorCode.OTP_LOCKED,
        'Too many incorrect attempts. Please request a new OTP later.',
      );
    }

    if (now.getTime() > record.expiresAt.getTime()) {
      throw new AppException(
        400,
        ErrorCode.OTP_EXPIRED,
        'OTP has expired. Please request a new code.',
      );
    }

    const candidateHash = this.hashOtp(email, 'register', otp);
    const matches =
      record.otpHash !== null &&
      this.timingSafeCompareHex(candidateHash, record.otpHash);

    if (!matches) {
      const updated = await this.otpModel
        .findOneAndUpdate(
          { _id: record._id, status: 'pending' },
          { $inc: { attempts: 1 } },
          { new: true },
        )
        .exec();

      if (!updated || updated.attempts >= MAX_ATTEMPTS) {
        await this.otpModel
          .updateOne({ _id: record._id }, { $set: { status: 'locked' } })
          .exec();
        throw new AppException(
          429,
          ErrorCode.OTP_LOCKED,
          'Too many incorrect attempts. Please request a new OTP later.',
        );
      }

      throw new AppException(
        400,
        ErrorCode.OTP_INVALID,
        'Invalid OTP code.',
        { attemptsLeft: MAX_ATTEMPTS - updated.attempts },
      );
    }

    const verifiedDoc = await this.otpModel
      .findOneAndUpdate(
        { _id: record._id, status: 'pending' },
        {
          $set: {
            status: 'verified',
            verifiedAt: now,
            otpHash: null,
            expiresAt: new Date(now.getTime() + VERIFIED_WINDOW_MS),
          },
        },
        { new: true },
      )
      .exec();

    if (!verifiedDoc) {
      throw new AppException(
        400,
        ErrorCode.OTP_NOT_REQUESTED,
        'No pending OTP request found for this email.',
      );
    }
  }

  async assertVerifiedForRegistration(
    rawEmail: string,
    session?: ClientSession,
  ): Promise<EmailOtpDocument> {
    const email = normalizeEmail(rawEmail);
    const now = new Date();
    const record = await this.otpModel
      .findOne({ email, purpose: 'register' }, null, { session })
      .exec();

    if (
      !record ||
      record.status !== 'verified' ||
      now.getTime() > record.expiresAt.getTime()
    ) {
      throw new AppException(
        400,
        ErrorCode.EMAIL_NOT_VERIFIED,
        'Email verification is required before registration.',
      );
    }

    return record;
  }

  async deleteOtpRecord(
    rawEmail: string,
    purpose: OtpPurpose,
    session?: ClientSession,
  ): Promise<void> {
    const email = normalizeEmail(rawEmail);
    await this.otpModel
      .deleteOne({ email, purpose }, { session })
      .exec();
  }

  async verifyAndConsumeResetOtp(
    rawEmail: string,
    otp: string,
    userExists: boolean,
  ): Promise<void> {
    const email = normalizeEmail(rawEmail);
    const now = new Date();
    const record = await this.otpModel
      .findOne({ email, purpose: 'reset' })
      .exec();

    if (!record || record.status === 'verified') {
      throw new AppException(
        400,
        ErrorCode.OTP_INVALID,
        'Invalid OTP code.',
        { attemptsLeft: MAX_ATTEMPTS - 1 },
      );
    }

    if (record.status === 'locked') {
      throw new AppException(
        429,
        ErrorCode.OTP_LOCKED,
        'Too many incorrect attempts. Please request a new OTP later.',
      );
    }

    if (now.getTime() > record.expiresAt.getTime()) {
      throw new AppException(
        400,
        ErrorCode.OTP_EXPIRED,
        'OTP has expired. Please request a new code.',
      );
    }

    const candidateHash = this.hashOtp(email, 'reset', otp);
    const matches =
      userExists &&
      record.otpHash !== null &&
      this.timingSafeCompareHex(candidateHash, record.otpHash);

    if (!matches) {
      const updated = await this.otpModel
        .findOneAndUpdate(
          { _id: record._id, status: 'pending' },
          { $inc: { attempts: 1 } },
          { new: true },
        )
        .exec();

      if (!updated || updated.attempts >= MAX_ATTEMPTS) {
        await this.otpModel
          .updateOne({ _id: record._id }, { $set: { status: 'locked' } })
          .exec();
        throw new AppException(
          429,
          ErrorCode.OTP_LOCKED,
          'Too many incorrect attempts. Please request a new OTP later.',
        );
      }

      throw new AppException(
        400,
        ErrorCode.OTP_INVALID,
        'Invalid OTP code.',
        { attemptsLeft: MAX_ATTEMPTS - updated.attempts },
      );
    }

    await this.otpModel.deleteOne({ _id: record._id }).exec();
  }
}
