import { Body, Controller, Get, Param, Patch, Post, Req } from "@nestjs/common";
import { ApiParam, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { z } from "zod";
import { parseWithZod } from "../../../common/validation/parse-with-zod";
import { ApiDescript } from "../../../shared/decorators/api-descript.decorator";
import { RequirePermission } from "../../../shared/decorators/require-permission.decorator";
import { SuccessMessage } from "../../../shared/decorators/success-message.decorator";
import type { AuthenticatedUser } from "../../../shared/security";
import { hotelIdParamSchema } from "../../property/property-public";
import { HotelNotificationRoutesService } from "../application/hotel-notification-routes.service";

interface RequestWithUser extends Request {
  user: AuthenticatedUser;
}

const routeFieldsSchema = z
  .object({
    purpose: z.enum(["SERVICE_REQUEST", "KBTT_AUTO_SUBMIT", "CAMERA_EVENT"]).optional(),
    serviceCategoryId: z.string().trim().min(1).nullable().optional(),
    telegramChatId: z.string().trim().min(1).max(128),
    isActive: z.boolean().optional(),
  })
  .strict();

const routeBodySchema = routeFieldsSchema.superRefine((value, ctx) => {
  if (
    (value.purpose === "CAMERA_EVENT" || value.purpose === "KBTT_AUTO_SUBMIT") &&
    value.serviceCategoryId
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["serviceCategoryId"],
      message: "Kênh thông báo này không gắn theo danh mục dịch vụ",
    });
  }
  if (
    value.purpose === "CAMERA_EVENT" &&
    !/^(-?\d+|@[A-Za-z0-9_]{4,})$/.test(value.telegramChatId)
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["telegramChatId"],
      message: "Chat ID Telegram không hợp lệ",
    });
  }
});

const updateRouteBodySchema = routeFieldsSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field is required",
  })
  .superRefine((value, ctx) => {
    if (
      (value.purpose === "CAMERA_EVENT" || value.purpose === "KBTT_AUTO_SUBMIT") &&
      value.serviceCategoryId
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["serviceCategoryId"],
        message: "Kênh thông báo này không gắn theo danh mục dịch vụ",
      });
    }
    if (
      value.purpose === "CAMERA_EVENT" &&
      value.telegramChatId &&
      !/^(-?\d+|@[A-Za-z0-9_]{4,})$/.test(value.telegramChatId)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["telegramChatId"],
        message: "Chat ID Telegram không hợp lệ",
      });
    }
  });

@ApiTags("hotel-notification-routes")
@Controller("hotels")
export class HotelNotificationRoutesController {
  constructor(private readonly routesService: HotelNotificationRoutesService) {}

  @RequirePermission("hotel.notifications.view")
  @SuccessMessage("Lấy cấu hình Telegram thành công")
  @ApiDescript("Quản lý cấu hình Telegram")
  @ApiParam({ name: "hotelId", type: String })
  @Get(":hotelId/notification-routes")
  async list(@Req() request: RequestWithUser, @Param("hotelId") hotelIdParam: string) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    return this.routesService.list(request.user.userId, request.user.roleId, hotelId);
  }

  @RequirePermission("hotel.notifications.manage")
  @SuccessMessage("Tạo cấu hình Telegram thành công")
  @ApiDescript("Quản lý cấu hình Telegram")
  @ApiParam({ name: "hotelId", type: String })
  @Post(":hotelId/notification-routes")
  async create(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    return this.routesService.create(
      request.user.userId,
      request.user.roleId,
      hotelId,
      parseWithZod(routeBodySchema, body),
    );
  }

  @RequirePermission("hotel.notifications.manage")
  @SuccessMessage("Cập nhật cấu hình Telegram thành công")
  @ApiDescript("Quản lý cấu hình Telegram")
  @ApiParam({ name: "hotelId", type: String })
  @ApiParam({ name: "routeId", type: String })
  @Patch(":hotelId/notification-routes/:routeId")
  async update(
    @Req() request: RequestWithUser,
    @Param("hotelId") hotelIdParam: string,
    @Param("routeId") routeId: string,
    @Body() body: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    return this.routesService.update(
      request.user.userId,
      request.user.roleId,
      hotelId,
      routeId,
      parseWithZod(updateRouteBodySchema, body),
    );
  }
}
