import { HttpStatus, Injectable } from '@nestjs/common';
import { FileAsset, FilePurpose, Prisma, UserRole } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { PermissionKey } from '../../../common/permissions/permission-catalog';
import { PermissionService } from '../../../common/permissions/permission.service';
import { DownloadTarget, StorageService } from '../storage/storage.service';
import { UploadFileDto } from '../dto/file.dto';

export const MAX_FILE_BYTES = 5 * 1024 * 1024;

const PUBLIC_PURPOSES = new Set<FilePurpose>([
  FilePurpose.TEMPLE_IMAGE,
  FilePurpose.CAMPAIGN_IMAGE,
  FilePurpose.EVENT_IMAGE,
  FilePurpose.HALL_IMAGE,
  FilePurpose.ORG_LOGO,
]);
const PDF_PURPOSES = new Set<FilePurpose>([FilePurpose.EXPENSE_BILL, FilePurpose.PURCHASE_BILL, FilePurpose.ID_PROOF]);
const DEVOTEE_PURPOSES = new Set<FilePurpose>([FilePurpose.CAMPAIGN_IMAGE, FilePurpose.AVATAR]);

/** Temple permission that lets someone other than the uploader download a private file (§10.16). */
const DOWNLOAD_PERMISSION: Partial<Record<FilePurpose, PermissionKey>> = {
  [FilePurpose.EXPENSE_BILL]: 'expense.view',
  [FilePurpose.PURCHASE_BILL]: 'purchase.view',
  [FilePurpose.ID_PROOF]: 'staff.manage',
  [FilePurpose.ASSET_PHOTO]: 'asset.view',
};

interface SniffedType {
  mimeType: string;
  ext: string;
}

/** Content type from the file's first bytes, not the client's claim. */
export function sniffFileType(buffer: Buffer): SniffedType | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', ext: 'jpg' };
  }
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return { mimeType: 'image/png', ext: 'png' };
  }
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return { mimeType: 'image/webp', ext: 'webp' };
  }
  if (buffer.length >= 5 && buffer.toString('ascii', 0, 5) === '%PDF-') {
    return { mimeType: 'application/pdf', ext: 'pdf' };
  }
  return null;
}

export const FILE_SELECT = {
  id: true,
  purpose: true,
  url: true,
  mimeType: true,
  sizeBytes: true,
  isPublic: true,
  templeId: true,
  createdAt: true,
} satisfies Prisma.FileAssetSelect;

