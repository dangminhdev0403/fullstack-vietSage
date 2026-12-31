import { ConflictException } from "@nestjs/common";
import { BreakfastOrderStatus, type Prisma } from "@prisma/client";
import { toYmd } from "../../common/time/vietnam-temporal";

const openStatuses = [
  BreakfastOrderStatus.SUBMITTED,
  BreakfastOrderStatus.CONFIRMED,
  BreakfastOrderStatus.PREPARING,
];

export function moveOpenBreakfastOrders(
  tx: Prisma.TransactionClient,
  hotelId: string,
  stayId: string,
  roomId: string,
) {
  return tx.guestBreakfastOrder.updateMany({
    where: { hotelId, stayId, status: { in: openStatuses } },
    data: { roomId },
  });
}

// The earliest open order determines whether checkout needs a staff decision.
// Select it on the existing stay (or hotel with a stay filter) inside the caller's transaction.
export function firstOpenBreakfast(hotelId: string, stayId?: string) {
  return {
    where: { hotelId, ...(stayId !== undefined ? { stayId } : {}), status: { in: openStatuses } },
    orderBy: { serviceDate: "asc" },
    take: 1,
    select: { serviceDate: true, servingSlot: true, hotel: { select: { timezone: true } } },
  } satisfies Prisma.GuestBreakfastOrderFindManyArgs;
}

type BreakfastForCheckout = Prisma.GuestBreakfastOrderGetPayload<
  ReturnType<typeof firstOpenBreakfast>
>;

export function breakfastCheckoutNotice(first?: BreakfastForCheckout, now = new Date()) {
  if (!first) return null;
  return {
    serviceDate: first.serviceDate,
    servingSlot: first.servingSlot,
    requiresResolution: first.serviceDate <= toYmd(now, first.hotel.timezone),
  };
}

export async function reconcileBreakfastCheckout(
  tx: Prisma.TransactionClient,
  input: { hotelId: string; stayId: string; actorUserId?: string },
  first?: BreakfastForCheckout,
) {
  // Use actual hotel time. A backdated checkout must never discard a meal that could be served.
  const now = new Date();
  const notice = breakfastCheckoutNotice(first, now);
  if (!notice) return;
  if (notice.requiresResolution) {
    const date = notice.serviceDate.split("-").reverse().join("/");
    throw new ConflictException(
      `Bữa sáng ngày ${date}, khung ${notice.servingSlot} chưa được xử lý. Vui lòng cập nhật kết quả trong mục Bữa sáng trước khi trả phòng.`,
    );
  }
  await tx.guestBreakfastOrder.updateMany({
    where: {
      hotelId: input.hotelId,
      stayId: input.stayId,
      status: { in: openStatuses },
      serviceDate: { gte: notice.serviceDate },
    },
    data: {
      status: BreakfastOrderStatus.CANCELLED,
      cancelReason: "Khách trả phòng trước ngày dùng bữa",
      cancelledAt: now,
      withdrawnAt: now,
      updatedByUserId: input.actorUserId ?? null,
    },
  });
}
