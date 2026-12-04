import { Body, Controller, Get, Header, Param, Patch, Post, Query, Req, Res } from "@nestjs/common";
import { ApiQuery } from "@nestjs/swagger";
import type { Response } from "express";
import { parseWithZod } from "../../../common/validation/parse-with-zod";
import { RequirePermission } from "../../../shared/decorators/require-permission.decorator";
import { ApiDescript } from "../../../shared/decorators/api-descript.decorator";
import type { RequestWithRequiredUser } from "../../../shared/security/request-with-authenticated-user";
import { ServicePortalService } from "../application/service-portal.service";
import {
  marketplaceAvailabilitySchema,
  marketplaceServiceBodySchema,
  marketplaceServiceUpdateSchema,
  serviceImportCommitBodySchema,
  serviceImportPreviewBodySchema,
  servicePortalIdSchema,
  serviceProfileBodySchema,
  verifyVoucherBodySchema,
  redeemVoucherBodySchema,
} from "../domain/service-portal.schema";
import { MarketplaceOrderService } from "../application/marketplace-order.service";
import { ServiceItemImportService } from "../application/service-item-import.service";
import {
  marketplaceOrderIdSchema,
  marketplaceOrderListQuerySchema,
  marketplaceTransitionSchema,
  partnerSettlementQuerySchema,
} from "../domain/marketplace-order.schema";

import { RequestRealtimeTicketService } from "../../request-realtime/request-realtime-public";

@Controller("service-portal")
export class ServicePortalController {
  constructor(
    private readonly service: ServicePortalService,
    private readonly orders: MarketplaceOrderService,
    private readonly imports: ServiceItemImportService,
    private readonly tickets: RequestRealtimeTicketService,
  ) {}

  @ApiDescript("Xem hồ sơ Service Tenant")
  @RequirePermission("service.marketplace.view")
  @Get("profile")
  profile(@Req() req: RequestWithRequiredUser) {
    return this.service.profile(req.user.userId);
  }

  @ApiDescript("Cập nhật hồ sơ Service Tenant")
  @RequirePermission("service.marketplace.manage")
  @Patch("profile")
  updateProfile(@Req() req: RequestWithRequiredUser, @Body() body: unknown) {
    return this.service.updateProfile(
      req.user.userId,
      parseWithZod(serviceProfileBodySchema, body),
    );
  }

  @ApiDescript("Xem dịch vụ Service Tenant")
  @RequirePermission("service.marketplace.view")
  @Get("services")
  services(@Req() req: RequestWithRequiredUser) {
    return this.service.services(req.user.userId);
  }

  @ApiDescript("Tạo dịch vụ Service Tenant")
  @RequirePermission("service.marketplace.manage")
  @Post("services")
  create(@Req() req: RequestWithRequiredUser, @Body() body: unknown) {
    return this.service.createService(
      req.user.userId,
      parseWithZod(marketplaceServiceBodySchema, body),
    );
  }

  @ApiDescript("Cập nhật dịch vụ Service Tenant")
  @RequirePermission("service.marketplace.manage")
  @Patch("services/:serviceId")
  update(
    @Req() req: RequestWithRequiredUser,
    @Param("serviceId") id: string,
    @Body() body: unknown,
  ) {
    return this.service.updateService(
      req.user.userId,
      parseWithZod(servicePortalIdSchema, id),
      parseWithZod(marketplaceServiceUpdateSchema, body),
    );
  }

  @ApiDescript("Cập nhật khả năng phục vụ")
  @RequirePermission("service.marketplace.manage")
  @Patch("services/:serviceId/availability")
  availability(
    @Req() req: RequestWithRequiredUser,
    @Param("serviceId") id: string,
    @Body() body: unknown,
  ) {
    return this.service.updateAvailability(
      req.user.userId,
      parseWithZod(servicePortalIdSchema, id),
      parseWithZod(marketplaceAvailabilitySchema, body),
    );
  }

  @ApiDescript("Tải mẫu CSV dịch vụ")
  @RequirePermission("service.marketplace.view")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="service_items_template.csv"')
  @Get("services/import/template")
  template(@Res() response: Response) {
    response.type("text/csv; charset=utf-8").send(this.imports.template());
  }

  @ApiDescript("Xuất danh sách dịch vụ CSV")
  @RequirePermission("service.marketplace.view")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="service_items.csv"')
  async export(@Req() req: RequestWithRequiredUser, @Res() response: Response) {
    response.type("text/csv; charset=utf-8").send(await this.imports.export(req.user.userId));
  }

