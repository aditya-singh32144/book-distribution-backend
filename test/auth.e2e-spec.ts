import { INestApplication } from '@nestjs/common';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Connection, Model } from 'mongoose';
import * as request from 'supertest';
import { configureApp } from '../src/app.setup';
import { ErrorCode } from '../src/common/constants/error-codes';
import { MAIL_PROVIDER, MailProvider, SendOtpEmailParams } from '../src/mail/mail.interface';
import { EmailOtp, EmailOtpDocument } from '../src/otp/schemas/email-otp.schema';
import { Session, SessionDocument } from '../src/sessions/schemas/session.schema';
import { User, UserDocument } from '../src/users/schemas/user.schema';

class MockMailProvider implements MailProvider {
  public sent: SendOtpEmailParams[] = [];
  public shouldFail = false;

  async sendOtpEmail(params: SendOtpEmailParams): Promise<void> {
    if (this.shouldFail) {
      throw new Error('Simulated provider failure');
    }
    this.sent.push(params);
  }

  lastOtpFor(email: string): string {
    const found = [...this.sent]
      .reverse()
      .find((m) => m.to === email.trim().toLowerCase());
    if (!found) {
      throw new Error(`No OTP sent to ${email}`);
    }
    return found.otp;
  }
}

const VALID_ADDRESS = {
  houseNumber: '12B',
  street: 'Bhakti Marg',
  area: 'Vrindavan Enclave',
  city: 'Mathura',
  state: 'Uttar Pradesh',
  pinCode: '281121',
  country: 'India',
};

