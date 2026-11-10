import { Module } from '@nestjs/common';
import { MyAttendanceController, TempleAttendanceController } from './controllers/attendance.controller';
import { AttendanceJobsService } from './services/attendance-jobs.service';
import { AttendanceService } from './services/attendance.service';
import { LeavesService } from './services/leaves.service';

@Module({
  controllers: [TempleAttendanceController, MyAttendanceController],
  providers: [AttendanceService, LeavesService, AttendanceJobsService],
  exports: [AttendanceJobsService],
})
export class AttendanceModule {}
