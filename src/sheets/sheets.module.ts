import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Centre, CentreSchema } from '../centres/schemas/centre.schema';
import { SessionsModule } from '../sessions/sessions.module';
import { User, UserSchema } from '../users/schemas/user.schema';
import { UsersModule } from '../users/users.module';
import {
  SheetDevotee,
  SheetDevoteeSchema,
} from './schemas/sheet-devotee.schema';
import { SheetsController } from './sheets.controller';
import { SheetsSyncService } from './sheets-sync.service';

@Module({
  imports: [
    SessionsModule,
    UsersModule,
    MongooseModule.forFeature([
      { name: SheetDevotee.name, schema: SheetDevoteeSchema },
      { name: User.name, schema: UserSchema },
      { name: Centre.name, schema: CentreSchema },
    ]),
  ],
  controllers: [SheetsController],
  providers: [SheetsSyncService],
  exports: [SheetsSyncService],
})
export class SheetsModule {}
