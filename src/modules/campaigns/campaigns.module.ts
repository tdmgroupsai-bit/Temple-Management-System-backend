import { Module } from '@nestjs/common';
import { CampaignsController } from './controllers/campaigns.controller';
import { CampaignJobsService } from './services/campaign-jobs.service';
import { CampaignsService } from './services/campaigns.service';
import { DonationCategoriesService } from './services/donation-categories.service';
import { PledgesService } from './services/pledges.service';

@Module({
  controllers: [CampaignsController],
  providers: [CampaignsService, DonationCategoriesService, PledgesService, CampaignJobsService],
  exports: [CampaignsService, DonationCategoriesService, PledgesService, CampaignJobsService],
})
export class CampaignsModule {}
