import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { describeForLog, NotificationProvider, OutgoingMessage } from './provider.interface';

const MSG91_OTP_URL = 'https://control.msg91.com/api/v5/otp';

/**
 * SMS via MSG91 when SMS_PROVIDER=msg91 and MSG91_AUTH_KEY is set; otherwise (SMS_PROVIDER=log)
 * it only logs. Phase 1 sends login OTPs through MSG91's OTP API (MSG91_OTP_TEMPLATE_ID); other
 * SMS need DLT-registered templates, so they are logged until those exist (see docs/DECISIONS.md).
 */
@Injectable()
export class SmsProvider implements NotificationProvider {
  private readonly logger = new Logger(SmsProvider.name);
  private readonly authKey?: string;
  private readonly otpTemplateId?: string;
  private readonly enabled: boolean;

  constructor(config: ConfigService) {
    this.authKey = config.get<string>('MSG91_AUTH_KEY') || undefined;
    this.otpTemplateId = config.get<string>('MSG91_OTP_TEMPLATE_ID') || undefined;
    this.enabled = config.get<string>('SMS_PROVIDER') === 'msg91' && !!this.authKey;
  }

  get configured(): boolean {
    return this.enabled;
  }

  async send(message: OutgoingMessage): Promise<void> {
    if (!this.enabled || message.templateKey !== 'auth.otp' || !this.otpTemplateId) {
      this.logger.log(describeForLog('sms', message));
      return;
    }
    const url = new URL(MSG91_OTP_URL);
    url.searchParams.set('template_id', this.otpTemplateId);
    url.searchParams.set('mobile', message.to.replace(/^\+/, ''));
    url.searchParams.set('otp', String(message.data.code));
    const response = await fetch(url, {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
      headers: { authkey: this.authKey! },
    });
    if (!response.ok) throw new Error(`MSG91 ${response.status}: ${(await response.text()).slice(0, 300)}`);
  }
}
