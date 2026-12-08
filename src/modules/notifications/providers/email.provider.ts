import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { describeForLog, NotificationProvider, OutgoingMessage } from './provider.interface';

/** Email over SMTP (nodemailer). */
@Injectable()
export class EmailProvider implements NotificationProvider {
  private readonly logger = new Logger(EmailProvider.name);
  private readonly transporter?: nodemailer.Transporter;
  private readonly from: string;

  constructor(config: ConfigService) {
    const host = config.get<string>('SMTP_HOST');
    const port = Number(config.get<string>('SMTP_PORT') ?? 587);
    this.from = config.get<string>('SMTP_FROM') || 'Temple Platform <no-reply@example.com>';
    if (host) {
      const user = config.get<string>('SMTP_USER');
      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: user ? { user, pass: config.get<string>('SMTP_PASS') } : undefined,
      });
    }
  }

  get configured(): boolean {
    return !!this.transporter;
  }

  async send(message: OutgoingMessage): Promise<void> {
    if (!this.transporter) {
      this.logger.log(describeForLog('email', message));
      return;
    }
    await this.transporter.sendMail({ from: this.from, to: message.to, subject: message.title, text: message.body, html: message.html });
  }
}
