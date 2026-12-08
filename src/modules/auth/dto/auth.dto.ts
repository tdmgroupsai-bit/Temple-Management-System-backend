import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TempleMemberType, UserRole } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { IsPhone } from '../../../common/utils/phone';

export class LoginDto {
  @ApiProperty({ example: 'superadmin@demojaintrust.org' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  email!: string;

  @ApiProperty({ example: 'SuperAdmin@123' })
  @IsString()
  @IsNotEmpty()
  password!: string;

  @ApiPropertyOptional({
    example: 'demo-jain-trust',
    description: 'Required only when the same email exists in more than one organisation',
  })
  @IsOptional()
  @IsString()
  orgSlug?: string;
}

export class OtpRequestDto {
  @ApiProperty({ example: 'demo-jain-trust' })
  @IsString()
  @IsNotEmpty()
  orgSlug!: string;

  @ApiProperty({ example: '+919999900001', description: 'E.164; Indian 10-digit numbers are accepted' })
  @IsPhone()
  phone!: string;
}

export class OtpVerifyDto extends OtpRequestDto {
  @ApiProperty({ example: '482913' })
  @Matches(/^\d{6}$/, { message: 'code must be 6 digits' })
  code!: string;

  @ApiPropertyOptional({ example: 'Rahul', description: 'Required when the phone has no account yet' })
  @IsOptional()
  @IsString()
  @Length(1, 60)
  firstName?: string;

  @ApiPropertyOptional({ example: 'Jain' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  lastName?: string;

  @ApiPropertyOptional({ example: true, description: 'Must be true when creating a new account' })
  @IsOptional()
  @IsBoolean()
  acceptTerms?: boolean;
}

export class ChangePasswordDto {
  @ApiProperty({ example: 'TempleAdmin@123' })
  @IsString()
  @IsNotEmpty()
  currentPassword!: string;

  @ApiProperty({ example: 'NewSecret@2026', minLength: 8 })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  newPassword!: string;
}

export class OwnerKeyDto {
  @ApiProperty({ description: 'The secret key from the platform owner sign-in address' })
  @IsString()
  @MaxLength(200)
  key!: string;
}

export class OwnerLoginDto extends OwnerKeyDto {
  @ApiProperty({ example: 'owner@example.org' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  email!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  password!: string;
}

export class ForgotPasswordDto {
  @ApiProperty({ example: 'munim@demojaintrust.org' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  email!: string;
}

export class ForgotPasswordResponseDto {
  @ApiProperty({ example: true, description: 'Always true, whether or not the email has an account' })
  success!: boolean;

  @ApiPropertyOptional({ description: 'Development only, when no SMTP server is set: the reset link' })
  devResetUrl?: string;
}

export class ResetPasswordDto {
  @ApiProperty({ description: 'The token from the emailed link' })
  @IsString()
  @Length(64, 64)
  token!: string;

  @ApiProperty({ example: 'NewSecret@2026', minLength: 8 })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  newPassword!: string;
}

export class RefreshTokenDto {
  @ApiProperty({ description: 'The opaque refresh token issued at login' })
  @IsString()
  @IsNotEmpty()
  refreshToken!: string;
}

// ---- Responses -------------------------------------------------------------

export class UserResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiPropertyOptional({ format: 'uuid', nullable: true }) organizationId!: string | null;
  @ApiProperty({ enum: UserRole }) role!: UserRole;
  @ApiPropertyOptional({ example: 'admin.parshwanath@demojaintrust.org', nullable: true }) email!: string | null;
  @ApiPropertyOptional({ example: '+919900000001', nullable: true }) phone!: string | null;
  @ApiProperty() phoneVerified!: boolean;
  @ApiProperty({ example: 'Rahul' }) firstName!: string;
  @ApiPropertyOptional({ example: 'Jain', nullable: true }) lastName!: string | null;
  @ApiPropertyOptional({ format: 'uuid', nullable: true }) avatarFileId!: string | null;
  @ApiProperty() isActive!: boolean;
  @ApiPropertyOptional({ nullable: true }) lastLoginAt!: Date | null;
  @ApiProperty() createdAt!: Date;
}

export class TokenPairResponseDto {
  @ApiProperty({ example: 'eyJhbGciOiJIUzI1NiIs…' }) accessToken!: string;
  @ApiProperty({ example: 'NmE1YzQ0.3f9c0b7e…' }) refreshToken!: string;
  @ApiProperty({ example: '15m' }) expiresIn!: string;
}

export class LoginResponseDto extends TokenPairResponseDto {
  @ApiProperty({ type: UserResponseDto }) user!: UserResponseDto;
}

export class OtpRequestResponseDto {
  @ApiProperty({ example: true }) sent!: boolean;
  @ApiProperty({ example: 300 }) expiresInSeconds!: number;
  @ApiPropertyOptional({ example: '482913', description: 'Only when OTP_DEV_MODE=true' }) devCode?: string;
}

class MembershipDesignationDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'Munim Saab' }) name!: string;
}

export class MembershipDto {
  @ApiProperty({ format: 'uuid' }) templeId!: string;
  @ApiProperty({ example: 'Shri Parshwanath Jain Mandir' }) templeName!: string;
  @ApiProperty({ example: 'shri-parshwanath-jain-mandir' }) templeSlug!: string;
  @ApiProperty({ enum: TempleMemberType }) memberType!: TempleMemberType;
  @ApiPropertyOptional({ type: MembershipDesignationDto, nullable: true })
  designation!: MembershipDesignationDto | null;
  @ApiProperty({ example: ['attendance.mark_own', 'expense.create'], type: [String] }) permissions!: string[];
}

class MeOrganizationDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'Shri Jain Shwetambar Trust (Demo)' }) name!: string;
  @ApiProperty({ example: 'demo-jain-trust' }) slug!: string;
}

export class MeResponseDto {
  @ApiProperty({ type: UserResponseDto }) user!: UserResponseDto;
  @ApiPropertyOptional({ type: MeOrganizationDto, nullable: true }) organization!: MeOrganizationDto | null;
  @ApiProperty({ type: [MembershipDto] }) memberships!: MembershipDto[];
  @ApiProperty({ example: false }) isVolunteer!: boolean;
  @ApiProperty({ example: 1 }) followingCount!: number;
}
