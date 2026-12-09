import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Req } from "@nestjs/common";
import { ApiParam, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { parseWithZod } from "../../../common/validation/parse-with-zod";
import { RequirePermission } from "../../../shared/decorators/require-permission.decorator";
import { SuccessMessage } from "../../../shared/decorators/success-message.decorator";
import type { AuthenticatedUser } from "../../../shared/security";
import { HotelInventoryExcelService } from "../application/hotel-inventory-excel.service";
import { HotelInventoryLedgerService } from "../application/hotel-inventory-ledger.service";
import { excelImportFileSchema } from "../domain/report-excel-utils";
import {
  createInventoryBatchSchema,
  createInventoryCategorySchema,
  createInventoryItemSchema,
  createInventoryTransactionSchema,
  inventoryCategoryIdParamSchema,
  inventoryExcelTemplateQuerySchema,
  inventoryItemIdParamSchema,
  inventoryLedgerQuerySchema,
  inventoryTxIdParamSchema,
  restoreInventoryTransactionSchema,
  updateInventoryCategorySchema,
  updateInventoryItemSchema,
  updateInventoryTransactionSchema,
  upsertInventoryOpeningBalanceSchema,
  voidInventoryTransactionSchema,
} from "../domain/schemas/hotel-inventory-ledger.schema";
import { hotelIdParamSchema } from "../domain/schemas/shared.schema";

interface InventoryRequest extends Request {
  user: AuthenticatedUser;
}

@ApiTags("hotel-reports")
@ApiParam({ name: "hotelId", type: String })
@Controller("hotels/:hotelId/reports/inventory-ledger")
export class HotelInventoryLedgerController {
  constructor(
    private readonly service: HotelInventoryLedgerService,
    private readonly excelService: HotelInventoryExcelService,
  ) {}

  @Get()
  @RequirePermission("hotel.billing.view")
  @SuccessMessage("Đã tải sổ xuất nhập kho")
  getLedger(
    @Req() request: InventoryRequest,
    @Param("hotelId") hotelId: string,
    @Query() query: unknown,
  ) {
    return this.service.getLedger(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(inventoryLedgerQuerySchema, query),
    );
  }

  @Post("categories")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã thêm nhóm hàng")
  createCategory(
    @Req() request: InventoryRequest,
    @Param("hotelId") hotelId: string,
    @Body() body: unknown,
  ) {
    return this.service.createCategory(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(createInventoryCategorySchema, body),
    );
  }

  @Patch("categories/:categoryId")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã cập nhật nhóm hàng")
  updateCategory(
    @Req() request: InventoryRequest,
    @Param("hotelId") hotelId: string,
    @Param("categoryId") categoryId: string,
    @Body() body: unknown,
  ) {
    return this.service.updateCategory(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(inventoryCategoryIdParamSchema, categoryId),
      parseWithZod(updateInventoryCategorySchema, body),
    );
  }

  @Delete("categories/:categoryId")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã xóa nhóm hàng")
  deleteCategory(
    @Req() request: InventoryRequest,
    @Param("hotelId") hotelId: string,
    @Param("categoryId") categoryId: string,
  ) {
    return this.service.deleteCategory(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(inventoryCategoryIdParamSchema, categoryId),
    );
  }

  @Post("items")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã thêm mặt hàng vào kho")
  createItem(
    @Req() request: InventoryRequest,
    @Param("hotelId") hotelId: string,
    @Body() body: unknown,
  ) {
    return this.service.createItem(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(createInventoryItemSchema, body),
    );
  }

  @Patch("items/:itemId")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã cập nhật mặt hàng")
  updateItem(
    @Req() request: InventoryRequest,
    @Param("hotelId") hotelId: string,
    @Param("itemId") itemId: string,
    @Body() body: unknown,
  ) {
    return this.service.updateItem(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(inventoryItemIdParamSchema, itemId),
      parseWithZod(updateInventoryItemSchema, body),
    );
  }

  @Delete("items/:itemId")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã xóa mặt hàng khỏi kho")
  deleteItem(
    @Req() request: InventoryRequest,
    @Param("hotelId") hotelId: string,
    @Param("itemId") itemId: string,
  ) {
    return this.service.deleteItem(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(inventoryItemIdParamSchema, itemId),
    );
  }

  @Post("transactions")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã ghi sổ xuất nhập kho")
  createTransaction(
    @Req() request: InventoryRequest,
    @Param("hotelId") hotelId: string,
    @Body() body: unknown,
  ) {
    return this.service.createTransaction(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(createInventoryTransactionSchema, body),
    );
  }

  @Post("transactions/batch")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã ghi nhận phiếu xuất nhập kho")
  createBatchTransactions(
    @Req() request: InventoryRequest,
    @Param("hotelId") hotelId: string,
    @Body() body: unknown,
  ) {
    return this.service.createBatchTransactions(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(createInventoryBatchSchema, body),
    );
  }

  @Patch("transactions/:txId")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã cập nhật bút toán kho")
  updateTransaction(
    @Req() request: InventoryRequest,
    @Param("hotelId") hotelId: string,
    @Param("txId") txId: string,
    @Body() body: unknown,
  ) {
    return this.service.updateTransaction(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(inventoryTxIdParamSchema, txId),
      parseWithZod(updateInventoryTransactionSchema, body),
    );
  }

  @Post("transactions/:txId/void")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã hủy bút toán kho")
  voidTransaction(
    @Req() request: InventoryRequest,
    @Param("hotelId") hotelId: string,
    @Param("txId") txId: string,
    @Body() body: unknown,
  ) {
    return this.service.voidTransaction(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(inventoryTxIdParamSchema, txId),
      parseWithZod(voidInventoryTransactionSchema, body),
    );
  }

  @Post("transactions/:txId/restore")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã khôi phục bút toán kho")
  restoreTransaction(
    @Req() request: InventoryRequest,
    @Param("hotelId") hotelId: string,
    @Param("txId") txId: string,
    @Body() body: unknown,
  ) {
    return this.service.restoreTransaction(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(inventoryTxIdParamSchema, txId),
      parseWithZod(restoreInventoryTransactionSchema, body),
    );
  }

  @Put("opening-balance")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã cập nhật số dư đầu kỳ")
  upsertOpeningBalance(
    @Req() request: InventoryRequest,
    @Param("hotelId") hotelId: string,
    @Body() body: unknown,
  ) {
    return this.service.upsertOpeningBalance(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(upsertInventoryOpeningBalanceSchema, body),
    );
  }

  @Get("import-excel/template")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã tạo file Excel mẫu sổ xuất nhập kho")
  downloadImportTemplate(
    @Req() request: InventoryRequest,
    @Param("hotelId") hotelId: string,
    @Query() query: unknown,
  ) {
    const parsedQuery = parseWithZod(inventoryExcelTemplateQuerySchema, query);
    return this.excelService.generateTemplate(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parsedQuery.periodMonth,
    );
  }

  @Post("import-excel/preview")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã phân tích file Excel sổ xuất nhập kho")
  previewExcelImport(
    @Req() request: InventoryRequest,
    @Param("hotelId") hotelId: string,
    @Body() body: unknown,
  ) {
    return this.excelService.previewImport(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(excelImportFileSchema, body),
    );
  }

  @Post("import-excel/commit")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã nhập dữ liệu Excel vào sổ xuất nhập kho")
  commitExcelImport(
    @Req() request: InventoryRequest,
    @Param("hotelId") hotelId: string,
    @Body() body: unknown,
  ) {
    return this.excelService.commitImport(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(excelImportFileSchema, body),
    );
  }
}
