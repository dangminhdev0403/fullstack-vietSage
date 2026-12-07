import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Post,
  Req,
  UnauthorizedException,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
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
import { BiometricWorkstationsService } from "../application/biometric-workstations.service";
import {
  bindBiometricWorkstationSchema,
  enrollBiometricWorkstationSchema,
  issueBiometricPairingSchema,
} from "../domain/schemas/biometric-workstations.schema";

type RequestWithUser = Request & { user: AuthenticatedUser };

const hotelIdParamSchema = z.string().trim().min(1);

function bearer(value: string | undefined) {
  const [scheme, token] = value?.trim().split(/\s+/, 2) ?? [];
  if (scheme?.toLowerCase() !== "bearer" || !token)
    throw new UnauthorizedException("Thiếu thông tin kết nối máy quét");
  return token;
}

@ApiTags("biometric-workstations")
@Controller()
export class BiometricWorkstationsController {
  constructor(
    private readonly service: BiometricWorkstationsService,
    private readonly hotelAccessService: HotelAccessService,
  ) {}

  @ApiOperation({ summary: "Đăng ký trạm sinh trắc học bền vững bằng mã kết nối và PKCE verifier" })
  @ApiDescript("Đăng ký trạm sinh trắc học bền vững bằng mã kết nối và PKCE verifier")
  @ApiBody({
    schema: {
      type: "object",
      properties: {
        code: { type: "string", description: "Mã kết nối trạm quét" },
        verifier: {
          type: "string",
          description: "Mã xác thực PKCE S256 verifier (43-128 ký tự)",
        },
      },
      required: ["code", "verifier"],
    },
  })
  @ApiCreatedResponse({
    description: "Đăng ký trạm quét thành công, trả về chứng thực bền vững",
    schema: {
      type: "object",
      properties: {
        token: { type: "string", description: "Mã token trạm quét bền vững" },
        hotelId: { type: "string", description: "ID khách sạn được ủy quyền" },
        workstationId: { type: "string", description: "ID trạm quét" },
      },
    },
  })
  @ApiBadRequestResponse({ description: "Dữ liệu đăng ký không hợp lệ" })
  @ApiNotFoundResponse({
    description: "Mã kết nối không hợp lệ, đã hết hạn hoặc mã verifier không đúng",
  })
  @ApiConflictResponse({ description: "Khách sạn đã có trạm máy quét" })
  @Post("biometric-workstations/enroll")
  enroll(@Body() body: unknown) {
    const input = parseWithZod(enrollBiometricWorkstationSchema, body);
    return this.service.enroll(input.code, input.verifier);
  }

  @ApiBearerAuth()
  @ApiOperation({ summary: "Xác thực credential trạm sinh trắc học" })
  @ApiDescript("Xác thực credential trạm sinh trắc học")
  @ApiCreatedResponse({
    description: "Xác thực thành công",
    schema: {
      type: "object",
      properties: { id: { type: "string" }, hotelId: { type: "string" } },
    },
  })
  @ApiUnauthorizedResponse({
    description: "Thông tin kết nối máy quét không hợp lệ hoặc đã hết hạn",
  })
  @Post("biometric-workstations/authenticate")
  authenticate(@Headers("authorization") authorization?: string) {
    const token = bearer(authorization);
    return typeof this.service.authenticateWithContext === "function"
      ? this.service.authenticateWithContext(token)
      : this.service.authenticate(token);
  }

  @ApiBearerAuth()
  @RequirePermission(["hotel.stays.manage", "hotel.stays.check-in"])
  @ApiOperation({ summary: "Kết nối trạm lễ tân trực tiếp từ phiên tài khoản desktop" })
  @ApiDescript(
    "Cấp token trạm lễ tân trực tiếp cho phiên tài khoản đã đăng nhập (không cần mở lại trình duyệt)",
  )
  @Post("auth/scanner/account/workstation/bind")
  async bindForAccount(@Req() request: RequestWithUser, @Body() body: unknown) {
    const input = parseWithZod(bindBiometricWorkstationSchema, body);
    await this.hotelAccessService.assertHotelAccess(
      request.user.userId,
      request.user.roleId,
      input.hotelId,
    );
    return this.service.bindForAccount({
      hotelId: input.hotelId,
      userId: request.user.userId,
      sessionId: request.user.sessionId ?? null,
      replaceExisting: input.replaceExisting,
    });
  }

