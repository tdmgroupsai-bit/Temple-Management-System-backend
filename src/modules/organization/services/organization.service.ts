import { Injectable } from '@nestjs/common';
import { FilePurpose, Prisma, UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { paginate } from '../../../common/utils/pagination';
import { sanitizeUser } from '../../../common/utils/sanitize-user';
import { assertContactFree } from '../../../common/utils/user-contact';
import { AuditService } from '../../audit/services/audit.service';
import { BCRYPT_ROUNDS } from '../../auth/services/auth.service';
import { SessionsService } from '../../auth/services/sessions.service';
import { FilesService } from '../../files/services/files.service';
import { NotificationsService } from '../../notifications/services/notifications.service';
import { CreateSuperAdminDto, ListOrgUsersQueryDto, UpdateOrgProfileDto } from '../dto/organization.dto';

/** A readable temporary password: three groups of 4 from an unambiguous alphabet. */
export function generateTemporaryPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = randomBytes(12);
  const chars = [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

/** The Super Admin's own organisation: profile and users (§10.2). */
@Injectable()
export class OrganizationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sessions: SessionsService,
    private readonly files: FilesService,
    private readonly notifications: NotificationsService,
  ) {}

  getProfile(actor: AuthenticatedUser) {
    return this.prisma.organization.findUniqueOrThrow({ where: { id: actor.organizationId! } });
  }

  async updateProfile(actor: AuthenticatedUser, dto: UpdateOrgProfileDto) {
    const organizationId = actor.organizationId!;
    if (dto.logoFileId) await this.files.assertUsable(dto.logoFileId, organizationId, [FilePurpose.ORG_LOGO]);
    const before = await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId } });
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.organization.update({ where: { id: organizationId }, data: dto });
      await this.audit.log(
        { action: 'organization.updated', entityType: 'Organization', entityId: organizationId, before, after, actor },
        tx,
      );
      return after;
    });
  }

  listUsers(actor: AuthenticatedUser, query: ListOrgUsersQueryDto) {
    const where: Prisma.UserWhereInput = {
      organizationId: actor.organizationId!,
      isDeleted: false,
      ...(query.role ? { role: query.role } : {}),
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
      ...(query.q
        ? {
            OR: [
              { firstName: { contains: query.q, mode: 'insensitive' } },
              { lastName: { contains: query.q, mode: 'insensitive' } },
              { email: { contains: query.q, mode: 'insensitive' } },
              { phone: { contains: query.q } },
            ],
          }
        : {}),
    };
    return paginate(
      query,
      (args) => this.prisma.user.findMany({ where, orderBy: [{ role: 'asc' }, { firstName: 'asc' }], ...args }),
      () => this.prisma.user.count({ where }),
      sanitizeUser,
    );
  }

  async createSuperAdmin(actor: AuthenticatedUser, dto: CreateSuperAdminDto) {
    const organizationId = actor.organizationId!;
    await assertContactFree(this.prisma, organizationId, { email: dto.email, phone: dto.phone });
    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          organizationId,
          role: UserRole.SUPER_ADMIN,
          email: dto.email,
          phone: dto.phone,
          passwordHash,
          firstName: dto.firstName,
          lastName: dto.lastName,
          createdById: actor.userId,
        },
      });
      await this.audit.log({ action: 'user.created', entityType: 'User', entityId: user.id, after: user, actor }, tx);
      return sanitizeUser(user);
    });
  }

  private async orgUser(actor: AuthenticatedUser, id: string) {
    const user = await this.prisma.user.findFirst({
      where: { id, organizationId: actor.organizationId!, isDeleted: false },
    });
    if (!user) throw AppException.notFound('User not found');
    return user;
  }

  async setActive(actor: AuthenticatedUser, id: string, isActive: boolean) {
    if (id === actor.userId) {
      throw AppException.forbidden(ErrorCode.PERMISSION_DENIED, 'You cannot change your own active status');
    }
    const before = await this.orgUser(actor, id);
    if (before.isActive === isActive) return sanitizeUser(before);
    const after = await this.prisma.$transaction(async (tx) => {
      // The marker tells a deliberate deactivation here apart from an account that is inactive
      // only because its last staff membership ended (which a temple may undo).
      const updated = await tx.user.update({
        where: { id },
        data: { isActive, orgDeactivatedAt: isActive ? null : new Date() },
      });
      if (!isActive) await this.sessions.revokeSessions(tx, { id });
      await this.audit.log(
        {
          action: isActive ? 'user.reactivated' : 'user.deactivated',
          entityType: 'User',
          entityId: id,
          before: { isActive: before.isActive },
          after: { isActive },
          actor,
        },
        tx,
      );
      return updated;
    });
    this.sessions.invalidateCache();
    return sanitizeUser(after);
  }

  async resetPassword(actor: AuthenticatedUser, id: string) {
    const user = await this.orgUser(actor, id);
    if (!user.email) {
      throw AppException.badRequest(
        ErrorCode.BAD_REQUEST,
        'This account logs in with a phone code and has no password',
      );
    }
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await bcrypt.hash(temporaryPassword, BCRYPT_ROUNDS);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { passwordHash } });
      await this.sessions.revokeSessions(tx, { id });
      await this.audit.log({ action: 'user.password_reset', entityType: 'User', entityId: id, actor }, tx);
      await this.notifications.notifyUsers(
        'user.password_reset',
        user.organizationId!,
        [id],
        { name: user.firstName },
        tx,
      );
    });
    this.sessions.invalidateCache();
    return { temporaryPassword };
  }
}
