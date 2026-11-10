import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createReadStream, promises as fs } from 'fs';
import * as path from 'path';
import { Readable } from 'stream';

export type StorageDriver = 'local' | 's3';

export interface StoredObject {
  /** Public URL for public files; for private files the API download route is used instead. */
  url: string | null;
}

export type DownloadTarget = { kind: 'stream'; stream: Readable } | { kind: 'redirect'; url: string };

/**
 * Where uploaded bytes live (§12.3). `local` writes under UPLOAD_DIR: public files in
 * UPLOAD_DIR/public (served at /uploads/...), private files in UPLOAD_DIR/private (never served
 * statically). `s3` works with any S3-compatible store (AWS S3, Cloudflare R2).
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  readonly driver: StorageDriver;
  readonly uploadDir: string;
  private readonly s3?: S3Client;
  private readonly bucket?: string;
  private readonly endpoint?: string;
  private readonly region?: string;

  constructor(config: ConfigService) {
    this.driver = config.get<string>('STORAGE_DRIVER') === 's3' ? 's3' : 'local';
    this.uploadDir = path.resolve(config.get<string>('UPLOAD_DIR') || './uploads');
    if (this.driver === 's3') {
      this.bucket = config.get<string>('S3_BUCKET');
      this.endpoint = config.get<string>('S3_ENDPOINT') || undefined;
      this.region = config.get<string>('S3_REGION') || 'auto';
      this.s3 = new S3Client({
        region: this.region,
        endpoint: this.endpoint,
        forcePathStyle: !!this.endpoint,
        credentials: {
          accessKeyId: config.get<string>('S3_ACCESS_KEY_ID') ?? '',
          secretAccessKey: config.get<string>('S3_SECRET_ACCESS_KEY') ?? '',
        },
      });
    }
    this.logger.log(`Storage driver: ${this.driver}`);
  }

  /** Absolute directory served at /uploads (local driver). */
  get publicDir(): string {
    return path.join(this.uploadDir, 'public');
  }

  private localPath(key: string, isPublic: boolean): string {
    return path.join(this.uploadDir, isPublic ? 'public' : 'private', ...key.split('/'));
  }

  async put(key: string, body: Buffer, mimeType: string, isPublic: boolean): Promise<StoredObject> {
    if (this.driver === 's3') {
      await this.s3!.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: mimeType }));
      return { url: isPublic ? this.s3PublicUrl(key) : null };
    }
    const target = this.localPath(key, isPublic);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, body);
    return { url: isPublic ? `/uploads/${key}` : null };
  }

  /** A private file: a stream (local) or a 5-minute signed URL (s3). */
  async download(key: string, isPublic: boolean): Promise<DownloadTarget> {
    if (this.driver === 's3') {
      const url = await getSignedUrl(this.s3!, new GetObjectCommand({ Bucket: this.bucket, Key: key }), {
        expiresIn: 300,
      });
      return { kind: 'redirect', url };
    }
    return { kind: 'stream', stream: createReadStream(this.localPath(key, isPublic)) };
  }

  private s3PublicUrl(key: string): string {
    if (this.endpoint) return `${this.endpoint.replace(/\/$/, '')}/${this.bucket}/${key}`;
    return `https://${this.bucket}.s3.${this.region}.amazonaws.com/${key}`;
  }
}