  @ApiBearerAuth()
  @ApiOperation({ summary: "Thu hồi kết nối trạm sinh trắc học hiện tại" })
  @ApiDescript("Thu hồi kết nối trạm sinh trắc học hiện tại")
  @ApiOkResponse({
    description: "Thu hồi thành công",
    schema: {
      type: "object",
      properties: {
        revoked: { type: "boolean" },
        workstationId: { type: "string" },
        hotelId: { type: "string" },
      },
    },
  })
  @ApiUnauthorizedResponse({
    description: "Thông tin kết nối máy quét không hợp lệ hoặc đã bị thu hồi",
  })
  @Delete("biometric-workstations/current")
  revokeCurrent(@Headers("authorization") authorization?: string) {
    return this.service.revokeCurrentWorkstation(bearer(authorization));
  }

  @ApiBearerAuth()
  @RequirePermission(["hotel.stays.manage", "hotel.stays.check-in"])
  @ApiOperation({ summary: "Cấp mã ghép nối trạm sinh trắc học" })
  @ApiDescript("Cấp mã ghép nối trạm sinh trắc học")
  @ApiBody({
    required: true,
    schema: {
      type: "object",
      properties: {
        challenge: {
          type: "string",
          description: "Mã thử thách PKCE S256 challenge (43 ký tự base64url)",
        },
      },
      required: ["challenge"],
    },
  })
  @ApiCreatedResponse({
    description: "Cấp mã ghép nối thành công",
    schema: {
      type: "object",
      properties: {
        code: { type: "string", description: "Mã ghép nối" },
        expiresAt: { type: "number", description: "Thời điểm hết hạn (epoch ms)" },
      },
    },
  })
  @ApiBadRequestResponse({ description: "Dữ liệu yêu cầu không hợp lệ" })
  @ApiConflictResponse({ description: "Khách sạn đã có trạm máy quét" })
  @Post("hotels/:hotelId/biometric-workstations/pairing")
  async issuePairing(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Body() body?: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const input = parseWithZod(issueBiometricPairingSchema, body);

    await this.hotelAccessService.assertHotelAccess(
      request.user.userId,
      request.user.roleId,
      hotelId,
    );
    return this.service.issuePairing(hotelId, request.user.userId, {
      challenge: input.challenge,
    });
  }

  @ApiBearerAuth()
  @RequirePermission(["hotel.stays.manage", "hotel.stays.check-in"])
  @ApiOperation({ summary: "Kiểm tra trạng thái trạm sinh trắc học" })
  @ApiDescript("Kiểm tra trạng thái trạm sinh trắc học")
  @ApiOkResponse({
    description: "Trạng thái trực tuyến của trạm",
    schema: {
      type: "object",
      properties: { online: { type: "boolean" }, bound: { type: "boolean" } },
      required: ["online", "bound"],
    },
  })
  @Get("hotels/:hotelId/biometric-workstations/status")
  async status(@Req() request: RequestWithUser, @Param("hotelId") hotelIdParam: string) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    await this.hotelAccessService.assertHotelAccess(
      request.user.userId,
      request.user.roleId,
      hotelId,
    );
    return this.service.getWorkstationStatus(hotelId);
  }

  @ApiBearerAuth()
  @RequirePermission(["hotel.stays.manage", "hotel.stays.check-in"])
  @ApiOperation({ summary: "Thu hồi kết nối trạm sinh trắc học theo khách sạn" })
  @ApiDescript("Thu hồi kết nối trạm sinh trắc học theo khách sạn")
  @ApiOkResponse({
    description: "Thu hồi thành công",
    schema: {
      type: "object",
      properties: { disconnected: { type: "boolean" }, revoked: { type: "number" } },
    },
  })
  @Delete("hotels/:hotelId/biometric-workstations")
  async disconnect(@Req() request: RequestWithUser, @Param("hotelId") hotelIdParam: string) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    await this.hotelAccessService.assertHotelAccess(
      request.user.userId,
      request.user.roleId,
      hotelId,
    );
    return { disconnected: true, revoked: await this.service.disconnectHotel(hotelId) };
  }
}
