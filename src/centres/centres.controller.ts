import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import { Request } from 'express';
import { ErrorCode } from '../common/constants/error-codes';
import { AppException } from '../common/exceptions/app.exception';
import { getClientIp } from '../common/utils/client-ip.util';
import { RateLimitService } from '../ratelimit/ratelimit.service';
import { CentresService } from './centres.service';
import { ValidateCentreCodeDto } from './dto/validate-centre-code.dto';

@Controller('centres')
export class CentresController {
  constructor(
    private readonly centresService: CentresService,
    private readonly rateLimitService: RateLimitService,
  ) {}

  @Post('validate-code')
  @HttpCode(200)
  async validateCode(
    @Body() dto: ValidateCentreCodeDto,
    @Req() req: Request,
  ): Promise<{ valid: true; name: string }> {
    const ip = getClientIp(req);
    const limit = await this.rateLimitService.hit(
      `centre-validate:ip:${ip}`,
      20,
      600,
    );
    if (!limit.allowed) {
      throw new AppException(
        429,
        ErrorCode.TOO_MANY_REQUESTS,
        'Too many requests. Please try again later.',
        { retryAfterSeconds: limit.retryAfterSeconds },
      );
    }

    const centre = await this.centresService.findByCode(dto.code);
    return { valid: true, name: centre.name };
  }
}
