export type AdminHotelReportsRange =
  | "today"
  | "yesterday"
  | "7d"
  | "30d"
  | "this_month";

export type AdminHotelReportDetailRange = "7d" | "14d" | "30d";

export type HotelActivityLevel = "busy" | "normal" | "quiet" | "inactive";

export type AdminHotelReportsActivityFilter = "all" | HotelActivityLevel;

export type AdminHotelReportsSortBy =
  | "occupancy"
  | "checkIns"
  | "checkOuts"
  | "name"
  | "lastActivity";

export type AdminHotelReportsSortDir = "asc" | "desc";

export interface AdminHotelReportsOverviewQuery {
  range?: AdminHotelReportsRange;
  from?: string;
  to?: string;
  search?: string;
  activityLevel?: AdminHotelReportsActivityFilter;
  sortBy?: AdminHotelReportsSortBy;
  sortDir?: AdminHotelReportsSortDir;
  page?: number;
  limit?: number;
}

export interface AdminHotelReportDetailQuery {
  range?: AdminHotelReportDetailRange;
  from?: string;
  to?: string;
}

export interface AdminHotelReportOverviewItem {
  hotelId: string;
  code: string;
  name: string;
  ownerName?: string | null;
  status: string;
  province: string | null;
  area: string | null;
  totalRooms: number;
  occupiedRooms: number;
  availableCleanRooms: number;
  processingRooms: number;
  maintenanceRooms: number;
  occupancyRate: number;
  checkInsCount: number;
  expectedArrivalsCount: number;
  checkOutsCount: number;
  expectedDeparturesCount: number;
  activityLevel: HotelActivityLevel;
  lastActivityAt: string | null;
  kbttAlertCount: number;
  otaErrorCount: number;
}

export interface AdminHotelReportsOverviewResponse {
  period: {
    range: string;
    from: string;
    to: string;
    timezone: string;
    generatedAt: string;
  };
  summary: {
    totalHotels: number;
    activeHotels: number;
    busyHotels: number;
    quietOrInactiveHotels: number;
    totalRooms: number;
    occupiedRooms: number;
    availableCleanRooms: number;
    averageOccupancyRate: number;
    totalCheckIns: number;
    expectedArrivals: number;
    totalCheckOuts: number;
    expectedDepartures: number;
    hotelsWithSystemAlerts: number;
  };
  items: AdminHotelReportOverviewItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface AdminHotelReportDetailResponse {
  hotel: {
    id: string;
    code: string;
    name: string;
    status: string;
    province: string | null;
    area: string | null;
    timezone: string;
  };
  period: {
    range: string;
    from: string;
    to: string;
    timezone: string;
    generatedAt: string;
  };
  todaySnapshot: {
    date: string;
    totalRooms: number;
    occupiedRooms: number;
    availableCleanRooms: number;
    reservedRooms: number;
    processingRooms: number;
    maintenanceRooms: number;
    occupancyRate: number;
    checkInsToday: number;
    expectedArrivalsToday: number;
    checkOutsToday: number;
    expectedDeparturesToday: number;
    cancelledInPeriod: number;
    noShowInPeriod: number;
    openGuestRequestsCount: number;
    activityLevel: HotelActivityLevel;
  };
  roomTypeBreakdown: Array<{
    roomTypeKey: string;
    roomTypeName: string;
    totalRooms: number;
    occupiedRooms: number;
    availableCleanRooms: number;
    maintenanceOrBlockedRooms: number;
    occupancyRate: number;
  }>;
  dailyTrend: Array<{
    date: string;
    occupiedRooms: number;
    occupancyRate: number;
    checkIns: number;
    checkOuts: number;
  }>;
  bookingSourceBreakdown: Array<{
    source: string;
    label: string;
    count: number;
    sharePercent: number;
  }>;
  systemHealth: {
    lastStaffActivityAt: string | null;
    kbtt: {
      connected: boolean;
      status: string;
      autoSubmitEnabled: boolean;
      lastCheckedAt: string | null;
      lastConnectedAt: string | null;
      lastErrorCode: string | null;
      lastErrorMessage: string | null;
      pendingCount: number;
      failedOrReviewCount: number;
      successCount: number;
    };
    ota: {
      totalConnections: number;
      activeConnections: number;
      errorConnections: number;
      lastSyncAt: string | null;
      channels: Array<{
        id: string;
        channelCode: string;
        title: string;
        status: string;
        lastSyncAt: string | null;
        lastSyncStatus: string | null;
        syncErrorMessage: string | null;
      }>;
    };
    guestOs: {
      openRequestsCount: number;
      pendingRequestsCount: number;
      acknowledgedRequestsCount: number;
    };
    enabledFeatures: string[];
  };
}
