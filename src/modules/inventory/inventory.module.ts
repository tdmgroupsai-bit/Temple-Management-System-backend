import { Module } from '@nestjs/common';
import { InventoryController } from './controllers/inventory.controller';
import { InventoryService } from './services/inventory.service';
import { LowStockJob } from './services/low-stock.job';
import { PurchasesService } from './services/purchases.service';
import { StockLedgerService } from './services/stock-ledger.service';

@Module({
  controllers: [InventoryController],
  providers: [InventoryService, PurchasesService, StockLedgerService, LowStockJob],
  exports: [InventoryService, LowStockJob],
})
export class InventoryModule {}
