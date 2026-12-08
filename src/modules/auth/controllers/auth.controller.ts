import { Body, Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthenticatedUser, CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Public } from '../../../common/decorators/public.decorator';
import { THROTTLE } from '../../../common/guards/throttler.config';
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  ForgotPasswordResponseDto,
  LoginDto,
  LoginResponseDto,
  MeResponseDto,
  OtpRequestDto,
  OtpRequestResponseDto,
  OtpVerifyDto,
  OwnerKeyDto,
  OwnerLoginDto,
  RefreshTokenDto,
  ResetPasswordDto,
  TokenPairResponseDto,
} from '../dto/auth.dto';
import { AuthService } from '../services/auth.service';

@ApiTags('auth')
@Throttle(THROTTLE.auth)
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Log in with email and password (orgSlug needed if the email is in several orgs)' })
  @ApiOkResponse({ type: LoginResponseDto })
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto);
  }

  @Public()
  @Throttle(THROTTLE.otpRequest)
  @Post('otp/request')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Send a 6-digit login code to a phone (3 per phone per 10 min, 10 per IP per hour)' })
  @ApiOkResponse({ type: OtpRequestResponseDto })
  requestOtp(@Body() dto: OtpRequestDto) {
    return this.auth.requestOtp(dto);
  }

  @Public()
  @Post('otp/verify')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify a phone code: logs in, or signs up a new devotee (firstName + acceptTerms)' })
  @ApiOkResponse({ type: LoginResponseDto })
  verifyOtp(@Body() dto: OtpVerifyDto) {
    return this.auth.verifyOtp(dto);
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rotate a refresh token for a new token pair' })
  @ApiOkResponse({ type: TokenPairResponseDto })
  refresh(@Body() dto: RefreshTokenDto) {
    return this.auth.refresh(dto);
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revoke a refresh token' })
  logout(@Body() dto: RefreshTokenDto) {
    return this.auth.logout(dto);
  }

  @Public()
  @Post('owner/check')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Platform owner sign-in address: is this key right? (404 when not)' })
  checkOwnerKey(@Body() dto: OwnerKeyDto) {
    return this.auth.checkOwnerKey(dto.key);
  }

  @Public()
  @Post('owner/login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Platform owner login, only with the secret key of the sign-in address' })
  @ApiOkResponse({ type: LoginResponseDto })
  ownerLogin(@Body() dto: OwnerLoginDto) {
    return this.auth.ownerLogin(dto);
  }

  @Public()
  @Throttle(THROTTLE.otpRequest)
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Email a one-time password reset link (same answer whether or not the email exists)' })
  @ApiOkResponse({ type: ForgotPasswordResponseDto })
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.auth.forgotPassword(dto);
  }

  @Public()
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Set a new password with the token from the reset link; ends all sessions' })
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.auth.resetPassword(dto);
  }

  @ApiBearerAuth('access-token')
  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Change my password; ends my other sessions and returns new tokens' })
  @ApiOkResponse({ type: TokenPairResponseDto })
  changePassword(@CurrentUser() user: AuthenticatedUser, @Body() dto: ChangePasswordDto) {
    return this.auth.changePassword(user, dto);
  }

  // A read for a logged-in user, called by frontends on navigation: general limit, not the login limit.
  @ApiBearerAuth('access-token')
  @Throttle(THROTTLE.general)
  @Get('me')
  @ApiOperation({ summary: 'Me: user, organisation, temple memberships with permissions, volunteer flag' })
  @ApiOkResponse({ type: MeResponseDto })
  me(@CurrentUser() user: AuthenticatedUser) {
    return this.auth.me(user);
  }
}
