import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UnauthorizedException,
} from "@nestjs/common";
import { ApiBearerAuth, ApiBody, ApiHeader, ApiOkResponse, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { successEnvelopeSchema } from "../../../common/openapi/contract-schemas";
import { AuthRateLimit } from "../../../common/security/auth-rate-limit.decorator";
import { parseWithZod } from "../../../common/validation/parse-with-zod";
import { ApiDescript } from "../../../shared/decorators/api-descript.decorator";
import { SkipAuthorization } from "../../../shared/decorators/skip-authorization.decorator";
import { SuccessMessage } from "../../../shared/decorators/success-message.decorator";
import type { AuthenticatedUser } from "../domain/authenticated-user";
import {
  ScannerAuthService,
  type ScannerAccountContextResponse,
  type ScannerLoginResponse,
  type ScannerRestoreConsentResponse,
  type ScannerRestorePreviewResponse,
  type ScannerRestoreResponse,
  type ScannerTokenResponse,
  type ScannerWebTicketResponse,
} from "../application/scanner-auth.service";
import {
  scannerAuthorizeActionSchema,
  scannerExchangeBodySchema,
  scannerLoginBodySchema,
  scannerRefreshBodySchema,
  scannerRestoreBodySchema,
  scannerRestoreConsentBodySchema,
  scannerRestorePreviewBodySchema,
} from "../domain/schemas/scanner-auth.schema";

interface RequestWithUser extends Request {
  user?: AuthenticatedUser;
}

const scannerAuthorizeBodyOpenApiSchema = {
  type: "object",
  properties: {
    port: {
      type: "integer",
      minimum: 1024,
      maximum: 65535,
      example: 45678,
      description: "Cổng loopback cục bộ của Windows Scanner",
    },
    state: {
      type: "string",
      pattern: "^[A-Za-z0-9_-]{8,255}$",
      description: "Chuỗi trạng thái chống CSRF",
    },
    challenge: {
      type: "string",
      pattern: "^[A-Za-z0-9_-]{43}$",
      description: "PKCE S256 code challenge",
    },
    trustedConsent: {
      type: "boolean",
      default: false,
      description: "Cấp quyền tin cậy máy tính quét này",
    },
  },
  required: ["port", "state", "challenge"],
};

const scannerAuthorizeDataOpenApiSchema = {
  type: "object",
  properties: {
    code: { type: "string", example: "auth_code_xyz" },
    redirectUrl: {
      type: "string",
      example: "http://127.0.0.1:45678/vietsage-scanner/account?code=...&state=...",
    },
    consentProof: {
      type: "string",
      description: "Bằng chứng tin cậy trình duyệt, rỗng nếu người dùng chưa cấp quyền.",
    },
  },
  required: ["code", "redirectUrl", "consentProof"],
};

const scannerExchangeBodyOpenApiSchema = {
  type: "object",
  properties: {
    code: { type: "string", example: "auth_code_xyz" },
    verifier: { type: "string", pattern: "^[A-Za-z0-9._~-]{43,128}$" },
  },
  required: ["code", "verifier"],
};

const scannerRefreshBodyOpenApiSchema = {
  type: "object",
  properties: {
    refreshToken: { type: "string", example: "vsr_refresh_token_xyz" },
    idempotencyKey: { type: "string", example: "idemp_123" },
  },
  required: ["refreshToken"],
};

const scannerLogoutDataOpenApiSchema = {
  type: "object",
  properties: {
    success: { type: "boolean", example: true },
  },
  required: ["success"],
};

const scannerWebTicketDataOpenApiSchema = {
  type: "object",
  properties: {
    url: {
      type: "string",
      description: "URL VietSage với vé khôi phục dùng một lần trong fragment.",
    },
  },
  required: ["url"],
};

const scannerTokensDataOpenApiSchema = {
  type: "object",
  properties: {
    accessToken: { type: "string" },
    refreshToken: { type: "string" },
    accessTokenExpiresAt: { type: "integer", description: "Thời điểm hết hạn, mili giây Unix." },
    email: { type: "string", format: "email" },
  },
  required: ["accessToken", "refreshToken", "accessTokenExpiresAt", "email"],
};

const scannerRestoreDataOpenApiSchema = {
  ...scannerTokensDataOpenApiSchema,
  properties: {
    ...scannerTokensDataOpenApiSchema.properties,
    userId: { type: "string" },
    roleId: { type: "string" },
  },
  required: [...scannerTokensDataOpenApiSchema.required, "userId", "roleId"],
};

const scannerRestoreBodyOpenApiSchema = {
  type: "object",
  properties: {
    ticket: { type: "string", example: "ticket_xyz" },
    consentProof: { type: "string", minLength: 1, maxLength: 512 },
  },
  required: ["ticket", "consentProof"],
};

@ApiTags("scanner-auth")
@Controller("auth/scanner/account")
export class ScannerAuthController {
  constructor(private readonly scannerAuthService: ScannerAuthService) {}

  @SkipAuthorization()
  @AuthRateLimit("login")
  @HttpCode(HttpStatus.OK)
  @SuccessMessage("Đăng nhập tài khoản trạm thành công")
  @ApiDescript(
    "Đăng nhập trực tiếp tài khoản vào ứng dụng Trạm lễ tân (tách biệt phiên trình duyệt)",
  )
  @Post("login")
  async login(@Body() body: unknown): Promise<ScannerLoginResponse> {
    const dto = parseWithZod(scannerLoginBodySchema, body);
    return this.scannerAuthService.loginWithPassword(dto);
  }

  @ApiBearerAuth()
  @SkipAuthorization()
  @HttpCode(HttpStatus.OK)
  @SuccessMessage("Lấy ngữ cảnh tài khoản trạm thành công")
  @ApiDescript(
    "Lấy vai trò, danh sách khách sạn và quyền tính năng mới nhất cho ứng dụng Trạm lễ tân",
  )
  @Get("context")
  async context(@Req() request: RequestWithUser): Promise<ScannerAccountContextResponse> {
    if (!request.user?.userId || !request.user?.sessionId) {
      throw new UnauthorizedException({
        code: "UNAUTHORIZED",
        message: "Yêu cầu Bearer token của phiên làm việc scanner",
      });
    }
    return this.scannerAuthService.getContext(request.user);
  }

  @ApiBearerAuth()
  @SkipAuthorization()
  @HttpCode(HttpStatus.OK)
  @SuccessMessage("Cấp mã xác thực scanner thành công")
  @ApiDescript("Ủy quyền tài khoản cho Windows Scanner")
  @ApiBody({ schema: scannerAuthorizeBodyOpenApiSchema })
  @ApiOkResponse({
    description: "Bao phản hồi cấp mã xác thực scanner",
    schema: successEnvelopeSchema(
      scannerAuthorizeDataOpenApiSchema,
      200,
      "Cấp mã xác thực scanner thành công",
    ),
  })
  @Post("authorize")
  async authorize(
    @Req() request: RequestWithUser,
    @Body() body: unknown,
  ): Promise<{ code: string; redirectUrl: string; consentProof: string }> {
    if (!request.user || !request.user.userId) {
      throw new UnauthorizedException({
        code: "UNAUTHORIZED",
        message: "Yêu cầu đăng nhập trước khi cấp quyền scanner",
      });
    }
    const dto = parseWithZod(scannerAuthorizeActionSchema, body);
    return this.scannerAuthService.authorize(request.user, dto);
  }

  @SkipAuthorization()
  @HttpCode(HttpStatus.OK)
  @SuccessMessage("Đổi mã scanner lấy token thành công")
  @ApiDescript("Đổi mã xác thực scanner PKCE lấy bộ token phiên desktop")
  @ApiBody({ schema: scannerExchangeBodyOpenApiSchema })
  @ApiOkResponse({
    description: "Bao phản hồi đổi mã scanner lấy token",
    schema: successEnvelopeSchema(
      scannerTokensDataOpenApiSchema,
      200,
      "Đổi mã scanner lấy token thành công",
    ),
  })
  @Post("exchange")
  async exchange(@Body() body: unknown): Promise<ScannerTokenResponse> {
    const dto = parseWithZod(scannerExchangeBodySchema, body);
    return this.scannerAuthService.exchange(dto);
  }

  @SkipAuthorization()
  @HttpCode(HttpStatus.OK)
  @SuccessMessage("Làm mới token scanner thành công")
  @ApiDescript("Làm mới token scanner bằng refresh token")
  @ApiHeader({
    name: "Idempotency-Key",
    required: false,
    description: "Khóa tránh trùng lặp khi retry refresh token (tối đa 64 ký tự)",
  })
  @ApiBody({ schema: scannerRefreshBodyOpenApiSchema })
  @ApiOkResponse({
    description: "Bao phản hồi làm mới token scanner",
    schema: successEnvelopeSchema(
      scannerTokensDataOpenApiSchema,
      200,
      "Làm mới token scanner thành công",
    ),
  })
  @Post("refresh")
  async refresh(
    @Body() body: unknown,
    @Headers("idempotency-key") idempotencyKey?: string,
  ): Promise<ScannerTokenResponse> {
    const dto = parseWithZod(scannerRefreshBodySchema, body);
    const key = this.normalizeIdempotencyKey(idempotencyKey || dto.idempotencyKey);
    return this.scannerAuthService.refresh(dto, key);
  }

  @ApiBearerAuth()
  @SkipAuthorization()
  @HttpCode(HttpStatus.OK)
  @SuccessMessage("Đăng xuất tài khoản scanner thành công")
  @ApiDescript("Đăng xuất tài khoản scanner và hủy quyền tin cậy")
  @ApiOkResponse({
    description: "Bao phản hồi đăng xuất scanner",
    schema: successEnvelopeSchema(
      scannerLogoutDataOpenApiSchema,
      200,
      "Đăng xuất tài khoản scanner thành công",
    ),
  })
  @Delete()
  async logout(@Req() request: RequestWithUser): Promise<{ success: true }> {
    if (!request.user?.sessionId) {
      throw new UnauthorizedException({
        code: "UNAUTHORIZED",
        message: "Yêu cầu Bearer token của phiên làm việc scanner",
      });
    }
    return this.scannerAuthService.logout(request.user.sessionId);
  }

  @ApiBearerAuth()
  @SkipAuthorization()
  @HttpCode(HttpStatus.OK)
  @SuccessMessage("Tạo vé khôi phục phiên web thành công")
  @ApiDescript("Tạo vé khôi phục phiên web từ máy scanner tin cậy")
  @ApiOkResponse({
    description: "Bao phản hồi tạo vé khôi phục phiên web",
    schema: successEnvelopeSchema(
      scannerWebTicketDataOpenApiSchema,
      200,
      "Tạo vé khôi phục phiên web thành công",
    ),
  })
  @Post("web-ticket")
  async createWebTicket(@Req() request: RequestWithUser): Promise<ScannerWebTicketResponse> {
    if (!request.user?.sessionId) {
      throw new UnauthorizedException({
        code: "UNAUTHORIZED",
        message: "Yêu cầu Bearer token của phiên làm việc scanner",
      });
    }
    return this.scannerAuthService.createWebTicket(request.user.sessionId);
  }

  @SkipAuthorization()
  @AuthRateLimit("login")
  @HttpCode(HttpStatus.OK)
  @SuccessMessage("Kiểm tra vé khôi phục phiên web thành công")
  @ApiDescript("Kiểm tra thông tin tài khoản của vé khôi phục mà không tiêu thụ vé")
  @Post("restore/preview")
  async previewRestore(
    @Headers("authorization") authorization: string | undefined,
    @Body() body: unknown,
  ): Promise<ScannerRestorePreviewResponse> {
    const dto = parseWithZod(scannerRestorePreviewBodySchema, body);
    const currentBrowserUserId = await this.scannerAuthService.resolveBearerUserId(authorization, {
      allowExpired: true,
    });
    return this.scannerAuthService.previewWebRestore(
      dto.ticket,
      currentBrowserUserId,
      dto.consentProof,
    );
  }

  @SkipAuthorization()
  @AuthRateLimit("login")
  @HttpCode(HttpStatus.OK)
  @SuccessMessage("Cấp bằng chứng ủy quyền trình duyệt thành công")
  @ApiDescript("Cấp bằng chứng ủy quyền trình duyệt cho phiên đăng nhập trực tiếp từ ứng dụng")
  @Post("restore/consent")
  async grantRestoreConsent(
    @Headers("authorization") authorization: string | undefined,
    @Body() body: unknown,
  ): Promise<ScannerRestoreConsentResponse> {
    const dto = parseWithZod(scannerRestoreConsentBodySchema, body);
    const currentBrowserUserId = await this.scannerAuthService.resolveBearerUserId(authorization, {
      allowExpired: true,
    });
    return this.scannerAuthService.grantDirectRestoreConsent(dto.ticket, currentBrowserUserId);
  }

  @SkipAuthorization()
  @HttpCode(HttpStatus.OK)
  @SuccessMessage("Khôi phục phiên web từ scanner thành công")
  @ApiDescript("Khôi phục phiên web từ scanner kèm bằng chứng ủy quyền trình duyệt")
  @ApiBody({ schema: scannerRestoreBodyOpenApiSchema })
  @ApiOkResponse({
    description: "Bao phản hồi khôi phục phiên web từ scanner",
    schema: successEnvelopeSchema(
      scannerRestoreDataOpenApiSchema,
      200,
      "Khôi phục phiên web từ scanner thành công",
    ),
  })
  @Post("restore")
  async restore(
    @Req() request: RequestWithUser,
    @Headers("authorization") authorization: string | undefined,
    @Body() body: unknown,
  ): Promise<ScannerRestoreResponse> {
    const dto = parseWithZod(scannerRestoreBodySchema, body);
    const currentBrowserUserId =
      request.user?.userId ?? (await this.scannerAuthService.resolveBearerUserId(authorization));
    return this.scannerAuthService.restoreWebSession(
      dto.ticket,
      currentBrowserUserId,
      dto.consentProof,
    );
  }

  private normalizeIdempotencyKey(value?: string): string | undefined {
    const normalized = value?.trim();
    if (!normalized) return undefined;
    if (!/^[A-Za-z0-9._:-]{1,64}$/.test(normalized)) {
      throw new BadRequestException({
        code: "AUTH_IDEMPOTENCY_KEY_INVALID",
        message: "Idempotency-Key must contain 1-64 safe ASCII characters",
      });
    }
    return normalized;
  }
}
