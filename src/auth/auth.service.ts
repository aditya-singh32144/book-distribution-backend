import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import * as argon2 from 'argon2';
import * as admin from 'firebase-admin';
import { Connection, Model, Types } from 'mongoose';
import { CentresService } from '../centres/centres.service';
import { Centre, CentreDocument } from '../centres/schemas/centre.schema';
import { ErrorCode } from '../common/constants/error-codes';
import { AppException } from '../common/exceptions/app.exception';
import { normalizeEmail } from '../common/validation/validation.constants';
import { OtpService } from '../otp/otp.service';
import { RateLimitService } from '../ratelimit/ratelimit.service';
import { SessionsService, TokenPair } from '../sessions/sessions.service';
import { SheetsSyncService } from '../sheets/sheets-sync.service';
import { User, UserDocument, UserRole } from '../users/schemas/user.schema';
import {
  ForgotPasswordResetDto,
  ForgotPasswordSendOtpDto,
  LoginDto,
  RegisterDto,
  SendEmailOtpDto,
  UpdateProfileDto,
  VerifyEmailOtpDto,
} from './dto/auth.dtos';

export interface PublicUserDto {
  id: string;
  fullName: string;
  email: string;
  emailVerified: boolean;
  mobileNumber: string;
  mobileVerified: boolean;
  address: {
    houseNumber: string;
    street: string;
    area: string;
    city: string;
    state: string;
    pinCode: string;
    country: string;
  };
  role: UserRole;
  accountStatus: string;
  centre: {
    id: string;
    name: string;
    code?: string;
  };
}

