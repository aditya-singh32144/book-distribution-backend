import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { getClientIp } from '../common/utils/client-ip.util';
import { AuthService } from './auth.service';
import {
  ForgotPasswordResetDto,
  ForgotPasswordSendOtpDto,
  LoginDto,
  LogoutDto,
  RefreshTokenDto,
  RegisterDto,
  SendEmailOtpDto,
  UpdateProfileDto,
  VerifyEmailOtpDto,
} from './dto/auth.dtos';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('send-email-otp')
  @HttpCode(200)
  sendEmailOtp(@Body() dto: SendEmailOtpDto, @Req() req: Request) {
    return this.authService.sendEmailOtp(dto, getClientIp(req));
  }

  @Post('verify-email-otp')
  @HttpCode(200)
  verifyEmailOtp(@Body() dto: VerifyEmailOtpDto) {
    return this.authService.verifyEmailOtp(dto);
  }

  @Post('register')
  @HttpCode(201)
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('login')
  @HttpCode(200)
  login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.authService.login(dto, getClientIp(req));
  }

  @Post('refresh')
  @HttpCode(200)
  refresh(@Body() dto: RefreshTokenDto) {
    return this.authService.refresh(dto.refreshToken);
  }

  @Post('logout')
  @UseGuards(JwtAuthGuard)
  @HttpCode(204)
  async logout(
    @CurrentUser() user: AuthenticatedUser,
    @Body() _dto: LogoutDto,
  ): Promise<void> {
    await this.authService.logout(user.sid);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  getMe(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.getMe(user.uid);
  }

  @Put('profile')
  @UseGuards(JwtAuthGuard)
  updateProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.authService.updateProfile(user.uid, dto);
  }

  @Post('forgot-password/send-otp')
  @HttpCode(200)
  forgotPasswordSendOtp(
    @Body() dto: ForgotPasswordSendOtpDto,
    @Req() req: Request,
  ) {
    return this.authService.forgotPasswordSendOtp(dto, getClientIp(req));
  }

  @Post('forgot-password/reset')
  @HttpCode(200)
  forgotPasswordReset(@Body() dto: ForgotPasswordResetDto) {
    return this.authService.forgotPasswordReset(dto);
  }

  @Post('firebase-token')
  @UseGuards(JwtAuthGuard)
  @HttpCode(200)
  createFirebaseToken(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.createFirebaseCustomToken(user.uid);
  }
}
