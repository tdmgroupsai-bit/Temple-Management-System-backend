import { Injectable, Logger } from '@nestjs/common';
import { Notification, NotificationChannel, NotificationStatus, Prisma, UserRole } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { EmailProvider } from '../providers/email.provider';
import { NotificationProvider } from '../providers/provider.interface';
import { SmsProvider } from '../providers/sms.provider';
import { WhatsAppProvider } from '../providers/whatsapp.provider';
import { Language, renderTemplate } from '../templates';

export const MAX_ATTEMPTS = 3;

export interface NotificationRecipient {
  userId?: string | null;
  channel: NotificationChannel;
  toAddress?: string | null;
}

export interface EnqueueInput {
  templateKey: string;
  organizationId: string;
  recipients: NotificationRecipient[];
  data: Record<string, unknown>;
}

/**
 * Outbox (§11.10): services insert rows; the worker sends them. IN_APP rows are the inbox and are
 * stored as SENT immediately.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailProvider,
    private readonly whatsapp: WhatsAppProvider,
    private readonly sms: SmsProvider,
  ) {}

  providerFor(channel: NotificationChannel): NotificationProvider | null {
    switch (channel) {
      case NotificationChannel.EMAIL:
        return this.email;
      case NotificationChannel.WHATSAPP:
        return this.whatsapp;
      case NotificationChannel.SMS:
        return this.sms;
      default:
        return null;
    }
  }

  /** Messages to a phone go by WhatsApp when it is configured, else SMS. */
  phoneChannel(): NotificationChannel {
    return this.whatsapp.configured ? NotificationChannel.WHATSAPP : NotificationChannel.SMS;
  }

  async enqueue(input: EnqueueInput, tx?: Prisma.TransactionClient): Promise<number> {
    if (input.recipients.length === 0) return 0;
    const client = tx ?? this.prisma;
    const languages = await this.languagesFor(
      input.recipients.map((r) => r.userId).filter((id): id is string => !!id),
      client,
    );
    const now = new Date();
    const rows: Prisma.NotificationCreateManyInput[] = input.recipients.map((recipient) => {
      const language = (recipient.userId && languages.get(recipient.userId)) || 'en';
      const { title, body } = renderTemplate(input.templateKey, language, input.data);
      const inApp = recipient.channel === NotificationChannel.IN_APP;
      return {
        organizationId: input.organizationId,
        userId: recipient.userId ?? null,
        channel: recipient.channel,
        templateKey: input.templateKey,
        toAddress: recipient.toAddress ?? null,
        title,
        body,
        payload: { ...input.data, language } as Prisma.InputJsonValue,
        status: inApp ? NotificationStatus.SENT : NotificationStatus.PENDING,
        sentAt: inApp ? now : null,
      };
    });
    await client.notification.createMany({ data: rows });
    return rows.length;
  }

  /**
   * Notifies users by their own channels: always the IN_APP inbox; EMAIL when they have an email
   * (staff and admins, or devotees who opted in); WhatsApp/SMS for devotees who opted in.
   */
  async notifyUsers(
    templateKey: string,
    organizationId: string,
    userIds: string[],
    data: Record<string, unknown>,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const ids = [...new Set(userIds)];
    if (ids.length === 0) return;
    const client = tx ?? this.prisma;
    const users = await client.user.findMany({
      where: { id: { in: ids }, isDeleted: false },
      select: {
        id: true,
        role: true,
        email: true,
        phone: true,
        devoteeProfile: { select: { whatsappOptIn: true, emailOptIn: true } },
      },
    });
    const recipients: NotificationRecipient[] = [];
    for (const user of users) {
      recipients.push({ userId: user.id, channel: NotificationChannel.IN_APP });
      const isDevotee = user.role === UserRole.DEVOTEE;
      if (user.email && (!isDevotee || user.devoteeProfile?.emailOptIn)) {
        recipients.push({ userId: user.id, channel: NotificationChannel.EMAIL, toAddress: user.email });
      }
      if (isDevotee && user.phone && user.devoteeProfile?.whatsappOptIn) {
        recipients.push({ userId: user.id, channel: this.phoneChannel(), toAddress: user.phone });
      }
    }
    await this.enqueue({ templateKey, organizationId, recipients, data }, tx);
  }

  /** A message to a phone number (guests, new staff): WhatsApp if configured, else SMS. */
  async notifyPhone(
    templateKey: string,
    organizationId: string,
    phone: string,
    data: Record<string, unknown>,
    userId?: string | null,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    await this.enqueue(
      { templateKey, organizationId, recipients: [{ userId, channel: this.phoneChannel(), toAddress: phone }], data },
      tx,
    );
  }

  /**
   * Login codes are sent at once, not through the outbox, and the stored row never contains the code.
   * Returns false when the provider failed.
   */
  async sendOtp(organizationId: string, phone: string, code: string): Promise<boolean> {
    const channel = this.phoneChannel();
    const { title, body } = renderTemplate('auth.otp', 'en', { code });
    let error: string | null = null;
    try {
      await this.providerFor(channel)!.send({
        templateKey: 'auth.otp',
        to: phone,
        title,
        body,
        language: 'en',
        data: { code },
      });
    } catch (e) {
      error = (e as Error).message;
      this.logger.warn(`OTP delivery to ${phone} failed: ${error}`);
    }
    await this.prisma.notification.create({
      data: {
        organizationId,
        channel,
        templateKey: 'auth.otp',
        toAddress: phone,
        title,
        body: 'Login code sent (code not stored)',
        status: error ? NotificationStatus.FAILED : NotificationStatus.SENT,
        attempts: 1,
        lastError: error,
        sentAt: error ? null : new Date(),
      },
    });
    return !error;
  }

  /** Sends one PENDING row; used by the worker. */
  async deliver(row: Notification): Promise<void> {
    const provider = this.providerFor(row.channel);
    const payload = (row.payload ?? {}) as Record<string, unknown>;
    if (!provider || !row.toAddress) throw new Error(`Nothing to deliver ${row.channel} to`);
    await provider.send({
      templateKey: row.templateKey,
      to: row.toAddress,
      title: row.title ?? '',
      body: row.body ?? '',
      language: (payload.language as Language) ?? 'en',
      data: payload,
    });
  }

  private async languagesFor(userIds: string[], client: Prisma.TransactionClient): Promise<Map<string, Language>> {
    if (userIds.length === 0) return new Map();
    const profiles = await client.devoteeProfile.findMany({
      where: { userId: { in: userIds } },
      select: { userId: true, preferredLanguage: true },
    });
    return new Map(profiles.map((p) => [p.userId, p.preferredLanguage === 'hi' ? 'hi' : 'en']));
  }
}
