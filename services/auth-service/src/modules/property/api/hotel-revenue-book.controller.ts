import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from "@nestjs/common";
import {
  ApiBody,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiParam,
  ApiQuery,
  ApiTags,
} from "@nestjs/swagger";
import type { Request } from "express";
import { successEnvelopeSchema } from "../../../common/openapi/contract-schemas";
import { parseWithZod } from "../../../common/validation/parse-with-zod";
import { RequirePermission } from "../../../shared/decorators/require-permission.decorator";
import { SuccessMessage } from "../../../shared/decorators/success-message.decorator";
import type { AuthenticatedUser } from "../../../shared/security";
import { HotelRevenueBookExcelService } from "../application/hotel-revenue-book-excel.service";
import { HotelRevenueBookService } from "../application/hotel-revenue-book.service";
import { excelImportFileSchema } from "../domain/report-excel-utils";
import {
  bulkDeferRevenueDebtSchema,
  bulkSettleRevenueDebtSchema,
  cancelDeferRevenueDebtSchema,
  collectRevenueEntrySchema,
  createRevenueEntrySchema,
  deferRevenueDebtSchema,
  editRevenueBookCellSchema,
  revenueBookQuerySchema,
  revenueEntryIdSchema,
  toggleFrontdeskRevenueEditSchema,
  updateRevenueEntrySchema,
  updateRevenueNoteSchema,
  voidRevenueEntrySchema,
} from "../domain/schemas/hotel-revenue-book.schema";
import { hotelIdParamSchema } from "../domain/schemas/shared.schema";

interface RevenueRequest extends Request {
  user: AuthenticatedUser;
}
const moneyProperties = Object.fromEntries(
  [
    "roomRevenue",
    "channelRevenue",
    "minibarRevenue",
    "laundryRevenue",
    "otherRevenue",
    "otherServiceRevenue",
    "revenueTotal",
    "closingBalance",
    "balanceAdjustment",
  ].map((key) => [key, { type: "number" }]),
);
const serviceCategoryRevenuesProperty = {
  type: "object",
  additionalProperties: { type: "number" },
};
const breakfastDetailProperties = {
  description: { type: "string" },
  amount: { type: "number" },
  occurredAt: { type: "string", format: "date-time" },
  serviceDate: { type: "string", format: "date", nullable: true },
  servingSlot: { type: "string", nullable: true },
  deliveryMode: { type: "string", nullable: true },
  includedPortions: { type: "integer", minimum: 0 },
  isPrepaid: { type: "boolean" },
};
const splitItemProperties = {
  method: { type: "string", enum: ["CASH", "BANK_TRANSFER", "OTHER"] },
  amount: { type: "number", minimum: 0, exclusiveMinimum: true },
  destinationAccount: { type: "string", nullable: true, maxLength: 120 },
};
const collectionProperties = {
  receivedAt: { type: "string", format: "date-time" },
  amount: { type: "number", minimum: 0, exclusiveMinimum: true },
  method: { type: "string", enum: ["CASH", "BANK_TRANSFER", "OTHER"] },
  reference: { type: "string", nullable: true, maxLength: 120 },
  destinationAccount: { type: "string", nullable: true, maxLength: 120 },
  splitGroupId: { type: "string", nullable: true },
};
const collectionInputProperties = {
  receivedAt: { type: "string", format: "date-time" },
  amount: { type: "number", minimum: 0, exclusiveMinimum: true },
  method: { type: "string", enum: ["CASH", "BANK_TRANSFER", "OTHER"] },
  destinationAccount: { type: "string", nullable: true, maxLength: 120 },
  splits: {
    type: "array",
    minItems: 1,
    maxItems: 4,
    items: { type: "object", required: ["method", "amount"], properties: splitItemProperties },
  },
  reference: { type: "string", nullable: true, maxLength: 120 },
};
const entryProperties = {
  date: { type: "string", format: "date" },
  description: { type: "string", maxLength: 300 },
  category: { type: "string", enum: ["ROOM", "MINIBAR", "LAUNDRY", "OTHER"] },
  amount: { type: "number", minimum: 0, exclusiveMinimum: true },
  roomId: { type: "string", nullable: true },
  documentNumber: { type: "string", nullable: true, maxLength: 80 },
  notes: { type: "string", nullable: true, maxLength: 1000 },
};
const mutationResponse = (status = 200, message = "Đã cập nhật sổ doanh thu") =>
  successEnvelopeSchema(
    {
      type: "object",
      required: ["id", "version"],
      properties: { id: { type: "string" }, version: { type: "integer" } },
    },
    status,
    message,
  );
