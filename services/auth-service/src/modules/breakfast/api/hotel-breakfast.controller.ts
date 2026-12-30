import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Req } from "@nestjs/common";
import { ApiBody, ApiOkResponse, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { parseWithZod } from "../../../common/validation/parse-with-zod";
import { ApiDescript } from "../../../shared/decorators/api-descript.decorator";
import { RequirePermission } from "../../../shared/decorators/require-permission.decorator";
import { SuccessMessage } from "../../../shared/decorators/success-message.decorator";
import type { AuthenticatedUser } from "../../../shared/security";
import { BreakfastService } from "../application/breakfast.service";
import { BreakfastGoogleSheetsService } from "../application/breakfast-google-sheets.service";
import {
  commitBreakfastGoogleSheetSchema,
  createBreakfastMenuItemSchema,
  hotelIdParamSchema,
  listBreakfastMenuQuerySchema,
  listBreakfastScheduleQuerySchema,
  menuItemIdParamSchema,
  breakfastBody,
  orderIdParamSchema,
  previewBreakfastGoogleSheetSchema,
  staffUpsertBreakfastOrderSchema,
  toggleBreakfastMenuAvailabilitySchema,
  updateBreakfastConfigSchema,
  updateBreakfastMenuItemSchema,
  updateBreakfastOrderStatusSchema,
  uploadBreakfastMediaSchema,
} from "../domain/schemas/breakfast.schema";

interface RequestWithUser extends Request {
  user: AuthenticatedUser;
}

@ApiTags("hotel-breakfast")
@Controller("hotels")
export class HotelBreakfastController {
  constructor(
    private readonly breakfastService: BreakfastService,
    private readonly breakfastGoogleSheetsService: BreakfastGoogleSheetsService,
  ) {}

  @SuccessMessage("Lấy cấu hình phục vụ bữa sáng thành công")
  @RequirePermission(["hotel.requests.view", "hotel.services.view", "hotel.stays.view"])
  @ApiDescript("Xem cấu hình phục vụ bữa sáng đặt trước")
  @ApiOkResponse({ description: "Cấu hình bữa sáng khách sạn" })
  @Get(":hotelId/breakfast/config")
  async getConfig(@Req() request: RequestWithUser, @Param("hotelId") hotelIdParam: string) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    return this.breakfastService.getHotelConfig(request.user.userId, request.user.roleId, hotelId);
  }

  @SuccessMessage("Cập nhật cấu hình phục vụ bữa sáng thành công")
  @RequirePermission(["hotel.services.manage", "hotel.requests.manage"])
  @ApiDescript("Cập nhật khung giờ và giờ chốt đặt bữa sáng")
  @ApiBody({ schema: breakfastBody(updateBreakfastConfigSchema) })
  @Put(":hotelId/breakfast/config")
  async updateConfig(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const dto = parseWithZod(updateBreakfastConfigSchema, body);
    return this.breakfastService.updateHotelConfig(
      request.user.userId,
      request.user.roleId,
      hotelId,
      dto,
    );
  }

  @SuccessMessage("Lấy thực đơn ăn sáng thành công")
  @RequirePermission(["hotel.requests.view", "hotel.services.view", "hotel.stays.view"])
  @ApiDescript("Xem danh sách món thực đơn ăn sáng")
  @Get(":hotelId/breakfast/menu")
  async listMenu(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Query() query: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const parsedQuery = parseWithZod(listBreakfastMenuQuerySchema, query);
    return this.breakfastService.listHotelMenu(
      request.user.userId,
      request.user.roleId,
      hotelId,
      parsedQuery,
    );
  }

  @SuccessMessage("Thêm món ăn sáng thành công")
  @RequirePermission(["hotel.services.manage", "hotel.requests.manage"])
  @ApiDescript("Tạo món mới trong thực đơn ăn sáng")
  @Post(":hotelId/breakfast/menu")
  async createMenuItem(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const dto = parseWithZod(createBreakfastMenuItemSchema, body);
    return this.breakfastService.createHotelMenuItem(
      request.user.userId,
      request.user.roleId,
      hotelId,
      dto,
    );
  }

  @SuccessMessage("Tải ảnh món ăn sáng thành công")
  @RequirePermission(["hotel.services.manage", "hotel.requests.manage"])
  @ApiDescript("Tải ảnh món ăn sáng lên lưu trữ cục bộ")
  @Post(":hotelId/breakfast/media")
  async uploadMenuMedia(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const dto = parseWithZod(uploadBreakfastMediaSchema, body);
    return this.breakfastService.uploadMenuMedia(
      request.user.userId,
      request.user.roleId,
      hotelId,
      dto,
    );
  }

  @SuccessMessage("Xem trước đồng bộ thực đơn sáng từ Google Sheets thành công")
  @RequirePermission(["hotel.services.manage", "hotel.requests.manage"])
  @ApiDescript("Xem trước đồng bộ thực đơn sáng từ Google Sheets")
  @Post(":hotelId/breakfast/google-sheets/preview")
  async previewGoogleSheets(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const dto = parseWithZod(previewBreakfastGoogleSheetSchema, body ?? {});
    return this.breakfastGoogleSheetsService.preview(
      request.user.userId,
      request.user.roleId,
      hotelId,
      dto,
    );
  }

  @SuccessMessage("Đồng bộ thực đơn sáng từ Google Sheets thành công")
  @RequirePermission(["hotel.services.manage", "hotel.requests.manage"])
  @ApiDescript("Áp dụng đồng bộ thực đơn sáng từ Google Sheets")
  @Post(":hotelId/breakfast/google-sheets/commit")
  async commitGoogleSheets(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const dto = parseWithZod(commitBreakfastGoogleSheetSchema, body ?? {});
    return this.breakfastGoogleSheetsService.commit(
      request.user.userId,
      request.user.roleId,
      hotelId,
      dto,
    );
  }

  @SuccessMessage("Cập nhật món ăn sáng thành công")
  @RequirePermission(["hotel.services.manage", "hotel.requests.manage"])
  @ApiDescript("Cập nhật món trong thực đơn ăn sáng")
  @Patch(":hotelId/breakfast/menu/:itemId")
  async updateMenuItem(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("itemId") itemIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const itemId = parseWithZod(menuItemIdParamSchema, itemIdParam);
    const dto = parseWithZod(updateBreakfastMenuItemSchema, body);
    return this.breakfastService.updateHotelMenuItem(
      request.user.userId,
      request.user.roleId,
      hotelId,
      itemId,
      dto,
    );
  }

  @SuccessMessage("Cập nhật trạng thái mở bán món thành công")
  @RequirePermission(["hotel.services.manage", "hotel.requests.manage", "hotel.requests.execute"])
  @ApiDescript("Bật hoặc tạm ngưng món ăn sáng trong ngày")
  @Patch(":hotelId/breakfast/menu/:itemId/availability")
  async toggleMenuItemAvailability(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("itemId") itemIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const itemId = parseWithZod(menuItemIdParamSchema, itemIdParam);
    const dto = parseWithZod(toggleBreakfastMenuAvailabilitySchema, body);
    return this.breakfastService.toggleHotelMenuItemAvailability(
      request.user.userId,
      request.user.roleId,
      hotelId,
      itemId,
      dto,
    );
  }

  @SuccessMessage("Xóa món ăn sáng thành công")
  @RequirePermission(["hotel.services.manage", "hotel.requests.manage"])
  @ApiDescript("Xóa món khỏi thực đơn ăn sáng")
  @Delete(":hotelId/breakfast/menu/:itemId")
  async deleteMenuItem(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("itemId") itemIdParam: string,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const itemId = parseWithZod(menuItemIdParamSchema, itemIdParam);
    return this.breakfastService.deleteHotelMenuItem(
      request.user.userId,
      request.user.roleId,
      hotelId,
      itemId,
    );
  }

  @SuccessMessage("Lấy lịch phục vụ bữa sáng và tổng hợp bếp thành công")
  @RequirePermission(["hotel.requests.view", "hotel.services.view", "hotel.stays.view"])
  @ApiDescript("Lịch ăn sáng, thời hạn từng ca, tổng món đã duyệt và phòng chưa đặt")
  @Get(":hotelId/breakfast/schedule")
  async getSchedule(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Query() query: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const parsedQuery = parseWithZod(listBreakfastScheduleQuerySchema, query);
    return this.breakfastService.getHotelSchedule(
      request.user.userId,
      request.user.roleId,
      hotelId,
      parsedQuery,
    );
  }

  @SuccessMessage("Lưu đơn đặt bữa sáng cho phòng thành công")
  @RequirePermission(["hotel.requests.manage", "hotel.requests.execute", "hotel.stays.manage"])
  @ApiDescript("Lễ tân đặt hộ hoặc cập nhật đơn bữa sáng cho phòng")
  @ApiBody({ schema: breakfastBody(staffUpsertBreakfastOrderSchema) })
  @Put(":hotelId/breakfast/orders")
  async upsertOrder(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const dto = parseWithZod(staffUpsertBreakfastOrderSchema, body);
    return this.breakfastService.staffUpsertOrder(
      request.user.userId,
      request.user.roleId,
      hotelId,
      dto,
    );
  }

  @SuccessMessage("Cập nhật trạng thái đơn bữa sáng thành công")
  @RequirePermission(["hotel.requests.manage", "hotel.requests.execute", "hotel.stays.manage"])
  @ApiDescript("Cập nhật trạng thái phục vụ đơn bữa sáng")
  @ApiBody({ schema: breakfastBody(updateBreakfastOrderStatusSchema) })
  @Patch(":hotelId/breakfast/orders/:orderId/status")
  async updateOrderStatus(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("orderId") orderIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const orderId = parseWithZod(orderIdParamSchema, orderIdParam);
    const dto = parseWithZod(updateBreakfastOrderStatusSchema, body);
    return this.breakfastService.updateOrderStatus(
      request.user.userId,
      request.user.roleId,
      hotelId,
      orderId,
      dto,
    );
  }
}
