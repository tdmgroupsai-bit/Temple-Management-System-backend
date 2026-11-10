import { Language } from '../templates';

export interface OutgoingMessage {
  templateKey: string;
  to: string;
  title: string;
  body: string;
  language: Language;
  data: Record<string, unknown>;
}

/** A delivery channel. When its env is not configured it only logs the message (dev mode, §11.10). */
export interface NotificationProvider {
  readonly configured: boolean;
  send(message: OutgoingMessage): Promise<void>;
}

/** Templates whose text must never be written to logs. */
export const SENSITIVE_TEMPLATES = new Set(['auth.otp']);

export function describeForLog(channel: string, message: OutgoingMessage): string {
  const text = SENSITIVE_TEMPLATES.has(message.templateKey) ? '[redacted]' : `${message.title}: ${message.body}`;
  return `[dev ${channel}] ${message.templateKey} → ${message.to} | ${text}`;
}