const noteResponse = successEnvelopeSchema(
  {
    type: "object",
    required: ["accountKey", "notes"],
    properties: { accountKey: { type: "string" }, notes: { type: "string" } },
  },
  200,
  "Đã cập nhật ghi chú sổ doanh thu",
);
const bookResponse = successEnvelopeSchema(
  {
    type: "object",
    required: [
      "hotelId",
      "hotelName",
      "timeZone",
      "currency",
      "from",
      "to",
      "entries",
      "summary",
      "serviceCategories",
      "rooms",
      "canManage",
      "canOwnerEdit",
      "canToggleFrontdeskEdit",
      "allowFrontdeskEdit",
      "canImportExcel",
    ],
    properties: {
      hotelId: { type: "string" },
      hotelName: { type: "string" },
      timeZone: { type: "string" },
      currency: { type: "string", enum: ["VND"] },
      from: { type: "string", format: "date" },
      to: { type: "string", format: "date" },
      canManage: { type: "boolean" },
      canOwnerEdit: { type: "boolean" },
      canToggleFrontdeskEdit: { type: "boolean" },
      allowFrontdeskEdit: { type: "boolean" },
      canImportExcel: { type: "boolean" },
      serviceCategories: {
        type: "array",
        items: {
          type: "object",
          required: ["id", "name", "sortOrder"],
          properties: {
            id: { type: "string" },
            name: { type: "string" },
            sortOrder: { type: "integer" },
          },
        },
      },
      rooms: {
        type: "array",
        items: {
          type: "object",
          required: ["id", "number"],
          properties: { id: { type: "string" }, number: { type: "string" } },
        },
      },
      summary: {
        type: "object",
        required: [
          ...Object.keys(moneyProperties),
          "serviceCategoryRevenues",
          "collectedTotal",
          "cashTotal",
          "bankTransferTotal",
          "otherCollectedTotal",
        ],
        properties: {
          ...moneyProperties,
          serviceCategoryRevenues: serviceCategoryRevenuesProperty,
          collectedTotal: { type: "number" },
          cashTotal: { type: "number" },
          bankTransferTotal: { type: "number" },
          otherCollectedTotal: { type: "number" },
        },
      },
      entries: {
        type: "array",
        items: {
          type: "object",
          required: [
            ...Object.keys(moneyProperties),
            ...Object.keys(entryProperties),
            "serviceCategoryRevenues",
            "id",
            "source",
            "roomNumber",
            "declarationStatus",
            "version",
            "voidedAt",
            "revenueLines",
            "collections",
          ],
          properties: {
            ...moneyProperties,
            ...entryProperties,
            serviceCategoryRevenues: serviceCategoryRevenuesProperty,
            id: { type: "string" },
            source: { type: "string", enum: ["FOLIO", "MANUAL", "DEPOSIT", "RECEIVABLE"] },
            roomNumber: { type: "string", nullable: true },
            category: { ...entryProperties.category, nullable: true },
            amount: { type: "number", nullable: true },
            declarationStatus: { type: "string", nullable: true },
            version: { type: "integer", nullable: true },
            voidedAt: { type: "string", format: "date-time", nullable: true },
            revenueLines: {
              type: "array",
              items: {
                type: "object",
                required: [
                  "date",
                  "roomRevenue",
                  "channelRevenue",
                  "minibarRevenue",
                  "laundryRevenue",
                  "otherRevenue",
                  "otherServiceRevenue",
                  "serviceCategoryRevenues",
                  "revenueTotal",
                ],
                properties: {
                  date: { type: "string", format: "date" },
                  serviceCategoryRevenues: serviceCategoryRevenuesProperty,
                  breakfastDetails: {
                    type: "array",
                    items: {
                      type: "object",
                      required: Object.keys(breakfastDetailProperties),
                      properties: breakfastDetailProperties,
                    },
                  },
                  ...Object.fromEntries(
                    Object.entries(moneyProperties).filter(
                      ([key]) => !["closingBalance", "balanceAdjustment"].includes(key),
                    ),
                  ),
                },
              },
            },
            collections: {
              type: "array",
              items: {
                type: "object",
                required: ["id", "receivedAt", "amount", "method", "reference"],
                properties: {
                  id: { type: "string" },
                  ...collectionProperties,
                  amount: { type: "number" },
                  method: { type: "string" },
                },
              },
            },
          },
        },
      },
    },
  },
  200,
  "Đã tải sổ doanh thu",
);

