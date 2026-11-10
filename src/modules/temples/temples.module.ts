import { Module } from '@nestjs/common';
import { TemplesController } from './controllers/temples.controller';
import { TemplesService } from './services/temples.service';

@Module({
  controllers: [TemplesController],
  providers: [TemplesService],
  exports: [TemplesService],
})
export class TemplesModule {}
