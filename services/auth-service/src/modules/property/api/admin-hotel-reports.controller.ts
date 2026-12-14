import { Controller, Get, Param, Query } from "@nestjs/common";
import { ApiOkResponse, ApiParam, ApiQuery, ApiTags } from "@nestjs/swagger";
import { parseWithZod } from "../../../common/validation/parse-with-zod";
import { ApiDescript } from "../../../shared/decorators/api-descript.decorator";
import { RequirePermission } from "../../../shared/decorators/require-permission.decorator";
import { SuccessMessage } from "../../../shared/decorators/success-message.decorator";
import { AdminHotelReportsService } from "../application/admin-hotel-reports.service";
import {
  adminHotelReportDetailQuerySchema,
  adminHotelReportsOverviewQuerySchema,
} from "../domain/schemas/admin-hotel-reports.schema";
import { hotelIdParamSchema } from "../domain/schemas/shared.schema";

@ApiTags("admin-hotel-reports")
@Controller("admin/hotel-reports")
export class AdminHotelReportsController {
  constructor(
    private readonly adminHotelReportsService: AdminHotelReportsService,
  ) {}

  @SuccessMessage("Lấy báo cáo vận hành tổng hợp khách sạn thành công")
  @RequirePermission("platform.hotel-reports.view")
  @ApiDescript(
    "Báo cáo vận hành tổng hợp toàn bộ khách sạn cho Super Admin (chỉ đọc, ẩn danh, không hiển thị doanh thu)",
  )
  @ApiQuery({ name: "range", required: false, type: String })
  @ApiQuery({ name: "from", required: false, type: String })
  @ApiQuery({ name: "to", required: false, type: String })
  @ApiQuery({ name: "search", required: false, type: String })
  @ApiQuery({ name: "activityLevel", required: false, type: String })
  @ApiQuery({ name: "sortBy", required: false, type: String })
  @ApiQuery({ name: "sortDir", required: false, type: String })
  @ApiQuery({ name: "page", required: false, type: Number })
  @ApiQuery({ name: "limit", required: false, type: Number })
  @ApiOkResponse({ description: "Báo cáo vận hành tổng hợp các khách sạn" })
  @Get("overview")
  async getOverview(@Query() query: unknown) {
    const parsedQuery = parseWithZod(
      adminHotelReportsOverviewQuerySchema,
      query,
    );
    return this.adminHotelReportsService.getOverview(parsedQuery);
  }

  @SuccessMessage("Lấy báo cáo vận hành chi tiết khách sạn thành công")
  @RequirePermission("platform.hotel-reports.view")
  @ApiDescript(
    "Báo cáo vận hành chi tiết 1 khách sạn cho Super Admin (phân bổ hạng phòng, xu hướng, sức khỏe KBTT/OTA)",
  )
  @ApiParam({ name: "hotelId", type: String })
  @ApiQuery({ name: "range", required: false, type: String })
  @ApiQuery({ name: "from", required: false, type: String })
  @ApiQuery({ name: "to", required: false, type: String })
  @ApiOkResponse({ description: "Báo cáo vận hành chi tiết khách sạn" })
  @Get(":hotelId")
  async getHotelDetail(
    @Param("hotelId") hotelIdParam: string,
    @Query() query: unknown,
  ) {
    const hotelId = parseWithZod(hotelIdParamSchema, hotelIdParam);
    const parsedQuery = parseWithZod(adminHotelReportDetailQuerySchema, query);
    return this.adminHotelReportsService.getHotelDetail(hotelId, parsedQuery);
  }
}