  @ApiDescript("Xem trước nhập dịch vụ CSV")
  @RequirePermission("service.marketplace.manage")
  @Post("services/import/preview")
  previewImport(@Req() req: RequestWithRequiredUser, @Body() body: unknown) {
    const input = parseWithZod(serviceImportPreviewBodySchema, body);
    return this.imports.preview(req.user.userId, input.csv, input.fileName);
  }

  @ApiDescript("Xác nhận nhập dịch vụ CSV")
  @RequirePermission("service.marketplace.manage")
  @Post("services/import/commit")
  commitImport(@Req() req: RequestWithRequiredUser, @Body() body: unknown) {
    const input = parseWithZod(serviceImportCommitBodySchema, body);
    return this.imports.commit(req.user.userId, input.csv, input.previewToken, input.fileName);
  }

  @ApiDescript("Xem đơn Service Tenant")
  @RequirePermission("service.marketplace.view")
  @ApiQuery({ name: "page", required: false, type: Number })
  @ApiQuery({ name: "limit", required: false, type: Number })
  @ApiQuery({ name: "q", required: false, type: String })
  @Get("orders")
  orderList(@Req() req: RequestWithRequiredUser, @Query() query: unknown) {
    const input = parseWithZod(marketplaceOrderListQuerySchema, query ?? {});
    if (input.page) return this.orders.listServiceOrdersPage(req.user.userId, input);
    return this.orders.listServiceOrders(req.user.userId);
  }

  @ApiDescript("Xem chi tiết đơn Service Tenant")
  @RequirePermission("service.marketplace.view")
  @Get("orders/:orderId")
  order(@Req() req: RequestWithRequiredUser, @Param("orderId") id: string) {
    return this.orders.serviceOrder(req.user.userId, parseWithZod(marketplaceOrderIdSchema, id));
  }

  @ApiDescript("Chuyển trạng thái đơn Marketplace")
  @RequirePermission("service.marketplace.manage")
  @Post("orders/:orderId/transitions")
  transition(
    @Req() req: RequestWithRequiredUser,
    @Param("orderId") id: string,
    @Body() body: unknown,
  ) {
    return this.orders.transitionServiceOrder(
      req.user.userId,
      parseWithZod(marketplaceOrderIdSchema, id),
      parseWithZod(marketplaceTransitionSchema, body),
    );
  }

  @ApiDescript("Xác minh Service Voucher / Mã dịch vụ")
  @RequirePermission("service.marketplace.view")
  @Post("vouchers/verify")
  verifyVoucher(@Req() req: RequestWithRequiredUser, @Body() body: unknown) {
    const input = parseWithZod(verifyVoucherBodySchema, body);
    return this.orders.verifyVoucher(req.user.userId, input.code);
  }

  @ApiDescript("Xác nhận sử dụng Service Voucher (Redeem)")
  @RequirePermission("service.marketplace.manage")
  @Post("vouchers/redeem")
  redeemVoucher(@Req() req: RequestWithRequiredUser, @Body() body: unknown) {
    const input = parseWithZod(redeemVoucherBodySchema, body);
    return this.orders.redeemVoucher(req.user.userId, input.code);
  }

  @ApiDescript("Xem tổng quan tài chính đối tác dịch vụ")
  @RequirePermission("service.marketplace.view")
  @Get("financial-summary")
  financialSummary(@Req() req: RequestWithRequiredUser) {
    return this.orders.getPartnerFinancialSummary(req.user.userId);
  }

  @ApiDescript("Xem danh sách quyết toán của đối tác dịch vụ")
  @RequirePermission("service.marketplace.view")
  @ApiQuery({ name: "page", required: false, type: Number })
  @ApiQuery({ name: "limit", required: false, type: Number })
  @Get("settlements")
  settlements(@Req() req: RequestWithRequiredUser, @Query() query: unknown) {
    const parsed = parseWithZod(partnerSettlementQuerySchema, query ?? {});
    if (parsed.page) return this.orders.listServiceSettlementPage(req.user.userId, parsed);
    return this.orders.listPartnerSettlements(req.user.userId, parsed.status);
  }

  @ApiDescript("Tạo ticket kết nối realtime cho Service Tenant")
  @RequirePermission("service.marketplace.view")
  @Post("request-realtime-ticket")
  issueTicket(@Req() req: RequestWithRequiredUser) {
    return this.tickets.issueServiceTenantTicket(req.user.userId);
  }
}
