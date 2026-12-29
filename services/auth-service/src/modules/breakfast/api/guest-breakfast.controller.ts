import { Body, Controller, Get, Param, Patch, Put, Query, Req, UseGuards } from "@nestjs/common";
import { ApiOkResponse, ApiTags } from "@nestjs/swagger";
import { parseWithZod } from "../../../common/validation/parse-with-zod";
import { SuccessMessage } from "../../../shared/decorators/success-message.decorator";
import {
  GuestSessionGuard,
  type RequestWithGuestSession,
} from "../../guest-operations/infrastructure/guards/guest-session.guard";
import { BreakfastService } from "../application/breakfast.service";
import {
  guestBreakfastMenuQuerySchema,
  guestCancelBreakfastOrderSchema,
  guestUpsertBreakfastOrderSchema,
  orderIdParamSchema,
} from "../domain/schemas/breakfast.schema";

@ApiTags("guest-breakfast")
@UseGuards(GuestSessionGuard)
@Controller("guest/breakfast")
export class GuestBreakfastController {
  constructor(private readonly breakfastService: BreakfastService) {}

  @SuccessMessage("common.success")
  @ApiOkResponse({ description: "Lấy thực đơn ăn sáng và đơn đặt hiện tại của phòng" })
  @Get("menu")
  async getMenu(@Req() request: RequestWithGuestSession, @Query() query: unknown) {
    const parsedQuery = parseWithZod(guestBreakfastMenuQuerySchema, query);
    return this.breakfastService.getGuestBreakfastMenu(
      request.guestSession,
      parsedQuery,
      request,
    );
  }

  @SuccessMessage("common.success")
  @ApiOkResponse({ description: "Đặt hoặc cập nhật thực đơn ăn sáng cho ngày đã chọn" })
  @Put("orders")
  async upsertOrder(@Req() request: RequestWithGuestSession, @Body() body: unknown) {
    const dto = parseWithZod(guestUpsertBreakfastOrderSchema, body);
    return this.breakfastService.guestUpsertOrder(request.guestSession, dto);
  }

  @SuccessMessage("common.success")
  @ApiOkResponse({ description: "Hủy đơn đặt bữa sáng trước giờ chốt" })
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
