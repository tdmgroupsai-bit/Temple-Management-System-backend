import { Module } from '@nestjs/common';
import { PlatformOrganizationsController } from './controllers/platform-organizations.controller';
import { PlatformOrganizationsService } from './services/platform-organizations.service';

@Module({
  controllers: [PlatformOrganizationsController],
  providers: [PlatformOrganizationsService],
})
export class PlatformModule {}