@ApiTags("hotel-reports")
@ApiParam({ name: "hotelId", type: String })
@Controller("hotels/:hotelId/reports/revenue-book")
export class HotelRevenueBookController {
  constructor(
    private readonly service: HotelRevenueBookService,
    private readonly excelService: HotelRevenueBookExcelService,
  ) {}

  @Get()
  @RequirePermission("hotel.billing.view")
  @SuccessMessage("Đã tải sổ doanh thu")
  @ApiQuery({
    name: "from",
    type: String,
    required: false,
    description: "Ngày bắt đầu YYYY-MM-DD; bỏ cả hai ngày để xem tháng hiện tại theo giờ khách sạn",
  })
  @ApiQuery({
    name: "to",
    type: String,
    required: false,
    description: "Ngày kết thúc YYYY-MM-DD, bao gồm ngày này; tối đa 366 ngày",
  })
  @ApiQuery({
    name: "category",
    enum: ["ROOM", "CHANNEL", "MINIBAR", "LAUNDRY", "OTHER"],
    required: false,
    description: "Lọc theo nhóm doanh thu",
  })
  @ApiQuery({
    name: "serviceCategoryId",
    type: String,
    required: false,
    description: "Lọc theo nhóm dịch vụ hoặc cột Ăn sáng (system:breakfast)",
  })
  @ApiQuery({
    name: "paymentMethod",
    enum: ["CASH", "BANK_TRANSFER", "OTHER"],
    required: false,
    description: "Lọc theo phương thức thanh toán đã thu trong kỳ",
  })
  @ApiQuery({
    name: "source",
    enum: ["FOLIO", "MANUAL", "DEPOSIT", "RECEIVABLE"],
    required: false,
    description: "Lọc theo nguồn chứng từ",
  })
  @ApiQuery({
    name: "settlementStatus",
    enum: ["SETTLED", "UNPAID", "OVERPAID"],
    required: false,
    description: "Lọc theo trạng thái thanh toán cuối kỳ",
  })
  @ApiOkResponse({ schema: bookResponse })
  getBook(
    @Req() request: RevenueRequest,
    @Param("hotelId") hotelId: string,
    @Query() query: unknown,
  ) {
    return this.service.getBook(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(revenueBookQuerySchema, query),
    );
  }

  @Post("entries")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã thêm khoản phát sinh")
  @ApiBody({
    schema: {
      type: "object",
      required: ["date", "description", "category", "amount", "idempotencyKey"],
      properties: {
        ...entryProperties,
        idempotencyKey: { type: "string", maxLength: 120 },
        collection: {
          type: "object",
          required: ["receivedAt"],
          properties: collectionInputProperties,
        },
      },
    },
  })
  @ApiCreatedResponse({ schema: mutationResponse(201, "Đã thêm khoản phát sinh") })
  create(@Req() request: RevenueRequest, @Param("hotelId") hotelId: string, @Body() body: unknown) {
    return this.service.create(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(createRevenueEntrySchema, body),
    );
  }

