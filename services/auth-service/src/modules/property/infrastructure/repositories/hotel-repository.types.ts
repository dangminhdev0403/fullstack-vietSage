import { GuestStayStatus, Prisma, RoomBlockKind, RoomStatus } from "@prisma/client";

export const hotelDetailInclude = {
  tenant: {
    select: {
      id: true,
      code: true,
      name: true,
    },
  },
} satisfies Prisma.HotelInclude;

export const roomListInclude = {
  qrCodes: {
    orderBy: {
      version: "desc",
    },
    take: 1,
  },
  guestStays: {
    where: {
      status: {
        in: [GuestStayStatus.ACTIVE, GuestStayStatus.CHECKED_IN, GuestStayStatus.CHECKOUT_PENDING],
      },
    },
    include: {
      occupants: {
        orderBy: {
          createdAt: "asc",
        },
      },
    },
    orderBy: {
      createdAt: "desc",
    },
    take: 1,
  },
  roomType: {
    select: {
      id: true,
      name: true,
      basePrice: true,
      maxOccupancy: true,
    },
  },
} satisfies Prisma.RoomInclude;

export type HotelDetailRow = Prisma.HotelGetPayload<{ include: typeof hotelDetailInclude }>;
export type RoomListRow = Prisma.RoomGetPayload<{ include: typeof roomListInclude }> & {
  activeGuestDeviceCount: number;
  projectedStay?: any;
  projectedReservation?: any;
  projectedBlock?: {
    id: string;
    hotelId?: string;
    roomId?: string;
    kind: RoomBlockKind | (string & {});
    startAt: Date;
    endAt: Date;
    reason?: string | null;
    createdByUserId?: string | null;
    createdAt?: Date;
    updatedAt?: Date;
  } | null;
  upcomingReservation?: any;
  projectedStatus?: RoomStatus;
  physicalStatus?: RoomStatus;
  statusConflictCode?: string | null;
  businessDate?: string | null;
  maxOccupancy?: number | null;
  zone?: string | null;
};

export const serviceItemInclude = {
  translations: true,
  category: {
    select: {
      id: true,
      name: true,
      description: true,
      status: true,
      defaultPrice: true,
      currency: true,
      translations: true,
    },
  },
} satisfies Prisma.HotelServiceItemInclude;

export type ServiceCatalogTranslationInput = Record<
  string,
  { name: string; description?: string | null } | undefined
>;

export type ServiceItemRow = Prisma.HotelServiceItemGetPayload<{
  include: typeof serviceItemInclude;
}>;