export interface AuthResponseDto extends TokenPair {
  user: PublicUserDto;
  firebaseToken?: string;
}

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly logger = new Logger(AuthService.name);
  private dummyPasswordHash = '';
  private firebaseApp: admin.app.App | null = null;

  constructor(
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(Centre.name) private readonly centreModel: Model<CentreDocument>,
    @InjectConnection() private readonly connection: Connection,
    private readonly otpService: OtpService,
    private readonly centresService: CentresService,
    private readonly sessionsService: SessionsService,
    private readonly rateLimitService: RateLimitService,
    private readonly config: ConfigService,
    @Optional() private readonly sheetsSyncService?: SheetsSyncService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.dummyPasswordHash = await argon2.hash('DummyPassword#1234', {
      type: argon2.argon2id,
    });

    const serviceAccountJson = this.config.get<string>(
      'FIREBASE_SERVICE_ACCOUNT_JSON',
    );
    if (serviceAccountJson && serviceAccountJson.trim().length > 0) {
      try {
        const parsed = JSON.parse(serviceAccountJson) as admin.ServiceAccount;
        const appName = 'book-distribution-auth';
        const existing = admin.apps.find((a) => a?.name === appName);
        this.firebaseApp =
          existing ??
          admin.initializeApp(
            { credential: admin.credential.cert(parsed) },
            appName,
          );
      } catch {
        this.logger.warn('Invalid FIREBASE_SERVICE_ACCOUNT_JSON configuration');
      }
    }
  }

  private toPublicUser(
    user: UserDocument,
    centre: CentreDocument,
  ): PublicUserDto {
    return {
      id: user._id.toString(),
      fullName: user.fullName,
      email: user.email,
      emailVerified: user.emailVerified,
      mobileNumber: user.mobileNumber,
      mobileVerified: user.mobileVerified,
      address: {
        houseNumber: user.address.houseNumber,
        street: user.address.street,
        area: user.address.area,
        city: user.address.city,
        state: user.address.state,
        pinCode: user.address.pinCode,
        country: user.address.country,
      },
      role: user.role,
      accountStatus: user.accountStatus,
      centre: {
        id: centre._id.toString(),
        name: centre.name,
        ...(user.role === 'admin' ? { code: centre.code } : {}),
      },
    };
  }

  async sendEmailOtp(
    dto: SendEmailOtpDto,
    ip: string,
  ): Promise<{ message: string; expiresInSeconds: number; resendAfterSeconds: number }> {
    const email = normalizeEmail(dto.email);
    const existing = await this.userModel
      .findOne({ email })
      .select({ _id: 1 })
      .lean()
      .exec();

    if (existing) {
      throw new AppException(
        409,
        ErrorCode.EMAIL_ALREADY_REGISTERED,
        'This email is already registered.',
      );
    }

    await this.otpService.sendOtp({
      email,
      fullName: dto.fullName,
      purpose: 'register',
      ip,
      actuallySend: true,
    });

    return {
      message: 'Verification code sent to your email.',
      expiresInSeconds: 300,
      resendAfterSeconds: 60,
    };
  }

  async verifyEmailOtp(
    dto: VerifyEmailOtpDto,
  ): Promise<{ verified: true; registrationWindowSeconds: number }> {
    await this.otpService.verifyRegisterOtp(dto.email, dto.otp);
    return { verified: true, registrationWindowSeconds: 900 };
  }

  async register(dto: RegisterDto): Promise<AuthResponseDto> {
    if (dto.password !== dto.confirmPassword) {
      throw new AppException(400, ErrorCode.VALIDATION_ERROR, 'Validation failed.', {
        fields: { confirmPassword: 'Passwords do not match.' },
      });
    }

    const email = normalizeEmail(dto.email);
    const existing = await this.userModel
      .findOne({ email })
      .select({ _id: 1 })
      .lean()
      .exec();
    if (existing) {
      throw new AppException(
        409,
        ErrorCode.EMAIL_ALREADY_REGISTERED,
        'This email is already registered.',
      );
    }

    const passwordHash = await argon2.hash(dto.password, {
      type: argon2.argon2id,
    });

    const dbSession = await this.connection.startSession();
    try {
      let result!: AuthResponseDto;
      await dbSession.withTransaction(async () => {
        await this.otpService.assertVerifiedForRegistration(email, dbSession);

        const stillExists = await this.userModel
          .findOne({ email }, null, { session: dbSession })
          .select({ _id: 1 })
          .lean()
          .exec();
        if (stillExists) {
          throw new AppException(
            409,
            ErrorCode.EMAIL_ALREADY_REGISTERED,
            'This email is already registered.',
          );
        }

        const userId = new Types.ObjectId();
        let centre: CentreDocument;
        let role: UserRole;

        if (dto.centre?.mode === 'create') {
          centre = await this.centresService.createCentre({
            name: dto.centre.name!,
            createdBy: userId,
            session: dbSession,
          });
          role = 'admin';
        } else if (dto.centre?.mode === 'join') {
          centre = await this.centresService.findByCode(
            dto.centre.code!,
            dbSession,
          );
          role = 'devotee';
        } else {
          centre = await this.centresService.findOrCreateByArea({
            city: dto.address.city,
            state: dto.address.state,
            createdBy: userId,
            session: dbSession,
          });
          role = 'devotee';
        }

        const now = new Date();
        const [createdUser] = await this.userModel.create(
          [
            {
              _id: userId,
              fullName: dto.fullName,
              email,
              emailVerified: true,
              emailVerifiedAt: now,
              mobileNumber: dto.mobileNumber,
              mobileVerified: false,
              address: {
                houseNumber: dto.address.houseNumber ?? '',
                street: dto.address.street ?? '',
                area: dto.address.area ?? '',
                city: dto.address.city,
                state: dto.address.state,
                pinCode: dto.address.pinCode,
                country: 'India',
              },
              passwordHash,
              role,
              centreId: centre._id,
              teamId: null,
              photoUrl: null,
              accountStatus: 'active',
              lastLoginAt: now,
              passwordChangedAt: now,
            },
          ],
          { session: dbSession },
        );

        await this.otpService.deleteOtpRecord(email, 'register', dbSession);

        const tokens = await this.sessionsService.createSession({
          userId: createdUser._id,
          role: createdUser.role,
          centreId: centre._id,
          deviceName: dto.deviceName,
          dbSession,
        });

        result = {
          user: this.toPublicUser(createdUser, centre),
          ...tokens,
        };
      });

      if (this.sheetsSyncService && result.user?.id) {
        const freshUser = await this.userModel.findById(result.user.id).exec();
        const freshCentre = freshUser
          ? await this.centreModel.findById(freshUser.centreId).exec()
          : null;
        if (freshUser && freshCentre) {
          await this.sheetsSyncService
            .syncUserProfileFromSheet(freshUser)
            .catch(() => undefined);
          result = {
            ...result,
            user: this.toPublicUser(freshUser, freshCentre),
          };
        }
        void this.sheetsSyncService.syncNow().catch(() => undefined);
      }

      if (this.firebaseApp && result.user?.id) {
        try {
          const firebaseToken = await this.firebaseApp
            .auth()
            .createCustomToken(result.user.id);
          result = { ...result, firebaseToken };
        } catch {
          // Non-fatal: client can fetch /auth/firebase-token if needed.
        }
      }

      return result;
    } catch (err: unknown) {
      if (err instanceof AppException) throw err;
      const mongoErr = err as { code?: number };
      if (mongoErr?.code === 11000) {
        throw new AppException(
          409,
          ErrorCode.EMAIL_ALREADY_REGISTERED,
          'This email is already registered.',
        );
      }
      throw err;
    } finally {
      await dbSession.endSession();
    }
  }

  async login(dto: LoginDto, ip: string): Promise<AuthResponseDto> {
    const email = normalizeEmail(dto.email);
    const emailIpKey = `login:email-ip:${email}:${ip}`;
    const ipKey = `login:ip:${ip}`;

    const [emailIpCheck, ipCheck] = await Promise.all([
      this.rateLimitService.check(emailIpKey, 5, 900),
      this.rateLimitService.check(ipKey, 20, 900),
    ]);

    if (!emailIpCheck.allowed) {
      throw new AppException(
        429,
        ErrorCode.TOO_MANY_ATTEMPTS,
        'Too many failed login attempts. Please try again later.',
        { retryAfterSeconds: emailIpCheck.retryAfterSeconds },
      );
    }
    if (!ipCheck.allowed) {
      throw new AppException(
        429,
        ErrorCode.TOO_MANY_ATTEMPTS,
        'Too many failed login attempts. Please try again later.',
        { retryAfterSeconds: ipCheck.retryAfterSeconds },
      );
    }

    const user = await this.userModel.findOne({ email }).exec();
    const hashToCheck = user ? user.passwordHash : this.dummyPasswordHash;
    const passwordMatches = await argon2.verify(hashToCheck, dto.password);

    if (!user || !passwordMatches) {
      const [hitEmailIp, hitIp] = await Promise.all([
        this.rateLimitService.hit(emailIpKey, 5, 900),
        this.rateLimitService.hit(ipKey, 20, 900),
      ]);

      if (!hitEmailIp.allowed || !hitIp.allowed) {
        throw new AppException(
          429,
          ErrorCode.TOO_MANY_ATTEMPTS,
          'Too many failed login attempts. Please try again later.',
          {
            retryAfterSeconds:
              hitEmailIp.retryAfterSeconds ?? hitIp.retryAfterSeconds,
          },
        );
      }

      throw new AppException(
        401,
        ErrorCode.INVALID_CREDENTIALS,
        'Invalid email or password.',
      );
    }

    if (user.accountStatus === 'suspended') {
      throw new AppException(
        403,
        ErrorCode.ACCOUNT_SUSPENDED,
        'This account is suspended.',
      );
    }

    if (!user.emailVerified) {
      throw new AppException(
        400,
        ErrorCode.EMAIL_NOT_VERIFIED,
        'Email is not verified.',
      );
    }

    await this.rateLimitService.clear(emailIpKey);

    const centre = await this.centreModel.findById(user.centreId).exec();
    if (!centre) {
      throw new AppException(
        404,
        ErrorCode.CENTRE_NOT_FOUND,
        'Centre not found.',
      );
    }

    user.lastLoginAt = new Date();
    await user.save();
    if (this.sheetsSyncService) {
      await this.sheetsSyncService
        .syncUserProfileFromSheet(user)
        .catch(() => undefined);
    }

    const tokens = await this.sessionsService.createSession({
      userId: user._id,
      role: user.role,
      centreId: centre._id,
      deviceName: dto.deviceName,
    });

    let firebaseToken: string | undefined;
    if (this.firebaseApp) {
      try {
        firebaseToken = await this.firebaseApp
          .auth()
          .createCustomToken(user._id.toString());
      } catch {
        // Non-fatal: client can fetch /auth/firebase-token if needed.
      }
    }

    return {
      user: this.toPublicUser(user, centre),
      ...tokens,
      ...(firebaseToken ? { firebaseToken } : {}),
    };
  }

  async refresh(refreshToken: string): Promise<TokenPair> {
    return this.sessionsService.rotateRefreshToken(refreshToken);
  }

  async logout(sid: string): Promise<void> {
    await this.sessionsService.revokeSession(sid);
  }

  async getMe(uid: string): Promise<{ user: PublicUserDto }> {
    const user = await this.userModel.findById(uid).exec();
    if (!user) {
      throw new AppException(401, ErrorCode.UNAUTHORIZED, 'User not found.');
    }
    const centre = await this.centreModel.findById(user.centreId).exec();
    if (!centre) {
      throw new AppException(
        404,
        ErrorCode.CENTRE_NOT_FOUND,
        'Centre not found.',
      );
    }
    if (this.sheetsSyncService) {
      await this.sheetsSyncService
        .syncUserProfileFromSheet(user)
        .catch(() => undefined);
    }
    return { user: this.toPublicUser(user, centre) };
  }

  async updateProfile(
    uid: string,
    dto: UpdateProfileDto,
  ): Promise<{ user: PublicUserDto }> {
    const user = await this.userModel
      .findByIdAndUpdate(
        uid,
        {
          $set: {
            fullName: dto.fullName,
            mobileNumber: dto.mobileNumber,
            address: {
              houseNumber: dto.address.houseNumber ?? '',
              street: dto.address.street ?? '',
              area: dto.address.area ?? '',
              city: dto.address.city,
              state: dto.address.state,
              pinCode: dto.address.pinCode,
              country: 'India',
            },
          },
        },
        { new: true },
      )
      .exec();

    if (!user) {
      throw new AppException(401, ErrorCode.UNAUTHORIZED, 'User not found.');
    }

    const centre = await this.centreModel.findById(user.centreId).exec();
    if (!centre) {
      throw new AppException(
        404,
        ErrorCode.CENTRE_NOT_FOUND,
        'Centre not found.',
      );
    }
    if (this.sheetsSyncService) {
      await this.sheetsSyncService
        .syncUserProfileFromSheet(user)
        .catch(() => undefined);
    }
    return { user: this.toPublicUser(user, centre) };
  }

  async forgotPasswordSendOtp(
    dto: ForgotPasswordSendOtpDto,
    ip: string,
  ): Promise<{ message: string }> {
    const email = normalizeEmail(dto.email);
    const user = await this.userModel
      .findOne({ email })
      .select({ fullName: 1 })
      .lean()
      .exec();

    await this.otpService.sendOtp({
      email,
      fullName: user?.fullName ?? 'Devotee',
      purpose: 'reset',
      ip,
      actuallySend: Boolean(user),
    });

    return {
      message: 'If this email is registered, an OTP has been sent.',
    };
  }

  async forgotPasswordReset(
    dto: ForgotPasswordResetDto,
  ): Promise<{ message: string }> {
    if (dto.newPassword !== dto.confirmPassword) {
      throw new AppException(400, ErrorCode.VALIDATION_ERROR, 'Validation failed.', {
        fields: { confirmPassword: 'Passwords do not match.' },
      });
    }

    const email = normalizeEmail(dto.email);
    const user = await this.userModel.findOne({ email }).exec();

    await this.otpService.verifyAndConsumeResetOtp(
      email,
      dto.otp,
      Boolean(user),
    );

    if (!user) {
      throw new AppException(400, ErrorCode.OTP_INVALID, 'Invalid OTP code.');
    }

    const newHash = await argon2.hash(dto.newPassword, {
      type: argon2.argon2id,
    });

    user.passwordHash = newHash;
    user.passwordChangedAt = new Date();
    await user.save();

    await this.sessionsService.revokeAllUserSessions(user._id);

    return { message: 'Password updated successfully.' };
  }

  async createFirebaseCustomToken(
    uid: string,
  ): Promise<{ firebaseToken: string }> {
    if (!this.firebaseApp) {
      throw new AppException(
        503,
        ErrorCode.INTERNAL_ERROR,
        'Firebase service account is not configured.',
      );
    }

    const firebaseToken = await this.firebaseApp.auth().createCustomToken(uid);

    // Ensure Firestore user & centre profiles exist so Firestore security rules
    // (e.g. isSameCentreActiveUser) allow offline/online sync immediately.
    try {
      const user = await this.userModel.findById(uid).exec();
      if (user) {
        if (this.sheetsSyncService) {
          void this.sheetsSyncService
            .syncUserProfileFromSheet(user)
            .catch(() => undefined);
        }
        const firestore = this.firebaseApp.firestore();
        const centreId = user.centreId?.toString() ?? '';
        if (centreId) {
          const centre = await this.centreModel.findById(centreId).exec();
          if (centre) {
            const centreRef = firestore.collection('centres').doc(centreId);
            const centreSnap = await centreRef.get();
            if (!centreSnap.exists) {
              await centreRef.set({
                name: centre.name,
                code: centre.code,
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
              });
            }
          }
        }

        const userRef = firestore.collection('users').doc(uid);
        const userSnap = await userRef.get();
        if (!userSnap.exists) {
          await userRef.set({
            name: user.fullName,
            phone: user.mobileNumber,
            role: user.role,
            centreId,
            teamId: user.teamId ?? null,
            photoUrl: user.photoUrl ?? null,
            active: user.accountStatus === 'active',
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        } else {
          await userRef.set(
            {
              name: user.fullName,
              phone: user.mobileNumber,
              role: user.role,
              centreId,
              active: user.accountStatus === 'active',
            },
            { merge: true },
          );
        }
      }
    } catch (err) {
      this.logger.warn(
        `Failed to sync Firestore profile for uid=${uid}: ${(err as Error).message}`,
      );
    }

    return { firebaseToken };
  }
}
