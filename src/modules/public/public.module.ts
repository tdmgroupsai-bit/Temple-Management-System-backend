import { Module } from '@nestjs/common';
import { CampaignsModule } from '../campaigns/campaigns.module';
import { HallsModule } from '../halls/halls.module';
import { VolunteersModule } from '../volunteers/volunteers.module';
import { PublicController } from './controllers/public.controller';
import { PublicService } from './services/public.service';

@Module({
  imports: [CampaignsModule, HallsModule, VolunteersModule],
  controllers: [PublicController],
  providers: [PublicService],
})
export class PublicModule {}
