import { Body, Controller, Get, Param, Patch, Query, Req } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from "@nestjs/swagger";
import { parseWithZod } from "../../../common/validation/parse-with-zod";
import { ApiDescript } from "../../../shared/decorators/api-descript.decorator";
import { RequireActiveRole } from "../../../shared/decorators/require-active-role.decorator";
import { RequirePermission } from "../../../shared/decorators/require-permission.decorator";
import type { RequestWithAuthenticatedUser } from "../../../shared/security";
import { VietRadarSalesService } from "../application/sales.service";
import {
  businessStatusFilterSchema,
  salesIdSchema,
  salesMutationSchema,
  salesQuerySchema,
  salesStatusSchema,
  salesUpdateStatusSchema,
} from "../domain/schemas/sales.schema";
import { VietRadarLeadDto, VietRadarLeadPageDto } from "./sales.dto";

@ApiTags("vietradar")
@ApiBearerAuth()
@RequireActiveRole("PLATFORM_SALES", "SUPER_ADMIN")
@Controller("vietradar/leads")
export class VietRadarSalesController {
  constructor(private readonly sales: VietRadarSalesService) {}

  @Get()
  @RequirePermission("platform.radar.view")
  @ApiDescript("Xem khách hàng tiềm năng VietRadar")
  @ApiOperation({ summary: "List VietRadar leads, newest first" })
  @ApiQuery({ name: "q", required: false, schema: { type: "string", maxLength: 120 } })
  @ApiQuery({ name: "market", required: false, schema: { type: "string", maxLength: 120 } })
  @ApiQuery({ name: "status", required: false, enum: salesStatusSchema.options })
  @ApiQuery({ name: "businessStatus", required: false, enum: businessStatusFilterSchema.options })
  @ApiQuery({ name: "firstSeenFrom", required: false, schema: { type: "string", format: "date" } })
  @ApiQuery({ name: "firstSeenTo", required: false, schema: { type: "string", format: "date" } })
  @ApiQuery({
    name: "batchId",
    required: false,
    schema: { type: "string", maxLength: 128, pattern: "^[A-Za-z0-9_-]+$" },
  })
  @ApiQuery({
    name: "page",
    required: false,
    schema: { type: "integer", minimum: 1, maximum: 1_000_000, default: 1 },
  })
  @ApiQuery({
    name: "limit",
    required: false,
    schema: { type: "integer", minimum: 1, maximum: 100, default: 25 },
  })
  @ApiOkResponse({ type: VietRadarLeadPageDto })
  listLeads(
    @Req() request: RequestWithAuthenticatedUser,
    @Query() query: unknown,
  ): Promise<VietRadarLeadPageDto> {
    return this.sales.list(request.user, parseWithZod(salesQuerySchema, query));
  }

  @Patch(":id")
  @RequirePermission("platform.radar.manage")
  @ApiDescript("Nhận và cập nhật khách hàng tiềm năng VietRadar")
  @ApiOperation({ summary: "Claim a new lead or update one assigned to the current user" })
  @ApiParam({ name: "id", schema: { type: "string", maxLength: 128, pattern: "^[A-Za-z0-9_-]+$" } })
  @ApiBody({
    schema: {
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["action"],
          properties: { action: { type: "string", enum: ["claim"] } },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["action", "status"],
          properties: {
            action: { type: "string", enum: ["update"] },
            status: { type: "string", enum: salesUpdateStatusSchema.options },
            notes: { type: "string", maxLength: 2000, nullable: true },
            nextFollowUpAt: { type: "string", format: "date-time", nullable: true },
          },
        },
      ],
    },
  })
  @ApiOkResponse({ type: VietRadarLeadDto })
  @ApiForbiddenResponse({ description: "Insufficient access or not the assignee" })
  @ApiNotFoundResponse({ description: "Lead does not exist" })
  @ApiConflictResponse({ description: "Lead is no longer available to claim" })
  changeLead(
    @Req() request: RequestWithAuthenticatedUser,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<VietRadarLeadDto> {
    return this.sales.change(
      request.user,
      parseWithZod(salesIdSchema, id),
      parseWithZod(salesMutationSchema, body),
    );
  }
}
