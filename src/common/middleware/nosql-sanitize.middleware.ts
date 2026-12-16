import { Injectable, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { ErrorCode } from '../constants/error-codes';
import { AppException } from '../exceptions/app.exception';

function findUnsafeKey(value: unknown, prefix = ''): string | null {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const found = findUnsafeKey(value[i], `${prefix}[${i}]`);
      if (found) return found;
    }
    return null;
  }

  if (value !== null && typeof value === 'object') {
    for (const key of Object.keys(value as Record<string, unknown>)) {
      if (key.startsWith('$') || key.includes('.')) {
        return prefix ? `${prefix}.${key}` : key;
      }
      const found = findUnsafeKey(
        (value as Record<string, unknown>)[key],
        prefix ? `${prefix}.${key}` : key,
      );
      if (found) return found;
    }
  }

  return null;
}

@Injectable()
export class NoSqlSanitizeMiddleware implements NestMiddleware {
  use(req: Request, _res: Response, next: NextFunction): void {
    const unsafeKey = findUnsafeKey(req.body);
    if (unsafeKey) {
      throw new AppException(
        400,
        ErrorCode.VALIDATION_ERROR,
        'Invalid field name in request body.',
        { fields: { [unsafeKey]: 'Invalid key name.' } },
      );
    }
    next();
  }
}
