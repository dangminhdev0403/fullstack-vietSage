export type CameraDirection = "IN" | "OUT" | "APPEARANCE" | "UNKNOWN";

export type CameraOccupancyStatus = "CHECKED_IN" | "NOT_CHECKED_IN" | "AREA";

export type CameraAssignment = "UNASSIGNED" | "AREA" | "ROOM";

export type CameraConnectionStatus =
  | "RUNNING"
  | "CONNECTING"
  | "STOPPED"
  | "ERROR"
  | "OFFLINE"
  | null;

export type CameraStats = {
  inTotal: number;
  outTotal: number;
  appearanceTotal: number;
  checkedInCount: number;
  notCheckedInCount: number;
  vacantEntryCount: number;
  roomEstimates: Array<{ roomNumber: string; estimatedPeople: number }>;
  areaCount: number;
  totalEvents: number;
  camerasCount: number;
  onlineCamerasCount: number;
  workstationBound: boolean;
  workstationOnline: boolean;
  lastUpdatedAt: string | null;
};

export type CameraEventRow = {
  id: string;
  eventId: string;
  cameraId: string;
  cameraName: string;
  occurredAt: string;
  direction: CameraDirection;
  delta: number;
  occupancyAtEvent: CameraOccupancyStatus;
  vacantEntry: boolean;
  roomNumber: string | null;
  guestName: string | null;
  reservationCode: string | null;
};

export type CameraSummaryResponse = {
  stats: CameraStats;
  events: CameraEventRow[];
  total: number;
  page: number;
  limit: number;
};

export type ConfiguredCamera = {
  id: string;
  code: string;
  name: string;
  zone: string | null;
  roomId: string | null;
  assignment?: CameraAssignment;
  connectionStatus?: CameraConnectionStatus;
  status: string;
  lastSeenAt: string | null;
  room?: {
    id: string;
    roomNumber: string;
    code: string;
  } | null;
};

export type CameraAssignmentItem = {
  cameraId: string;
  assignment: CameraAssignment;
  roomId: string | null;
};

export type AssignCameraRoomsPayload = {
  assignments: CameraAssignmentItem[];
};

export type AssignCameraRoomsResponse = {
  updated: number;
};

export type CameraEventsQuery = {
  from?: string;
  to?: string;
  roomId?: string;
  occupancyAtEvent?: CameraOccupancyStatus;
  eventOccupancy?: CameraOccupancyStatus;
  vacantEntryOnly?: boolean;
  q?: string;
  page?: number;
  limit?: number;
};

export type LiveSessionStatus =
  | "OFFERED"
  | "ANSWERED"
  | "FAILED"
  | "EXPIRED"
  | "CLOSED";

export type CameraLiveSessionResponse = {
  sessionId: string;
  cameraId: string;
  cameraCode: string;
  status: LiveSessionStatus;
  answerSdp?: string | null;
  errorCode?: "SOURCE_UNAVAILABLE" | "NEGOTIATION_FAILED" | null;
  expiresAt: string;
};

export type CameraPhotoTicketResponse = {
  ticket: string;
};

export type CameraPhotoFetchResult =
  | { status: "SUCCESS"; objectUrl: string }
  | { status: "NOT_FOUND"; message: string }
  | { status: "STATION_UNREACHABLE"; message: string }
  | { status: "DENIED"; message: string }
  | { status: "ERROR"; message: string };

export type CameraTelegramRouteResponse = {
  configured: boolean;
  routeId: string | null;
  telegramChatId: string | null;
  isActive: boolean;
};

