import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { MongooseModule } from '@nestjs/mongoose';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module';
import { CentresModule } from './centres/centres.module';
import { NoSqlSanitizeMiddleware } from './common/middleware/nosql-sanitize.middleware';
import { envValidationSchema } from './config/env.validation';
import { HealthModule } from './health/health.module';
import { MailModule } from './mail/mail.module';
import { OtpModule } from './otp/otp.module';
import { RateLimitModule } from './ratelimit/ratelimit.module';
import { SessionsModule } from './sessions/sessions.module';
import { SheetsModule } from './sheets/sheets.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: envValidationSchema,
    }),
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        uri: config.getOrThrow<string>('MONGODB_URI'),
      }),
    }),
    ThrottlerModule.forRoot([
      {
        ttl: 60_000,
        limit: 100,
      },
    ]),
    RateLimitModule,
    MailModule,
    OtpModule,
    SessionsModule,
    UsersModule,
    CentresModule,
    SheetsModule,
    AuthModule,
    HealthModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(NoSqlSanitizeMiddleware).forRoutes('*');
  }
}
