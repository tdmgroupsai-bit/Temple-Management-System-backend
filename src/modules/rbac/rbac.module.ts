import { Module } from '@nestjs/common';
import { RbacController } from './controllers/rbac.controller';
import { DesignationsService } from './services/designations.service';

@Module({
  controllers: [RbacController],
  providers: [DesignationsService],
  exports: [DesignationsService],
})
export class RbacModule {}
