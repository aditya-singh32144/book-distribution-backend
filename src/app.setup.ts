import {
  INestApplication,
  ValidationError,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { json, urlencoded } from 'express';
import helmet from 'helmet';
import { ErrorCode } from './common/constants/error-codes';
import { AppException } from './common/exceptions/app.exception';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';

function flattenValidationErrors(
  errors: ValidationError[],
  parentPath = '',
): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const err of errors) {
    const path = parentPath ? `${parentPath}.${err.property}` : err.property;
    if (err.constraints) {
      const firstMsg = Object.values(err.constraints)[0];
      if (firstMsg) fields[path] = firstMsg;
    }
    if (err.children && err.children.length > 0) {
      Object.assign(fields, flattenValidationErrors(err.children, path));
    }
  }
  return fields;
}

export function configureApp(app: INestApplication): void {
  const config = app.get(ConfigService);
  const trustProxy = config.get<boolean>('TRUST_PROXY', false);
  if (trustProxy && 'set' in app) {
    (app as NestExpressApplication).set('trust proxy', 1);
  }

  app.setGlobalPrefix('api');

  app.use(helmet());
  app.use(json({ limit: '100kb' }));
  app.use(urlencoded({ extended: true, limit: '100kb' }));

  const corsRaw = config.get<string>('CORS_ORIGINS', 'http://localhost:3000');
  const origins = corsRaw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  app.enableCors({
    origin: origins.length === 1 && origins[0] === '*' ? true : origins,
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: (errors: ValidationError[]) => {
        const fields = flattenValidationErrors(errors);
        return new AppException(
          400,
          ErrorCode.VALIDATION_ERROR,
          'Validation failed.',
          { fields },
        );
      },
    }),
  );

  app.useGlobalFilters(new AllExceptionsFilter());
}
