import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentTemple,
  CurrentUser,
  TempleContext,
} from '../../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../../common/decorators/require-permission.decorator';
import { PaginationQueryDto } from '../../../common/utils/pagination';
import {
  AddAssetPhotoDto,
  CreateAssetDto,
  CreateVerificationDto,
  ListAssetsQueryDto,
  UpdateAssetDto,
} from '../dto/asset.dto';
import { AssetsService } from '../services/assets.service';

@ApiTags('assets')
@ApiBearerAuth('access-token')
@Controller('temples/:templeId/assets')
export class AssetsController {
  constructor(private readonly assets: AssetsService) {}

  @Get()
  @RequirePermission('asset.view')
  @ApiOperation({ summary: 'Asset register (filters: category, status, custodianMemberId, q)' })
  list(@CurrentTemple() ctx: TempleContext, @Query() query: ListAssetsQueryDto) {
    return this.assets.list(ctx, query);
  }

  @Get(':assetId')
  @RequirePermission('asset.view')
  @ApiOperation({ summary: 'One asset with photos and its last verification' })
  get(@CurrentTemple() ctx: TempleContext, @Param('assetId', ParseUUIDPipe) assetId: string) {
    return this.assets.get(ctx, assetId);
  }

  @Post()
  @RequirePermission('asset.manage')
  @ApiOperation({ summary: 'Add an asset (assetCode AST-0001 style when omitted)' })
  create(@CurrentUser() actor: AuthenticatedUser, @CurrentTemple() ctx: TempleContext, @Body() dto: CreateAssetDto) {
    return this.assets.create(actor, ctx, dto);
  }

  @Patch(':assetId')
  @RequirePermission('asset.manage')
  @ApiOperation({ summary: 'Edit an asset' })
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('assetId', ParseUUIDPipe) assetId: string,
    @Body() dto: UpdateAssetDto,
  ) {
    return this.assets.update(actor, ctx, assetId, dto);
  }

  @Post(':assetId/photos')
  @RequirePermission('asset.manage')
  @ApiOperation({ summary: 'Attach a photo (an uploaded ASSET_PHOTO file)' })
  addPhoto(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('assetId', ParseUUIDPipe) assetId: string,
    @Body() dto: AddAssetPhotoDto,
  ) {
    return this.assets.addPhoto(actor, ctx, assetId, dto);
  }

  @Delete(':assetId/photos/:photoId')
  @RequirePermission('asset.manage')
  @ApiOperation({ summary: 'Remove an asset photo' })
  removePhoto(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('assetId', ParseUUIDPipe) assetId: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
  ) {
    return this.assets.removePhoto(actor, ctx, assetId, photoId);
  }

  @Post(':assetId/verifications')
  @RequirePermission('asset.verify')
  @ApiOperation({ summary: 'Record a verification (MISSING → MISSING, DAMAGED → UNDER_REPAIR)' })
  verify(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('assetId', ParseUUIDPipe) assetId: string,
    @Body() dto: CreateVerificationDto,
  ) {
    return this.assets.verify(actor, ctx, assetId, dto);
  }

  @Get(':assetId/verifications')
  @RequirePermission('asset.view')
  @ApiOperation({ summary: 'Verification history of an asset, newest first' })
  verifications(
    @CurrentTemple() ctx: TempleContext,
    @Param('assetId', ParseUUIDPipe) assetId: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.assets.verifications(ctx, assetId, query);
  }
}
