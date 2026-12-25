import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, Res } from "@nestjs/common";
import {
  ApiBody,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiParam,
  ApiQuery,
  ApiTags,
} from "@nestjs/swagger";
import type { Request, Response } from "express";
import { parseWithZod } from "../../../common/validation/parse-with-zod";
import { ApiDescript } from "../../../shared/decorators/api-descript.decorator";
import {
  CANONICAL_FRONTDESK_ROLE,
  CANONICAL_OWNER_ROLE,
  RequireActiveRole,
} from "../../../shared/decorators/require-active-role.decorator";
import { RequirePermission } from "../../../shared/decorators/require-permission.decorator";
import { SuccessMessage } from "../../../shared/decorators/success-message.decorator";
import type { AuthenticatedUser } from "../../../shared/security";
import { HotelRoomsService } from "../application/hotel-rooms.service";
import {
  blockIdParamSchema,
  checkOutBodySchema,
  confirmRoomReadyBodySchema,
  createRoomBlockBodySchema,
  createRoomBodySchema,
  createRoomTypeBodySchema,
  createRoomsBodySchema,
  createStayBodySchema,
  hotelDeparturesQuerySchema,
  listRoomBlocksQuerySchema,
  listRoomsQuerySchema,
  qrReasonBodySchema,
  updateRoomBodySchema,
  updateRoomTypePriceBodySchema,
  updateRoomStatusBodySchema,
  updateStayBodySchema,
} from "../domain/schemas/rooms.schema";
import {
  hotelIdParamSchema,
  roomIdParamSchema,
  stayIdParamSchema,
} from "../domain/schemas/shared.schema";

interface RequestWithUser extends Request {
  user: AuthenticatedUser;
}

@ApiTags("hotel-rooms")
@Controller("hotels")
export class HotelRoomsController {
  constructor(private readonly hotelRoomsService: HotelRoomsService) {}

  @RequirePermission(["hotel.stays.view", "hotel.stays.manage", "hotel.stays.check-out"])
  @ApiDescript("Xem khách đến hạn, quá hạn hoặc đã trả phòng trong ngày")
  @ApiParam({ name: "hotelId", type: String })
  @ApiQuery({ name: "date", required: true, type: String })
  @ApiQuery({ name: "q", required: false, type: String })
  @ApiQuery({ name: "status", required: false, enum: ["due_today", "overdue", "checked_out"] })
  @ApiQuery({ name: "page", required: false, type: Number })
  @ApiQuery({ name: "limit", required: false, type: Number })
  @ApiOkResponse({ description: "Trang khách trả phòng theo phạm vi được phép" })
  @Get(":hotelId/stay-departures")
  listDepartures(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelId: string,
    @Query() query: unknown,
  ) {
    return this.hotelRoomsService.listDepartures(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(hotelDeparturesQuerySchema, query),
    );
  }

  @RequirePermission(["hotel.stays.view", "hotel.stays.manage", "hotel.stays.check-out"])
  @ApiDescript("Xem chi tiết phòng và lượt lưu trú đã chọn")
  @ApiParam({ name: "hotelId", type: String })
  @ApiParam({ name: "stayId", type: String })
  @ApiOkResponse({ description: "Phòng và lượt lưu trú trong phạm vi được phép" })
  @Get(":hotelId/stay-departures/:stayId/room")
  getDepartureRoom(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelId: string,
    @Param("stayId") stayId: string,
  ) {
    return this.hotelRoomsService.getDepartureRoom(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(stayIdParamSchema, stayId),
    );
  }

