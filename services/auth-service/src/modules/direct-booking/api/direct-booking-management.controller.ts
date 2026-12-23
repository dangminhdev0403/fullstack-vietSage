import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { parseWithZod } from "../../../common/validation/parse-with-zod";
import { RequirePermission } from "../../../shared/decorators/require-permission.decorator";
import { SuccessMessage } from "../../../shared/decorators/success-message.decorator";
import type { RequestWithRequiredUser } from "../../../shared/security/request-with-authenticated-user";
import { HotelAccessService } from "../../property/property-public";
import { DirectBookingManagementService } from "../application/direct-booking-management.service";
import {
  adminDirectBookingOverviewQuerySchema,
  adminPublishHotelBodySchema,
  cancelHotelPayoutBatchSchema,
  createHotelPayoutBatchSchema,
  deleteDirectBookingMediaSchema,
  directBookingHotelIdParamSchema,
  directBookingRoomTypeIdParamSchema,
  listDirectBookingDepositsQuerySchema,
  listDirectBookingOrdersQuerySchema,
  listHotelPayoutBatchesQuerySchema,
  payoutBatchIdParamSchema,
  updateDirectBookingConfigSchema,
  updateDirectBookingRoomTypeSchema,
  updateHotelPayoutAccountSchema,
  uploadDirectBookingMediaSchema,
} from "../domain/schemas/direct-booking.schema";

@ApiTags("channel-manager-direct-booking")
@Controller("api/v1/channel-manager")
export class DirectBookingManagementController {
  constructor(
    private readonly managementService: DirectBookingManagementService,
    private readonly hotelAccessService: HotelAccessService,
  ) {}

  @Get("hotels/:hotelId/direct-booking/config")
  @RequirePermission(["hotel.channels.view", "hotel.profile.view", "platform.hotels.view"])
  @SuccessMessage("Lấy cấu hình đặt phòng trực tuyến thành công")
  async getHotelConfig(
    @Req() req: RequestWithRequiredUser,
    @Param("hotelId") hotelIdParam: unknown,
  ) {
    const hotelId = parseWithZod(directBookingHotelIdParamSchema, hotelIdParam);
    await this.hotelAccessService.assertHotelAccess(req.user.userId, req.user.roleId, hotelId);
    return this.managementService.getHotelConfig(hotelId);
  }

  @Put("hotels/:hotelId/direct-booking/config")
  @RequirePermission(["hotel.channels.manage", "hotel.profile.manage", "platform.hotels.manage"])
  @SuccessMessage("Cập nhật cấu hình đặt phòng trực tuyến thành công")
  async updateHotelConfig(
    @Req() req: RequestWithRequiredUser,
    @Param("hotelId") hotelIdParam: unknown,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(directBookingHotelIdParamSchema, hotelIdParam);
    const parsed = parseWithZod(updateDirectBookingConfigSchema, body);
    await this.hotelAccessService.assertHotelAccess(req.user.userId, req.user.roleId, hotelId);
    return this.managementService.updateHotelConfig(hotelId, parsed);
  }

  @Get("hotels/:hotelId/direct-booking/room-types")
  @RequirePermission(["hotel.channels.view", "hotel.rooms.view", "platform.hotels.view"])
  @SuccessMessage("Lấy danh sách hạng phòng trực tuyến thành công")
  async listHotelRoomTypes(
    @Req() req: RequestWithRequiredUser,
    @Param("hotelId") hotelIdParam: unknown,
  ) {
    const hotelId = parseWithZod(directBookingHotelIdParamSchema, hotelIdParam);
    await this.hotelAccessService.assertHotelAccess(req.user.userId, req.user.roleId, hotelId);
    return this.managementService.listHotelRoomTypes(hotelId);
  }

  @Patch("hotels/:hotelId/direct-booking/room-types/:roomTypeId")
  @RequirePermission(["hotel.channels.manage", "hotel.rooms.manage", "platform.hotels.manage"])
  @SuccessMessage("Cập nhật hạng phòng trực tuyến thành công")
  async updateHotelRoomType(
    @Req() req: RequestWithRequiredUser,
    @Param("hotelId") hotelIdParam: unknown,
    @Param("roomTypeId") roomTypeIdParam: unknown,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(directBookingHotelIdParamSchema, hotelIdParam);
    const roomTypeId = parseWithZod(directBookingRoomTypeIdParamSchema, roomTypeIdParam);
    const parsed = parseWithZod(updateDirectBookingRoomTypeSchema, body);
    await this.hotelAccessService.assertHotelAccess(req.user.userId, req.user.roleId, hotelId);
    return this.managementService.updateHotelRoomType(hotelId, roomTypeId, parsed);
  }

