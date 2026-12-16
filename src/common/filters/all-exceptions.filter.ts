import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { Response } from 'express';
import { ErrorCode } from '../constants/error-codes';
import { AppException } from '../exceptions/app.exception';

export interface ErrorResponseBody {
  statusCode: number;
  code: ErrorCode;
  message: string;
  retryAfterSeconds?: number;
  attemptsLeft?: number;
  fields?: Record<string, string>;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    if (exception instanceof AppException) {
      const body: ErrorResponseBody = {
        statusCode: exception.getStatus(),
        code: exception.code,
        message: exception.message,
      };
      if (exception.extras.retryAfterSeconds !== undefined) {
        body.retryAfterSeconds = exception.extras.retryAfterSeconds;
      }
      if (exception.extras.attemptsLeft !== undefined) {
        body.attemptsLeft = exception.extras.attemptsLeft;
      }
      if (exception.extras.fields !== undefined) {
        body.fields = exception.extras.fields;
      }
      response.status(body.statusCode).json(body);
      return;
    }

    if (exception instanceof ThrottlerException) {
      response.status(HttpStatus.TOO_MANY_REQUESTS).json({
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        code: ErrorCode.TOO_MANY_REQUESTS,
        message: 'Too many requests. Please try again later.',
      } satisfies ErrorResponseBody);
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const raw = exception.getResponse();
      const rawObj =
        typeof raw === 'object' && raw !== null
          ? (raw as Record<string, unknown>)
          : null;

      const body: ErrorResponseBody = {
        statusCode: status,
        code:
          status === HttpStatus.BAD_REQUEST
            ? ErrorCode.VALIDATION_ERROR
            : status === HttpStatus.UNAUTHORIZED
              ? ErrorCode.UNAUTHORIZED
              : ErrorCode.INTERNAL_ERROR,
        message:
          typeof raw === 'string'
            ? raw
            : typeof rawObj?.message === 'string'
              ? rawObj.message
              : exception.message,
      };
      if (rawObj?.fields && typeof rawObj.fields === 'object') {
        body.fields = rawObj.fields as Record<string, string>;
      }
      response.status(status).json(body);
      return;
    }

    // Never leak internal error details or stack traces to clients.
    this.logger.error('Unhandled internal exception');
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      code: ErrorCode.INTERNAL_ERROR,
      message: 'An unexpected error occurred.',
    } satisfies ErrorResponseBody);
  }
}
