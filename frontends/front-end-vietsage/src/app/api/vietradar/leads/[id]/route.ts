import { httpServer } from "@/core/http/http-server";
import {
  radarCommand,
  radarId,
} from "@/features/vietradar/schemas/radar-command";
import { withRadarSession } from "../_backend";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const id = radarId.safeParse((await params).id);
  const body = radarCommand.safeParse(
    await request.json().catch(() => undefined),
  );
  if (!id.success || !body.success) {
    return Response.json(
      { message: "Thông tin cập nhật không hợp lệ." },
      { status: 400 },
    );
  }
  return withRadarSession((accessToken) =>
    httpServer.patch(`/vietradar/leads/${id.data}`, body.data, { accessToken }),
  );
}
