import { Controller, Get, Header, Headers, Query, UnauthorizedException } from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { z } from "zod";
import { parseWithZod } from "../../../common/validation/parse-with-zod";
import { BiometricWorkstationsService } from "../../biometric-workstations/biometric-workstations-public";
import { GuestOsRepository } from "../infrastructure/repositories/guest-os.repository";

const alertCursorQuery = z
  .object({
    after: z.string().datetime({ offset: true }).optional(),
    afterId: z
      .string()
      .max(128)
      .regex(/^[A-Za-z0-9_-]*$/)
      .optional(),
  })
  .strict()
  .refine(({ after, afterId }) => (after === undefined) === (afterId === undefined), {
    message: "Cần gửi đồng thời thời điểm và mã vị trí đồng bộ",
  });

const alertCursorProperties = {
  createdAt: { type: "string", format: "date-time" },
  id: { type: "string" },
};
const PAGE_SIZE = 50;

@ApiTags("biometric-workstations")
@ApiBearerAuth("workstation")
@Controller("biometric-workstations")
export class StationServiceAlertsController {
  constructor(
    private readonly workstations: BiometricWorkstationsService,
    private readonly requests: GuestOsRepository,
  ) {}

  @Get("service-alerts")
  @Header("Cache-Control", "no-store, private")
  @ApiOperation({ summary: "Trạm lễ tân đồng bộ yêu cầu dịch vụ mới từ khách" })
  @ApiQuery({ name: "after", required: false, schema: { type: "string", format: "date-time" } })
  @ApiQuery({ name: "afterId", required: false, schema: { type: "string", maxLength: 128 } })
  @ApiBadRequestResponse({ description: "Vị trí đồng bộ không hợp lệ" })
  @ApiUnauthorizedResponse({ description: "Thông tin kết nối trạm không hợp lệ" })
  @ApiOkResponse({
    schema: {
      type: "object",
      required: ["alerts", "nextCursor"],
      properties: {
        alerts: {
          type: "array",
          items: {
            type: "object",
            required: ["id", "createdAt", "roomNumber", "urgent"],
            properties: {
              ...alertCursorProperties,
              roomNumber: { type: "string" },
              urgent: { type: "boolean" },
            },
          },
        },
        nextCursor: {
          type: "object",
          required: ["createdAt", "id"],
          properties: alertCursorProperties,
        },
      },
    },
  })
  async list(@Headers("authorization") authorization: string | undefined, @Query() query: unknown) {
    const token = /^Bearer\s+(\S+)$/i.exec(authorization?.trim() ?? "")?.[1];
    if (!token) throw new UnauthorizedException("Thiếu thông tin kết nối trạm");

    const hotelId = await this.workstations.requireActiveStationHotel(token);
    const { after, afterId } = parseWithZod(alertCursorQuery, query);
    if (after === undefined || afterId === undefined) {
      return { alerts: [], nextCursor: { createdAt: new Date().toISOString(), id: "" } };
    }

    const rows = await this.requests.listNewStationRequests(
      hotelId,
      new Date(after),
      afterId,
      PAGE_SIZE,
    );
    const alerts = rows.map(({ id, createdAt, room, priority }) => ({
      id,
      createdAt: createdAt.toISOString(),
      roomNumber: room.roomNumber,
      urgent: priority === "URGENT",
    }));
    const last = alerts.at(-1);
    return {
      alerts,
      nextCursor: last
        ? { createdAt: last.createdAt, id: last.id }
        : { createdAt: after, id: afterId },
    };
  }
}
