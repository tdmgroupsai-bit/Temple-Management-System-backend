import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PERMISSION_CATALOG, PERMISSION_SCOPE } from './permission-catalog';

export const DEPRECATED_DESCRIPTION = 'DEPRECATED: no longer in the permission catalog';

/** Upserts the code catalog into `permissions` on every boot; never deletes rows (§6.1). */
@Injectable()
export class PermissionSyncService implements OnApplicationBootstrap {
  private readonly logger = new Logger(PermissionSyncService.name);

  constructor(private readonly prisma: PrismaService) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.sync();
  }

  async sync(): Promise<void> {
    const keys = PERMISSION_CATALOG.map((p) => p.key as string);
    await this.prisma.$transaction([
      ...PERMISSION_CATALOG.map((p) =>
        this.prisma.permission.upsert({
          where: { key: p.key },
          update: { label: p.label, group: p.group, scope: PERMISSION_SCOPE, description: null },
          create: { key: p.key, label: p.label, group: p.group, scope: PERMISSION_SCOPE },
        }),
      ),
      this.prisma.permission.updateMany({
        where: { key: { notIn: keys } },
        data: { description: DEPRECATED_DESCRIPTION },
      }),
    ]);
    this.logger.log(`Permission catalog synced (${keys.length} permissions)`);
  }
}