@Injectable()
export class FilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly permissions: PermissionService,
  ) {}

  async upload(user: AuthenticatedUser, file: Express.Multer.File | undefined, dto: UploadFileDto) {
    if (!file) throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, ['file is required']);
    if (file.size > MAX_FILE_BYTES) {
      throw new AppException(HttpStatus.PAYLOAD_TOO_LARGE, ErrorCode.FILE_TOO_LARGE, 'File is larger than 5 MB');
    }
    const type = sniffFileType(file.buffer);
    if (!type || (type.mimeType === 'application/pdf' && !PDF_PURPOSES.has(dto.purpose))) {
      throw new AppException(
        HttpStatus.UNSUPPORTED_MEDIA_TYPE,
        ErrorCode.FILE_TYPE_NOT_ALLOWED,
        'Only JPEG, PNG or WebP images are allowed (PDF only for bills and ID proofs)',
      );
    }
    if (user.role === UserRole.DEVOTEE && !DEVOTEE_PURPOSES.has(dto.purpose)) {
      throw AppException.forbidden(ErrorCode.PERMISSION_DENIED, 'Devotees may upload only campaign images and avatars');
    }
    const organizationId = user.organizationId!;
    if (dto.templeId) {
      const temple = await this.prisma.temple.findFirst({
        where: { id: dto.templeId, organizationId },
        select: { id: true },
      });
      if (!temple) throw AppException.notFound('Temple not found');
      // Staff and temple admins may only add files to a temple they work at.
      const worksHere =
        user.role === UserRole.SUPER_ADMIN ||
        user.role === UserRole.DEVOTEE ||
        (await this.permissions.getEffective(user, dto.templeId)).size > 0;
      if (!worksHere) throw AppException.notFound('Temple not found');
    }
    await this.assertWithinQuota(user);

    const id = randomUUID();
    const now = new Date();
    const key = [
      'org',
      organizationId,
      dto.purpose.toLowerCase(),
      String(now.getUTCFullYear()),
      String(now.getUTCMonth() + 1).padStart(2, '0'),
      `${id}.${type.ext}`,
    ].join('/');
    const isPublic = PUBLIC_PURPOSES.has(dto.purpose);
    const stored = await this.storage.put(key, file.buffer, type.mimeType, isPublic);

    return this.prisma.fileAsset.create({
      data: {
        id,
        organizationId,
        templeId: dto.templeId ?? null,
        uploadedById: user.userId,
        purpose: dto.purpose,
        storageKey: key,
        url: stored.url ?? `/files/${id}/download`,
        mimeType: type.mimeType,
        sizeBytes: file.size,
        isPublic,
      },
      select: FILE_SELECT,
    });
  }

  /**
   * A daily allowance per person, so one account cannot fill the disk (or, for public images,
   * use the server as free hosting): devotees 30 files / 60 MB, everyone else 300 files / 600 MB.
   */
  private async assertWithinQuota(user: AuthenticatedUser): Promise<void> {
    const devotee = user.role === UserRole.DEVOTEE;
    const used = await this.prisma.fileAsset.aggregate({
      where: { uploadedById: user.userId, createdAt: { gte: new Date(Date.now() - 86_400_000) } },
      _count: { _all: true },
      _sum: { sizeBytes: true },
    });
    const maxFiles = devotee ? 30 : 300;
    const maxBytes = (devotee ? 60 : 600) * 1024 * 1024;
    if (used._count._all >= maxFiles || (used._sum.sizeBytes ?? 0) >= maxBytes) {
      throw AppException.tooMany(ErrorCode.TOO_MANY_REQUESTS, 'Upload limit for today reached; try again tomorrow');
    }
  }

  async download(user: AuthenticatedUser, fileId: string): Promise<{ file: FileAsset; target: DownloadTarget }> {
    const file = await this.prisma.fileAsset.findFirst({ where: { id: fileId, organizationId: user.organizationId! } });
    if (!file) throw AppException.notFound('File not found');
    if (file.isPublic) return { file, target: { kind: 'redirect', url: file.url } };

    if (!(await this.canDownload(user, file))) {
      throw AppException.forbidden(ErrorCode.PERMISSION_DENIED, 'You may not download this file');
    }
    return { file, target: await this.storage.download(file.storageKey, false) };
  }

  private async canDownload(user: AuthenticatedUser, file: FileAsset): Promise<boolean> {
    if (file.uploadedById === user.userId || user.role === UserRole.SUPER_ADMIN) return true;
    const permission = DOWNLOAD_PERMISSION[file.purpose];
    if (!permission || !file.templeId) return false;
    return this.permissions.has(user, file.templeId, permission);
  }

  /**
   * Checks that a file referenced by another record exists in the organisation and has an allowed
   * purpose (§8.1). With `templeId`, a temple-scoped file must belong to that temple.
   */
  async assertUsable(
    fileId: string,
    organizationId: string,
    purposes: FilePurpose[],
    templeId?: string,
  ): Promise<FileAsset> {
    const file = await this.prisma.fileAsset.findFirst({ where: { id: fileId, organizationId } });
    if (!file || !purposes.includes(file.purpose) || (templeId && file.templeId && file.templeId !== templeId)) {
      throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, [
        `file ${fileId} is not an uploaded ${purposes.join(' or ')} file of this organisation`,
      ]);
    }
    return file;
  }
}
