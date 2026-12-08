import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { OrganizationStatus, UserRole } from '@prisma/client';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { SessionsService } from './sessions.service';

/** Access token payload (§9). */
export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  organizationId: string | null;
  tv: number;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    config: ConfigService,
    private readonly sessions: SessionsService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      // No fallback: a missing secret stops the server instead of signing with a known value.
      secretOrKey: config.getOrThrow<string>('JWT_ACCESS_SECRET'),
      algorithms: ['HS256'],
    });
  }

  /** Rejects tokens of inactive/deleted users, stale `tv`, or non-ACTIVE organisations (§6.4). */
  async validate(payload: AccessTokenPayload): Promise<AuthenticatedUser> {
    const user = await this.sessions.getUser(payload.sub);
    const orgOk = user?.organizationStatus === null || user?.organizationStatus === OrganizationStatus.ACTIVE;
    if (!user || !user.isActive || user.isDeleted || user.tokenVersion !== payload.tv || !orgOk) {
      throw AppException.unauthorized(ErrorCode.TOKEN_REVOKED, 'This session has ended; please log in again');
    }
    return { userId: user.id, role: user.role, organizationId: user.organizationId };
  }
}
