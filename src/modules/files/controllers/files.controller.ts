import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiCreatedResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import { THROTTLE } from '../../../common/guards/throttler.config';
import { AuthenticatedUser, CurrentUser } from '../../../common/decorators/current-user.decorator';
import { ORG_ROLES, Roles } from '../../../common/decorators/roles.decorator';
import { FileResponseDto, UploadFileDto } from '../dto/file.dto';
import { FilesService, MAX_FILE_BYTES } from '../services/files.service';

@ApiTags('files')
@ApiBearerAuth('access-token')
@Roles(...ORG_ROLES)
@Controller('files')
export class FilesController {
  constructor(private readonly files: FilesService) {}

  @Post()
  // Every multipart limit is set: without them a request with thousands of large text fields is
  // buffered in memory before validation runs and can take the server down.
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 4, parts: 6, fieldSize: 200, fieldNameSize: 50 },
    }),
  )
  @Throttle(THROTTLE.upload)
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: UploadFileDto })
  @ApiOperation({ summary: 'Upload a file (max 5 MB; JPEG/PNG/WebP, PDF only for bills and ID proofs)' })
  @ApiCreatedResponse({ type: FileResponseDto })
  upload(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() dto: UploadFileDto,
  ) {
    return this.files.upload(user, file, dto);
  }

  @Get(':fileId/download')
  @ApiOperation({
    summary: 'Download a private file (uploader, Super Admin, or the matching temple permission)',
    description: 'Local storage streams the file; S3 storage redirects to a 5-minute signed URL.',
  })
  async download(
    @CurrentUser() user: AuthenticatedUser,
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @Res() res: Response,
  ): Promise<void> {
    const { file, target } = await this.files.download(user, fileId);
    if (target.kind === 'redirect') {
      res.redirect(302, target.url);
      return;
    }
    res.setHeader('Content-Type', file.mimeType);
    // Sent as a download: a private file is never rendered as a page on the API's own origin.
    res.setHeader('Content-Disposition', `attachment; filename="${file.id}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    target.stream.on('error', () => res.status(404).end()).pipe(res);
  }
}
