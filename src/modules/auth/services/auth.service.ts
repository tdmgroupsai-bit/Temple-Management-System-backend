import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { OrganizationStatus, User } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { PrismaService } from '../../../prisma/prisma.service';
import { sanitizeUser } from '../../../common/utils/sanitize-user';
import { LoginDto } from '../dto/login.dto';
import { RefreshTokenDto } from '../dto/refresh-token.dto';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
  ) {}

  private hashOpaqueToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  private accessExpiresIn(): string {
    return this.config.get<string>('JWT_ACCESS_EXPIRES_IN', '15m');
  }

  private generateAccessToken(user: Pick<User, 'id' | 'role' | 'organizationId' | 'tokenVersion'>): string {
    return this.jwtService.sign({
      sub: user.id,
      role: user.role,
      organizationId: user.organizationId,
      tv: user.tokenVersion,
    });
  }

  private parseDurationMs(duration: string): number {
    const match = /^(\d+)([smhd])$/.exec(duration.trim());
    if (!match) return 7 * 24 * 60 * 60 * 1000;
    const unitMs: Record<string, number> = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };
    return parseInt(match[1], 10) * unitMs[match[2]];
  }

  private async issueRefreshToken(userId: string): Promise<string> {
    const rawToken = `${Buffer.from(userId).toString('base64url')}.${crypto.randomBytes(48).toString('hex')}`;
    const expiresAt = new Date(
      Date.now() + this.parseDurationMs(this.config.get<string>('JWT_REFRESH_EXPIRES_IN', '7d')),
    );
    await this.prisma.refreshToken.create({ data: { userId, tokenHash: this.hashOpaqueToken(rawToken), expiresAt } });
    return rawToken;
  }

  private async issueTokens(user: User): Promise<TokenPair> {
    return {
      accessToken: this.generateAccessToken(user),
      refreshToken: await this.issueRefreshToken(user.id),
      expiresIn: this.accessExpiresIn(),
    };
  }

  async login(dto: LoginDto) {
    const email = dto.email.toLowerCase();
    const user = await this.prisma.user.findFirst({
      where: { email, isActive: true, isDeleted: false },
      include: { organization: { select: { status: true } } },
    });
    const invalid = new UnauthorizedException('Invalid email or password');
    if (!user || !user.passwordHash) throw invalid;
    if (!(await bcrypt.compare(dto.password, user.passwordHash))) throw invalid;
    if (user.organization && user.organization.status !== OrganizationStatus.ACTIVE) {
      throw new UnauthorizedException('Organisation is not active');
    }

    const updated = await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    return { ...(await this.issueTokens(updated)), user: sanitizeUser(updated) };
  }

  async refresh(dto: RefreshTokenDto): Promise<TokenPair> {
    const userId = this.userIdFromRefreshToken(dto.refreshToken);
    const stored = await this.prisma.refreshToken.findFirst({
      where: { userId, tokenHash: this.hashOpaqueToken(dto.refreshToken), revoked: false },
    });
    if (!stored || stored.expiresAt < new Date()) {
      throw new UnauthorizedException('Refresh token is invalid or expired');
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.isActive || user.isDeleted) {
      throw new UnauthorizedException('User no longer active');
    }

    await this.prisma.refreshToken.update({ where: { id: stored.id }, data: { revoked: true } });
    return this.issueTokens(user);
  }

  async logout(dto: RefreshTokenDto): Promise<{ success: boolean }> {
    const userId = this.userIdFromRefreshToken(dto.refreshToken, true);
    const result = await this.prisma.refreshToken.updateMany({
      where: { userId, tokenHash: this.hashOpaqueToken(dto.refreshToken), revoked: false },
      data: { revoked: true },
    });
    return { success: result.count > 0 };
  }

  private userIdFromRefreshToken(token: string, badRequest = false): string {
    const parts = token.split('.');
    if (parts.length !== 2) {
      throw badRequest
        ? new BadRequestException('Malformed refresh token')
        : new UnauthorizedException('Malformed refresh token');
    }
    return Buffer.from(parts[0], 'base64url').toString('utf-8');
  }
}
