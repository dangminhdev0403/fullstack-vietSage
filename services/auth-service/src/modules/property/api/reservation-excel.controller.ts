import { Body, Controller, Get, HttpCode, Param, Post, Req } from "@nestjs/common";
import { ApiBody, ApiOkResponse, ApiParam, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { z } from "zod";
import { successEnvelopeSchema } from "../../../common/openapi/contract-schemas";
import { parseWithZod } from "../../../common/validation/parse-with-zod";
import { ApiDescript } from "../../../shared/decorators/api-descript.decorator";
import { RequireActiveRole } from "../../../shared/decorators/require-active-role.decorator";
import { RequirePermission } from "../../../shared/decorators/require-permission.decorator";
import type { AuthenticatedUser } from "../../../shared/security";
import { ReservationExcelService } from "../application/reservation-excel.service";
import {
  reservationExcelCommitSchema,
  reservationExcelFileSchema,
  reservationExcelPreviewSchema,
  reservationExcelResultSchema,
  reservationExcelTemplateSchema,
} from "../domain/schemas/reservation-excel.schema";
import { hotelIdParamSchema } from "../domain/schemas/shared.schema";

type RequestWithUser = Request & { user: AuthenticatedUser };

function schema(model: z.ZodType): Record<string, unknown> {
  return z.toJSONSchema(model, { target: "openapi-3.0" });
}

@ApiTags("hotels")
@ApiParam({ name: "hotelId", type: String })
@RequireActiveRole(["SUPER_ADMIN"])
@RequirePermission("platform.hotels.manage")
@Controller("hotels/:hotelId/reservations/excel")
export class ReservationExcelController {
  constructor(private readonly excel: ReservationExcelService) {}

  @ApiDescript("Tải mẫu Excel tạo và cập nhật đặt phòng")
  @ApiOkResponse({
    schema: successEnvelopeSchema(schema(reservationExcelTemplateSchema), 200, "Đã tạo file mẫu"),
  })
  @Get("template")
  async template(@Req() { user }: RequestWithUser, @Param("hotelId") hotelId: string) {
    return this.excel.template(user.userId, user.roleId, parseWithZod(hotelIdParamSchema, hotelId));
  }

  @ApiDescript("Xem trước những lượt đặt phòng cần tạo hoặc cập nhật từ Excel")
  @ApiBody({ schema: schema(reservationExcelFileSchema) })
  @ApiOkResponse({
    schema: successEnvelopeSchema(
      schema(reservationExcelPreviewSchema),
      200,
      "Đã kiểm tra file Excel",
    ),
  })
  @HttpCode(200)
  @Post("preview")
  async preview(
    @Req() { user }: RequestWithUser,
    @Param("hotelId") hotelId: string,
    @Body() body: unknown,
  ) {
    return this.excel.preview(
      user.userId,
      user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(reservationExcelFileSchema, body),
    );
  }

  @ApiDescript("Ghi lượt đặt phòng đã được xem trước từ Excel")
  @ApiBody({ schema: schema(reservationExcelCommitSchema) })
  @ApiOkResponse({
    schema: successEnvelopeSchema(schema(reservationExcelResultSchema), 200, "Đã ghi đặt phòng"),
  })
  @HttpCode(200)
  @Post("commit")
  async commit(
    @Req() { user }: RequestWithUser,
    @Param("hotelId") hotelId: string,
    @Body() body: unknown,
  ) {
    return this.excel.commit(
      user.userId,
      user.roleId,
      parseWithZod(hotelIdParamSchema, hotelId),
      parseWithZod(reservationExcelCommitSchema, body),
    );
  }
}
