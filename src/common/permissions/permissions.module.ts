import { Global, Module } from '@nestjs/common';
import { PermissionService } from './permission.service';
import { PermissionSyncService } from './permission-sync.service';
import { TempleAccessService } from './temple-access.service';

@Global()
@Module({
  providers: [PermissionService, PermissionSyncService, TempleAccessService],
  exports: [PermissionService, PermissionSyncService, TempleAccessService],
})
export class PermissionsModule {}
