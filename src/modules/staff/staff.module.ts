import { Module } from '@nestjs/common';
import { StaffController } from './controllers/staff.controller';
import { ShiftsService } from './services/shifts.service';
import { StaffService } from './services/staff.service';

@Module({
  controllers: [StaffController],
  providers: [StaffService, ShiftsService],
  exports: [StaffService],
})
export class StaffModule {}
