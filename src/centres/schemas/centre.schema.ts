import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type CentreDocument = HydratedDocument<Centre>;

@Schema({ collection: 'centres', timestamps: true })
export class Centre {
  @Prop({ required: true, trim: true })
  name!: string;

  @Prop({ required: true, unique: true, uppercase: true, trim: true })
  code!: string;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  createdBy!: Types.ObjectId;

  @Prop({ type: String, required: false, unique: true, sparse: true, trim: true })
  areaKey?: string;
}

export const CentreSchema = SchemaFactory.createForClass(Centre);
