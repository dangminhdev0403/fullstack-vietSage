import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Param,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import { ApiBody, ApiHeader, ApiOkResponse, ApiParam, ApiQuery, ApiTags } from "@nestjs/swagger";
import { PaymentProvider } from "@prisma/client";
import type { Request } from "express";
import { timingSafeEqual } from "node:crypto";
import { parseWithZod } from "../../../common/validation/parse-with-zod";
import { ApiDescript } from "../../../shared/decorators/api-descript.decorator";
import { RequirePermission } from "../../../shared/decorators/require-permission.decorator";
import { SuccessMessage } from "../../../shared/decorators/success-message.decorator";
import type { AuthenticatedUser } from "../../../shared/security";
import { BillingService } from "../application/billing.service";
import {
  billingIdParamSchema,
  collectReceivableBodySchema,
  confirmManualPaymentBodySchema,
  createBookingPaymentBodySchema,
  createPaymentSessionBodySchema,
  listCashMovementsQuerySchema,
  listReceivablesQuerySchema,
  paymentProviderParamSchema,
  paymentWebhookBodySchema,
  transferToReceivableBodySchema,
} from "../domain/schemas/billing.schema";

interface RequestWithUser extends Request {
  user: AuthenticatedUser;
}

@ApiTags("billing-payments")
@Controller()
export class PaymentController {
  constructor(private readonly billingService: BillingService) {}

  @SuccessMessage("Tạo phiên thanh toán thành công")
  @RequirePermission("hotel.billing.manage")
  @ApiDescript("Tạo phiên thanh toán")
  @ApiParam({ name: "hotelId", type: String })
  @ApiParam({ name: "invoiceId", type: String })
  @ApiBody({ schema: { type: "object" } })
  @ApiOkResponse({ description: "Payment pending/session" })
  @Post("hotels/:hotelId/invoices/:invoiceId/payments/session")
  async createPaymentSession(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("invoiceId") invoiceIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(billingIdParamSchema, hotelIdParam);
    const invoiceId = parseWithZod(billingIdParamSchema, invoiceIdParam);
    const dto = parseWithZod(createPaymentSessionBodySchema, body ?? {});

    return this.billingService.createPaymentSession(
      request.user.userId,
      request.user.roleId,
      hotelId,
      invoiceId,
      dto,
    );
  }

  @SuccessMessage("Xác nhận đã thu tiền thành công")
  @RequirePermission("hotel.billing.checkout")
  @ApiDescript("Xác nhận thanh toán tại quầy và hoàn tất checkout")
  @ApiParam({ name: "hotelId", type: String })
  @ApiParam({ name: "invoiceId", type: String })
  @ApiBody({ schema: { type: "object" } })
  @ApiOkResponse({
    description: "Thanh toán, hóa đơn tài chính, hóa đơn lưu trú và lượt lưu trú đã hoàn tất",
  })
  @Post("hotels/:hotelId/invoices/:invoiceId/payments/manual-confirm")
  async confirmManualPayment(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("invoiceId") invoiceIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(billingIdParamSchema, hotelIdParam);
    const invoiceId = parseWithZod(billingIdParamSchema, invoiceIdParam);
    const dto = parseWithZod(confirmManualPaymentBodySchema, body ?? {});

    return this.billingService.confirmManualPayment(
      request.user.userId,
      request.user.roleId,
      hotelId,
      invoiceId,
      dto,
    );
  }

  @SuccessMessage("Lấy trạng thái thanh toán thành công")
  @RequirePermission("hotel.billing.view")
  @ApiDescript("Xem trạng thái thanh toán")
  @ApiParam({ name: "hotelId", type: String })
  @ApiParam({ name: "paymentId", type: String })
  @ApiOkResponse({ description: "Payment status" })
  @Get("hotels/:hotelId/payments/:paymentId/status")
  async getPaymentStatus(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("paymentId") paymentIdParam: string,
  ) {
    const hotelId = parseWithZod(billingIdParamSchema, hotelIdParam);
    const paymentId = parseWithZod(billingIdParamSchema, paymentIdParam);

    return this.billingService.getPaymentStatus(
      request.user.userId,
      request.user.roleId,
      hotelId,
      paymentId,
    );
  }

