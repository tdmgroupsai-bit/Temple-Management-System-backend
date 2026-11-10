import { Module } from '@nestjs/common';
import { HallsController } from './controllers/halls.controller';
import { HallBookingsService } from './services/hall-bookings.service';
import { HallJobsService } from './services/hall-jobs.service';
import { HallsService } from './services/halls.service';

@Module({
  controllers: [HallsController],
  providers: [HallsService, HallBookingsService, HallJobsService],
  exports: [HallsService, HallBookingsService, HallJobsService],
})
export class HallsModule {}
