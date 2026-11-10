import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Organization, OrganizationStatus, OtpPurpose, TempleMemberType, User, UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { PermissionService } from '../../../common/permissions/permission.service';
import { sanitizeUser } from '../../../common/utils/sanitize-user';
import { NotificationsService } from '../../notifications/services/notifications.service';
import { ChangePasswordDto, LoginDto, OtpRequestDto, OtpVerifyDto, RefreshTokenDto } from '../dto/auth.dto';
import { SessionsService } from './sessions.service';

export const BCRYPT_ROUNDS = 10;
const OTP_TTL_MS = 5 * 60_000;
const OTP_WINDOW_MS = 10 * 60_000;
const OTP_MAX_PER_WINDOW = 3;
const OTP_MAX_ATTEMPTS = 5;
const OTP_LOGIN_ROLES: UserRole[] = [UserRole.STAFF, UserRole.TEMPLE_ADMIN, UserRole.DEVOTEE];
/** Compared against when no user matches, so a wrong email costs the same time as a wrong password. */
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser', BCRYPT_ROUNDS);

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly sessions: SessionsService,
    private readonly permissions: PermissionService,
    private readonly notifications: NotificationsService,
  ) {}

  // ---- tokens ---------------------------------------------------------------

  private sha256(value: string): string {
    return crypto.createHash('sha256').update(value).digest('hex');
  }

  private parseDurationMs(duration: string): number {
    const match = /^(\d+)([smhd])$/.exec(duration.trim());
    if (!match) return 7 * 86_400_000;
    const unitMs: Record<string, number> = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };
    return parseInt(match[1], 10) * unitMs[match[2]];
  }

  async issueTokens(user: Pick<User, 'id' | 'role' | 'organizationId' | 'tokenVersion'>): Promise<TokenPair> {
    const accessToken = this.jwt.sign({
      sub: user.id,
      role: user.role,
      organizationId: user.organizationId,
      tv: user.tokenVersion,
    });
    const refreshToken = `${Buffer.from(user.id).toString('base64url')}.${crypto.randomBytes(48).toString('hex')}`;
    const ttl = this.parseDurationMs(this.config.get<string>('JWT_REFRESH_EXPIRES_IN', '7d'));
    await this.prisma.refreshToken.create({
      data: { userId: user.id, tokenHash: this.sha256(refreshToken), expiresAt: new Date(Date.now() + ttl) },
    });
    return { accessToken, refreshToken, expiresIn: this.config.get<string>('JWT_ACCESS_EXPIRES_IN', '15m') };
  }

  private assertOrgActive(organization: Pick<Organization, 'status'> | null): void {
    if (organization && organization.status !== OrganizationStatus.ACTIVE) {
      throw AppException.forbidden(ErrorCode.ORG_SUSPENDED, 'This organisation is suspended or archived');
    }
  }

  private async loginResult(user: User) {
    const updated = await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    return { ...(await this.issueTokens(updated)), user: sanitizeUser(updated) };
  }

  // ---- password login -------------------------------------------------------

  async login(dto: LoginDto) {
    const candidates = await this.prisma.user.findMany({
      where: { email: dto.email, isDeleted: false, ...(dto.orgSlug ? { organization: { slug: dto.orgSlug } } : {}) },
      include: { organization: true },
    });
    if (!dto.orgSlug && new Set(candidates.map((u) => u.organizationId)).size > 1) {
      throw AppException.badRequest(
        ErrorCode.ORG_REQUIRED,
        'This email is used in more than one organisation; send orgSlug',
      );
    }
    const user = candidates[0];
    const passwordOk = await bcrypt.compare(dto.password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !user.isActive || !user.passwordHash || !passwordOk) {
      throw AppException.unauthorized(ErrorCode.INVALID_CREDENTIALS, 'Invalid email or password');
    }
    this.assertOrgActive(user.organization);
    return this.loginResult(user);
  }

  // ---- OTP login ------------------------------------------------------------

  private otpHash(organizationId: string, phone: string, code: string): string {
    return this.sha256(`${organizationId}:${phone}:${code}`);
  }

  private async activeOrgBySlug(slug: string) {
    const organization = await this.prisma.organization.findUnique({ where: { slug } });
    if (!organization) throw AppException.notFound('Organisation not found');
    this.assertOrgActive(organization);
    return organization;
  }

  async requestOtp(dto: OtpRequestDto) {
    const organization = await this.activeOrgBySlug(dto.orgSlug);
    const recent = await this.prisma.otpCode.count({
      where: {
        organizationId: organization.id,
        phone: dto.phone,
        purpose: OtpPurpose.LOGIN,
        createdAt: { gte: new Date(Date.now() - OTP_WINDOW_MS) },
      },
    });
    if (recent >= OTP_MAX_PER_WINDOW) {
      throw AppException.tooMany(ErrorCode.TOO_MANY_REQUESTS, 'Too many codes for this phone; try again in 10 minutes');
    }

    const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
    await this.prisma.otpCode.create({
      data: {
        organizationId: organization.id,
        phone: dto.phone,
        codeHash: this.otpHash(organization.id, dto.phone, code),
        purpose: OtpPurpose.LOGIN,
        expiresAt: new Date(Date.now() + OTP_TTL_MS),
      },
    });
    const sent = await this.notifications.sendOtp(organization.id, dto.phone, code);
    const devMode = this.config.get<string>('OTP_DEV_MODE') === 'true';
    return { sent, expiresInSeconds: OTP_TTL_MS / 1000, ...(devMode ? { devCode: code } : {}) };
  }

  async verifyOtp(dto: OtpVerifyDto) {
    const organization = await this.activeOrgBySlug(dto.orgSlug);
    const otp = await this.prisma.otpCode.findFirst({
      where: { organizationId: organization.id, phone: dto.phone, purpose: OtpPurpose.LOGIN, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!otp) throw AppException.badRequest(ErrorCode.OTP_INVALID, 'Invalid code; request a new one');
    if (otp.attempts >= OTP_MAX_ATTEMPTS) {
      throw AppException.tooMany(ErrorCode.OTP_TOO_MANY_ATTEMPTS, 'Too many wrong attempts; request a new code');
    }
    if (otp.expiresAt < new Date()) throw AppException.badRequest(ErrorCode.OTP_EXPIRED, 'This code has expired');
    if (otp.codeHash !== this.otpHash(organization.id, dto.phone, dto.code)) {
      const updated = await this.prisma.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
      if (updated.attempts >= OTP_MAX_ATTEMPTS) {
        throw AppException.tooMany(ErrorCode.OTP_TOO_MANY_ATTEMPTS, 'Too many wrong attempts; request a new code');
      }
      throw AppException.badRequest(ErrorCode.OTP_INVALID, 'Invalid code');
    }

    const existing = await this.prisma.user.findFirst({
      where: { organizationId: organization.id, phone: dto.phone, isDeleted: false },
    });
    if (!existing && (!dto.firstName || dto.acceptTerms !== true)) {
      // The code stays valid so the app can resubmit with the sign-up fields.
      throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, [
        'firstName and acceptTerms: true are required to create an account',
      ]);
    }
    if (existing && (!existing.isActive || !OTP_LOGIN_ROLES.includes(existing.role))) {
      throw AppException.unauthorized(ErrorCode.INVALID_CREDENTIALS, 'This account cannot log in with a phone code');
    }

    const user = await this.prisma.$transaction(async (tx) => {
      const consumed = await tx.otpCode.updateMany({
        where: { id: otp.id, consumedAt: null },
        data: { consumedAt: new Date() },
      });
      if (consumed.count !== 1) throw AppException.badRequest(ErrorCode.OTP_INVALID, 'This code was already used');
      if (existing) {
        return tx.user.update({ where: { id: existing.id }, data: { phoneVerified: true } });
      }
      return tx.user.create({
        data: {
          organizationId: organization.id,
          role: UserRole.DEVOTEE,
          phone: dto.phone,
          phoneVerified: true,
          firstName: dto.firstName!,
          lastName: dto.lastName,
          devoteeProfile: { create: { termsAcceptedAt: new Date() } },
        },
      });
    });
    return this.loginResult(user);
  }

  // ---- refresh / logout / password -----------------------------------------

  private userIdFromRefreshToken(token: string): string {
    const parts = token.split('.');
    if (parts.length !== 2) throw AppException.unauthorized(ErrorCode.UNAUTHORIZED, 'Malformed refresh token');
    return Buffer.from(parts[0], 'base64url').toString('utf-8');
  }

  async refresh(dto: RefreshTokenDto): Promise<TokenPair> {
    const userId = this.userIdFromRefreshToken(dto.refreshToken);
    const stored = await this.prisma.refreshToken.findFirst({
      where: { userId, tokenHash: this.sha256(dto.refreshToken), revoked: false },
    });
    if (!stored || stored.expiresAt < new Date()) {
      throw AppException.unauthorized(ErrorCode.UNAUTHORIZED, 'Refresh token is invalid or expired');
    }
    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { organization: true } });
    if (!user || !user.isActive || user.isDeleted) {
      throw AppException.unauthorized(ErrorCode.TOKEN_REVOKED, 'This account is no longer active');
    }
    this.assertOrgActive(user.organization);

    const rotated = await this.prisma.refreshToken.updateMany({
      where: { id: stored.id, revoked: false },
      data: { revoked: true },
    });
    if (rotated.count !== 1) throw AppException.unauthorized(ErrorCode.UNAUTHORIZED, 'Refresh token already used');
    return this.issueTokens(user);
  }

  async logout(dto: RefreshTokenDto): Promise<{ success: boolean }> {
    const parts = dto.refreshToken.split('.');
    if (parts.length !== 2) return { success: false };
    const result = await this.prisma.refreshToken.updateMany({
      where: { tokenHash: this.sha256(dto.refreshToken), revoked: false },
      data: { revoked: true },
    });
    return { success: result.count > 0 };
  }

  async changePassword(actor: AuthenticatedUser, dto: ChangePasswordDto): Promise<TokenPair> {
    const user = await this.prisma.user.findUnique({ where: { id: actor.userId } });
    if (!user?.passwordHash || !(await bcrypt.compare(dto.currentPassword, user.passwordHash))) {
      throw AppException.unauthorized(ErrorCode.INVALID_CREDENTIALS, 'Current password is incorrect');
    }
    const passwordHash = await bcrypt.hash(dto.newPassword, BCRYPT_ROUNDS);
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash } });
      await this.sessions.revokeSessions(tx, { id: user.id });
      return tx.user.findUniqueOrThrow({ where: { id: user.id } });
    });
    this.sessions.invalidateCache();
    return this.issueTokens(updated);
  }

  // ---- /auth/me -------------------------------------------------------------

  async me(actor: AuthenticatedUser) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: actor.userId },
      include: {
        organization: { select: { id: true, name: true, slug: true } },
        volunteerProfile: { select: { isActive: true } },
        _count: { select: { follows: true } },
        templeMembership: {
          where: { isActive: true, temple: { isActive: true } },
          include: {
            temple: { select: { id: true, name: true, slug: true } },
            designation: { select: { id: true, name: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    const memberships = await Promise.all(
      user.templeMembership.map(async (m) => ({
        templeId: m.temple.id,
        templeName: m.temple.name,
        templeSlug: m.temple.slug,
        memberType: m.memberType,
        designation: m.memberType === TempleMemberType.STAFF ? m.designation : null,
        permissions: [...(await this.permissions.getEffective(actor, m.templeId))].sort(),
      })),
    );
    const { organization, volunteerProfile, _count, templeMembership: _memberships, ...rest } = user;
    return {
      user: sanitizeUser(rest),
      organization,
      memberships,
      isVolunteer: !!volunteerProfile?.isActive,
      followingCount: _count.follows,
    };
  }
}