describe('Book Distribution Auth Backend (e2e)', () => {
  let replSet: MongoMemoryReplSet;
  let app: INestApplication;
  let mailMock: MockMailProvider;
  let connection: Connection;
  let otpModel: Model<EmailOtpDocument>;
  let userModel: Model<UserDocument>;
  let sessionModel: Model<SessionDocument>;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });

    process.env.NODE_ENV = 'test';
    process.env.PORT = '3000';
    process.env.MONGODB_URI = replSet.getUri();
    process.env.JWT_ACCESS_SECRET = 'test-access-secret-must-be-32-chars-min';
    process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-must-be-32-chars-min';
    process.env.OTP_HASH_SECRET = 'test-otp-hmac-secret-must-be-32-chars-min';
    process.env.EMAIL_PROVIDER = 'resend';
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.EMAIL_FROM = 'noreply@example.com';
    process.env.EMAIL_FROM_NAME = 'Book Distribution';
    process.env.CORS_ORIGINS = 'http://localhost:3000';
    process.env.TRUST_PROXY = 'false';

    const { AppModule } = await import('../src/app.module');

    mailMock = new MockMailProvider();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MAIL_PROVIDER)
      .useValue(mailMock)
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    connection = app.get<Connection>(getConnectionToken());
    otpModel = app.get<Model<EmailOtpDocument>>(getModelToken(EmailOtp.name));
    userModel = app.get<Model<UserDocument>>(getModelToken(User.name));
    sessionModel = app.get<Model<SessionDocument>>(getModelToken(Session.name));
  });

  afterEach(async () => {
    mailMock.sent = [];
    mailMock.shouldFail = false;
    const collections = connection.collections;
    for (const key of Object.keys(collections)) {
      await collections[key].deleteMany({});
    }
  });

  afterAll(async () => {
    if (app) await app.close();
    if (replSet) await replSet.stop();
  });

  async function registerUserViaOtp(params: {
    fullName: string;
    email: string;
    mobileNumber?: string;
    password?: string;
    centre: { mode: 'create' | 'join'; name?: string; code?: string };
  }) {
    const password = params.password ?? 'HareKrishna1';
    const sendRes = await request(app.getHttpServer())
      .post('/api/auth/send-email-otp')
      .send({ fullName: params.fullName, email: params.email });
    expect(sendRes.status).toBe(200);

    const otp = mailMock.lastOtpFor(params.email);
    const verifyRes = await request(app.getHttpServer())
      .post('/api/auth/verify-email-otp')
      .send({ email: params.email, otp });
    expect(verifyRes.status).toBe(200);

    return request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        fullName: params.fullName,
        email: params.email,
        mobileNumber: params.mobileNumber ?? '9876543210',
        address: VALID_ADDRESS,
        password,
        confirmPassword: password,
        centre: params.centre,
      });
  }

  it('GET /api/health returns ok', async () => {
    const res = await request(app.getHttpServer()).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('send-email-otp stores only HMAC hash and never plaintext OTP', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/auth/send-email-otp')
      .send({ fullName: 'राम दास', email: '  Ram.Das@Example.com  ' });

    expect(res.status).toBe(200);
    expect(res.body.expiresInSeconds).toBe(300);
    expect(res.body.resendAfterSeconds).toBe(60);

    const otp = mailMock.lastOtpFor('ram.das@example.com');
    const doc = await otpModel.findOne({ email: 'ram.das@example.com', purpose: 'register' });
    expect(doc).not.toBeNull();
    expect(doc!.otpHash).toBeTruthy();
    expect(doc!.otpHash).not.toBe(otp);
    expect(doc!.status).toBe('pending');
  });

  it('wrong OTP decrements attemptsLeft and locks on 5th wrong attempt', async () => {
    await request(app.getHttpServer())
      .post('/api/auth/send-email-otp')
      .send({ fullName: 'Test User', email: 'lock@example.com' })
      .expect(200);

    const realOtp = mailMock.lastOtpFor('lock@example.com');
    const wrongOtp = realOtp === '000000' ? '999999' : '000000';

    for (let i = 1; i <= 4; i++) {
      const res = await request(app.getHttpServer())
        .post('/api/auth/verify-email-otp')
        .send({ email: 'lock@example.com', otp: wrongOtp });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(ErrorCode.OTP_INVALID);
      expect(res.body.attemptsLeft).toBe(5 - i);
    }

    const fifth = await request(app.getHttpServer())
      .post('/api/auth/verify-email-otp')
      .send({ email: 'lock@example.com', otp: wrongOtp });
    expect(fifth.status).toBe(429);
    expect(fifth.body.code).toBe(ErrorCode.OTP_LOCKED);

    // Even the real OTP is rejected once locked
    const afterLock = await request(app.getHttpServer())
      .post('/api/auth/verify-email-otp')
      .send({ email: 'lock@example.com', otp: realOtp });
    expect(afterLock.status).toBe(429);
    expect(afterLock.body.code).toBe(ErrorCode.OTP_LOCKED);
  });

  it('expired OTP returns 400 OTP_EXPIRED', async () => {
    await request(app.getHttpServer())
      .post('/api/auth/send-email-otp')
      .send({ fullName: 'Test User', email: 'expired@example.com' })
      .expect(200);

    const otp = mailMock.lastOtpFor('expired@example.com');
    await otpModel.updateOne(
      { email: 'expired@example.com', purpose: 'register' },
      { $set: { expiresAt: new Date(Date.now() - 1000) } },
    );

    const res = await request(app.getHttpServer())
      .post('/api/auth/verify-email-otp')
      .send({ email: 'expired@example.com', otp });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(ErrorCode.OTP_EXPIRED);
  });

  it('resend cooldown enforces 60s and replaces old OTP', async () => {
    await request(app.getHttpServer())
      .post('/api/auth/send-email-otp')
      .send({ fullName: 'Test User', email: 'resend@example.com' })
      .expect(200);

    const firstOtp = mailMock.lastOtpFor('resend@example.com');

    const tooSoon = await request(app.getHttpServer())
      .post('/api/auth/send-email-otp')
      .send({ fullName: 'Test User', email: 'resend@example.com' });
    expect(tooSoon.status).toBe(429);
    expect(tooSoon.body.code).toBe(ErrorCode.RESEND_COOLDOWN);
    expect(tooSoon.body.retryAfterSeconds).toBeGreaterThan(0);

    // Move lastSentAt back by 61 seconds
    await otpModel.updateOne(
      { email: 'resend@example.com', purpose: 'register' },
      { $set: { lastSentAt: new Date(Date.now() - 61_000) } },
    );

    await request(app.getHttpServer())
      .post('/api/auth/send-email-otp')
      .send({ fullName: 'Test User', email: 'resend@example.com' })
      .expect(200);

    const secondOtp = mailMock.lastOtpFor('resend@example.com');
    if (firstOtp !== secondOtp) {
      const oldTry = await request(app.getHttpServer())
        .post('/api/auth/verify-email-otp')
        .send({ email: 'resend@example.com', otp: firstOtp });
      expect(oldTry.status).toBe(400);
      expect(oldTry.body.code).toBe(ErrorCode.OTP_INVALID);
    }

    await request(app.getHttpServer())
      .post('/api/auth/verify-email-otp')
      .send({ email: 'resend@example.com', otp: secondOtp })
      .expect(200);
  });

  it('verified record is single use', async () => {
    await request(app.getHttpServer())
      .post('/api/auth/send-email-otp')
      .send({ fullName: 'Single Use', email: 'single@example.com' })
      .expect(200);
    const otp = mailMock.lastOtpFor('single@example.com');

    await request(app.getHttpServer())
      .post('/api/auth/verify-email-otp')
      .send({ email: 'single@example.com', otp })
      .expect(200);

    const secondVerify = await request(app.getHttpServer())
      .post('/api/auth/verify-email-otp')
      .send({ email: 'single@example.com', otp });
    expect(secondVerify.status).toBe(400);
    expect(secondVerify.body.code).toBe(ErrorCode.OTP_NOT_REQUESTED);
  });

  it('failed email send rolls back OTP and does not trigger cooldown', async () => {
    mailMock.shouldFail = true;
    const failed = await request(app.getHttpServer())
      .post('/api/auth/send-email-otp')
      .send({ fullName: 'Fail User', email: 'failmail@example.com' });
    expect(failed.status).toBe(503);
    expect(failed.body.code).toBe(ErrorCode.EMAIL_SEND_FAILED);

    mailMock.shouldFail = false;
    const retry = await request(app.getHttpServer())
      .post('/api/auth/send-email-otp')
      .send({ fullName: 'Fail User', email: 'failmail@example.com' });
    expect(retry.status).toBe(200);
  });

  it('register without verification or with another email fails', async () => {
    const noOtp = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        fullName: 'Unverified User',
        email: 'unverified@example.com',
        mobileNumber: '9876543210',
        address: VALID_ADDRESS,
        password: 'HareKrishna1',
        confirmPassword: 'HareKrishna1',
        centre: { mode: 'create', name: 'Temple Centre' },
      });
    expect(noOtp.status).toBe(400);
    expect(noOtp.body.code).toBe(ErrorCode.EMAIL_NOT_VERIFIED);

    // Verify email A, attempt register with email B
    await request(app.getHttpServer())
      .post('/api/auth/send-email-otp')
      .send({ fullName: 'User A', email: 'usera@example.com' })
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/auth/verify-email-otp')
      .send({ email: 'usera@example.com', otp: mailMock.lastOtpFor('usera@example.com') })
      .expect(200);

    const mismatch = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        fullName: 'User B',
        email: 'userb@example.com',
        mobileNumber: '9876543210',
        address: VALID_ADDRESS,
        password: 'HareKrishna1',
        confirmPassword: 'HareKrishna1',
        centre: { mode: 'create', name: 'Temple Centre' },
      });
    expect(mismatch.status).toBe(400);
    expect(mismatch.body.code).toBe(ErrorCode.EMAIL_NOT_VERIFIED);
  });

  it('register create & join, duplicate email, and transaction rollback on bad centre code', async () => {
    // 1. Rollback test: verify OTP, then try join with non-existent centre code
    await request(app.getHttpServer())
      .post('/api/auth/send-email-otp')
      .send({ fullName: 'Rollback User', email: 'rollback@example.com' })
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/auth/verify-email-otp')
      .send({
        email: 'rollback@example.com',
        otp: mailMock.lastOtpFor('rollback@example.com'),
      })
      .expect(200);

    const failedJoin = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        fullName: 'Rollback User',
        email: 'rollback@example.com',
        mobileNumber: '9876543210',
        address: VALID_ADDRESS,
        password: 'HareKrishna1',
        confirmPassword: 'HareKrishna1',
        centre: { mode: 'join', code: 'ZZZZ99' },
      });
    expect(failedJoin.status).toBe(404);
    expect(failedJoin.body.code).toBe(ErrorCode.CENTRE_NOT_FOUND);
    expect(await userModel.findOne({ email: 'rollback@example.com' })).toBeNull();

    // 2. Create centre -> admin with 6-char code
    const adminReg = await registerUserViaOtp({
      fullName: 'Admin One',
      email: 'admin1@example.com',
      centre: { mode: 'create', name: 'Vrindavan Mandir' },
    });
    expect(adminReg.status).toBe(201);
    expect(adminReg.body.user.role).toBe('admin');
    expect(adminReg.body.user.centre.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    const centreCode = adminReg.body.user.centre.code as string;

    // Duplicate email rejected at send-email-otp
    const dupOtp = await request(app.getHttpServer())
      .post('/api/auth/send-email-otp')
      .send({ fullName: 'Admin One', email: 'admin1@example.com' });
    expect(dupOtp.status).toBe(409);
    expect(dupOtp.body.code).toBe(ErrorCode.EMAIL_ALREADY_REGISTERED);

    // 3. Validate centre code endpoint
    const valRes = await request(app.getHttpServer())
      .post('/api/centres/validate-code')
      .send({ code: centreCode });
    expect(valRes.status).toBe(200);
    expect(valRes.body).toEqual({ valid: true, name: 'Vrindavan Mandir' });

    // 4. Join centre -> devotee (no centre.code in /me)
    const devReg = await registerUserViaOtp({
      fullName: 'Devotee One',
      email: 'dev1@example.com',
      mobileNumber: '09876543211',
      centre: { mode: 'join', code: centreCode },
    });
    expect(devReg.status).toBe(201);
    expect(devReg.body.user.role).toBe('devotee');
    expect(devReg.body.user.mobileNumber).toBe('+919876543211');
    expect(devReg.body.user.mobileVerified).toBe(false);
    expect(devReg.body.user.centre.code).toBeUndefined();
  });

  it('login, identical invalid credentials, suspended account, and rate limit', async () => {
    await registerUserViaOtp({
      fullName: 'Login User',
      email: 'login@example.com',
      centre: { mode: 'create', name: 'Login Centre' },
    });

    const okLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'LOGIN@example.com', password: 'HareKrishna1' });
    expect(okLogin.status).toBe(200);
    expect(okLogin.body.accessToken).toBeTruthy();

    // Wrong password vs unknown email -> identical status, code, message
    const wrongPass = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'login@example.com', password: 'WrongPassword1' });
    const unknownEmail = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: 'WrongPassword1' });
    expect(wrongPass.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPass.body).toEqual(unknownEmail.body);
    expect(wrongPass.body.code).toBe(ErrorCode.INVALID_CREDENTIALS);

    // 4 more failed attempts (total 5) -> 6th triggers TOO_MANY_ATTEMPTS
    for (let i = 0; i < 4; i++) {
      await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'login@example.com', password: 'WrongPassword1' })
        .expect(401);
    }
    const sixthAttempt = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'login@example.com', password: 'WrongPassword1' });
    expect(sixthAttempt.status).toBe(429);
    expect(sixthAttempt.body.code).toBe(ErrorCode.TOO_MANY_ATTEMPTS);

    // Suspended account
    await userModel.updateOne(
      { email: 'login@example.com' },
      { $set: { accountStatus: 'suspended' } },
    );
    await registerUserViaOtp({
      fullName: 'Suspended User',
      email: 'susp@example.com',
      centre: { mode: 'create', name: 'Susp Centre' },
    });
    await userModel.updateOne(
      { email: 'susp@example.com' },
      { $set: { accountStatus: 'suspended' } },
    );
    const suspLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'susp@example.com', password: 'HareKrishna1' });
    expect(suspLogin.status).toBe(403);
    expect(suspLogin.body.code).toBe(ErrorCode.ACCOUNT_SUSPENDED);
  });

  it('refresh rotation, 60s retry grace, reuse revocation, logout, /me, profile', async () => {
    const reg = await registerUserViaOtp({
      fullName: 'Token User',
      email: 'tokens@example.com',
      centre: { mode: 'create', name: 'Token Centre' },
    });
    const access1 = reg.body.accessToken as string;
    const refresh1 = reg.body.refreshToken as string;

    // /me works and excludes passwordHash
    const meRes = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${access1}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.passwordHash).toBeUndefined();
    expect(meRes.body.user.centre.code).toBeTruthy();

    // Update profile
    const profRes = await request(app.getHttpServer())
      .put('/api/auth/profile')
      .set('Authorization', `Bearer ${access1}`)
      .send({
        fullName: 'सीता देवी',
        mobileNumber: '+91 98765 11111',
        address: { ...VALID_ADDRESS, city: 'Vrindavan' },
      });
    expect(profRes.status).toBe(200);
    expect(profRes.body.user.fullName).toBe('सीता देवी');
    expect(profRes.body.user.address.city).toBe('Vrindavan');

    // Rotate refresh1 -> refresh2
    const rot1 = await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .send({ refreshToken: refresh1 });
    expect(rot1.status).toBe(200);
    const refresh2 = rot1.body.refreshToken as string;
    expect(refresh2).not.toBe(refresh1);

    // 60s retry grace: reusing refresh1 within 60s succeeds
    const grace = await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .send({ refreshToken: refresh1 });
    expect(grace.status).toBe(200);
    const refresh3 = grace.body.refreshToken as string;

    // Move rotatedAt back > 60s and reuse old token -> revokes session!
    await sessionModel.updateMany(
      {},
      { $set: { rotatedAt: new Date(Date.now() - 65_000) } },
    );
    const reuseAfterGrace = await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .send({ refreshToken: refresh1 });
    expect(reuseAfterGrace.status).toBe(401);
    expect(reuseAfterGrace.body.code).toBe(ErrorCode.REFRESH_INVALID);

    // Now even refresh3 is revoked
    const afterRevoke = await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .send({ refreshToken: refresh3 });
    expect(afterRevoke.status).toBe(401);

    // Fresh login + logout revokes access token immediately
    const login2 = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'tokens@example.com', password: 'HareKrishna1' })
      .expect(200);
    const access2 = login2.body.accessToken as string;

    await request(app.getHttpServer())
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${access2}`)
      .send({})
      .expect(204);

    const meAfterLogout = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${access2}`);
    expect(meAfterLogout.status).toBe(401);
    expect(meAfterLogout.body.code).toBe(ErrorCode.UNAUTHORIZED);
  });

  it('forgot-password flow updates password and revokes all sessions', async () => {
    const reg = await registerUserViaOtp({
      fullName: 'Reset User',
      email: 'reset@example.com',
      centre: { mode: 'create', name: 'Reset Centre' },
    });
    const access1 = reg.body.accessToken as string;

    // Unknown email still returns 200 with exact message and sends no email
    const unknownSend = await request(app.getHttpServer())
      .post('/api/auth/forgot-password/send-otp')
      .send({ email: 'ghost@example.com' });
    expect(unknownSend.status).toBe(200);
    expect(unknownSend.body.message).toBe(
      'Agar ye email registered hai to OTP bheja gaya hai',
    );
    expect(mailMock.sent.some((m) => m.to === 'ghost@example.com')).toBe(false);

    // Unknown email reset behaves like wrong OTP
    const unknownReset = await request(app.getHttpServer())
      .post('/api/auth/forgot-password/reset')
      .send({
        email: 'ghost@example.com',
        otp: '123456',
        newPassword: 'NewPassword1',
        confirmPassword: 'NewPassword1',
      });
    expect(unknownReset.status).toBe(400);
    expect(unknownReset.body.code).toBe(ErrorCode.OTP_INVALID);

    // Real user reset
    await request(app.getHttpServer())
      .post('/api/auth/forgot-password/send-otp')
      .send({ email: 'reset@example.com' })
      .expect(200);
    const resetOtp = mailMock.lastOtpFor('reset@example.com');

    await request(app.getHttpServer())
      .post('/api/auth/forgot-password/reset')
      .send({
        email: 'reset@example.com',
        otp: resetOtp,
        newPassword: 'NewPassword1',
        confirmPassword: 'NewPassword1',
      })
      .expect(200);

    // Old session revoked
    const meOld = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${access1}`);
    expect(meOld.status).toBe(401);

    // New password works
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'reset@example.com', password: 'NewPassword1' })
      .expect(200);
  });

  it('rejects NoSQL injection keys and invalid fields with VALIDATION_ERROR', async () => {
    const nosql = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'a@b.com', password: 'Password1', $gt: '' });
    expect(nosql.status).toBe(400);
    expect(nosql.body.code).toBe(ErrorCode.VALIDATION_ERROR);

    const badFields = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        fullName: '   ',
        email: 'not-an-email',
        mobileNumber: '12345',
        address: {
          houseNumber: '',
          street: 'a',
          area: 'b',
          city: 'c',
          state: 'InvalidState',
          pinCode: '012345',
        },
        password: 'weak',
        confirmPassword: 'other',
        centre: { mode: 'join', code: 'IO0011' },
      });
    expect(badFields.status).toBe(400);
    expect(badFields.body.code).toBe(ErrorCode.VALIDATION_ERROR);
    expect(badFields.body.fields).toBeDefined();
  });
});
