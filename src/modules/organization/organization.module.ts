import { Module } from '@nestjs/common';
import { CampaignsModule } from '../campaigns/campaigns.module';
import { OrgDonationCategoriesController } from './controllers/org-donation-categories.controller';
import { OrganizationController } from './controllers/organization.controller';
import { OrganizationService } from './services/organization.service';

@Module({
  imports: [CampaignsModule],
  controllers: [OrganizationController, OrgDonationCategoriesController],
  providers: [OrganizationService],
  exports: [OrganizationService],
})
export class OrganizationModule {}
