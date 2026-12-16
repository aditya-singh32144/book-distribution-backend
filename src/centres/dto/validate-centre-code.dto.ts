import { IsString, Matches } from 'class-validator';
import { Transform } from 'class-transformer';
import { CENTRE_CODE_REGEX } from '../../common/validation/validation.constants';

export class ValidateCentreCodeDto {
  @IsString()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @Matches(CENTRE_CODE_REGEX, {
    message: 'Centre code must be 6 characters (A-H, J-N, P-Z, 2-9).',
  })
  code!: string;
}
