import { Module } from '@nestjs/common';
import { VolunteersController } from './controllers/volunteers.controller';
import { VolunteersService } from './services/volunteers.service';

@Module({
  controllers: [VolunteersController],
  providers: [VolunteersService],
  exports: [VolunteersService],
})
export class VolunteersModule {}
