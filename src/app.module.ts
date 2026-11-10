import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { PermissionsGuard } from './common/guards/permissions.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { throttlerOptions } from './common/guards/throttler.config';
import { HealthModule } from './common/health/health.module';
import { PermissionsModule } from './common/permissions/permissions.module';
import { AssetsModule } from './modules/assets/assets.module';
import { AttendanceModule } from './modules/attendance/attendance.module';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { CampaignsModule } from './modules/campaigns/campaigns.module';
import { DevoteesModule } from './modules/devotees/devotees.module';
import { EventsModule } from './modules/events/events.module';
import { ExpensesModule } from './modules/expenses/expenses.module';
import { FilesModule } from './modules/files/files.module';
import { HallsModule } from './modules/halls/halls.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { OrganizationModule } from './modules/organization/organization.module';
import { PlatformModule } from './modules/platform/platform.module';
import { PublicModule } from './modules/public/public.module';
import { ReportsModule } from './modules/reports/reports.module';
import { RbacModule } from './modules/rbac/rbac.module';
import { StaffModule } from './modules/staff/staff.module';
import { TemplesModule } from './modules/temples/temples.module';
import { VolunteersModule } from './modules/volunteers/volunteers.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }),
    ScheduleModule.forRoot(),
    EventEmitterModule.forRoot(),
    ThrottlerModule.forRoot(throttlerOptions),
    PrismaModule,
    PermissionsModule,
    AuditModule,
    NotificationsModule,
    FilesModule,
    HealthModule,
    AuthModule,
    PlatformModule,
    OrganizationModule,
    RbacModule,
    TemplesModule,
    StaffModule,
    AttendanceModule,
    InventoryModule,
    AssetsModule,
    ExpensesModule,
    EventsModule,
    CampaignsModule,
    HallsModule,
    VolunteersModule,
    DevoteesModule,
    PublicModule,
    ReportsModule,
  ],
  providers: [
    // Order matters: throttle, authenticate, then role and temple-permission checks.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
})
export class AppModule {}