  @RequirePermission("hotel.rooms.view")
  @ApiParam({ name: "hotelId", type: String })
  @ApiOkResponse({ description: "Danh mục loại phòng" })
  @Get(":hotelId/room-types")
  async listRoomTypes(@Req() request: RequestWithUser, @Param("hotelId") hotelIdParam: string) {
    return this.hotelRoomsService.listRoomTypes(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelIdParam),
    );
  }

  @RequireActiveRole([CANONICAL_OWNER_ROLE, CANONICAL_FRONTDESK_ROLE])
  @RequirePermission("hotel.rooms.manage")
  @ApiParam({ name: "hotelId", type: String })
  @ApiBody({
    schema: {
      type: "object",
      required: ["name", "basePrice"],
      properties: {
        name: { type: "string", minLength: 1, maxLength: 80 },
        basePrice: { type: "number", minimum: 0, exclusiveMinimum: true },
        maxOccupancy: { type: "integer", minimum: 1, maximum: 50, nullable: true },
      },
    },
  })
  @ApiOkResponse({ description: "Loại phòng đã tồn tại; giá gốc không thay đổi" })
  @ApiCreatedResponse({ description: "Loại phòng đã tạo hoặc đã tồn tại" })
  @Post(":hotelId/room-types")
  async createRoomType(
    @Req() request: RequestWithUser,
    @Res({ passthrough: true }) response: Response,
    @Param("hotelId") hotelIdParam: string,
    @Body() body: unknown,
  ) {
    const result = await this.hotelRoomsService.createRoomType(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelIdParam),
      parseWithZod(createRoomTypeBodySchema, body),
    );
    response.status(result.created ? 201 : 200);
    return { ...result.item, created: result.created };
  }

  @RequireActiveRole([CANONICAL_OWNER_ROLE, CANONICAL_FRONTDESK_ROLE])
  @RequirePermission("hotel.rooms.manage")
  @ApiParam({ name: "hotelId", type: String })
  @ApiParam({ name: "roomTypeId", type: String })
  @ApiBody({
    schema: {
      type: "object",
      properties: {
        basePrice: { type: "number", minimum: 0, exclusiveMinimum: true },
        maxOccupancy: { type: "integer", minimum: 1, maximum: 50, nullable: true },
      },
    },
  })
  @ApiOkResponse({ description: "Giá gốc hoặc sức chứa được lưu nội bộ; chưa đẩy Channex" })
  @Patch(":hotelId/room-types/:roomTypeId/price")
  async updateRoomTypePrice(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("roomTypeId") roomTypeId: string,
    @Body() body: unknown,
  ) {
    const { basePrice, maxOccupancy } = parseWithZod(updateRoomTypePriceBodySchema, body);
    return this.hotelRoomsService.updateRoomTypePrice(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelIdParam),
      parseWithZod(roomIdParamSchema, roomTypeId),
      basePrice,
      maxOccupancy,
    );
  }

  @SuccessMessage("Tạo phòng thành công")
  @RequireActiveRole([CANONICAL_OWNER_ROLE, CANONICAL_FRONTDESK_ROLE])
  @RequirePermission("hotel.rooms.manage")
  @ApiDescript("Tạo phòng")
  @ApiParam({ name: "hotelId", type: String })
  @ApiBody({ schema: { type: "object" } })
  @ApiCreatedResponse({ description: "Đã tạo phòng" })
  @Post(":hotelId/rooms")
  async createRoom(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const dto = parseWithZod(createRoomBodySchema, body);
    return this.hotelRoomsService.createRoom(
      request.user.userId,
      request.user.roleId,
      hotelId,
      dto,
    );
  }

  @SuccessMessage("Tạo danh sách phòng thành công")
  @RequireActiveRole([CANONICAL_OWNER_ROLE, CANONICAL_FRONTDESK_ROLE])
  @RequirePermission("hotel.rooms.manage")
  @ApiDescript("Tạo nhiều phòng")
  @ApiParam({ name: "hotelId", type: String })
  @ApiBody({ schema: { type: "object" } })
  @ApiCreatedResponse({ description: "Đã tạo danh sách phòng" })
  @Post(":hotelId/rooms/bulk")
  async createRooms(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const dto = parseWithZod(createRoomsBodySchema, body);
    return this.hotelRoomsService.createRooms(
      request.user.userId,
      request.user.roleId,
      hotelId,
      dto,
    );
  }

  @SuccessMessage("Lấy danh sách phòng thành công")
  @RequirePermission("hotel.rooms.view")
  @ApiDescript("Xem danh sách phòng")
  @ApiParam({ name: "hotelId", type: String })
  @ApiQuery({ name: "status", required: false, type: String })
  @ApiQuery({ name: "page", required: false, type: Number })
  @ApiQuery({ name: "limit", required: false, type: Number })
  @ApiQuery({ name: "q", required: false, type: String })
  @ApiQuery({ name: "unassignedOnly", required: false, type: Boolean })
  @ApiQuery({ name: "businessDate", required: false, type: String })
  @ApiQuery({ name: "businessEndDate", required: false, type: String })
  @ApiQuery({ name: "roomTypeId", required: false, type: String })
  @ApiQuery({ name: "qrStatus", required: false, enum: ["ACTIVE", "INACTIVE", "EXPIRED"] })
  @ApiQuery({ name: "sortBy", required: false, enum: ["roomNumber", "type", "price"] })
  @ApiQuery({ name: "sortDirection", required: false, enum: ["asc", "desc"] })
  @ApiOkResponse({ description: "Đã lấy danh sách phòng" })
  @Get(":hotelId/rooms")
  async listRooms(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Query() query: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const parsedQuery = parseWithZod(listRoomsQuerySchema, query);
    return this.hotelRoomsService.listRooms(
      request.user.userId,
      request.user.roleId,
      hotelId,
      parsedQuery,
    );
  }

  @SuccessMessage("Lấy danh sách phòng cần ưu tiên xử lý thành công")
  @RequirePermission("hotel.rooms.view")
  @ApiDescript("Danh sách đặt trước đến ngày/quá hạn, khách quá giờ trả phòng và phòng chờ dọn")
  @ApiParam({ name: "hotelId", type: String })
  @ApiOkResponse({ description: "Danh sách ưu tiên điều hành lễ tân" })
  @Get(":hotelId/rooms/priority-alerts")
  async listPriorityAlerts(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    return this.hotelRoomsService.listPriorityAlerts(
      request.user.userId,
      request.user.roleId,
      hotelId,
    );
  }

  @SuccessMessage("Cập nhật phòng thành công")
  @RequireActiveRole([CANONICAL_OWNER_ROLE, CANONICAL_FRONTDESK_ROLE])
  @RequirePermission("hotel.rooms.manage")
  @ApiDescript("Cập nhật phòng")
  @ApiParam({ name: "hotelId", type: String })
  @ApiParam({ name: "roomId", type: String })
  @ApiBody({ schema: { type: "object" } })
  @ApiOkResponse({ description: "Đã cập nhật phòng" })
  @Patch(":hotelId/rooms/:roomId")
  async updateRoom(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("roomId") roomIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const roomId = parseWithZod(roomIdParamSchema, roomIdParam);
    const dto = parseWithZod(updateRoomBodySchema, body);
    return this.hotelRoomsService.updateRoom(
      request.user.userId,
      request.user.roleId,
      hotelId,
      roomId,
      dto,
    );
  }

  @SuccessMessage("Cập nhật trạng thái phòng thành công")
  @RequirePermission("hotel.rooms.status.manage")
  @ApiDescript("Cập nhật trạng thái phòng")
  @ApiParam({ name: "hotelId", type: String })
  @ApiParam({ name: "roomId", type: String })
  @ApiBody({ schema: { type: "object" } })
  @ApiOkResponse({ description: "Đã cập nhật trạng thái phòng" })
  @Patch(":hotelId/rooms/:roomId/status")
  async updateRoomStatus(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("roomId") roomIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const roomId = parseWithZod(roomIdParamSchema, roomIdParam);
    const dto = parseWithZod(updateRoomStatusBodySchema, body);
    return this.hotelRoomsService.updateRoomStatus(
      request.user.userId,
      request.user.roleId,
      hotelId,
      roomId,
      dto,
    );
  }

  @SuccessMessage("Xác nhận phòng sẵn sàng thành công")
  @RequirePermission("hotel.rooms.ready.confirm")
  @ApiDescript("Xác nhận phòng sẵn sàng đón khách")
  @ApiParam({ name: "hotelId", type: String })
  @ApiParam({ name: "roomId", type: String })
  @ApiBody({ schema: { type: "object", required: ["expectedUpdatedAt"] } })
  @ApiOkResponse({ description: "Đã xác nhận phòng sẵn sàng đón khách" })
  @Patch(":hotelId/rooms/:roomId/ready")
  async confirmRoomReady(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("roomId") roomIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const roomId = parseWithZod(roomIdParamSchema, roomIdParam);
    const dto = parseWithZod(confirmRoomReadyBodySchema, body);
    return this.hotelRoomsService.confirmRoomReady(
      request.user.userId,
      request.user.roleId,
      hotelId,
      roomId,
      dto,
    );
  }

  @SuccessMessage("Lấy danh sách lịch khóa/bảo trì phòng thành công")
  @RequirePermission("hotel.rooms.view")
  @ApiDescript("Xem danh sách lịch khóa hoặc bảo trì theo khoảng ngày của phòng")
  @ApiParam({ name: "hotelId", type: String })
  @ApiParam({ name: "roomId", type: String })
  @ApiQuery({ name: "from", required: false, type: String })
  @ApiQuery({ name: "to", required: false, type: String })
  @ApiOkResponse({ description: "Danh sách lịch khóa/bảo trì đang hiệu lực" })
  @Get(":hotelId/rooms/:roomId/blocks")
  async listRoomBlocks(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("roomId") roomIdParam: string,
    @Query() query: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const roomId = parseWithZod(roomIdParamSchema, roomIdParam);
    const parsedQuery = parseWithZod(listRoomBlocksQuerySchema, query ?? {});
    return this.hotelRoomsService.listRoomBlocks(
      request.user.userId,
      request.user.roleId,
      hotelId,
      roomId,
      parsedQuery,
    );
  }

  @SuccessMessage("Tạo lịch khóa/bảo trì phòng thành công")
  @RequirePermission("hotel.rooms.manage")
  @ApiDescript("Tạo lịch khóa hoặc bảo trì phòng theo khoảng ngày")
  @ApiParam({ name: "hotelId", type: String })
  @ApiParam({ name: "roomId", type: String })
  @ApiBody({
    schema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["BLOCKED", "MAINTENANCE", "OUT_OF_SERVICE"] },
        startDate: { type: "string", example: "2026-12-10" },
        endDate: { type: "string", example: "2026-12-12" },
        startAt: { type: "string", format: "date-time" },
        endAt: { type: "string", format: "date-time" },
        reason: { type: "string", nullable: true, maxLength: 500 },
      },
    },
  })
  @ApiCreatedResponse({ description: "Đã tạo lịch khóa/bảo trì phòng" })
  @Post(":hotelId/rooms/:roomId/blocks")
  async createRoomBlock(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("roomId") roomIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const roomId = parseWithZod(roomIdParamSchema, roomIdParam);
    const dto = parseWithZod(createRoomBlockBodySchema, body);
    return this.hotelRoomsService.createRoomBlock(
      request.user.userId,
      request.user.roleId,
      hotelId,
      roomId,
      dto,
    );
  }

  @SuccessMessage("Mở khóa lịch phòng thành công")
  @RequirePermission("hotel.rooms.manage")
  @ApiDescript("Gỡ/mở khóa lịch khóa hoặc bảo trì phòng")
  @ApiParam({ name: "hotelId", type: String })
  @ApiParam({ name: "roomId", type: String })
  @ApiParam({ name: "blockId", type: String })
  @ApiOkResponse({ description: "Đã gỡ lịch khóa/bảo trì phòng" })
  @Delete(":hotelId/rooms/:roomId/blocks/:blockId")
  async releaseRoomBlock(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("roomId") roomIdParam: string,
    @Param("blockId") blockIdParam: string,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const roomId = parseWithZod(roomIdParamSchema, roomIdParam);
    const blockId = parseWithZod(blockIdParamSchema, blockIdParam);
    return this.hotelRoomsService.releaseRoomBlock(
      request.user.userId,
      request.user.roleId,
      hotelId,
      roomId,
      blockId,
    );
  }

  @SuccessMessage("Tạo lượt lưu trú thành công")
  @RequirePermission("hotel.stays.manage")
  @ApiDescript("Tạo khách lưu trú")
  @ApiParam({ name: "hotelId", type: String })
  @ApiBody({ schema: { type: "object" } })
  @ApiCreatedResponse({ description: "Đã tạo lượt lưu trú" })
  @Post(":hotelId/stays")
  async createStay(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const dto = parseWithZod(createStayBodySchema, body);
    return this.hotelRoomsService.createStay(
      request.user.userId,
      request.user.roleId,
      hotelId,
      dto,
    );
  }

  @SuccessMessage("Check-in lượt lưu trú thành công")
  @RequirePermission("hotel.stays.check-in")
  @ApiDescript("Check-in khách")
  @ApiParam({ name: "hotelId", type: String })
  @ApiBody({
    schema: {
      type: "object",
      required: ["roomId", "guestDisplayName", "plannedCheckInAt", "plannedCheckOutAt"],
      properties: {
        roomId: { type: "string" },
        guestDisplayName: { type: "string" },
        guestPhone: { type: "string" },
        guestIdentityNumber: { type: "string" },
        guestDateOfBirth: { type: "string" },
        guestGender: { type: "string" },
        guestNationality: { type: "string" },
        guestResidencePlace: { type: "string" },
        groupCode: { type: "string" },
        groupLeadGuestName: { type: "string" },
        groupLeadGuestPhone: { type: "string" },
        plannedCheckInAt: { type: "string", format: "date-time" },
        plannedCheckOutAt: { type: "string", format: "date-time" },
        billingMode: { type: "string", enum: ["NIGHTLY", "HOURLY"] },
        hourlyDurationHours: { type: "number", minimum: 1, maximum: 72 },
        nightlyRateSnapshot: { type: "number", minimum: 0 },
        occupants: { type: "array", items: { type: "object" } },
      },
    },
  })
  @ApiCreatedResponse({ description: "Đã tạo và check-in lượt lưu trú" })
  @Post(":hotelId/stays/check-in")
  async createAndCheckInStay(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const dto = parseWithZod(createStayBodySchema, body);
    return this.hotelRoomsService.createAndCheckInStay(
      request.user.userId,
      request.user.roleId,
      hotelId,
      dto,
    );
  }

  @SuccessMessage("Check-in lượt lưu trú thành công")
  @RequirePermission("hotel.stays.check-in")
  @ApiDescript("Check-in khách")
  @ApiParam({ name: "hotelId", type: String })
  @ApiParam({ name: "stayId", type: String })
  @ApiOkResponse({ description: "Đã check-in lượt lưu trú" })
  @Post(":hotelId/stays/:stayId/check-in")
  async checkInStay(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("stayId") stayIdParam: string,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const stayId = parseWithZod(stayIdParamSchema, stayIdParam);
    return this.hotelRoomsService.checkInStay(
      request.user.userId,
      request.user.roleId,
      hotelId,
      stayId,
    );
  }

  @SuccessMessage("Check-out lượt lưu trú thành công")
  @RequirePermission("hotel.stays.check-out")
  @ApiDescript("Check-out khách")
  @ApiParam({ name: "hotelId", type: String })
  @ApiParam({ name: "stayId", type: String })
  @ApiBody({ schema: { type: "object" } })
  @ApiOkResponse({ description: "Đã check-out lượt lưu trú" })
  @Post(":hotelId/stays/:stayId/check-out")
  async checkOutStay(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("stayId") stayIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const stayId = parseWithZod(stayIdParamSchema, stayIdParam);
    const dto = parseWithZod(checkOutBodySchema, body ?? {});
    return this.hotelRoomsService.checkOutStay(
      request.user.userId,
      request.user.roleId,
      hotelId,
      stayId,
      dto,
    );
  }

  @SuccessMessage("Cập nhật lượt lưu trú thành công")
  @RequirePermission("hotel.stays.manage")
  @ApiDescript("Cập nhật lượt lưu trú")
  @ApiParam({ name: "hotelId", type: String })
  @ApiParam({ name: "stayId", type: String })
  @ApiBody({ schema: { type: "object" } })
  @ApiOkResponse({ description: "Đã cập nhật lượt lưu trú" })
  @Patch(":hotelId/stays/:stayId")
  async updateStay(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("stayId") stayIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const stayId = parseWithZod(stayIdParamSchema, stayIdParam);
    const dto = parseWithZod(updateStayBodySchema, body);
    return this.hotelRoomsService.updateStay(
      request.user.userId,
      request.user.roleId,
      hotelId,
      stayId,
      dto,
    );
  }

  @SuccessMessage("Xoay mã QR phòng thành công")
  @RequirePermission("hotel.rooms.qr.manage")
  @ApiDescript("Quản lý mã QR")
  @ApiParam({ name: "hotelId", type: String })
  @ApiParam({ name: "roomId", type: String })
  @ApiBody({ schema: { type: "object" } })
  @ApiOkResponse({ description: "Đã xoay mã QR phòng" })
  @Post(":hotelId/rooms/:roomId/qr/rotate")
  async rotateQr(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("roomId") roomIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const roomId = parseWithZod(roomIdParamSchema, roomIdParam);
    const dto = parseWithZod(qrReasonBodySchema, body ?? {});
    return this.hotelRoomsService.rotateQr(
      request.user.userId,
      request.user.roleId,
      hotelId,
      roomId,
      dto,
    );
  }

  @SuccessMessage("Kích hoạt mã QR phòng thành công")
  @RequirePermission("hotel.rooms.qr.manage")
  @ApiDescript("Kích hoạt mã QR")
  @ApiParam({ name: "hotelId", type: String })
  @ApiParam({ name: "roomId", type: String })
  @ApiOkResponse({ description: "Đã kích hoạt mã QR phòng" })
  @Post(":hotelId/rooms/:roomId/qr/activate")
  async activateQr(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("roomId") roomIdParam: string,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const roomId = parseWithZod(roomIdParamSchema, roomIdParam);
    return this.hotelRoomsService.activateQr(
      request.user.userId,
      request.user.roleId,
      hotelId,
      roomId,
    );
  }

  @SuccessMessage("Hủy kích hoạt mã QR phòng thành công")
  @RequirePermission("hotel.rooms.qr.manage")
  @ApiDescript("Tạm ngừng mã QR")
  @ApiParam({ name: "hotelId", type: String })
  @ApiParam({ name: "roomId", type: String })
  @ApiBody({ schema: { type: "object" } })
  @ApiOkResponse({ description: "Đã hủy kích hoạt mã QR phòng" })
  @Post(":hotelId/rooms/:roomId/qr/deactivate")
  async deactivateQr(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("roomId") roomIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const roomId = parseWithZod(roomIdParamSchema, roomIdParam);
    const dto = parseWithZod(qrReasonBodySchema, body ?? {});
    return this.hotelRoomsService.deactivateQr(
      request.user.userId,
      request.user.roleId,
      hotelId,
      roomId,
      dto,
    );
  }
}