  @Patch("entries/:entryId")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã cập nhật khoản phát sinh")
  @ApiParam({ name: "entryId", type: String })
  @ApiBody({
    schema: {
      type: "object",
      required: ["date", "description", "category", "amount", "version"],
      properties: { ...entryProperties, version: { type: "integer", minimum: 0 } },
    },
  })
  @ApiOkResponse({ schema: mutationResponse() })
  update(
    @Req() request: RevenueRequest,
    @Param("hotelId") hotelId: string,
    @Param("entryId") entryId: string,
    @Body() body: unknown,
  ) {
    return this.service.update(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(revenueEntryIdSchema, entryId),
      parseWithZod(updateRevenueEntrySchema, body),
    );
  }

  @Post("entries/:entryId/collections")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã ghi nhận tiền thu")
  @ApiParam({ name: "entryId", type: String })
  @ApiBody({
    schema: {
      type: "object",
      required: ["receivedAt", "idempotencyKey", "version"],
      properties: {
        ...collectionInputProperties,
        version: { type: "integer", minimum: 0 },
        idempotencyKey: { type: "string", maxLength: 120 },
      },
    },
  })
  @ApiCreatedResponse({ schema: mutationResponse(201, "Đã ghi nhận tiền thu") })
  collect(
    @Req() request: RevenueRequest,
    @Param("hotelId") hotelId: string,
    @Param("entryId") entryId: string,
    @Body() body: unknown,
  ) {
    return this.service.collect(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(revenueEntryIdSchema, entryId),
      parseWithZod(collectRevenueEntrySchema, body),
    );
  }

  @Post("entries/:entryId/void")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã hủy khoản phát sinh")
  @ApiParam({ name: "entryId", type: String })
  @ApiBody({
    schema: {
      type: "object",
      required: ["reason", "version"],
      properties: {
        reason: { type: "string", maxLength: 500 },
        version: { type: "integer", minimum: 0 },
      },
    },
  })
  @ApiCreatedResponse({ schema: mutationResponse(201, "Đã hủy khoản phát sinh") })
  void(
    @Req() request: RevenueRequest,
    @Param("hotelId") hotelId: string,
    @Param("entryId") entryId: string,
    @Body() body: unknown,
  ) {
    return this.service.void(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(revenueEntryIdSchema, entryId),
      parseWithZod(voidRevenueEntrySchema, body),
    );
  }

  @Patch("frontdesk-edit-permission")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã cập nhật quyền sửa sổ doanh thu của lễ tân")
  @ApiBody({
    schema: {
      type: "object",
      required: ["allowFrontdeskEdit"],
      properties: {
        allowFrontdeskEdit: { type: "boolean" },
      },
    },
  })
  toggleFrontdeskEditPermission(
    @Req() request: RevenueRequest,
    @Param("hotelId") hotelId: string,
    @Body() body: unknown,
  ) {
    return this.service.toggleFrontdeskEditPermission(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(toggleFrontdeskRevenueEditSchema, body),
    );
  }

  @Patch("inline-cell")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã cập nhật ô sổ doanh thu")
  @ApiBody({
    schema: {
      type: "object",
      required: ["accountKey", "field", "amount"],
      properties: {
        accountKey: { type: "string", maxLength: 160 },
        field: {
          type: "string",
          enum: [
            "ROOM_REVENUE",
            "OTHER_REVENUE",
            "PAYMENT_CASH",
            "PAYMENT_BANK_TRANSFER",
            "PAYMENT_OTHER",
          ],
        },
        amount: { type: "number", minimum: 0 },
        date: { type: "string", format: "date" },
        paymentId: { type: "string", nullable: true },
        collectionId: { type: "string", nullable: true },
      },
    },
  })
  editInlineCell(
    @Req() request: RevenueRequest,
    @Param("hotelId") hotelId: string,
    @Body() body: unknown,
  ) {
    return this.service.editInlineCell(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(editRevenueBookCellSchema, body),
    );
  }

