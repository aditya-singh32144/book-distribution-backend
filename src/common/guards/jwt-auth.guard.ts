import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, TokenExpiredError } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import { Request } from 'express';
import { Model } from 'mongoose';
import { ErrorCode } from '../constants/error-codes';
import { AuthenticatedUser } from '../decorators/current-user.decorator';
import { AppException } from '../exceptions/app.exception';
import { SessionsService } from '../../sessions/sessions.service';
import { User, UserDocument } from '../../users/schemas/user.schema';

interface AccessJwtPayload {
  sub: string;
  role: string;
  centreId: string;
  sid: string;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  private readonly accessSecret: string;

  constructor(
    private readonly jwtService: JwtService,
    private readonly sessionsService: SessionsService,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    config: ConfigService,
  ) {
    this.accessSecret = config.getOrThrow<string>('JWT_ACCESS_SECRET');
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthenticatedUser }>();
    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppException(
        401,
        ErrorCode.UNAUTHORIZED,
        'Missing or invalid authorization header.',
      );
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      throw new AppException(
        401,
        ErrorCode.UNAUTHORIZED,
        'Missing access token.',
      );
    }

    let payload: AccessJwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<AccessJwtPayload>(token, {
        secret: this.accessSecret,
      });
    } catch (err) {
      if (err instanceof TokenExpiredError) {
        throw new AppException(
          401,
          ErrorCode.TOKEN_EXPIRED,
          'Access token has expired.',
        );
      }
      throw new AppException(
        401,
        ErrorCode.UNAUTHORIZED,
        'Invalid access token.',
      );
    }

    const [sessionActive, user] = await Promise.all([
      this.sessionsService.isSessionActive(payload.sid, payload.sub),
      this.userModel
        .findById(payload.sub)
        .select({ accountStatus: 1, role: 1, centreId: 1 })
        .lean()
        .exec(),
    ]);

    if (!sessionActive || !user) {
      throw new AppException(
        401,
        ErrorCode.UNAUTHORIZED,
        'Session is no longer active.',
      );
    }

    if (user.accountStatus === 'suspended') {
      throw new AppException(
        403,
        ErrorCode.ACCOUNT_SUSPENDED,
        'This account is suspended.',
      );
    }

    request.user = {
      uid: payload.sub,
      role: user.role,
      centreId: user.centreId.toString(),
      sid: payload.sid,
    };

    return true;
  }
}
