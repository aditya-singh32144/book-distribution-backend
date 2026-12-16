import { HttpException } from '@nestjs/common';
import { ErrorCode } from '../constants/error-codes';

export interface AppErrorExtras {
  retryAfterSeconds?: number;
  attemptsLeft?: number;
  fields?: Record<string, string>;
}

export class AppException extends HttpException {
  readonly code: ErrorCode;
  readonly extras: AppErrorExtras;

  constructor(
    statusCode: number,
    code: ErrorCode,
    message: string,
    extras: AppErrorExtras = {},
  ) {
    super({ statusCode, code, message, ...extras }, statusCode);
    this.code = code;
    this.extras = extras;
  }
}
