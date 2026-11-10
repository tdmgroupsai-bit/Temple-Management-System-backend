import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { OrgReportsController, TempleReportsController } from './controllers/reports.controller';
import { DashboardsService } from './services/dashboards.service';
import { ReportsService } from './services/reports.service';

@Module({
  imports: [InventoryModule],
  controllers: [TempleReportsController, OrgReportsController],
  providers: [ReportsService, DashboardsService],
})
export class ReportsModule {}
