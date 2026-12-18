import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type SheetDevoteeDocument = HydratedDocument<SheetDevotee>;

@Schema({ collection: 'sheetDevotees', timestamps: true })
export class SheetDevotee {
  @Prop({ required: true, unique: true, trim: true })
  phoneNumber!: string;

  @Prop({ required: true, trim: true })
  name!: string;

  @Prop({ default: '', trim: true })
  facilitator!: string;

  @Prop({ default: '', trim: true })
  teamClass!: string;

  @Prop({ default: 0 })
  dailyTarget!: number;

  @Prop({ default: 0 })
  totalDistributed!: number;

  @Prop({ type: Map, of: Number, default: {} })
  dailyCounts!: Map<string, number>;

  @Prop({ type: Date, default: null })
  syncedAt!: Date | null;
}

export const SheetDevoteeSchema = SchemaFactory.createForClass(SheetDevotee);
