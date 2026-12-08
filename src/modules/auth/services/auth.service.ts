import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Organization, OrganizationStatus, OtpPurpose, Prisma, TempleMemberType, User, UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { PermissionService } from '../../../common/permissions/permission.service';
import { sanitizeUser } from '../../../common/utils/sanitize-user';
import { EmailProvider } from '../../notifications/providers/email.provider';
import { NotificationsService } from '../../notifications/services/notifications.service';
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  OtpRequestDto,
  OtpVerifyDto,
  OwnerLoginDto,
  RefreshTokenDto,
  ResetPasswordDto,
} from '../dto/auth.dto';
import { passwordResetEmail } from '../password-reset-email';
import { SessionsService } from './sessions.service';

export const BCRYPT_ROUNDS = 10;
const OTP_TTL_MS = 5 * 60_000;
const OTP_WINDOW_MS = 10 * 60_000;
const OTP_MAX_PER_WINDOW = 3;
const OTP_MAX_ATTEMPTS = 5;
/** Codes one phone may be sent in 24 hours: caps code guessing across codes, and SMS cost. */
const OTP_MAX_PER_DAY = 12;
const LOGIN_MAX_FAILURES = 10;
const LOGIN_LOCK_WINDOW_MS = 15 * 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OTP_LOGIN_ROLES: UserRole[] = [UserRole.STAFF, UserRole.TEMPLE_ADMIN, UserRole.DEVOTEE];
/** Compared against when no user matches, so a wrong email costs the same time as a wrong password. */
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser', BCRYPT_ROUNDS);
const RESET_TTL_MINUTES = 30;
/** Reset emails one account may be sent per hour. */
const RESET_MAX_PER_HOUR = 3;

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly sessions: SessionsService,
    private readonly permissions: PermissionService,
    private readonly notifications: NotificationsService,
    private readonly email: EmailProvider,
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

  /** Wrong passwords per email in the last 15 minutes (in memory: the backend runs as one instance). */
  private readonly failedLogins = new Map<string, number[]>();

  private recentFailures(email: string): number[] {
    const since = Date.now() - LOGIN_LOCK_WINDOW_MS;
    const recent = (this.failedLogins.get(email) ?? []).filter((at) => at > since);
    if (recent.length) this.failedLogins.set(email, recent);
    else this.failedLogins.delete(email);
    return recent;
  }

  private noteFailedLogin(email: string): void {
    // Bounded: an attacker cycling through made-up emails cannot grow this without limit.
    if (this.failedLogins.size > 50_000) this.failedLogins.clear();
    this.failedLogins.set(email, [...this.recentFailures(email), Date.now()]);
  }

  // ---- platform owner sign-in address ---------------------------------------

  /**
   * With PLATFORM_OWNER_LOGIN_KEY set (always in production), the platform owner can only sign in
   * through the secret address /access/<key>; the normal login treats the account as unknown.
   * Without it (a developer's machine) the normal login accepts the owner too.
   */
  private ownerKey(): string {
    return (this.config.get<string>('PLATFORM_OWNER_LOGIN_KEY') ?? '').trim();
  }

  private ownerGateOn(): boolean {
    return !!this.ownerKey() || process.env.NODE_ENV === 'production';
  }

  /** A wrong key answers exactly like an unknown address: 404. Compared in constant time. */
  checkOwnerKey(key: string): { ok: true } {
    const expected = this.ownerKey();
    const a = Buffer.from(this.sha256(expected));
    const b = Buffer.from(this.sha256(key ?? ''));
    if (!expected || !crypto.timingSafeEqual(a, b)) throw AppException.notFound('Not found');
    return { ok: true };
  }

  async ownerLogin(dto: OwnerLoginDto) {
    this.checkOwnerKey(dto.key);
    return this.passwordLogin(dto.email, dto.password, { organizationId: null, role: UserRole.PLATFORM_OWNER }, 'owner:');
  }

  // ---- password login (continued) -------------------------------------------

  async login(dto: LoginDto) {
    const scope = {
      ...(dto.orgSlug ? { organization: { slug: dto.orgSlug } } : {}),
      ...(this.ownerGateOn() ? { role: { not: UserRole.PLATFORM_OWNER } } : {}),
    };
    return this.passwordLogin(dto.email, dto.password, scope, '');
  }

  private async passwordLogin(email: string, password: string, scope: Prisma.UserWhereInput, lockPrefix: string) {
    const dto = { email, password };
    // The owner page counts wrong passwords separately, so failures on the normal login cannot lock it.
    const lockKey = lockPrefix + email;
    // Guessing one account's password from many addresses is stopped here; the per-address
    // limit on the route does not see that.
    if (this.recentFailures(lockKey).length >= LOGIN_MAX_FAILURES) {
      throw AppException.tooMany(
        ErrorCode.TOO_MANY_REQUESTS,
        'Too many wrong passwords for this account; try again in 15 minutes',
      );
    }
    const candidates = await this.prisma.user.findMany({
      where: { email: dto.email, isDeleted: false, ...scope },
      include: { organization: true },
    });
    // The password decides which account is meant. Checking it first means an email registered in
    // a second organisation can neither lock the first account out nor reveal that it exists.
    const matches: typeof candidates = [];
    for (const candidate of candidates) {
      // The hash is always checked, active or not, so the time taken says nothing about the account.
      const ok = !!candidate.passwordHash && (await bcrypt.compare(dto.password, candidate.passwordHash));
      if (ok && candidate.isActive) {
        matches.push(candidate);
      }
    }
    if (!candidates.some((c) => c.passwordHash)) await bcrypt.compare(dto.password, DUMMY_HASH);
    if (matches.length === 0) {
      this.noteFailedLogin(lockKey);
      throw AppException.unauthorized(ErrorCode.INVALID_CREDENTIALS, 'Invalid email or password');
    }
    if (matches.length > 1) {
      throw AppException.badRequest(
        ErrorCode.ORG_REQUIRED,
        'This email is used in more than one organisation; send orgSlug',
      );
    }
    const user = matches[0];
    this.failedLogins.delete(lockKey);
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

  /**
   * The code is returned in the response only on a developer's machine. In production the flag is
   * ignored (and main.ts refuses to start with it set): it would let anyone log in as any phone.
   */
  private otpDevMode(): boolean {
    return process.env.NODE_ENV !== 'production' && this.config.get<string>('OTP_DEV_MODE') === 'true';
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
    const today = await this.prisma.otpCode.count({
      where: {
        organizationId: organization.id,
        phone: dto.phone,
        purpose: OtpPurpose.LOGIN,
        createdAt: { gte: new Date(Date.now() - 86_400_000) },
      },
    });
    // (Not counted on a developer's machine with OTP_DEV_MODE, where test runs sign in all day.)
    if (today >= OTP_MAX_PER_DAY && !this.otpDevMode()) {
      throw AppException.tooMany(
        ErrorCode.TOO_MANY_REQUESTS,
        'Too many codes for this phone today; try again tomorrow',
      );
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
    const devMode = this.otpDevMode();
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
    const expected = Buffer.from(otp.codeHash);
    const given = Buffer.from(this.otpHash(organization.id, dto.phone, dto.code));
    if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) {
      // The wrong guess is counted in one statement that only succeeds while guesses remain, so
      // many guesses sent at the same moment cannot all slip under the limit.
      const counted = await this.prisma.otpCode.updateMany({
        where: { id: otp.id, attempts: { lt: OTP_MAX_ATTEMPTS } },
        data: { attempts: { increment: 1 } },
      });
      const after = await this.prisma.otpCode.findUnique({ where: { id: otp.id }, select: { attempts: true } });
      if (counted.count !== 1 || (after?.attempts ?? OTP_MAX_ATTEMPTS) >= OTP_MAX_ATTEMPTS) {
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
    const userId = Buffer.from(parts[0], 'base64url').toString('utf-8');
    if (!UUID.test(userId)) throw AppException.unauthorized(ErrorCode.UNAUTHORIZED, 'Malformed refresh token');
    return userId;
  }

  async refresh(dto: RefreshTokenDto): Promise<TokenPair> {
    const userId = this.userIdFromRefreshToken(dto.refreshToken);
    const stored = await this.prisma.refreshToken.findFirst({
      where: { userId, tokenHash: this.sha256(dto.refreshToken) },
    });
    if (stored?.revoked && stored.expiresAt > new Date()) {
      // A token that was already exchanged is being presented again: either it was stolen and the
      // thief used it first, or the thief is using it now. Either way, end every session of this
      // user, so whoever holds a token from that chain has to sign in again.
      await this.prisma.$transaction((tx) => this.sessions.revokeSessions(tx, { id: userId }));
      this.sessions.invalidateCache();
      throw AppException.unauthorized(ErrorCode.TOKEN_REVOKED, 'This session has ended; please log in again');
    }
    if (!stored || stored.revoked || stored.expiresAt < new Date()) {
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
    // Signing out removes the token. (It is not flagged `revoked`: that flag marks a token that
    // was exchanged, and presenting one of those again ends all of the user's sessions.)
    const result = await this.prisma.refreshToken.deleteMany({
      where: { tokenHash: this.sha256(dto.refreshToken), revoked: false },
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

  // ---- forgot / reset password ---------------------------------------------

  /**
   * Emails a one-time reset link to every active password account with this email. The answer is
   * the same whether or not an account exists, and the email is sent in the background, so the
   * response says nothing about which emails are registered.
   */
  async forgotPassword(dto: ForgotPasswordDto): Promise<{ success: true; devResetUrl?: string }> {
    const users = await this.prisma.user.findMany({
      where: { email: dto.email, isDeleted: false, isActive: true, passwordHash: { not: null } },
      include: { organization: { select: { name: true, status: true } } },
    });
    const base = (this.config.get<string>('PUBLIC_WEB_BASE_URL') || 'http://localhost:5173').replace(/\/+$/, '');
    const links: string[] = [];
    for (const user of users) {
      if (user.organization && user.organization.status !== OrganizationStatus.ACTIVE) continue;
      const lastHour = await this.prisma.passwordResetToken.count({
        where: { userId: user.id, createdAt: { gte: new Date(Date.now() - 3_600_000) } },
      });
      if (lastHour >= RESET_MAX_PER_HOUR) continue;
      const token = crypto.randomBytes(32).toString('hex');
      await this.prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: this.sha256(token),
          expiresAt: new Date(Date.now() + RESET_TTL_MINUTES * 60_000),
        },
      });
      const link = `${base}/reset-password?token=${token}`;
      links.push(link);
      const mail = passwordResetEmail({
        firstName: user.firstName,
        orgName: user.organization?.name ?? null,
        link,
        minutes: RESET_TTL_MINUTES,
      });
      void this.email
        .send({
          templateKey: 'auth.password_reset',
          to: dto.email,
          title: mail.title,
          body: mail.text,
          html: mail.html,
          language: 'en',
          data: {},
        })
        .then(() => this.logger.log(`Password reset email sent to user ${user.id}`))
        .catch((e) => this.logger.warn(`Password reset email to user ${user.id} failed: ${(e as Error).message}`));
    }
    // On a developer's machine without an SMTP server the link is returned, so the flow can be tried.
    const dev = process.env.NODE_ENV !== 'production' && !this.email.configured;
    return { success: true, ...(dev && links.length ? { devResetUrl: links[0] } : {}) };
  }

  /** Sets a new password from a reset link. Ends every session of that user and voids other links. */
  async resetPassword(dto: ResetPasswordDto): Promise<{ success: true }> {
    const invalid = () =>
      AppException.badRequest(ErrorCode.RESET_LINK_INVALID, 'This reset link is invalid or has expired; ask for a new one');
    const row = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: this.sha256(dto.token) },
      include: { user: { include: { organization: true } } },
    });
    if (!row || row.usedAt || row.expiresAt < new Date()) throw invalid();
    const user = row.user;
    if (!user.isActive || user.isDeleted) throw invalid();
    this.assertOrgActive(user.organization);

    const passwordHash = await bcrypt.hash(dto.newPassword, BCRYPT_ROUNDS);
    await this.prisma.$transaction(async (tx) => {
      const used = await tx.passwordResetToken.updateMany({
        where: { id: row.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (used.count !== 1) throw invalid();
      await tx.user.update({ where: { id: user.id }, data: { passwordHash } });
      await tx.passwordResetToken.deleteMany({ where: { userId: user.id, usedAt: null } });
      await this.sessions.revokeSessions(tx, { id: user.id });
    });
    this.sessions.invalidateCache();
    if (user.email) this.failedLogins.delete(user.email);
    return { success: true };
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
