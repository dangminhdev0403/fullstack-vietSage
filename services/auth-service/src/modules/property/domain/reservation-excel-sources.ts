import { BookingSourceCategory } from "@prisma/client";
import { normalizeHeaderKey } from "./report-excel-utils";

export const RESERVATION_EXCEL_SOURCE_LABELS: Record<BookingSourceCategory, string> = {
  DIRECT: "Tự đặt",
  OTA: "Kênh OTA",
  TRAVEL_AGENCY: "Đại lý du lịch",
  CORPORATE: "Doanh nghiệp",
  OTHER: "Khác",
};

// https://channex.io/integrations, OTA & booking channel directory (2026-12-23).
// Keep this available for historical imports without requiring a connected channel.
export const CHANNEX_RESERVATION_EXCEL_CHANNELS = [
  "Agoda",
  "Airbnb",
  "Ascend Travel",
  "Bed-and-Breakfast.it",
  "Bookd",
  "Bookeasy",
  "Booking.com",
  "Check24",
  "Crewdogs",
  "Ctoutvert / Secureholiday",
  "Despegar",
  "Didatravel",
  "eDreams",
  "Emerging Travel Group",
  "Expedia",
  "feratel",
  "Getaroom",
  "Glamping Hub",
  "Google Hotels & Vacation Rentals",
  "HeyTrip",
  "Hipcamp",
  "Hookusbookus",
  "Hopper",
  "Hopper Homes",
  "Hostelhop",
  "Hostelworld",
  "Hotel Tonight",
  "Hotel Trader",
  "Hotelbeds",
  "Hotelnetwork",
  "HotelREZ",
  "HotelSpecials",
  "Hotely.cz",
  "Hoterip",
  "HRS",
  "HRS Australia",
  "Hyperguest",
  "Inntopia",
  "Kizan Tourism",
  "KliknBook",
  "Klook",
  "LocalOTA",
  "MakeMyTrip",
  "MG Bedbank",
  "Ministry of Villas",
  "Mitchell Corp",
  "Moverii",
  "Mr & Mrs Smith",
  "Noclegi.pl",
  "Nocowanie.pl",
  "Nuitee",
  "OpenGDS.com",
  "OutReserve",
  "Pitchup",
  "PriceTravel",
  "Ratedock",
  "Reconline",
  "Resonline",
  "RevNGo.com",
  "Roibos",
  "Roombeast",
  "Spot2nite",
  "Szallas",
  "Tablet Michelin",
  "TBO Holidays",
  "Tiket",
  "TravelgateX",
  "Travelminit",
  "Traveloka",
  "Travia",
  "Trip Affiliates",
  "Trip.com",
  "VacanceSelect",
  "VRBO",
  "Waverick",
  "WebBeds",
  "Wink",
  "World2Meet (W2M)",
  "Yatra",
] as const;

const OTA_ALIASES = new Map([
  ["bdc", "Booking.com"],
  ["bookingcom", "Booking.com"],
  ["ago", "Agoda"],
  ["abb", "Airbnb"],
  ["exp", "Expedia"],
  ["ctrip", "Trip.com"],
  ["trk", "Traveloka"],
  ["vrb", "VRBO"],
]);

export type ReservationExcelPartner = {
  id: string;
  name: string;
  code: string;
  category: BookingSourceCategory;
};

export type ReservationExcelSource = {
  category: BookingSourceCategory;
  partner: ReservationExcelPartner | null;
  channel: string | null;
};

export function reservationExcelPartnerLabel(
  partner: Pick<ReservationExcelPartner, "name" | "code">,
) {
  return `${partner.name} [${partner.code}]`;
}

export function resolveReservationExcelSource(
  value: string,
  partners: ReservationExcelPartner[],
): ReservationExcelSource | undefined {
  const key = normalizeHeaderKey(value);
  const category =
    Object.values(BookingSourceCategory).find(
      (item) =>
        normalizeHeaderKey(item) === key ||
        normalizeHeaderKey(RESERVATION_EXCEL_SOURCE_LABELS[item]) === key,
    ) ??
    (key === "ta"
      ? BookingSourceCategory.TRAVEL_AGENCY
      : key === "truc tiep"
        ? BookingSourceCategory.DIRECT
        : undefined);
  if (category) {
    return {
      category,
      partner: null,
      channel: category === "DIRECT" ? RESERVATION_EXCEL_SOURCE_LABELS.DIRECT : null,
    };
  }
  const channel =
    CHANNEX_RESERVATION_EXCEL_CHANNELS.find((name) => normalizeHeaderKey(name) === key) ??
    OTA_ALIASES.get(key);
  if (channel) return { category: BookingSourceCategory.OTA, partner: null, channel };
  const suffix = /\[([^\]]+)\]$/.exec(value)?.[1];
  const code = (suffix ?? value).trim().toUpperCase();
  const byCode = partners.find((item) => item.code.toUpperCase() === code);
  if (byCode) return { category: byCode.category, partner: byCode, channel: null };
  const byName = partners.filter((item) => normalizeHeaderKey(item.name) === key);
  return byName.length === 1
    ? { category: byName[0].category, partner: byName[0], channel: null }
    : undefined;
}
