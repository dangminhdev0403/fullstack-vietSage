import { Body, Controller, Get, Param, Patch, Put, Query, Req, UseGuards } from "@nestjs/common";
import { ApiBody, ApiOkResponse, ApiTags } from "@nestjs/swagger";
import { parseWithZod } from "../../../common/validation/parse-with-zod";
import { SuccessMessage } from "../../../shared/decorators/success-message.decorator";
import {
  GuestSessionGuard,
  type RequestWithGuestSession,
} from "../../guest-operations/guest-operations-public";
import { BreakfastService } from "../application/breakfast.service";
import {
  guestBreakfastMenuQuerySchema,
  guestCancelBreakfastOrderSchema,
  guestUpsertBreakfastOrderSchema,
  breakfastBody,
  orderIdParamSchema,
} from "../domain/schemas/breakfast.schema";

@ApiTags("guest-breakfast")
@UseGuards(GuestSessionGuard)
@Controller("guest/breakfast")
export class GuestBreakfastController {
  constructor(private readonly breakfastService: BreakfastService) {}

  @SuccessMessage("common.success")
  @ApiOkResponse({
    description:
      "Lịch đặt theo giờ khách sạn, thời hạn từng ca, suất bao gồm và phiếu đặt hiện tại",
  })
  @Get("menu")
  async getMenu(@Req() request: RequestWithGuestSession, @Query() query: unknown) {
    const parsedQuery = parseWithZod(guestBreakfastMenuQuerySchema, query);
    return this.breakfastService.getGuestBreakfastMenu(request.guestSession, parsedQuery, request);
  }

  @SuccessMessage("common.success")
  @ApiOkResponse({ description: "Đặt hoặc cập nhật thực đơn ăn sáng cho ngày đã chọn" })
  @ApiBody({ schema: breakfastBody(guestUpsertBreakfastOrderSchema) })
  @Put("orders")
  async upsertOrder(@Req() request: RequestWithGuestSession, @Body() body: unknown) {
    const dto = parseWithZod(guestUpsertBreakfastOrderSchema, body);
    return this.breakfastService.guestUpsertOrder(request.guestSession, dto);
  }

  @SuccessMessage("common.success")
  @ApiOkResponse({ description: "Rút đơn chờ xác nhận trước giờ chốt của ca" })
  @ApiBody({ schema: breakfastBody(guestCancelBreakfastOrderSchema) })
  @Patch("orders/:orderId/cancel")
  async cancelOrder(
    @Req() request: RequestWithGuestSession,
    @Param("orderId") orderIdParam: string,
    @Body() body: unknown,
  ) {
    const orderId = parseWithZod(orderIdParamSchema, orderIdParam);
    const dto = parseWithZod(guestCancelBreakfastOrderSchema, body ?? {});
    return this.breakfastService.guestCancelOrder(request.guestSession, orderId, dto);
  }
}
