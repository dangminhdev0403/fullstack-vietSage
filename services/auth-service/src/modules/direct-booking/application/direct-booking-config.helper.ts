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
  const digits = phone.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("0084") && digits.length >= 12) {
    return `0${digits.slice(4)}`;
  }
  if (digits.startsWith("84") && digits.length >= 10 && digits.length <= 12) {
    return `0${digits.slice(2)}`;
  }
  return digits;
}

export function resolveCanonicalPhoneForStorage(phone: string): string {
  const canonical = normalizePhoneDigits(phone);
  return canonical.length >= 8 ? canonical : phone.trim();
}

export function normalizeRoomTypeKey(name: string | null | undefined): string {
  if (!name) return "";
  return name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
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