  @Patch("notes")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã cập nhật ghi chú sổ doanh thu")
  @ApiBody({
    schema: {
      type: "object",
      required: ["accountKey"],
      properties: {
        accountKey: { type: "string", maxLength: 160 },
        notes: { type: "string", nullable: true, maxLength: 1000 },
        roomId: { type: "string", nullable: true },
        expectedPriorNote: { type: "string", nullable: true, maxLength: 1000 },
      },
    },
  })
  @ApiOkResponse({ schema: noteResponse })
  updateNote(
    @Req() request: RevenueRequest,
    @Param("hotelId") hotelId: string,
    @Body() body: unknown,
  ) {
    return this.service.updateNote(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(updateRevenueNoteSchema, body),
    );
  }

  @Post("debt-carryover")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã chuyển công nợ sang tháng sau")
  deferDebt(
    @Req() request: RevenueRequest,
    @Param("hotelId") hotelId: string,
    @Body() body: unknown,
  ) {
    return this.service.deferDebt(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(deferRevenueDebtSchema, body),
    );
  }

  @Delete("debt-carryover")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã hủy chuyển công nợ")
  cancelDeferDebt(
    @Req() request: RevenueRequest,
    @Param("hotelId") hotelId: string,
    @Body() body: unknown,
  ) {
    return this.service.cancelDeferDebt(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(cancelDeferRevenueDebtSchema, body),
    );
  }

  @Post("debt-carryover/bulk")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã chuyển toàn bộ công nợ sang tháng sau")
  @ApiBody({
    schema: {
      type: "object",
      required: ["from", "to"],
      properties: {
        from: { type: "string", format: "date" },
        to: { type: "string", format: "date" },
        accountKeys: {
          type: "array",
          items: { type: "string", maxLength: 160 },
          description:
            "Giới hạn theo các dòng đang hiển thị; bỏ trống để xử lý mọi khoản nợ trong kỳ",
        },
      },
    },
  })
  bulkDeferDebt(
    @Req() request: RevenueRequest,
    @Param("hotelId") hotelId: string,
    @Body() body: unknown,
  ) {
    return this.service.bulkDeferDebt(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(bulkDeferRevenueDebtSchema, body),
    );
  }

  @Post("debts/settle-bulk")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã tất toán công nợ")
  @ApiBody({
    schema: {
      type: "object",
      required: ["from", "to", "method", "idempotencyKey"],
      properties: {
        from: { type: "string", format: "date" },
        to: { type: "string", format: "date" },
        accountKeys: { type: "array", items: { type: "string", maxLength: 160 } },
        method: { type: "string", enum: ["CASH", "BANK_TRANSFER", "OTHER"] },
        idempotencyKey: { type: "string", maxLength: 80 },
      },
    },
  })
  bulkSettleDebt(
    @Req() request: RevenueRequest,
    @Param("hotelId") hotelId: string,
    @Body() body: unknown,
  ) {
    return this.service.bulkSettleDebt(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(bulkSettleRevenueDebtSchema, body),
    );
  }

  @Get("import-excel/template")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã tạo file Excel mẫu sổ doanh thu")
  downloadImportTemplate(@Req() request: RevenueRequest, @Param("hotelId") hotelId: string) {
    return this.excelService.generateTemplate(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
    );
  }

  @Post("import-excel/preview")
  @RequirePermission("hotel.billing.manage")
  @SuccessMessage("Đã phân tích file Excel sổ doanh thu")
  @ApiBody({
    schema: {
      type: "object",
      required: ["fileName", "fileBase64"],
      properties: {
        fileName: { type: "string", maxLength: 200 },
        fileBase64: { type: "string" },
      },
    },
  })
  previewExcelImport(
    @Req() request: RevenueRequest,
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
  @SuccessMessage("Đã nhập dữ liệu Excel vào sổ doanh thu")
  @ApiBody({
    schema: {
      type: "object",
      required: ["fileName", "fileBase64"],
      properties: {
        fileName: { type: "string", maxLength: 200 },
        fileBase64: { type: "string" },
      },
    },
  })
  commitExcelImport(
    @Req() request: RevenueRequest,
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
