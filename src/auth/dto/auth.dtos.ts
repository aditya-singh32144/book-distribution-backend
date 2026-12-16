import { Transform, Type } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  CENTRE_CODE_REGEX,
  FULL_NAME_REGEX,
  INDIAN_STATES_AND_UTS,
  OTP_REGEX,
  PASSWORD_REGEX,
  PIN_CODE_REGEX,
  normalizeEmail,
  normalizeIndianMobile,
} from '../../common/validation/validation.constants';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const cleanEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? normalizeEmail(value) : value;

export class SendEmailOtpDto {
  @IsString()
  @Transform(trimString)
  @Matches(FULL_NAME_REGEX, {
    message: 'Full name must be 2-60 valid characters.',
  })
  fullName!: string;

  @IsString()
  @Transform(cleanEmail)
  @MaxLength(254)
  @IsEmail({}, { message: 'Please enter a valid email address.' })
  email!: string;
}

export class VerifyEmailOtpDto {
  @IsString()
  @Transform(cleanEmail)
  @MaxLength(254)
  @IsEmail({}, { message: 'Please enter a valid email address.' })
  email!: string;

  @IsString()
  @Transform(trimString)
  @Matches(OTP_REGEX, { message: 'OTP must be exactly 6 digits.' })
  otp!: string;
}

export class AddressDto {
  @IsOptional()
  @IsString()
  @Transform(trimString)
  @Length(0, 50)
  houseNumber?: string;

  @IsOptional()
  @IsString()
  @Transform(trimString)
  @Length(0, 100)
  street?: string;

  @IsOptional()
  @IsString()
  @Transform(trimString)
  @Length(0, 100)
  area?: string;

  @IsString()
  @Transform(trimString)
  @Length(2, 60)
  city!: string;

  @IsString()
  @Transform(trimString)
  @IsIn(INDIAN_STATES_AND_UTS, {
    message: 'State must be a valid Indian state or union territory.',
  })
  state!: string;

  @IsString()
  @Transform(trimString)
  @Matches(PIN_CODE_REGEX, { message: 'PIN code must be a valid 6-digit Indian PIN.' })
  pinCode!: string;

  @IsOptional()
  @IsString()
  @Transform(trimString)
  @IsIn(['India'], { message: 'Country must be India.' })
  country?: string;
}

export class CentreChoiceDto {
  @IsString()
  @IsIn(['join', 'create'])
  mode!: 'join' | 'create';

  @ValidateIf((o: CentreChoiceDto) => o.mode === 'join')
  @IsString()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @Matches(CENTRE_CODE_REGEX, {
    message: 'Centre code must be 6 characters (A-H, J-N, P-Z, 2-9).',
  })
  code?: string;

  @ValidateIf((o: CentreChoiceDto) => o.mode === 'create')
  @IsString()
  @Transform(trimString)
  @Length(3, 80, { message: 'Centre name must be 3-80 characters.' })
  name?: string;
}

export class RegisterDto {
  @IsString()
  @Transform(trimString)
  @Matches(FULL_NAME_REGEX, {
    message: 'Full name must be 2-60 valid characters.',
  })
  fullName!: string;

  @IsString()
  @Transform(cleanEmail)
  @MaxLength(254)
  @IsEmail({}, { message: 'Please enter a valid email address.' })
  email!: string;

  @IsString()
  @Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    return normalizeIndianMobile(value) ?? '';
  })
  @Matches(/^\+91[6-9]\d{9}$/, {
    message: 'Mobile number must be a valid 10-digit Indian number.',
  })
  mobileNumber!: string;

  @ValidateNested()
  @Type(() => AddressDto)
  @IsNotEmpty()
  address!: AddressDto;

  @IsString()
  @Matches(PASSWORD_REGEX, {
    message:
      'Password must be 8-64 characters with uppercase, lowercase, and a digit.',
  })
  password!: string;

  @IsString()
  @IsNotEmpty()
  confirmPassword!: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => CentreChoiceDto)
  centre?: CentreChoiceDto;

  @IsOptional()
  @IsString()
  @Transform(trimString)
  @MaxLength(100)
  deviceName?: string;
}

export class LoginDto {
  @IsString()
  @Transform(cleanEmail)
  @MaxLength(254)
  @IsEmail({}, { message: 'Please enter a valid email address.' })
  email!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(64)
  password!: string;

  @IsOptional()
  @IsString()
  @Transform(trimString)
  @MaxLength(100)
  deviceName?: string;
}

export class RefreshTokenDto {
  @IsString()
  @IsNotEmpty()
  refreshToken!: string;
}

export class LogoutDto {
  @IsOptional()
  @IsString()
  refreshToken?: string;
}

export class UpdateProfileDto {
  @IsString()
  @Transform(trimString)
  @Matches(FULL_NAME_REGEX, {
    message: 'Full name must be 2-60 valid characters.',
  })
  fullName!: string;

  @IsString()
  @Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    return normalizeIndianMobile(value) ?? '';
  })
  @Matches(/^\+91[6-9]\d{9}$/, {
    message: 'Mobile number must be a valid 10-digit Indian number.',
  })
  mobileNumber!: string;

  @ValidateNested()
  @Type(() => AddressDto)
  @IsNotEmpty()
  address!: AddressDto;
}

export class ForgotPasswordSendOtpDto {
  @IsString()
  @Transform(cleanEmail)
  @MaxLength(254)
  @IsEmail({}, { message: 'Please enter a valid email address.' })
  email!: string;
}

export class ForgotPasswordResetDto {
  @IsString()
  @Transform(cleanEmail)
  @MaxLength(254)
  @IsEmail({}, { message: 'Please enter a valid email address.' })
  email!: string;

  @IsString()
  @Transform(trimString)
  @Matches(OTP_REGEX, { message: 'OTP must be exactly 6 digits.' })
  otp!: string;

  @IsString()
  @Matches(PASSWORD_REGEX, {
    message:
      'Password must be 8-64 characters with uppercase, lowercase, and a digit.',
  })
  newPassword!: string;

  @IsString()
  @IsNotEmpty()
  confirmPassword!: string;
}
