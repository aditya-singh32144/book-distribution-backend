import { Controller, Get, Optional } from '@nestjs/common';
import { SheetsSyncService } from '../sheets/sheets-sync.service';

@Controller('health')
export class HealthController {
  constructor(
    @Optional() private readonly sheetsSyncService?: SheetsSyncService,
  ) {}

  @Get()
  getHealth() {
    return { status: 'ok' };
  }

  @Get('sync')
  getSyncStatus() {
    return {
      status: 'ok',
      sheetSync: this.sheetsSyncService?.getSyncStatus() ?? null,
    };
  }
}
