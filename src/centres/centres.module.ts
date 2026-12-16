import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CentresController } from './centres.controller';
import { CentresService } from './centres.service';
import { Centre, CentreSchema } from './schemas/centre.schema';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: Centre.name, schema: CentreSchema }]),
  ],
  controllers: [CentresController],
  providers: [CentresService],
  exports: [CentresService, MongooseModule],
})
export class CentresModule {}