  @Post("hotels/:hotelId/direct-booking/media")
  @RequirePermission([
    "hotel.profile.manage",
    "hotel.channels.manage",
    "hotel.rooms.manage",
    "platform.hotels.manage",
  ])
  @SuccessMessage("Tải hình ảnh lên thành công")
  async uploadHotelMedia(
    @Req() req: RequestWithRequiredUser,
    @Param("hotelId") hotelIdParam: unknown,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(directBookingHotelIdParamSchema, hotelIdParam);
    const parsed = parseWithZod(uploadDirectBookingMediaSchema, body);
    await this.hotelAccessService.assertHotelAccess(req.user.userId, req.user.roleId, hotelId);
    return this.managementService.uploadHotelMedia(hotelId, parsed);
  }

  @Delete("hotels/:hotelId/direct-booking/media")
  @RequirePermission([
    "hotel.profile.manage",
    "hotel.channels.manage",
    "hotel.rooms.manage",
    "platform.hotels.manage",
  ])
  @SuccessMessage("Xóa hình ảnh thành công")
  async deleteHotelMedia(
    @Req() req: RequestWithRequiredUser,
    @Param("hotelId") hotelIdParam: unknown,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(directBookingHotelIdParamSchema, hotelIdParam);
    const parsed = parseWithZod(deleteDirectBookingMediaSchema, body);
    await this.hotelAccessService.assertHotelAccess(req.user.userId, req.user.roleId, hotelId);
    return this.managementService.deleteHotelMedia(hotelId, parsed);
  }

  @Get("hotels/:hotelId/direct-booking/bookings")
  @RequirePermission(["hotel.channels.view", "hotel.reservations.view", "platform.hotels.view"])
  @SuccessMessage("Lấy danh sách đơn đặt phòng trực tiếp thành công")
  async listHotelDirectBookings(
    @Req() req: RequestWithRequiredUser,
    @Param("hotelId") hotelIdParam: unknown,
    @Query() query: unknown,
  ) {
    const hotelId = parseWithZod(directBookingHotelIdParamSchema, hotelIdParam);
    const parsedQuery = parseWithZod(listDirectBookingOrdersQuerySchema, query);
    await this.hotelAccessService.assertHotelAccess(req.user.userId, req.user.roleId, hotelId);
    return this.managementService.listHotelDirectBookings(hotelId, parsedQuery);
  }

  @Get("hotels/:hotelId/direct-booking/deposits")
  @RequirePermission([
    "hotel.channels.view",
    "hotel.reservations.view",
    "hotel.billing.view",
    "platform.hotels.view",
  ])
  @SuccessMessage("Lấy sổ đối soát đặt phòng thành công")
  async listHotelDirectBookingDeposits(
    @Req() req: RequestWithRequiredUser,
    @Param("hotelId") hotelIdParam: unknown,
    @Query() query: unknown,
  ) {
    const hotelId = parseWithZod(directBookingHotelIdParamSchema, hotelIdParam);
    const parsedQuery = parseWithZod(listDirectBookingDepositsQuerySchema, query);
    await this.hotelAccessService.assertHotelAccess(req.user.userId, req.user.roleId, hotelId);
    return this.managementService.listHotelDeposits(hotelId, parsedQuery);
  }

  @Put("hotels/:hotelId/direct-booking/payout-account")
  @RequirePermission([
    "hotel.channels.manage",
    "hotel.billing.manage",
    "hotel.profile.manage",
    "platform.hotels.manage",
  ])
  @SuccessMessage("Cập nhật tài khoản nhận tiền thành công")
  async updateHotelPayoutAccount(
    @Req() req: RequestWithRequiredUser,
    @Param("hotelId") hotelIdParam: unknown,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(directBookingHotelIdParamSchema, hotelIdParam);
    const parsedBody = parseWithZod(updateHotelPayoutAccountSchema, body);
    await this.hotelAccessService.assertHotelAccess(req.user.userId, req.user.roleId, hotelId);
    return this.managementService.updateHotelPayoutAccount(hotelId, parsedBody);
  }

