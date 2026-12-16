import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type UserRole = 'devotee' | 'teamLeader' | 'admin';
export type AccountStatus = 'active' | 'suspended';

@Schema({ _id: false })
export class UserAddress {
  @Prop({ required: false, default: '', trim: true })
  houseNumber!: string;

  @Prop({ required: false, default: '', trim: true })
  street!: string;

  @Prop({ required: false, default: '', trim: true })
  area!: string;

  @Prop({ required: true, trim: true })
  city!: string;

  @Prop({ required: true, trim: true })
  state!: string;

  @Prop({ required: true, trim: true })
  pinCode!: string;

  @Prop({ required: true, default: 'India' })
  country!: string;
}

export const UserAddressSchema = SchemaFactory.createForClass(UserAddress);

export type UserDocument = HydratedDocument<User>;

@Schema({ collection: 'users', timestamps: true })
export class User {
  @Prop({ required: true, trim: true })
  fullName!: string;

  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  email!: string;

  @Prop({ required: true, default: false })
  emailVerified!: boolean;

  @Prop({ type: Date, default: null })
  emailVerifiedAt!: Date | null;

  @Prop({ required: true, trim: true })
  mobileNumber!: string;

  @Prop({ required: true, default: false })
  mobileVerified!: boolean;

  @Prop({ type: UserAddressSchema, required: true })
  address!: UserAddress;

  @Prop({ required: true })
  passwordHash!: string;

  @Prop({
    required: true,
    enum: ['devotee', 'teamLeader', 'admin'],
    default: 'devotee',
  })
  role!: UserRole;

  @Prop({ type: Types.ObjectId, ref: 'Centre', required: true })
  centreId!: Types.ObjectId;

  @Prop({ type: String, default: null })
  teamId!: string | null;

  @Prop({ type: String, default: null })
  photoUrl!: string | null;

  @Prop({
    required: true,
    enum: ['active', 'suspended'],
    default: 'active',
  })
  accountStatus!: AccountStatus;

  @Prop({ type: Date, default: null })
  lastLoginAt!: Date | null;

  @Prop({ type: Date, default: null })
  passwordChangedAt!: Date | null;
}

export const UserSchema = SchemaFactory.createForClass(User);
