import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UnauthorizedException,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import type { Request } from "express";
import { z } from "zod";
import { RequirePermission } from "../../../shared/decorators/require-permission.decorator";
import { ApiDescript } from "../../../shared/decorators/api-descript.decorator";
import type { AuthenticatedUser } from "../../../shared/security";
import { parseWithZod } from "../../../common/validation/parse-with-zod";
import { HotelAccessService } from "../../property/property-public";
import { CameraService } from "../application/camera.service";
import {
  assignCameraRoomsSchema,
  cameraAssignmentKinds,
  cameraQuerySchema,
  cameraStreamStatuses,
  createCameraLiveSessionSchema,
  ingestCameraEventsBatchSchema,
  registerHotelCameraSchema,
  submitCameraLiveAnswerSchema,
  syncCameraInventorySchema,
  redeemCameraPhotoTicketSchema,
  uploadCameraEventPhotoSchema,
  upsertCameraTelegramRouteSchema,
} from "../domain/schemas/camera.schema";

type RequestWithUser = Request & { user: AuthenticatedUser };

const hotelIdParamSchema = z.string().trim().min(1);
const cameraIdParamSchema = z.string().trim().min(1);
const sessionIdParamSchema = z.string().trim().min(1);
const eventIdParamSchema = z.string().trim().min(1);

function extractBearerToken(authorization?: string): string {
  const [scheme, token] = authorization?.trim().split(/\s+/, 2) ?? [];
  if (scheme?.toLowerCase() !== "bearer" || !token) {
    throw new UnauthorizedException("Thiếu thông tin kết nối trạm camera");
  }
  return token;
}

@ApiTags("camera")
@Controller()
export class CameraController {
  constructor(
    private readonly cameraService: CameraService,
    private readonly hotelAccessService: HotelAccessService,
  ) {}

  @ApiOperation({ summary: "Gửi đợt sự kiện camera (tự động đếm kể cả phòng trống)" })
  @ApiDescript("Nhận lô sự kiện từ app camera lễ tân/hành lang, chống trùng lặp theo eventId")
  @ApiBody({
    schema: {
      type: "object",
      properties: {
        events: {
          type: "array",
          items: {
            type: "object",
            properties: {
              eventId: { type: "string" },
              cameraId: { type: "string" },
              occurredAt: { type: "string" },
              direction: { type: "string", enum: ["IN", "OUT", "APPEARANCE", "UNKNOWN"] },
              type: { type: "string" },
              delta: { type: "number" },
            },
            required: ["eventId", "cameraId", "occurredAt"],
          },
        },
      },
      required: ["events"],
    },
  })
  @ApiCreatedResponse({ description: "Ghi nhận đợt sự kiện thành công" })
  @ApiUnauthorizedResponse({ description: "Thông tin kết nối trạm camera không hợp lệ" })
  @Post("camera-events/batch")
  ingestBatch(@Headers("authorization") authorization: string | undefined, @Body() body: unknown) {
    const token = extractBearerToken(authorization);
    const input = parseWithZod(ingestCameraEventsBatchSchema, body);
    return this.cameraService.ingestBatch(token, input);
  }