  @SuccessMessage("Ghi nhận tiền cọc thành công")
  @RequirePermission("hotel.billing.manage")
  @ApiDescript("Ghi nhận tiền cọc hoặc thanh toán trước check-in")
  @ApiParam({ name: "hotelId", type: String })
  @ApiBody({ schema: { type: "object" } })
  @ApiOkResponse({ description: "Bản ghi thanh toán cọc BookingPayment" })
  @Post("hotels/:hotelId/billing/booking-payments")
  async recordBookingPayment(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(billingIdParamSchema, hotelIdParam);
    const dto = parseWithZod(createBookingPaymentBodySchema, body ?? {});

    return this.billingService.recordBookingPayment(
      request.user.userId,
      request.user.roleId,
      hotelId,
      dto,
    );
  }

  @SuccessMessage("Lấy danh sách thanh toán đặt phòng thành công")
  @RequirePermission("hotel.billing.view")
  @ApiDescript("Xem danh sách tiền cọc và thanh toán trước")
  @ApiParam({ name: "hotelId", type: String })
  @ApiOkResponse({ description: "Danh sách BookingPayment" })
  @Get("hotels/:hotelId/billing/booking-payments")
  async listBookingPayments(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Query() query: Record<string, string | undefined>,
  ) {
    const hotelId = parseWithZod(billingIdParamSchema, hotelIdParam);

    return this.billingService.listBookingPayments(
      request.user.userId,
      request.user.roleId,
      hotelId,
      query,
    );
  }

  @SuccessMessage("Lấy danh sách công nợ thành công")
  @RequirePermission("hotel.billing.view")
  @ApiDescript("Xem danh sách công nợ khách sạn")
  @ApiParam({ name: "hotelId", type: String })
  @ApiOkResponse({ description: "Danh sách HotelReceivable" })
  @ApiQuery({ name: "status", required: false, type: String })
  @ApiQuery({ name: "debtorType", required: false, type: String })
  @ApiQuery({ name: "q", required: false, type: String })
  @ApiQuery({ name: "includeCollections", required: false, type: Boolean })
  @ApiQuery({ name: "stayId", required: false, type: String })
  @ApiQuery({ name: "reservationId", required: false, type: String })
  @ApiQuery({ name: "groupCode", required: false, type: String })
  @ApiQuery({ name: "page", required: false, type: Number })
  @ApiQuery({ name: "limit", required: false, type: Number })
  @Get("hotels/:hotelId/billing/receivables")
  async listReceivables(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Query() query: Record<string, string | undefined>,
  ) {
    const hotelId = parseWithZod(billingIdParamSchema, hotelIdParam);

    return this.billingService.listReceivables(
      request.user.userId,
      request.user.roleId,
      hotelId,
      parseWithZod(listReceivablesQuerySchema, query),
    );
  }

  @SuccessMessage("Lấy chi tiết công nợ thành công")
  @RequirePermission("hotel.billing.view")
  @ApiDescript("Chi tiết một khoản công nợ")
  @ApiParam({ name: "hotelId", type: String })
  @ApiParam({ name: "receivableId", type: String })
  @ApiOkResponse({ description: "Chi tiết công nợ" })
  @Get("hotels/:hotelId/billing/receivables/:receivableId")
  async getReceivableDetail(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("receivableId") receivableIdParam: string,
  ) {
    const hotelId = parseWithZod(billingIdParamSchema, hotelIdParam);
    const receivableId = parseWithZod(billingIdParamSchema, receivableIdParam);

    return this.billingService.getReceivableDetail(
      request.user.userId,
      request.user.roleId,
      hotelId,
      receivableId,
    );
  }

  @SuccessMessage("Lấy sổ thu chi thực tế thành công")
  @RequirePermission("hotel.billing.view")
  @ApiDescript("Xem sổ thu chi thực tế và dòng tiền hàng ngày theo tài khoản đích")
  @ApiParam({ name: "hotelId", type: String })
  @ApiQuery({ name: "from", required: false, type: String })
  @ApiQuery({ name: "to", required: false, type: String })
  @ApiQuery({ name: "paymentMethod", required: false, type: String })
  @ApiQuery({ name: "destinationAccount", required: false, type: String })
  @ApiQuery({ name: "movementType", required: false, enum: ["ALL", "RECEIPT", "DISBURSEMENT"] })
  @ApiQuery({ name: "page", required: false, type: Number })
  @ApiQuery({ name: "pageSize", required: false, type: Number })
  @ApiQuery({ name: "q", required: false, type: String })
  @ApiOkResponse({ description: "Danh sách và tổng hợp CashMovements" })
  @Get("hotels/:hotelId/billing/cash-movements")
  async getCashMovements(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Query() rawQuery: Record<string, string | undefined>,
  ) {
    const hotelId = parseWithZod(billingIdParamSchema, hotelIdParam);
    const query = parseWithZod(listCashMovementsQuerySchema, rawQuery ?? {});

    return this.billingService.getCashMovements(
      request.user.userId,
      request.user.roleId,
      hotelId,
      query,
    );
  }

