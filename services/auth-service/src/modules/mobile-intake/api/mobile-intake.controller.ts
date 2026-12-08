import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req } from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import { parseWithZod } from "../../../common/validation/parse-with-zod";
import { ApiDescript } from "../../../shared/decorators/api-descript.decorator";
import { RequirePermission } from "../../../shared/decorators/require-permission.decorator";
import { SuccessMessage } from "../../../shared/decorators/success-message.decorator";
import type { RequestWithRequiredUser } from "../../../shared/security";
import { HotelAccessService } from "../../property/property-public";
import { MobileIntakeService } from "../application/mobile-intake.service";
import {
  hotelIdParamSchema,
  mobileIntakePushBodySchema,
} from "../domain/schemas/mobile-intake.schema";

@ApiTags("mobile-intake")
@ApiBearerAuth()
@Controller("mobile-intake")
export class MobileIntakeController {
  constructor(
    private readonly service: MobileIntakeService,
    private readonly hotelAccessService: HotelAccessService,
  ) {}

  @Post("hotels/:hotelId/push")
  @HttpCode(HttpStatus.OK)
  @RequirePermission(["hotel.stays.manage", "hotel.stays.check-in"])
  @SuccessMessage("Tiếp nhận dữ liệu quét từ ứng dụng thành công")
  @ApiOperation({
    summary: "Đẩy dữ liệu quét giấy tờ từ ứng dụng di động sang hộp Check-in đang mở",
  })
  @ApiDescript(
    "Tiếp nhận dữ liệu quét CCCD/hộ chiếu từ ứng dụng di động và chuyển tiếp trực tiếp tới hộp Check-in đang mở (stateless)",
  )
  @ApiParam({ name: "hotelId", type: "string", description: "ID khách sạn" })
  @ApiBody({
    required: true,
    schema: {
      type: "object",
      properties: {
        transferId: { type: "string", maxLength: 128 },
        scope: { type: "string", enum: ["SELF", "HOTEL_DESK"], default: "SELF" },
        deviceName: { type: "string", maxLength: 120 },
        capturedAt: { type: "string" },
        rawQr: { type: "string", maxLength: 4096 },
        guest: {
          type: "object",
          properties: {
            displayName: { type: "string" },
            identityNumber: { type: "string" },
            dateOfBirth: { type: "string" },
            gender: { type: "string" },
            nationality: { type: "string" },
            residencePlace: { type: "string" },
            identityIssueDate: { type: "string" },
            identityExpiryDate: { type: "string" },
            race: { type: "string" },
            documentKind: {
              type: "string",
              enum: ["cccd", "cmnd", "passport", "visa", "other"],
            },
          },
        },
        items: {
          type: "array",
          maxItems: 20,
          items: {
            type: "object",
            properties: {
              rawQr: { type: "string" },
              guest: { type: "object" },
            },
          },
        },
      },
    },
  })
  @ApiOkResponse({
    description: "Kết quả chuyển tiếp dữ liệu quét tới hộp Check-in đang mở",
    schema: {
      type: "object",
      properties: {
        transferId: { type: "string" },
        delivered: { type: "boolean" },
        deliveredCount: { type: "number" },
        targetLabel: { type: "string", nullable: true },
        targetContext: { type: "string", nullable: true },
        reason: { type: "string", nullable: true, enum: ["NO_ACTIVE_CHECKIN_BOX", null] },
        guestCount: { type: "number" },
        guests: { type: "array", items: { type: "object" } },
      },
      required: [
        "transferId",
        "delivered",
        "deliveredCount",
        "targetLabel",
        "targetContext",
        "reason",
        "guestCount",
        "guests",
      ],
    },
  })
  @ApiBadRequestResponse({
    description: "Dữ liệu yêu cầu không hợp lệ hoặc không có thông tin khách",
  })
  @ApiUnprocessableEntityResponse({
    description: "Mã QR động VNeID không chứa thông tin CCCD",
  })
  async push(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const dto = parseWithZod(mobileIntakePushBodySchema, body);
    await this.hotelAccessService.assertHotelAccess(
      request.user.userId,
      request.user.roleId,
      hotelId,
    );
    return this.service.pushScan({
      hotelId,
      userId: request.user.userId,
      userEmail: request.user.email,
      dto,
    });
  }

  @Get("hotels/:hotelId/status")
  @HttpCode(HttpStatus.OK)
  @RequirePermission(["hotel.stays.manage", "hotel.stays.check-in"])
  @SuccessMessage("Lấy trạng thái nhận quét di động thành công")
  @ApiOperation({
    summary: "Kiểm tra số hộp Check-in đang sẵn sàng nhận dữ liệu quét di động",
  })
  @ApiDescript("Kiểm tra số hộp Check-in đang mở và sẵn sàng nhận quét di động tại khách sạn")
  @ApiParam({ name: "hotelId", type: "string", description: "ID khách sạn" })
  @ApiOkResponse({
    description: "Trạng thái các hộp Check-in đang mở",
    schema: {
      type: "object",
      properties: {
        activeCheckInBoxes: { type: "number" },
        selfActiveCheckInBoxes: { type: "number" },
        activeTargets: {
          type: "array",
          items: {
            type: "object",
            properties: {
              targetLabel: { type: "string", nullable: true },
              targetContext: { type: "string", nullable: true },
              ownSession: { type: "boolean" },
            },
            required: ["targetLabel", "targetContext", "ownSession"],
          },
        },
      },
      required: ["activeCheckInBoxes", "selfActiveCheckInBoxes", "activeTargets"],
    },
  })
  @ApiBadRequestResponse({ description: "Mã khách sạn không hợp lệ" })
  async status(@Req() request: RequestWithRequiredUser, @Param("hotelId") hotelIdParam: string) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    await this.hotelAccessService.assertHotelAccess(
      request.user.userId,
      request.user.roleId,
      hotelId,
    );
    return this.service.getStatus(hotelId, request.user.userId);
  }
}
