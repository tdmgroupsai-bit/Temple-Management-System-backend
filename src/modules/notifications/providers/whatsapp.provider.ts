import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { bodyPlaceholders } from '../templates';
import { describeForLog, NotificationProvider, OutgoingMessage } from './provider.interface';

const GRAPH_API = 'https://graph.facebook.com/v20.0';

/**
 * Meta WhatsApp Cloud API template messages. The approved template name is the template key with
 * dots replaced by underscores ("campaign.approved" → "campaign_approved"); body parameters are the
 * placeholders in the order they appear in the English template.
 */
@Injectable()
export class WhatsAppProvider implements NotificationProvider {
  private readonly logger = new Logger(WhatsAppProvider.name);
  private readonly phoneNumberId?: string;
  private readonly accessToken?: string;

  constructor(config: ConfigService) {
    this.phoneNumberId = config.get<string>('WHATSAPP_PHONE_NUMBER_ID') || undefined;
    this.accessToken = config.get<string>('WHATSAPP_ACCESS_TOKEN') || undefined;
  }

  get configured(): boolean {
    return !!(this.phoneNumberId && this.accessToken);
  }

  async send(message: OutgoingMessage): Promise<void> {
    if (!this.configured) {
      this.logger.log(describeForLog('whatsapp', message));
      return;
    }
    const parameters = bodyPlaceholders(message.templateKey).map((name) => ({
      type: 'text',
      text: String(message.data[name] ?? ''),
    }));
    const response = await fetch(`${GRAPH_API}/${this.phoneNumberId}/messages`, {
      method: 'POST',
      // A provider that never answers must not hold up every other message in the queue.
      signal: AbortSignal.timeout(10_000),
      headers: { Authorization: `Bearer ${this.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: message.to.replace(/^\+/, ''),
        type: 'template',
        template: {
          name: message.templateKey.replace(/\./g, '_'),
          language: { code: message.language },
          components: parameters.length ? [{ type: 'body', parameters }] : [],
        },
      }),
    });
    if (!response.ok) {
      throw new Error(`WhatsApp API ${response.status}: ${(await response.text()).slice(0, 300)}`);
    }
  }
}