  @Get("hotels/:hotelId/direct-booking/payout-batches")
  @RequirePermission([
    "hotel.channels.view",
    "hotel.reservations.view",
    "hotel.billing.view",
    "platform.hotels.view",
  ])
  @SuccessMessage("Lấy danh sách đợt tất toán thành công")
  async listHotelPayoutBatches(
    @Req() req: RequestWithRequiredUser,
    @Param("hotelId") hotelIdParam: unknown,
    @Query() query: unknown,
  ) {
    const hotelId = parseWithZod(directBookingHotelIdParamSchema, hotelIdParam);
    const parsedQuery = parseWithZod(listHotelPayoutBatchesQuerySchema, query);
    await this.hotelAccessService.assertHotelAccess(req.user.userId, req.user.roleId, hotelId);
    return this.managementService.listHotelPayoutBatches(hotelId, parsedQuery);
  }

  @Get("hotels/:hotelId/direct-booking/payout-batches/:batchId")
  @RequirePermission([
    "hotel.channels.view",
    "hotel.reservations.view",
    "hotel.billing.view",
    "platform.hotels.view",
  ])
  @SuccessMessage("Lấy chi tiết đợt tất toán thành công")
  async getHotelPayoutBatchDetail(
    @Req() req: RequestWithRequiredUser,
    @Param("hotelId") hotelIdParam: unknown,
    @Param("batchId") batchIdParam: unknown,
  ) {
    const hotelId = parseWithZod(directBookingHotelIdParamSchema, hotelIdParam);
    const batchId = parseWithZod(payoutBatchIdParamSchema, batchIdParam);
    await this.hotelAccessService.assertHotelAccess(req.user.userId, req.user.roleId, hotelId);
    return this.managementService.getHotelPayoutBatchDetail(hotelId, batchId);
  }

  @Post("hotels/:hotelId/direct-booking/payout-batches")
  @RequirePermission([
    "hotel.channels.manage",
    "hotel.billing.manage",
    "hotel.profile.manage",
    "platform.hotels.manage",
  ])
  @SuccessMessage("Gửi yêu cầu tất toán thành công")
  async createHotelPayoutBatch(
    @Req() req: RequestWithRequiredUser,
    @Param("hotelId") hotelIdParam: unknown,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(directBookingHotelIdParamSchema, hotelIdParam);
    const parsedBody = parseWithZod(createHotelPayoutBatchSchema, body ?? {});
    await this.hotelAccessService.assertHotelAccess(req.user.userId, req.user.roleId, hotelId);
    return this.managementService.createHotelPayoutBatch(hotelId, req.user.userId, parsedBody);
  }

  @Post("hotels/:hotelId/direct-booking/payout-batches/:batchId/cancel")
  @RequirePermission([
    "hotel.channels.manage",
    "hotel.billing.manage",
    "hotel.profile.manage",
    "platform.hotels.manage",
  ])
  @SuccessMessage("Đã hủy yêu cầu tất toán")
  async cancelHotelPayoutBatch(
    @Req() req: RequestWithRequiredUser,
    @Param("hotelId") hotelIdParam: unknown,
    @Param("batchId") batchIdParam: unknown,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(directBookingHotelIdParamSchema, hotelIdParam);
    const batchId = parseWithZod(payoutBatchIdParamSchema, batchIdParam);
    const parsedBody = parseWithZod(cancelHotelPayoutBatchSchema, body ?? {});
    await this.hotelAccessService.assertHotelAccess(req.user.userId, req.user.roleId, hotelId);
    return this.managementService.cancelHotelPayoutBatch(
      hotelId,
      batchId,
      req.user.userId,
      parsedBody,
    );
  }

  @Get("admin/direct-booking/overview")
  @RequirePermission("platform.hotels.view")
  @SuccessMessage("Lấy tổng quan đặt phòng trực tuyến toàn hệ thống thành công")
  async getAdminOverview(@Query() query: unknown) {
    const parsedQuery = parseWithZod(adminDirectBookingOverviewQuerySchema, query);
    return this.managementService.getAdminOverview(parsedQuery);
  }

  @Patch("admin/direct-booking/hotels/:hotelId/publish")
  @RequirePermission("platform.hotels.manage")
  @SuccessMessage("Cập nhật trạng thái mở bán trực tuyến thành công")
  async adminPublishHotel(@Param("hotelId") hotelIdParam: unknown, @Body() body: unknown) {
    const hotelId = parseWithZod(directBookingHotelIdParamSchema, hotelIdParam);
    const parsed = parseWithZod(adminPublishHotelBodySchema, body);
    return this.managementService.adminPublishHotel(hotelId, parsed.isPublished);
  }
}
