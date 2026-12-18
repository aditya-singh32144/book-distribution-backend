import { Module } from '@nestjs/common';
import { SheetsModule } from '../sheets/sheets.module';
import { HealthController } from './health.controller';

@Module({
  imports: [SheetsModule],
  controllers: [HealthController],
})
export class HealthModule {}
