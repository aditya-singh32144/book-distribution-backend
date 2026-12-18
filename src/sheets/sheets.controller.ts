import { ForbiddenException, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { ErrorCode } from '../common/constants/error-codes';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { SheetsSyncService } from './sheets-sync.service';

@Controller('sync')
export class SheetsController {
  constructor(private readonly sheetsSyncService: SheetsSyncService) {}

  @Post('sheets')
  @UseGuards(JwtAuthGuard)
  @HttpCode(200)
  async triggerSync(@CurrentUser() user: AuthenticatedUser) {
    if (user.role !== 'admin') {
      throw new ForbiddenException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Only admins can trigger sheet sync.',
      });
    }
    return this.sheetsSyncService.syncNow();
  }
}
