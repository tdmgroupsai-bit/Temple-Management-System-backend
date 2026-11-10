import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentTemple,
  CurrentUser,
  TempleContext,
} from '../../../common/decorators/current-user.decorator';
import { RequireAnyPermission, RequirePermission } from '../../../common/decorators/require-permission.decorator';
import { PaginationQueryDto } from '../../../common/utils/pagination';
import {
  CreateCategoryDto,
  CreateItemDto,
  CreateMovementDto,
  CreatePurchaseDto,
  CreateVendorDto,
  ListCategoriesQueryDto,
  ListItemsQueryDto,
  ListMovementsQueryDto,
  ListPurchasesQueryDto,
  ListVendorsQueryDto,
  UpdateCategoryDto,
  UpdateItemDto,
  UpdateVendorDto,
} from '../dto/inventory.dto';
import { InventoryService } from '../services/inventory.service';
import { PurchasesService } from '../services/purchases.service';

@ApiTags('inventory')
@ApiBearerAuth('access-token')
@Controller('temples/:templeId')
export class InventoryController {
  constructor(
    private readonly inventory: InventoryService,
    private readonly purchases: PurchasesService,
  ) {}

  @Get('inventory/categories')
  @RequirePermission('inventory.view')
  @ApiOperation({ summary: 'Inventory categories' })
  listCategories(@CurrentTemple() ctx: TempleContext, @Query() query: ListCategoriesQueryDto) {
    return this.inventory.listCategories(ctx, query);
  }

  @Post('inventory/categories')
  @RequirePermission('inventory.manage')
  @ApiOperation({ summary: 'Create an inventory category' })
  createCategory(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Body() dto: CreateCategoryDto,
  ) {
    return this.inventory.createCategory(actor, ctx, dto);
  }

  @Patch('inventory/categories/:id')
  @RequirePermission('inventory.manage')
  @ApiOperation({ summary: 'Rename or deactivate an inventory category' })
  updateCategory(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.inventory.updateCategory(actor, ctx, id, dto);
  }

  @Get('inventory/items')
  @RequirePermission('inventory.view')
  @ApiOperation({ summary: 'Items (filters: categoryId, lowStock=true, q, isActive)' })
  listItems(@CurrentTemple() ctx: TempleContext, @Query() query: ListItemsQueryDto) {
    return this.inventory.listItems(ctx, query);
  }

  @Post('inventory/items')
  @RequirePermission('inventory.manage')
  @ApiOperation({ summary: 'Create an item; openingStock becomes an IN_ADJUSTMENT movement' })
  createItem(@CurrentUser() actor: AuthenticatedUser, @CurrentTemple() ctx: TempleContext, @Body() dto: CreateItemDto) {
    return this.inventory.createItem(actor, ctx, dto);
  }

  @Patch('inventory/items/:itemId')
  @RequirePermission('inventory.manage')
  @ApiOperation({ summary: 'Edit an item (currentQuantity is never writable)' })
  updateItem(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() dto: UpdateItemDto,
  ) {
    return this.inventory.updateItem(actor, ctx, itemId, dto);
  }

  @Get('inventory/items/:itemId/movements')
  @RequirePermission('inventory.view')
  @ApiOperation({ summary: 'Ledger of one item, newest first' })
  itemMovements(
    @CurrentTemple() ctx: TempleContext,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.inventory.itemMovements(ctx, itemId, query);
  }

  @Post('inventory/movements')
  @RequireAnyPermission('stock.out', 'stock.adjust')
  @ApiOperation({ summary: 'Record stock out (stock.out) or an adjustment (stock.adjust, note required)' })
  createMovement(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Body() dto: CreateMovementDto,
  ) {
    return this.inventory.createMovement(actor, ctx, dto);
  }

  @Get('inventory/movements')
  @RequirePermission('inventory.view')
  @ApiOperation({ summary: 'Movements (filters: type, itemId, from, to)' })
  listMovements(@CurrentTemple() ctx: TempleContext, @Query() query: ListMovementsQueryDto) {
    return this.inventory.listMovements(ctx, query);
  }

  @Get('vendors')
  @RequirePermission('purchase.view')
  @ApiOperation({ summary: 'Vendors (filters: q, isActive)' })
  listVendors(@CurrentTemple() ctx: TempleContext, @Query() query: ListVendorsQueryDto) {
    return this.purchases.listVendors(ctx, query);
  }

  @Get('vendors/:vendorId')
  @RequirePermission('purchase.view')
  @ApiOperation({ summary: 'One vendor' })
  getVendor(@CurrentTemple() ctx: TempleContext, @Param('vendorId', ParseUUIDPipe) vendorId: string) {
    return this.purchases.getVendor(ctx, vendorId);
  }

  @Post('vendors')
  @RequirePermission('vendor.manage')
  @ApiOperation({ summary: 'Add a vendor' })
  createVendor(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Body() dto: CreateVendorDto,
  ) {
    return this.purchases.createVendor(actor, ctx, dto);
  }

  @Patch('vendors/:vendorId')
  @RequirePermission('vendor.manage')
  @ApiOperation({ summary: 'Edit or deactivate a vendor' })
  updateVendor(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('vendorId', ParseUUIDPipe) vendorId: string,
    @Body() dto: UpdateVendorDto,
  ) {
    return this.purchases.updateVendor(actor, ctx, vendorId, dto);
  }

  @Post('purchases')
  @RequirePermission('purchase.create')
  @ApiOperation({ summary: 'Record a purchase: lines, totals and IN_PURCHASE movements in one transaction' })
  createPurchase(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Body() dto: CreatePurchaseDto,
  ) {
    return this.purchases.createPurchase(actor, ctx, dto);
  }

  @Get('purchases')
  @RequirePermission('purchase.view')
  @ApiOperation({ summary: 'Purchases (filters: vendorId, from, to)' })
  listPurchases(@CurrentTemple() ctx: TempleContext, @Query() query: ListPurchasesQueryDto) {
    return this.purchases.listPurchases(ctx, query);
  }

  @Get('purchases/:purchaseId')
  @RequirePermission('purchase.view')
  @ApiOperation({ summary: 'One purchase with its lines and stock movements' })
  getPurchase(@CurrentTemple() ctx: TempleContext, @Param('purchaseId', ParseUUIDPipe) purchaseId: string) {
    return this.purchases.getPurchase(ctx, purchaseId);
  }
}