  @SuccessMessage("Chuyển công nợ và trả phòng thành công")
  @RequirePermission("hotel.billing.checkout")
  @ApiDescript("Chuyển số dư sang công nợ và đóng lượt lưu trú")
  @ApiParam({ name: "hotelId", type: String })
  @ApiParam({ name: "stayId", type: String })
  @ApiBody({ schema: { type: "object" } })
  @ApiOkResponse({ description: "Bản ghi công nợ HotelReceivable" })
  @Post("hotels/:hotelId/billing/stays/:stayId/transfer-to-receivable")
  async transferToReceivable(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("stayId") stayIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(billingIdParamSchema, hotelIdParam);
    const stayId = parseWithZod(billingIdParamSchema, stayIdParam);
    const dto = parseWithZod(transferToReceivableBodySchema, body ?? {});

    return this.billingService.transferStayToReceivable(
      request.user.userId,
      request.user.roleId,
      hotelId,
      stayId,
      dto,
    );
  }

  @SuccessMessage("Thu hồi công nợ thành công")
  @RequirePermission("hotel.billing.manage")
  @ApiDescript("Ghi nhận thu tiền công nợ")
  @ApiParam({ name: "hotelId", type: String })
  @ApiParam({ name: "receivableId", type: String })
  @ApiBody({ schema: { type: "object" } })
  @ApiOkResponse({ description: "Cập nhật công nợ và bản ghi ReceivableCollection" })
  @Post("hotels/:hotelId/billing/receivables/:receivableId/collect")
  async collectReceivable(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("receivableId") receivableIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(billingIdParamSchema, hotelIdParam);
    const receivableId = parseWithZod(billingIdParamSchema, receivableIdParam);
    const dto = parseWithZod(collectReceivableBodySchema, body ?? {});

    return this.billingService.collectReceivable(
      request.user.userId,
      request.user.roleId,
      hotelId,
      receivableId,
      dto,
    );
  }

  @SuccessMessage("Xử lý webhook thanh toán thành công")
  @ApiDescript("Xử lý webhook thanh toán")
  @ApiParam({ name: "provider", enum: PaymentProvider })
  @ApiHeader({
    name: "X-VietSage-Payment-Webhook-Secret",
    required: true,
    description: "Shared secret configured for the payment provider webhook.",
  })
  @ApiBody({ schema: { type: "object" } })
  @ApiOkResponse({ description: "Webhook đã xử lý" })
  @Post("payments/webhook/:provider")
  async processWebhook(
    @Param("provider") providerParam: string,
    @Headers("x-vietsage-payment-webhook-secret") secret: string | undefined,
    @Body() body: unknown,
  ) {
    this.assertWebhookSecret(secret);
    const provider = parseWithZod(paymentProviderParamSchema, providerParam.toUpperCase());
    const payload = parseWithZod(paymentWebhookBodySchema, body);

    return this.billingService.processPaymentWebhook(provider, {
      ...payload,
      signatureVerified: true,
    });
  }

  private assertWebhookSecret(actual: string | undefined): void {
    const expected = process.env.PAYMENT_WEBHOOK_SECRET?.trim();
    const actualBuffer = actual ? Buffer.from(actual) : null;
    const expectedBuffer = expected ? Buffer.from(expected) : null;
    const valid = Boolean(
      actualBuffer &&
      expectedBuffer &&
      actualBuffer.length === expectedBuffer.length &&
      timingSafeEqual(actualBuffer, expectedBuffer),
    );

    if (!valid) {
      throw new ForbiddenException("Invalid payment webhook secret");
    }
  }
}