  @ApiOperation({ summary: "Đồng bộ danh sách và tình trạng camera từ trạm đã ghép nối" })
  @ApiBearerAuth("workstation")
  @ApiBody({
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["cameras"],
      properties: {
        cameras: {
          type: "array",
          maxItems: 500,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["cameraId", "name", "status"],
            properties: {
              cameraId: { type: "string", minLength: 1, maxLength: 80 },
              name: { type: "string", minLength: 1, maxLength: 120 },
              status: { type: "string", enum: [...cameraStreamStatuses] },
            },
          },
        },
      },
    },
  })
  @ApiOkResponse({
    schema: {
      type: "object",
      required: ["success"],
      properties: {
        success: { type: "boolean" },
        photoContexts: {
          type: "array",
          items: {
            type: "object",
            required: ["cameraId", "room"],
            properties: {
              cameraId: { type: "string" },
              room: {
                type: "object",
                required: ["id", "name"],
                properties: {
                  id: { type: "string" },
                  name: { type: "string" },
                },
              },
            },
          },
        },
      },
    },
  })
  @ApiUnauthorizedResponse({ description: "Thông tin kết nối trạm camera không hợp lệ" })
  @HttpCode(200)
  @Post("camera-inventory/sync")
  syncInventory(
    @Headers("authorization") authorization: string | undefined,
    @Body() body: unknown,
  ) {
    const token = extractBearerToken(authorization);
    const input = parseWithZod(syncCameraInventorySchema, body);
    return this.cameraService.syncInventory(token, input);
  }

  @ApiBearerAuth()
  @RequirePermission(["hotel.stays.view", "hotel.stays.manage"])
  @ApiOperation({ summary: "Thống kê lượt camera và danh sách sự kiện" })
  @ApiQuery({ name: "page", required: false, type: Number })
  @ApiQuery({ name: "limit", required: false, type: Number })
  @ApiQuery({ name: "q", required: false, type: String })
  @ApiQuery({
    name: "eventOccupancy",
    required: false,
    enum: ["CHECKED_IN", "NOT_CHECKED_IN", "AREA"],
  })
  @ApiQuery({ name: "vacantEntryOnly", required: false, type: Boolean })
  @ApiOkResponse({
    description:
      "Nhật ký, cảnh báo vào phòng trống và số người ước tính từ các lượt qua cửa trong kỳ",
    schema: {
      type: "object",
      required: ["stats", "events", "total", "page", "limit"],
      properties: {
        stats: {
          type: "object",
          properties: {
            inTotal: { type: "integer" },
            outTotal: { type: "integer" },
            appearanceTotal: { type: "integer" },
            checkedInCount: { type: "integer" },
            notCheckedInCount: { type: "integer" },
            vacantEntryCount: { type: "integer" },
            areaCount: { type: "integer" },
            totalEvents: { type: "integer" },
            camerasCount: { type: "integer" },
            onlineCamerasCount: { type: "integer" },
            workstationBound: { type: "boolean" },
            workstationOnline: { type: "boolean" },
            lastUpdatedAt: { type: "string", format: "date-time", nullable: true },
            roomEstimates: {
              type: "array",
              items: {
                type: "object",
                required: ["roomNumber", "estimatedPeople"],
                properties: {
                  roomNumber: { type: "string" },
                  estimatedPeople: { type: "integer", minimum: 0 },
                },
              },
            },
          },
        },
        events: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              eventId: { type: "string" },
              cameraId: { type: "string" },
              cameraName: { type: "string" },
              occurredAt: { type: "string", format: "date-time" },
              direction: { type: "string", enum: ["IN", "OUT", "APPEARANCE", "UNKNOWN"] },
              delta: { type: "integer" },
              occupancyAtEvent: { type: "string", enum: ["CHECKED_IN", "NOT_CHECKED_IN", "AREA"] },
              vacantEntry: { type: "boolean" },
              roomNumber: { type: "string", nullable: true },
              guestName: { type: "string", nullable: true },
              reservationCode: { type: "string", nullable: true },
            },
          },
        },
        total: { type: "integer" },
        page: { type: "integer" },
        limit: { type: "integer" },
      },
    },
  })
  @ApiDescript("Xem lượt qua cửa, cảnh báo phòng trống và trạng thái camera")
  @Get("hotels/:hotelId/camera/events")
  async getSummary(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Query() query: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const queryInput = parseWithZod(cameraQuerySchema, query);

    await this.hotelAccessService.assertHotelAccess(
      request.user.userId,
      request.user.roleId,
      hotelId,
    );

    return this.cameraService.getSummary(hotelId, queryInput);
  }

  @ApiBearerAuth()
  @RequirePermission(["hotel.stays.view", "hotel.stays.manage"])
  @ApiOperation({ summary: "Danh sách cấu hình camera" })
  @ApiOkResponse({
    schema: {
      type: "array",
      items: {
        type: "object",
        required: ["id", "code", "name", "assignment", "roomId", "connectionStatus"],
        properties: {
          id: { type: "string" },
          hotelId: { type: "string" },
          code: { type: "string" },
          name: { type: "string" },
          status: { type: "string" },
          zone: { type: "string", nullable: true },
          roomId: { type: "string", nullable: true },
          assignment: { type: "string", enum: [...cameraAssignmentKinds] },
          connectionStatus: {
            type: "string",
            nullable: true,
            enum: [...cameraStreamStatuses, "OFFLINE"],
          },
          lastSeenAt: { type: "string", format: "date-time", nullable: true },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
          room: {
            type: "object",
            nullable: true,
            properties: {
              id: { type: "string" },
              roomNumber: { type: "string" },
              code: { type: "string", nullable: true },
            },
          },
        },
      },
    },
  })
  @Get("hotels/:hotelId/cameras")
  async listCameras(@Req() request: RequestWithUser, @Param("hotelId") hotelIdParam: string) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);

    await this.hotelAccessService.assertHotelAccess(
      request.user.userId,
      request.user.roleId,
      hotelId,
    );

    return this.cameraService.listCameras(hotelId);
  }

  @ApiBearerAuth()
  @RequirePermission(["hotel.stays.manage"])
  @ApiOperation({ summary: "Lưu gán phòng hoặc khu vực chung cho các camera" })
  @ApiBody({
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["assignments"],
      properties: {
        assignments: {
          type: "array",
          minItems: 1,
          maxItems: 500,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["cameraId", "assignment", "roomId"],
            properties: {
              cameraId: { type: "string", minLength: 1, maxLength: 80 },
              assignment: { type: "string", enum: [...cameraAssignmentKinds] },
              roomId: { type: "string", nullable: true, minLength: 1, maxLength: 80 },
            },
          },
        },
      },
    },
  })
  @ApiOkResponse({
    schema: { type: "object", required: ["updated"], properties: { updated: { type: "integer" } } },
  })
  @Patch("hotels/:hotelId/cameras")
  async assignRooms(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    await this.hotelAccessService.assertHotelAccess(
      request.user.userId,
      request.user.roleId,
      hotelId,
    );
    return this.cameraService.assignRooms(hotelId, parseWithZod(assignCameraRoomsSchema, body));
  }

  @ApiBearerAuth()
  @RequirePermission(["hotel.stays.manage"])
  @ApiOperation({ summary: "Thêm hoặc cập nhật camera" })
  @Post("hotels/:hotelId/cameras")
  async registerCamera(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const input = parseWithZod(registerHotelCameraSchema, body);

    await this.hotelAccessService.assertHotelAccess(
      request.user.userId,
      request.user.roleId,
      hotelId,
    );

    return this.cameraService.registerCamera(hotelId, input);
  }

  @ApiBearerAuth()
  @RequirePermission(["hotel.stays.manage"])
  @ApiOperation({ summary: "Xóa cấu hình camera" })
  @Delete("hotels/:hotelId/cameras/:cameraId")
  async deleteCamera(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("cameraId") cameraIdParam: string,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const cameraId = parseWithZod(cameraIdParamSchema, cameraIdParam);

    await this.hotelAccessService.assertHotelAccess(
      request.user.userId,
      request.user.roleId,
      hotelId,
    );

    return this.cameraService.deleteCamera(hotelId, cameraId);
  }

  @ApiBearerAuth()
  @RequirePermission(["hotel.stays.view", "hotel.stays.manage"])
  @ApiOperation({ summary: "Tạo phiên xem trực tiếp camera qua WebRTC" })
  @Post("hotels/:hotelId/cameras/:cameraId/live-sessions")
  async createLiveSession(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("cameraId") cameraIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const cameraId = parseWithZod(cameraIdParamSchema, cameraIdParam);
    const input = parseWithZod(createCameraLiveSessionSchema, body);

    await this.hotelAccessService.assertHotelAccess(
      request.user.userId,
      request.user.roleId,
      hotelId,
    );

    return this.cameraService.createLiveSession(hotelId, cameraId, input);
  }

  @ApiBearerAuth()
  @RequirePermission(["hotel.stays.view", "hotel.stays.manage"])
  @ApiOperation({ summary: "Lấy trạng thái và answer SDP của phiên xem trực tiếp" })
  @Get("hotels/:hotelId/cameras/:cameraId/live-sessions/:sessionId")
  async getLiveSession(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("cameraId") cameraIdParam: string,
    @Param("sessionId") sessionIdParam: string,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const cameraId = parseWithZod(cameraIdParamSchema, cameraIdParam);
    const sessionId = parseWithZod(sessionIdParamSchema, sessionIdParam);

    await this.hotelAccessService.assertHotelAccess(
      request.user.userId,
      request.user.roleId,
      hotelId,
    );

    return this.cameraService.getLiveSession(hotelId, cameraId, sessionId);
  }

  @ApiBearerAuth()
  @RequirePermission(["hotel.stays.view", "hotel.stays.manage"])
  @ApiOperation({ summary: "Gia hạn thời gian sống của phiên xem trực tiếp" })
  @Post("hotels/:hotelId/cameras/:cameraId/live-sessions/:sessionId/renew")
  async renewLiveSession(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("cameraId") cameraIdParam: string,
    @Param("sessionId") sessionIdParam: string,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const cameraId = parseWithZod(cameraIdParamSchema, cameraIdParam);
    const sessionId = parseWithZod(sessionIdParamSchema, sessionIdParam);

    await this.hotelAccessService.assertHotelAccess(
      request.user.userId,
      request.user.roleId,
      hotelId,
    );

    return this.cameraService.renewLiveSession(hotelId, cameraId, sessionId);
  }

  @ApiBearerAuth()
  @RequirePermission(["hotel.stays.view", "hotel.stays.manage"])
  @ApiOperation({ summary: "Đóng phiên xem trực tiếp camera" })
  @Delete("hotels/:hotelId/cameras/:cameraId/live-sessions/:sessionId")
  async closeLiveSession(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("cameraId") cameraIdParam: string,
    @Param("sessionId") sessionIdParam: string,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const cameraId = parseWithZod(cameraIdParamSchema, cameraIdParam);
    const sessionId = parseWithZod(sessionIdParamSchema, sessionIdParam);

    await this.hotelAccessService.assertHotelAccess(
      request.user.userId,
      request.user.roleId,
      hotelId,
    );

    return this.cameraService.closeLiveSession(hotelId, cameraId, sessionId);
  }

  @ApiOperation({ summary: "Trạm lấy danh sách phiên xem camera trực tiếp mong muốn" })
  @ApiBearerAuth("workstation")
  @Get("camera-live/station/sessions")
  getStationLiveSessions(@Headers("authorization") authorization: string | undefined) {
    const token = extractBearerToken(authorization);
    return this.cameraService.getStationLiveSessions(token);
  }

  @ApiOperation({ summary: "Trạm gửi answer SDP hoặc mã lỗi cho phiên xem camera" })
  @ApiBearerAuth("workstation")
  @HttpCode(200)
  @Post("camera-live/station/sessions/:sessionId/answer")
  submitStationAnswer(
    @Headers("authorization") authorization: string | undefined,
    @Param("sessionId") sessionIdParam: string,
    @Body() body: unknown,
  ) {
    const token = extractBearerToken(authorization);
    const sessionId = parseWithZod(sessionIdParamSchema, sessionIdParam);
    const input = parseWithZod(submitCameraLiveAnswerSchema, body);
    return this.cameraService.submitStationAnswer(token, sessionId, input);
  }

  @ApiBearerAuth()
  @RequirePermission(["hotel.stays.view", "hotel.stays.manage"])
  @ApiOperation({ summary: "Tạo vé xác thực một lần để xem ảnh sự kiện camera trên trạm lễ tân" })
  @ApiCreatedResponse({
    schema: { type: "object", required: ["ticket"], properties: { ticket: { type: "string" } } },
  })
  @Post("hotels/:hotelId/camera/events/:eventId/photo-ticket")
  async createPhotoTicket(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("eventId") eventIdParam: string,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const eventId = parseWithZod(eventIdParamSchema, eventIdParam);

    await this.hotelAccessService.assertHotelAccess(
      request.user.userId,
      request.user.roleId,
      hotelId,
    );

    return this.cameraService.createPhotoTicket(hotelId, eventId);
  }

  @ApiOperation({ summary: "Trạm lễ tân xác thực và tiêu thụ vé xem ảnh sự kiện camera" })
  @ApiBearerAuth("workstation")
  @ApiBody({
    schema: {
      type: "object",
      required: ["ticket"],
      properties: {
        ticket: { type: "string" },
      },
    },
  })
  @ApiOkResponse({
    schema: {
      type: "object",
      required: ["hotelId", "eventId"],
      properties: {
        hotelId: { type: "string" },
        eventId: { type: "string" },
      },
    },
  })
  @HttpCode(200)
  @Post("camera-events/photo-tickets/redeem")
  redeemPhotoTicket(
    @Headers("authorization") authorization: string | undefined,
    @Body() body: unknown,
  ) {
    const token = extractBearerToken(authorization);
    const input = parseWithZod(redeemCameraPhotoTicketSchema, body);
    return this.cameraService.redeemPhotoTicket(token, input.ticket);
  }

  @ApiOperation({ summary: "Trạm lễ tân đẩy ảnh sự kiện camera để gửi về Telegram" })
  @ApiBearerAuth("workstation")
  @HttpCode(200)
  @Post("camera-events/photo")
  uploadEventPhoto(
    @Headers("authorization") authorization: string | undefined,
    @Body() body: unknown,
  ) {
    const token = extractBearerToken(authorization);
    const input = parseWithZod(uploadCameraEventPhotoSchema, body);
    return this.cameraService.uploadEventPhoto(token, input);
  }

  @ApiBearerAuth()
  @RequirePermission(["hotel.stays.view", "hotel.stays.manage"])
  @ApiOperation({ summary: "Lấy cấu hình Telegram nhận ảnh sự kiện camera" })
  @Get("hotels/:hotelId/camera/telegram-route")
  async getTelegramRoute(@Req() request: RequestWithUser, @Param("hotelId") hotelIdParam: string) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    await this.hotelAccessService.assertHotelAccess(
      request.user.userId,
      request.user.roleId,
      hotelId,
    );
    return this.cameraService.getTelegramRoute(hotelId);
  }

  @ApiBearerAuth()
  @RequirePermission(["hotel.stays.manage"])
  @ApiOperation({ summary: "Lưu cấu hình Telegram nhận ảnh sự kiện camera" })
  @Put("hotels/:hotelId/camera/telegram-route")
  async upsertTelegramRoute(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    await this.hotelAccessService.assertHotelAccess(
      request.user.userId,
      request.user.roleId,
      hotelId,
    );
    const input = parseWithZod(upsertCameraTelegramRouteSchema, body);
    return this.cameraService.upsertTelegramRoute(hotelId, input);
  }

  @ApiBearerAuth()
  @RequirePermission(["hotel.stays.manage"])
  @ApiOperation({ summary: "Gửi tin nhắn kiểm tra tới nhóm Telegram camera" })
  @HttpCode(200)
  @Post("hotels/:hotelId/camera/telegram-route/test")
  async testTelegramRoute(@Req() request: RequestWithUser, @Param("hotelId") hotelIdParam: string) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    await this.hotelAccessService.assertHotelAccess(
      request.user.userId,
      request.user.roleId,
      hotelId,
    );
    return this.cameraService.testTelegramRoute(hotelId);
  }
}
