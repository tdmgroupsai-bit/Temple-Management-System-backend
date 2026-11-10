import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import * as fs from 'fs';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';

export const ORG = 'demo-jain-trust';
export const SECRET_KEYS = ['passwordHash', 'tokenVersion', 'codeHash', 'tokenHash'];

export interface Exchange {
  method: string;
  path: string;
  requestBody?: unknown;
  status: number;
  body: any;
}

export interface Response {
  status: number;
  body: any;
}

/** A multipart upload for POST /files. */
export interface Upload {
  purpose: string;
  templeId?: string;
  content: Buffer;
  filename: string;
  contentType: string;
}

/** Recursively lists forbidden keys found in a response body. */
export function findSecretKeys(value: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => findSecretKeys(v, found));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_KEYS.includes(k)) found.add(k);
      findSecretKeys(v, found);
    }
  }
  return found;
}

/** supertest client for the app; records every exchange and collects soft-check failures. */
export class ApiClient {
  readonly exchanges: Exchange[] = [];
  readonly failures: string[] = [];

  constructor(private readonly server: Parameters<typeof request>[0]) {}

  async api(
    method: string,
    path: string,
    opts: { token?: string; body?: unknown; upload?: Upload } = {},
  ): Promise<Response> {
    const verb = method.toLowerCase() as 'get' | 'post' | 'patch' | 'put' | 'delete';
    let req = request(this.server)[verb](path).redirects(0);
    if (opts.token) req = req.set('Authorization', `Bearer ${opts.token}`);
    if (opts.upload) {
      const u = opts.upload;
      req = req.field('purpose', u.purpose);
      if (u.templeId) req = req.field('templeId', u.templeId);
      req = req.attach('file', u.content, { filename: u.filename, contentType: u.contentType });
    } else if (opts.body !== undefined) {
      req = req.send(opts.body as object);
    }
    const res = await req;
    const type = String(res.headers['content-type'] ?? '');
    // JSON as parsed, text as text, anything else (PNG, PDF, xlsx, redirects) as a "<mime>" marker.
    const body = type.includes('json')
      ? res.body
      : type.startsWith('text')
        ? res.text
        : `<${type.split(';')[0] || 'binary'}>`;
    this.exchanges.push({
      method,
      path,
      requestBody: opts.upload ? '<multipart>' : opts.body,
      status: res.status,
      body,
    });
    return { status: res.status, body };
  }

  /** Soft assertion: keeps going, reports every failure at the end. */
  check(name: string, condition: unknown, detail?: unknown): void {
    if (!condition) this.failures.push(`${name} :: ${JSON.stringify(detail)?.slice(0, 600)}`);
  }

  async login(email: string, password: string, orgSlug?: string): Promise<string> {
    const r = await this.api('POST', '/auth/login', { body: { email, password, ...(orgSlug ? { orgSlug } : {}) } });
    if (r.status !== 200) throw new Error(`login ${email} failed: ${JSON.stringify(r.body)}`);
    return r.body.accessToken;
  }

  async otpLogin(phone: string, extra: Record<string, unknown> = {}): Promise<string> {
    const req = await this.api('POST', '/auth/otp/request', { body: { orgSlug: ORG, phone } });
    const v = await this.api('POST', '/auth/otp/verify', {
      body: { orgSlug: ORG, phone, code: req.body.devCode, ...extra },
    });
    if (v.status !== 200) throw new Error(`OTP login ${phone} failed: ${JSON.stringify(v.body)}`);
    return v.body.accessToken;
  }

  /** Every recorded response that carried a secret key. */
  leaks(): string[] {
    return this.exchanges
      .map((e) => ({ e, keys: [...findSecretKeys(e.body)] }))
      .filter((x) => x.keys.length)
      .map((x) => `${x.e.method} ${x.e.path}: ${x.keys.join(', ')}`);
  }

  /** With CAPTURE_API_EXAMPLES=<file>, appends the exchanges (used to build docs/API.md examples). */
  saveCapture(): void {
    const file = process.env.CAPTURE_API_EXAMPLES;
    if (!file) return;
    fs.appendFileSync(file, this.exchanges.map((e) => JSON.stringify(e)).join('\n') + '\n');
  }
}

/** Boots the whole application (same pipes, filters and guards as main.ts) for supertest. */
export async function startApp(): Promise<{ app: INestApplication; client: ApiClient }> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApp(app);
  await app.init();
  return { app, client: new ApiClient(app.getHttpServer()) };
}

/** "YYYY-MM-DD" n days from today in IST. */
export function istDate(offsetDays = 0): string {
  return new Date(Date.now() + 5.5 * 3600e3 + offsetDays * 86400e3).toISOString().slice(0, 10);
}
