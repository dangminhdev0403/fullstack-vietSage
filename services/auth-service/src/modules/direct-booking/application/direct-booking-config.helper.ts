import { NotFoundException } from "@nestjs/common";
import { Prisma, PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";

type PrismaExecutor = PrismaClient | Prisma.TransactionClient;

export function slugifyVietnamese(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
}

export function normalizePhoneDigits(phone: string | null | undefined): string {
  if (!phone) return "";
  return phone.replace(/\D/g, "");
}

export async function ensureDirectBookingConfig(txOrPrisma: PrismaExecutor, hotelId: string) {
  const existing = await txOrPrisma.hotelDirectBookingConfig.findUnique({
    where: { hotelId },
  });
  if (existing) {
    return existing;
  }

  const hotel = await txOrPrisma.hotel.findUnique({
    where: { id: hotelId },
    select: {
      id: true,
      name: true,
      code: true,
      province: true,
      area: true,
      status: true,
    },
  });
  if (!hotel) {
    throw new NotFoundException("HOTEL_NOT_FOUND");
  }

  const baseSlug =
    slugifyVietnamese(hotel.name) || slugifyVietnamese(hotel.code) || hotel.id.toLowerCase();
  const codeSuffix = slugifyVietnamese(hotel.code) || hotel.id.slice(-6).toLowerCase();

  let candidateSlug = baseSlug;
  const collision = await txOrPrisma.hotelDirectBookingConfig.findUnique({
    where: { slug: candidateSlug },
    select: { hotelId: true },
  });
  if (collision && collision.hotelId !== hotel.id) {
    candidateSlug = `${baseSlug.slice(0, 90)}-${codeSuffix}`;
    const secondCollision = await txOrPrisma.hotelDirectBookingConfig.findUnique({
      where: { slug: candidateSlug },
      select: { hotelId: true },
    });
    if (secondCollision && secondCollision.hotelId !== hotel.id) {
      candidateSlug = `${baseSlug.slice(0, 82)}-${randomBytes(3).toString("hex")}`;
    }
  }

  return txOrPrisma.hotelDirectBookingConfig.upsert({
    where: { hotelId: hotel.id },
    create: {
      hotelId: hotel.id,
      isPublished: false,
      slug: candidateSlug,
      displayName: hotel.name,
      city: hotel.province ?? null,
      address: hotel.area ?? null,
      starRating: 4.0,
      autoAssignRoom: false,
      paymentMode: "PAY_AT_HOTEL",
      maxRoomsPerBooking: 3,
    },
    update: {},
  });
}

export async function ensureHotelConfirmationTemplate(
  txOrPrisma: PrismaExecutor,
  hotelId: string,
  hotelName?: string,
) {
  const existing = await txOrPrisma.hotelConfirmationTemplate.findUnique({
    where: { hotelId },
  });
  if (existing) {
    return existing;
  }

  let resolvedName = hotelName;
  if (!resolvedName) {
    const hotel = await txOrPrisma.hotel.findUnique({
      where: { id: hotelId },
      select: { name: true },
    });
    if (!hotel) {
      throw new NotFoundException("HOTEL_NOT_FOUND");
    }
    resolvedName = hotel.name;
  }

  return txOrPrisma.hotelConfirmationTemplate.upsert({
    where: { hotelId },
    create: {
      hotelId,
      title: "PHIẾU XÁC NHẬN ĐẶT PHÒNG",
      subtitle: resolvedName,
      checkInPolicy:
        "Nhận phòng từ 14:00. Vui lòng xuất trình CMND/CCCD hoặc hộ chiếu khi nhận phòng.",
      checkOutPolicy: "Trả phòng trước 12:00.",
      paymentTerms: "Thanh toán 100% tại quầy lễ tân khi nhận phòng (VND).",
      showLogo: true,
      showPriceBreakdown: true,
    },
    update: {},
  });
}
