import { KbttReconciliationService } from "../application/kbtt-reconciliation.service";
import {
  kbttReconciliationQuerySchema,
  kbttReconciliationOpenApiSchema,
} from "../domain/schemas/kbtt-reconciliation.schema";
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Optional,
  ServiceUnavailableException,
  Post,
  Put,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import type { Response } from "express";
import {
  ApiBearerAuth,
  ApiBody,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { successEnvelopeSchema } from "../../../common/openapi/contract-schemas";
import { parseWithZod } from "../../../common/validation/parse-with-zod";
import {
  CANONICAL_OWNER_ROLE,
  RequireActiveRole,
} from "../../../shared/decorators/require-active-role.decorator";
import { RequirePermission } from "../../../shared/decorators/require-permission.decorator";
import type { RequestWithRequiredUser } from "../../../shared/security/request-with-authenticated-user";
import { KbttService } from "../application/kbtt.service";
import {
  KbttExcelExportService,
  kbttExcelDownloadQuerySchema,
  kbttExcelExportQuerySchema,
} from "../application/kbtt-excel-export.service";
import { BcaSubmissionConfigService } from "../application/bca-submission-config.service";
import {
  bcaRecordIdParamSchema,
  bcaSubmissionConfigOpenApiSchema,
  bcaSubmissionStatisticsOpenApiSchema,
  createBcaCccdExceptionSchema,
  listBcaCccdExceptionsQuerySchema,
  listBcaSubmissionsQuerySchema,
  patchBcaSubmissionConfigSchema,
  reconcileBcaSubmissionBodySchema,
  retryBcaSubmissionBodySchema,
  revokeBcaCccdExceptionSchema,
  updateBcaCccdExceptionApprovalSchema,
} from "../domain/schemas/bca-submission-config.schema";
import {
  hotelIdParamSchema,
  kbttAutoSubmitConfigSchema,
  kbttAutoSubmitEnabledSchema,
  kbttAutoSubmitScheduleSchema,
  kbttAutoSubmitTestQuerySchema,
  kbttBatchSubmitSummarySchema,
  kbttCatalogKindSchema,
  kbttCatalogQuerySchema,
  kbttClearDeclarationSchema,
  kbttCredentialsSchema,
  kbttDailyMovementsQuerySchema,
  kbttDevResetSchema,
  kbttDevUpdateOccupantsSchema,
  kbttPaginationQuerySchema,
  occupantIdParamSchema,
  stayIdParamSchema,
  type KbttCredentials,
} from "../domain/schemas/kbtt.schema";

const connectionSchema = successEnvelopeSchema(
  {
    type: "object",
    additionalProperties: false,
    required: [
      "providerProfile",
      "username",
      "configured",
      "status",
      "maskedUsername",
      "csltId",
      "lastCheckedAt",
      "lastConnectedAt",
      "lastErrorCode",
      "lastErrorMessage",
    ],
    properties: {
      providerProfile: {
        type: "object",
        additionalProperties: false,
        required: ["state", "accommodation", "fetchedAt", "error"],
        properties: {
          state: { type: "string", enum: ["NOT_LOADED", "READY", "FAILED"] },
          accommodation: {
            type: "object",
            nullable: true,
            additionalProperties: false,
            required: ["name", "address", "representative", "phone", "email", "managingUnit"],
            properties: {
              name: { type: "string", nullable: true },
              address: { type: "string", nullable: true },
              representative: { type: "string", nullable: true },
              phone: { type: "string", nullable: true },
              email: { type: "string", nullable: true },
              managingUnit: { type: "string", nullable: true },
            },
          },
          fetchedAt: { type: "string", format: "date-time", nullable: true },
          error: {
            type: "object",
            nullable: true,
            additionalProperties: false,
            required: ["code", "message"],
            properties: { code: { type: "string" }, message: { type: "string" } },
          },
        },
      },
      username: { type: "string", nullable: true },
      configured: { type: "boolean" },
      status: { type: "string", enum: ["DISCONNECTED", "CONNECTED", "AUTH_FAILED"] },
      maskedUsername: { type: "string", nullable: true },
      csltId: { type: "string", nullable: true },
      lastCheckedAt: { type: "string", format: "date-time", nullable: true },
      lastConnectedAt: { type: "string", format: "date-time", nullable: true },
      lastErrorCode: { type: "string", nullable: true },
      lastErrorMessage: { type: "string", nullable: true },
    },
  },
  200,
  "Thành công",
);

@ApiTags("hotel-kbtt")
@ApiBearerAuth("bearer")
@ApiParam({ name: "hotelId", type: String })
@ApiResponse({ status: 401, description: "Authentication required" })
@ApiResponse({ status: 403, description: "Hotel scope or business permission denied" })
@ApiResponse({
  status: 422,
  description: "KBTT_AUTH_FAILED; sanitized provider authentication failure",
})
@ApiResponse({
  status: 503,
  description: "KBTT_UNAVAILABLE; runtime secrets, encryption or storage unavailable",
})
@Controller("hotels/:hotelId/kbtt")
export class KbttController {
  constructor(
    private readonly service: KbttService,
    @Optional() private readonly reconciliation?: KbttReconciliationService,
    @Optional() private readonly bcaConfig?: BcaSubmissionConfigService,
    @Optional() private readonly excelExport?: KbttExcelExportService,
  ) {}

  @Get("connection")
  @Header("Cache-Control", "no-store")
  @RequirePermission(["hotel.kbtt.view", "hotel.kbtt.declarations.view"])
  @ApiOperation({ summary: "View saved hotel KBTT connection; never contacts provider" })
  @ApiOkResponse({ schema: connectionSchema })
  get(@Req() request: RequestWithRequiredUser, @Param("hotelId") hotelId: string) {
    return this.service.get(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
    );
  }

  @Put("connection")
  @RequireActiveRole([CANONICAL_OWNER_ROLE, "SUPER_ADMIN"])
  @Header("Cache-Control", "no-store")
  @RequirePermission("hotel.kbtt.manage")
  @ApiOperation({ summary: "Authenticate and save encrypted hotel credentials only after success" })
  @ApiBody({
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["username", "password"],
      properties: {
        username: { type: "string", minLength: 1, maxLength: 120, writeOnly: true },
        password: { type: "string", minLength: 1, maxLength: 256, writeOnly: true },
      },
    },
  })
  @ApiOkResponse({ schema: connectionSchema })
  connect(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Body() body: unknown,
  ) {
    let credentials: KbttCredentials;
    try {
      credentials = parseWithZod(kbttCredentialsSchema, body);
    } catch {
      throw new BadRequestException("Dữ liệu kết nối KBTT không hợp lệ");
    }
    return this.service.connect(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      credentials,
    );
  }

  @Post("connection/check")
  @RequireActiveRole([CANONICAL_OWNER_ROLE, "SUPER_ADMIN"])
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @RequirePermission("hotel.kbtt.manage")
  @ApiOperation({
    summary: "Manually authenticate saved credentials; refresh near expiry, otherwise re-login",
  })
  @ApiOkResponse({ schema: connectionSchema })
  check(@Req() request: RequestWithRequiredUser, @Param("hotelId") hotelId: string) {
    return this.service.check(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
    );
  }

  @Delete("connection")
  @RequireActiveRole([CANONICAL_OWNER_ROLE, "SUPER_ADMIN"])
  @Header("Cache-Control", "no-store")
  @RequirePermission("hotel.kbtt.manage")
  @ApiOperation({
    summary:
      "Clear local tokens and saved credentials immediately; revoke BCA token in background with at most two retries 10 seconds apart",
  })
  @ApiOkResponse({ schema: connectionSchema })
  disconnect(@Req() request: RequestWithRequiredUser, @Param("hotelId") hotelId: string) {
    return this.service.disconnect(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
    );
  }

  @Post("reconciliation/session")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @RequirePermission(["hotel.kbtt.declarations.view", "hotel.kbtt.declarations.manage"])
  @ApiOperation({
    summary:
      "Prepare BCA read session: reuse valid token or refresh near expiry; never logs in using saved passwords or submits guests",
  })
  @ApiOkResponse({
    schema: successEnvelopeSchema(
      {
        type: "object",
        additionalProperties: false,
        required: ["ready"],
        properties: { ready: { type: "boolean", enum: [true] } },
      },
      200,
      "Thành công",
    ),
  })
  ensureReconciliationSession(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
  ) {
    return this.service.ensureReconciliationSession(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
    );
  }

  @Get("reconciliation")
  @Header("Cache-Control", "no-store")
  @RequirePermission(["hotel.kbtt.declarations.view", "hotel.kbtt.declarations.manage"])
  @ApiOperation({
    summary:
      "Reconcile in-house guests against BOTH BCA sources; provider failures suspend the session, retry reads twice 10 seconds apart, then clear and revoke it; never logs in or imports guests",
  })
  @ApiQuery({
    name: "localOnly",
    required: false,
    enum: ["true", "false"],
    description: "Immediate local guest preview; never contacts BCA",
  })
  @ApiQuery({
    name: "force",
    required: false,
    enum: ["true", "false"],
    description: "Refresh BOTH provider groups; concurrent calls share the same read",
  })
  @ApiQuery({
    name: "summary",
    required: false,
    enum: ["true", "false"],
    description: "Omit declaration drafts from the returned list",
  })
  @ApiOkResponse({
    schema: successEnvelopeSchema(kbttReconciliationOpenApiSchema, 200, "Thành công"),
  })
  async getReconciliation(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Query() query?: unknown,
  ) {
    const options = parseWithZod(kbttReconciliationQuerySchema, query ?? {});
    if (!this.reconciliation) throw new ServiceUnavailableException("Đối soát BCA chưa sẵn sàng.");
    const result = await this.reconciliation.get(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      options.force,
      options.localOnly,
    );
    if (!options.summary) return result;
    return { ...result, items: result.items.map((row) => ({ ...row, draftPayload: null })) };
  }

  @Get("daily-movements")
  @Header("Cache-Control", "no-store")
  @RequirePermission(["hotel.kbtt.view", "hotel.kbtt.declarations.view"])
  @ApiOperation({ summary: "Get daily arrivals or departures movement projection" })
  getDailyMovements(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Query() query?: unknown,
  ) {
    const validatedQuery = parseWithZod(kbttDailyMovementsQuerySchema, query ?? {});
    return this.service.getDailyMovements(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      validatedQuery,
    );
  }

  @Get("declarations")
  @Header("Cache-Control", "no-store")
  @RequirePermission("hotel.kbtt.declarations.view")
  @ApiOperation({ summary: "List active occupants and local background delivery status" })
  @ApiQuery({ name: "page", required: false, type: Number, minimum: 1 })
  @ApiQuery({ name: "limit", required: false, type: Number, minimum: 1, maximum: 100 })
  @ApiQuery({ name: "q", required: false, type: String, maxLength: 200 })
  @ApiQuery({
    name: "stayIds",
    required: false,
    type: String,
    description:
      "Comma-separated current-page stay IDs; at most 20 IDs, each at most 128 characters",
  })
  @ApiQuery({
    name: "status",
    required: false,
    enum: ["UNSENT", "SUBMITTED", "LOCAL_ERROR", "REJECTED", "UNKNOWN", "CANCELLED"],
  })
  @ApiQuery({ name: "nationality", required: false, enum: ["VNM", "FOREIGN"] })
  @ApiQuery({ name: "checkInDate", required: false, type: String, format: "date" })
  listDeclarations(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Query() query?: unknown,
  ) {
    const pagination = parseWithZod(kbttPaginationQuerySchema, query ?? {});
    return this.service.listDeclarations(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      pagination,
    );
  }

  @Get("declarations/export-excel/preview")
  @Header("Cache-Control", "no-store")
  @RequirePermission("hotel.kbtt.declarations.view")
  @ApiOperation({
    summary: "Preview valid and invalid KBTT declarations for manual BCA Excel export",
  })
  previewExportExcel(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Query() query?: unknown,
  ) {
    if (!this.excelExport) {
      throw new ServiceUnavailableException("Chức năng xuất Excel BCA chưa sẵn sàng.");
    }
    const validatedQuery = parseWithZod(kbttExcelExportQuerySchema, query ?? {});
    return this.excelExport.previewExport(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      validatedQuery,
    );
  }

  @Get("declarations/export-excel/download")
  @Header("Cache-Control", "no-store")
  @RequirePermission("hotel.kbtt.declarations.view")
  @ApiOperation({
    summary:
      "Download BCA-ready .xlsx file containing only valid VietSage declarations (VN TBLT or Foreign KBTT)",
  })
  async downloadExportExcel(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Query() query: unknown,
    @Res() res: Response,
  ) {
    if (!this.excelExport) {
      throw new ServiceUnavailableException("Chức năng xuất Excel BCA chưa sẵn sàng.");
    }
    const validatedQuery = parseWithZod(kbttExcelDownloadQuerySchema, query ?? {});
    const { buffer, filename } = await this.excelExport.generateWorkbookBuffer(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      validatedQuery,
    );
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(buffer);
  }

  @Get("declarations/:occupantId")
  @Header("Cache-Control", "no-store")
  @ApiParam({ name: "occupantId", type: String })
  @RequirePermission("hotel.kbtt.declarations.view")
  @ApiOperation({ summary: "Get occupant profile and latest KBTT declaration" })
  getDeclaration(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Param("occupantId") occupantId: string,
  ) {
    return this.service.getDeclaration(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(occupantIdParamSchema, occupantId),
    );
  }

  @Put("declarations/:occupantId/draft")
  @Header("Cache-Control", "no-store")
  @ApiParam({ name: "occupantId", type: String })
  @RequirePermission("hotel.kbtt.declarations.manage")
  @ApiOperation({ summary: "Create or update KBTT declaration draft" })
  saveDraft(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Param("occupantId") occupantId: string,
    @Body() body: unknown,
  ) {
    return this.service.saveDraft(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(occupantIdParamSchema, occupantId),
      body,
    );
  }

  @Post("declarations/:occupantId/submit")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiParam({ name: "occupantId", type: String })
  @RequirePermission("hotel.kbtt.declarations.manage")
  @ApiOperation({ summary: "Start immediate background BCA delivery for a validated declaration" })
  submit(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Param("occupantId") occupantId: string,
    @Body() body?: unknown,
  ) {
    const bypassDailyLimit = Boolean(
      body &&
      typeof body === "object" &&
      (body as Record<string, unknown>).bypassDailyLimit === true,
    );
    return this.service.submit(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(occupantIdParamSchema, occupantId),
      bypassDailyLimit ? { bypassDailyLimit: true } : undefined,
    );
  }

  @Post("declarations/:occupantId/clear")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiParam({ name: "occupantId", type: String })
  @RequirePermission("hotel.kbtt.declarations.manage")
  @ApiOperation({
    summary: "Clear or resolve a failed declaration (mark submitted, dismiss, or delete)",
  })
  clearDeclaration(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Param("occupantId") occupantId: string,
    @Body() body?: unknown,
  ) {
    const input = parseWithZod(kbttClearDeclarationSchema, body ?? {});
    return this.service.clearDeclaration(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(occupantIdParamSchema, occupantId),
      input,
    );
  }

  @Get("catalogs")
  @Header("Cache-Control", "no-store")
  @RequirePermission("hotel.kbtt.declarations.view")
  @ApiOperation({ summary: "List cached KBTT reference catalog items by query" })
  listCatalogByQuery(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Query("kind") kindParam: string,
    @Query() query?: unknown,
  ) {
    const validKind = parseWithZod(kbttCatalogKindSchema, kindParam);
    const validQuery = parseWithZod(kbttCatalogQuerySchema, query ?? {});
    return this.service.listCatalog(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      validKind,
      validQuery,
    );
  }

  @Get("catalogs/:kind")
  @Header("Cache-Control", "no-store")
  @ApiParam({
    name: "kind",
    enum: ["NATIONALITY", "PROVINCE", "WARD", "STAY_REASON", "DOCUMENT_TYPE", "RESIDENCE_PLACE"],
  })
  @RequirePermission("hotel.kbtt.declarations.view")
  @ApiOperation({ summary: "List cached KBTT reference catalog items" })
  listCatalog(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Param("kind") kind: string,
    @Query() query?: unknown,
  ) {
    const validKind = parseWithZod(kbttCatalogKindSchema, kind);
    const validQuery = parseWithZod(kbttCatalogQuerySchema, query ?? {});
    return this.service.listCatalog(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      validKind,
      validQuery,
    );
  }

  @Post("catalogs/sync")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @RequirePermission("hotel.kbtt.declarations.manage")
  @ApiOperation({
    summary: "Manually synchronize a reference catalog from provider into local cache by payload",
  })
  syncCatalogByBody(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Body() body?: unknown,
    @Query() query?: unknown,
  ) {
    const parsedBody = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    const parsedQuery = (query && typeof query === "object" ? query : {}) as Record<
      string,
      unknown
    >;
    const kind = (parsedBody.kind || parsedQuery.kind) as string;
    const validKind = parseWithZod(kbttCatalogKindSchema, kind);
    const provinceCode = (
      (parsedBody.provinceCode ||
        parsedBody.parentCode ||
        parsedBody.maTT ||
        parsedQuery.provinceCode ||
        parsedQuery.parentCode ||
        parsedQuery.maTT ||
        "") as string
    ).trim();
    return this.service.syncCatalog(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      validKind,
      { provinceCode: provinceCode || undefined },
    );
  }

  @Post("catalogs/:kind/sync")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiParam({
    name: "kind",
    enum: ["NATIONALITY", "PROVINCE", "WARD", "STAY_REASON", "DOCUMENT_TYPE", "RESIDENCE_PLACE"],
  })
  @RequirePermission("hotel.kbtt.declarations.manage")
  @ApiOperation({
    summary: "Manually synchronize a reference catalog from provider into local cache",
  })
  syncCatalog(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Param("kind") kind: string,
    @Body() body?: unknown,
    @Query() query?: unknown,
  ) {
    const validKind = parseWithZod(kbttCatalogKindSchema, kind);
    const parsedBody = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    const parsedQuery = (query && typeof query === "object" ? query : {}) as Record<
      string,
      unknown
    >;
    const provinceCode = (
      (parsedBody.provinceCode ||
        parsedBody.parentCode ||
        parsedBody.maTT ||
        parsedQuery.provinceCode ||
        parsedQuery.parentCode ||
        parsedQuery.maTT ||
        "") as string
    ).trim();
    return this.service.syncCatalog(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      validKind,
      { provinceCode: provinceCode || undefined },
    );
  }

  @Get("auto-submit/enabled")
  @Header("Cache-Control", "no-store")
  @RequirePermission([
    "hotel.kbtt.view",
    "hotel.kbtt.declarations.view",
    "hotel.kbtt.manage",
    "hotel.kbtt.declarations.manage",
  ])
  @ApiOperation({ summary: "Read the hotel automatic BCA delivery switch without contacting BCA" })
  @ApiOkResponse({
    schema: successEnvelopeSchema(
      {
        type: "object",
        additionalProperties: false,
        required: ["autoSubmitEnabled"],
        properties: { autoSubmitEnabled: { type: "boolean" } },
      },
      200,
      "Thành công",
    ),
  })
  getAutoSubmitEnabled(@Req() request: RequestWithRequiredUser, @Param("hotelId") hotelId: string) {
    return this.service.getAutoSubmitEnabled(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
    );
  }

  @Put("auto-submit/enabled")
  @Header("Cache-Control", "no-store")
  @RequirePermission(["hotel.kbtt.manage", "hotel.kbtt.declarations.manage"])
  @ApiOperation({
    summary: "Enable or pause hotel automatic BCA delivery without changing its schedule",
  })
  @ApiBody({
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["autoSubmitEnabled"],
      properties: { autoSubmitEnabled: { type: "boolean" } },
    },
  })
  @ApiOkResponse({
    schema: successEnvelopeSchema(
      {
        type: "object",
        additionalProperties: false,
        required: ["autoSubmitEnabled"],
        properties: { autoSubmitEnabled: { type: "boolean" } },
      },
      200,
      "Thành công",
    ),
  })
  updateAutoSubmitEnabled(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Body() body: unknown,
  ) {
    const config = parseWithZod(kbttAutoSubmitEnabledSchema, body);
    return this.service.updateAutoSubmitEnabled(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      config.autoSubmitEnabled,
    );
  }

  @Get("auto-submit")
  @RequirePermission("hotel.kbtt.manage")
  @ApiOperation({
    summary:
      "Get KBTT auto-submit fixed 12:00/21:00 (Asia/Ho_Chi_Minh) schedule configuration and recent runs",
  })
  getAutoSubmitConfig(@Req() request: RequestWithRequiredUser, @Param("hotelId") hotelId: string) {
    return this.service.getAutoSubmitConfig(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
    );
  }

  @Put("auto-submit")
  @RequirePermission("hotel.kbtt.manage")
  @ApiOperation({
    summary:
      "Update KBTT auto-submit enabled switch; custom autoSubmitTime is retired (fixed 12:00 and 21:00 Asia/Ho_Chi_Minh)",
  })
  @ApiBody({
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["autoSubmitEnabled"],
      properties: {
        autoSubmitEnabled: { type: "boolean" },
        autoSubmitTime: {
          type: "string",
          nullable: true,
          enum: [null],
          description: "Retired custom daily time; only null or omitted is accepted.",
        },
      },
    },
  })
  updateAutoSubmitConfig(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Body() body: unknown,
  ) {
    const validConfig = parseWithZod(kbttAutoSubmitConfigSchema, body);
    return this.service.updateAutoSubmitConfig(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      validConfig,
    );
  }

  @Post("auto-submit/test")
  @RequirePermission("hotel.kbtt.declarations.manage")
  @ApiOperation({
    summary: "Trigger a test execution of KBTT auto-submit (defaults to dryRun=true)",
  })
  testAutoSubmit(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Query() query: unknown,
  ) {
    const validQuery = parseWithZod(kbttAutoSubmitTestQuerySchema, query);
    return this.service.testAutoSubmit(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      validQuery.dryRun,
    );
  }

  @Post("auto-submit/telegram-test")
  @RequirePermission("hotel.kbtt.manage")
  @ApiOperation({ summary: "Deprecated compatibility endpoint; Telegram delivery is disabled" })
  testTelegram(@Req() request: RequestWithRequiredUser, @Param("hotelId") hotelId: string) {
    return this.service.testTelegram(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
    );
  }

  @Post("auto-submit/summary")
  @HttpCode(200)
  @RequirePermission("hotel.kbtt.declarations.manage")
  @ApiOperation({
    summary: "Deprecated compatibility endpoint; Telegram delivery is disabled",
  })
  sendAutoSubmitSummary(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Body() body: unknown,
  ) {
    const valid = parseWithZod(kbttBatchSubmitSummarySchema, body);
    return this.service.sendBatchSummary(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      valid,
    );
  }

  @Post("declarations/batch-summary")
  @HttpCode(200)
  @RequirePermission("hotel.kbtt.declarations.manage")
  @ApiOperation({
    summary: "Deprecated compatibility endpoint; Telegram delivery is disabled",
  })
  sendDeclarationsBatchSummary(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Body() body: unknown,
  ) {
    const valid = parseWithZod(kbttBatchSubmitSummarySchema, body);
    return this.service.sendBatchSummary(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      valid,
    );
  }

  @Post("auto-submit/schedule")
  @RequirePermission("hotel.kbtt.manage")
  @ApiOperation({ summary: "Schedule one KBTT auto-submit in 5 seconds" })
  scheduleAutoSubmit(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Body() body: unknown,
  ) {
    const valid = parseWithZod(kbttAutoSubmitScheduleSchema, body);
    return this.service.scheduleAutoSubmit(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      valid.mode === "dry-run",
    );
  }

  @Delete("auto-submit/schedule")
  @RequirePermission("hotel.kbtt.manage")
  @ApiOperation({ summary: "Cancel the pending one-shot KBTT auto-submit" })
  cancelScheduledAutoSubmit(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
  ) {
    return this.service.cancelScheduledAutoSubmit(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
    );
  }

  @Get("submission-config")
  @Header("Cache-Control", "no-store")
  @RequirePermission(["hotel.kbtt.view", "hotel.kbtt.manage"])
  @ApiOperation({ summary: "Get tenant-scoped BCA submission configuration and daily usage" })
  @ApiOkResponse({
    schema: successEnvelopeSchema(bcaSubmissionConfigOpenApiSchema, 200, "Thành công"),
  })
  getSubmissionConfig(@Req() request: RequestWithRequiredUser, @Param("hotelId") hotelId: string) {
    if (!this.bcaConfig) {
      throw new ServiceUnavailableException("Cấu hình gửi BCA chưa sẵn sàng.");
    }
    return this.bcaConfig.getConfig(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
    );
  }

  @Patch("submission-config")
  @RequireActiveRole([CANONICAL_OWNER_ROLE, "SUPER_ADMIN"])
  @Header("Cache-Control", "no-store")
  @RequirePermission("hotel.kbtt.manage")
  @ApiOperation({ summary: "Update tenant-scoped BCA submission configuration" })
  @ApiOkResponse({
    schema: successEnvelopeSchema(bcaSubmissionConfigOpenApiSchema, 200, "Thành công"),
  })
  patchSubmissionConfig(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Body() body: unknown,
  ) {
    if (!this.bcaConfig) {
      throw new ServiceUnavailableException("Cấu hình gửi BCA chưa sẵn sàng.");
    }
    const patch = parseWithZod(patchBcaSubmissionConfigSchema, body);
    const traceId = (request as unknown as { requestId?: string }).requestId;
    return this.bcaConfig.patchConfig(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      patch,
      traceId,
    );
  }

  @Get("submissions")
  @Header("Cache-Control", "no-store")
  @RequirePermission(["hotel.kbtt.view", "hotel.kbtt.declarations.view", "hotel.kbtt.manage"])
  @ApiOperation({ summary: "List tenant-scoped persistent BCA submission queue and history" })
  @ApiQuery({ name: "page", required: false, type: Number, minimum: 1 })
  @ApiQuery({ name: "limit", required: false, type: Number, minimum: 1, maximum: 100 })
  @ApiQuery({
    name: "status",
    required: false,
    enum: [
      "PENDING",
      "PROCESSING",
      "SUCCESS",
      "FAILED",
      "RETRY_WAIT",
      "MANUAL_REVIEW",
      "SKIPPED_EXEMPT",
    ],
  })
  @ApiQuery({ name: "warningCode", required: false, type: String })
  @ApiQuery({ name: "expiredOnly", required: false, enum: ["true", "false"] })
  @ApiQuery({ name: "fromDate", required: false, type: String, format: "date" })
  @ApiQuery({ name: "toDate", required: false, type: String, format: "date" })
  @ApiQuery({ name: "q", required: false, type: String })
  listSubmissions(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Query() query?: unknown,
  ) {
    if (!this.bcaConfig) {
      throw new ServiceUnavailableException("Cấu hình gửi BCA chưa sẵn sàng.");
    }
    const parsed = parseWithZod(listBcaSubmissionsQuerySchema, query ?? {});
    return this.bcaConfig.listSubmissions(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parsed,
    );
  }

  @Get("submissions/statistics")
  @Header("Cache-Control", "no-store")
  @RequirePermission(["hotel.kbtt.view", "hotel.kbtt.declarations.view", "hotel.kbtt.manage"])
  @ApiOperation({ summary: "Get daily usage, backlog counts, warnings, and worker statistics" })
  @ApiOkResponse({
    schema: successEnvelopeSchema(bcaSubmissionStatisticsOpenApiSchema, 200, "Thành công"),
  })
  getSubmissionStatistics(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
  ) {
    if (!this.bcaConfig) {
      throw new ServiceUnavailableException("Cấu hình gửi BCA chưa sẵn sàng.");
    }
    return this.bcaConfig.getStatistics(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
    );
  }

  @Get("submissions/:id")
  @Header("Cache-Control", "no-store")
  @ApiParam({ name: "id", type: String })
  @RequirePermission(["hotel.kbtt.view", "hotel.kbtt.declarations.view", "hotel.kbtt.manage"])
  @ApiOperation({ summary: "Get detailed BCA submission queue record with audit log timeline" })
  getSubmissionDetail(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Param("id") id: string,
  ) {
    if (!this.bcaConfig) {
      throw new ServiceUnavailableException("Cấu hình gửi BCA chưa sẵn sàng.");
    }
    return this.bcaConfig.getSubmissionDetail(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(bcaRecordIdParamSchema, id),
    );
  }

  @Post("submissions/:id/retry")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiParam({ name: "id", type: String })
  @RequirePermission(["hotel.kbtt.manage", "hotel.kbtt.declarations.manage"])
  @ApiOperation({ summary: "Re-queue or immediately retry an eligible BCA submission record" })
  retrySubmission(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Param("id") id: string,
    @Body() body?: unknown,
  ) {
    if (!this.bcaConfig) {
      throw new ServiceUnavailableException("Cấu hình gửi BCA chưa sẵn sàng.");
    }
    const input = parseWithZod(retryBcaSubmissionBodySchema, body ?? {});
    const traceId = (request as unknown as { requestId?: string }).requestId;
    return this.bcaConfig.retrySubmission(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(bcaRecordIdParamSchema, id),
      input,
      traceId,
    );
  }

  @Post("submissions/:id/reconcile")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiParam({ name: "id", type: String })
  @RequirePermission(["hotel.kbtt.manage", "hotel.kbtt.declarations.manage"])
  @ApiOperation({ summary: "Manually reconcile an expired or ambiguous BCA submission record" })
  reconcileSubmission(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    if (!this.bcaConfig) {
      throw new ServiceUnavailableException("Cấu hình gửi BCA chưa sẵn sàng.");
    }
    const input = parseWithZod(reconcileBcaSubmissionBodySchema, body);
    const traceId = (request as unknown as { requestId?: string }).requestId;
    return this.bcaConfig.reconcileSubmission(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(bcaRecordIdParamSchema, id),
      input,
      traceId,
    );
  }

  @Get("cccd-exceptions")
  @Header("Cache-Control", "no-store")
  @RequirePermission(["hotel.kbtt.view", "hotel.kbtt.manage"])
  @ApiOperation({ summary: "List tenant-scoped HMAC-hashed CCCD exemption records (masked only)" })
  @ApiQuery({ name: "page", required: false, type: Number, minimum: 1 })
  @ApiQuery({ name: "limit", required: false, type: Number, minimum: 1, maximum: 100 })
  @ApiQuery({
    name: "approvalStatus",
    required: false,
    enum: ["PENDING_APPROVAL", "APPROVED", "REJECTED", "REVOKED"],
  })
  listCccdExceptions(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Query() query?: unknown,
  ) {
    if (!this.bcaConfig) {
      throw new ServiceUnavailableException("Cấu hình gửi BCA chưa sẵn sàng.");
    }
    const parsed = parseWithZod(listBcaCccdExceptionsQuerySchema, query ?? {});
    return this.bcaConfig.listCccdExceptions(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parsed,
    );
  }

  @Post("cccd-exceptions")
  @RequireActiveRole([CANONICAL_OWNER_ROLE, "SUPER_ADMIN"])
  @Header("Cache-Control", "no-store")
  @RequirePermission("hotel.kbtt.manage")
  @ApiOperation({ summary: "Create an auditable, keyed-HMAC CCCD exemption record" })
  createCccdException(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Body() body: unknown,
  ) {
    if (!this.bcaConfig) {
      throw new ServiceUnavailableException("Cấu hình gửi BCA chưa sẵn sàng.");
    }
    const input = parseWithZod(createBcaCccdExceptionSchema, body);
    const traceId = (request as unknown as { requestId?: string }).requestId;
    return this.bcaConfig.createCccdException(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      input,
      traceId,
    );
  }

  @Patch("cccd-exceptions/:id/approval")
  @RequireActiveRole([CANONICAL_OWNER_ROLE, "SUPER_ADMIN"])
  @Header("Cache-Control", "no-store")
  @ApiParam({ name: "id", type: String })
  @RequirePermission("hotel.kbtt.manage")
  @ApiOperation({ summary: "Approve or reject a pending CCCD exemption record" })
  updateCccdExceptionApproval(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    if (!this.bcaConfig) {
      throw new ServiceUnavailableException("Cấu hình gửi BCA chưa sẵn sàng.");
    }
    const input = parseWithZod(updateBcaCccdExceptionApprovalSchema, body);
    const traceId = (request as unknown as { requestId?: string }).requestId;
    return this.bcaConfig.updateCccdExceptionApproval(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(bcaRecordIdParamSchema, id),
      input,
      traceId,
    );
  }

  @Delete("cccd-exceptions/:id")
  @RequireActiveRole([CANONICAL_OWNER_ROLE, "SUPER_ADMIN"])
  @Header("Cache-Control", "no-store")
  @ApiParam({ name: "id", type: String })
  @RequirePermission("hotel.kbtt.manage")
  @ApiOperation({ summary: "Soft-revoke a CCCD exemption record while preserving audit history" })
  revokeCccdException(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Param("id") id: string,
    @Body() body?: unknown,
  ) {
    if (!this.bcaConfig) {
      throw new ServiceUnavailableException("Cấu hình gửi BCA chưa sẵn sàng.");
    }
    const input = parseWithZod(revokeBcaCccdExceptionSchema, body ?? {});
    const traceId = (request as unknown as { requestId?: string }).requestId;
    return this.bcaConfig.revokeCccdException(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(bcaRecordIdParamSchema, id),
      input,
      traceId,
    );
  }

  @Post("dev/reset-declarations")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @RequirePermission("hotel.kbtt.declarations.manage")
  @ApiOperation({
    summary:
      "[DEV] Reset all hotel declarations to DRAFT and optionally generate new identity numbers",
  })
  devResetDeclarations(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Body() body?: unknown,
  ) {
    const valid = parseWithZod(kbttDevResetSchema, body ?? {});
    return this.service.devResetDeclarations(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      valid,
    );
  }

  @Post("dev/update-occupants")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @RequirePermission("hotel.kbtt.declarations.manage")
  @ApiOperation({
    summary:
      "[DEV] Intervene in DB to update occupant document numbers / details and optionally reset to DRAFT",
  })
  devUpdateOccupants(
    @Req() request: RequestWithRequiredUser,
    @Param("hotelId") hotelId: string,
    @Body() body: unknown,
  ) {
    const valid = parseWithZod(kbttDevUpdateOccupantsSchema, body);
    return this.service.devUpdateOccupants(
      request.user.userId,
      request.user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      valid.occupants,
    );
  }
}
