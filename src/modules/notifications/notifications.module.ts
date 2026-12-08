import { Global, Module } from '@nestjs/common';
import { MeNotificationsController } from './controllers/me-notifications.controller';
import { EmailProvider } from './providers/email.provider';
import { SmsProvider } from './providers/sms.provider';
import { WhatsAppProvider } from './providers/whatsapp.provider';
import { NotificationWorkerService } from './services/notification-worker.service';
import { NotificationsService } from './services/notifications.service';

@Global()
@Module({
  controllers: [MeNotificationsController],
  providers: [EmailProvider, WhatsAppProvider, SmsProvider, NotificationsService, NotificationWorkerService],
  exports: [NotificationsService, EmailProvider],
})
export class NotificationsModule {}
