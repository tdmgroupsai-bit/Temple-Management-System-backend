import { Module } from '@nestjs/common';
import { CampaignsModule } from '../campaigns/campaigns.module';
import { HallsModule } from '../halls/halls.module';
import { VolunteersModule } from '../volunteers/volunteers.module';
import { MeController } from './controllers/me.controller';
import { DevoteesService } from './services/devotees.service';

@Module({
  imports: [CampaignsModule, HallsModule, VolunteersModule],
  controllers: [MeController],
  providers: [DevoteesService],
})
export class DevoteesModule {}
