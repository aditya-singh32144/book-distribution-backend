import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import * as crypto from 'crypto';
import { ClientSession, Model, Types } from 'mongoose';
import { ErrorCode } from '../common/constants/error-codes';
import { AppException } from '../common/exceptions/app.exception';
import { User, UserDocument, UserRole } from '../users/schemas/user.schema';
import { Session, SessionDocument } from './schemas/session.schema';

export const ACCESS_TOKEN_TTL_SECONDS = 900; // 15 minutes
const REFRESH_TOKEN_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 days
const REFRESH_RETRY_GRACE_MS = 60 * 1000; // 60 seconds

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresIn: number;
}

interface RefreshJwtPayload {
  sub: string;
  sid: string;
  jti: string;
}

@Injectable()
export class SessionsService {
  private readonly accessSecret: string;
  private readonly refreshSecret: string;

  constructor(
    @InjectModel(Session.name)
    private readonly sessionModel: Model<SessionDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    private readonly jwtService: JwtService,
    config: ConfigService,
  ) {
    this.accessSecret = config.getOrThrow<string>('JWT_ACCESS_SECRET');
    this.refreshSecret = config.getOrThrow<string>('JWT_REFRESH_SECRET');
  }

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  private async signPair(params: {
    userId: string;
    role: UserRole;
    centreId: string;
    sid: string;
  }): Promise<TokenPair> {
    const jti = crypto.randomUUID();
    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(
        {
          sub: params.userId,
          role: params.role,
          centreId: params.centreId,
          sid: params.sid,
        },
        { secret: this.accessSecret, expiresIn: ACCESS_TOKEN_TTL_SECONDS },
      ),
      this.jwtService.signAsync(
        {
          sub: params.userId,
          sid: params.sid,
          jti,
        },
        { secret: this.refreshSecret, expiresIn: '90d' },
      ),
    ]);

    return {
      accessToken,
      refreshToken,
      accessTokenExpiresIn: ACCESS_TOKEN_TTL_SECONDS,
    };
  }

  async createSession(params: {
    userId: Types.ObjectId;
    role: UserRole;
    centreId: Types.ObjectId;
    deviceName?: string;
    dbSession?: ClientSession;
  }): Promise<TokenPair> {
    const sid = crypto.randomUUID();
    const now = new Date();
    const pair = await this.signPair({
      userId: params.userId.toString(),
      role: params.role,
      centreId: params.centreId.toString(),
      sid,
    });

    await this.sessionModel.create(
      [
        {
          _id: sid,
          userId: params.userId,
          tokenHash: this.hashToken(pair.refreshToken),
          previousTokenHash: null,
          rotatedAt: null,
          deviceName: params.deviceName ?? null,
          createdAt: now,
          lastUsedAt: now,
          expiresAt: new Date(now.getTime() + REFRESH_TOKEN_TTL_MS),
          revokedAt: null,
        },
      ],
      { session: params.dbSession },
    );

    return pair;
  }

  async rotateRefreshToken(refreshToken: string): Promise<TokenPair> {
    let payload: RefreshJwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<RefreshJwtPayload>(
        refreshToken,
        { secret: this.refreshSecret },
      );
    } catch {
      throw new AppException(
        401,
        ErrorCode.REFRESH_INVALID,
        'Refresh token is invalid or expired.',
      );
    }

    const session = await this.sessionModel.findById(payload.sid).exec();
    const now = new Date();

    if (
      !session ||
      session.revokedAt !== null ||
      now.getTime() > session.expiresAt.getTime()
    ) {
      throw new AppException(
        401,
        ErrorCode.REFRESH_INVALID,
        'Session is no longer valid.',
      );
    }

    const presentedHash = this.hashToken(refreshToken);
    const matchesCurrent = presentedHash === session.tokenHash;
    const matchesGrace =
      session.previousTokenHash !== null &&
      presentedHash === session.previousTokenHash &&
      session.rotatedAt !== null &&
      now.getTime() - session.rotatedAt.getTime() <= REFRESH_RETRY_GRACE_MS;

    if (!matchesCurrent && !matchesGrace) {
      await this.sessionModel
        .updateOne({ _id: session._id }, { $set: { revokedAt: now } })
        .exec();
      throw new AppException(
        401,
        ErrorCode.REFRESH_INVALID,
        'Refresh token reuse detected. Session revoked.',
      );
    }

    const user = await this.userModel.findById(session.userId).exec();
    if (!user) {
      await this.sessionModel
        .updateOne({ _id: session._id }, { $set: { revokedAt: now } })
        .exec();
      throw new AppException(
        401,
        ErrorCode.REFRESH_INVALID,
        'Account not found.',
      );
    }

    if (user.accountStatus === 'suspended') {
      throw new AppException(
        403,
        ErrorCode.ACCOUNT_SUSPENDED,
        'This account is suspended.',
      );
    }

    const pair = await this.signPair({
      userId: user._id.toString(),
      role: user.role,
      centreId: user.centreId.toString(),
      sid: session._id,
    });

    await this.sessionModel
      .updateOne(
        { _id: session._id },
        {
          $set: {
            previousTokenHash: session.tokenHash,
            tokenHash: this.hashToken(pair.refreshToken),
            rotatedAt: now,
            lastUsedAt: now,
          },
        },
      )
      .exec();

    return pair;
  }

  async isSessionActive(sid: string, userId: string): Promise<boolean> {
    const now = new Date();
    const session = await this.sessionModel
      .findOne({
        _id: sid,
        userId: new Types.ObjectId(userId),
        revokedAt: null,
        expiresAt: { $gt: now },
      })
      .select({ _id: 1 })
      .lean()
      .exec();
    return session !== null;
  }

  async revokeSession(sid: string): Promise<void> {
    await this.sessionModel
      .updateOne({ _id: sid, revokedAt: null }, { $set: { revokedAt: new Date() } })
      .exec();
  }

  async revokeAllUserSessions(userId: Types.ObjectId): Promise<void> {
    await this.sessionModel
      .updateMany(
        { userId, revokedAt: null },
        { $set: { revokedAt: new Date() } },
      )
      .exec();
  }
}
