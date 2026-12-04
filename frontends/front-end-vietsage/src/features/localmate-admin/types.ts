export type LocalMateStatus = "PENDING" | "QUALIFIED" | "SUSPENDED";

export type LocalMateDirectoryPage<T> = { items: T[]; total: number; page: number; limit: number };
export type LocalMateDirectoryQuery = { page: number; limit: number; search?: string };
export type LocalMateGuideDirectoryQuery = LocalMateDirectoryQuery & { status?: LocalMateStatus; position?: string };
export type LocalMateTourDirectoryQuery = LocalMateDirectoryQuery & {
  provinceCodes?: string;
  scope?: LocalMateTourScope;
  duration?: string;
};
export type LocalMateGuideDirectoryStats = { total: number; qualified: number; pending: number; telegramConnected: number };
export type LocalMateTourDirectoryStats = { total: number; provinceCounts: Record<string, number>; durations: string[]; withCoordinates: number };
export type LocalMateGuideSummary = Pick<LocalMateGuide, "id" | "fullName" | "status" | "languages" | "operatingRegions" | "dailyRateVnd">;
export type LocalMateTourSummary = Pick<LocalMateTourKnowledge, "id" | "title" | "provinceCode" | "province" | "tourScope" | "duration">;

export type LocalMatePosition = "GUIDE" | "COORDINATOR" | "LEADER";

export type LocalMateTelegramBindingInfo = {
  id: string;
  telegramUserId: string;
  telegramChatId: string;
  pairedAt: string;
  revokedAt: string | null;
  blockedAt: string | null;
};

export type LocalMateGuide = {
  id: string;
  userId?: string | null;
  tenantId?: string | null;
  guideCode: string;
  fullName: string;
  phone: string;
  email: string | null;
  avatarUrl: string;
  status: LocalMateStatus;
  position?: string;
  languages: string[];
  operatingRegions: string[];
  specialties: string[];
  bio: string | null;
  serviceLatitude: number | null;
  serviceLongitude: number | null;
  dailyRateVnd: number;
  rating: number;
  totalReviews: number;
  createdAt: string;
  updatedAt: string;
  user?: {
    id: string;
    email: string;
    fullName: string;
    status: string;
  } | null;
  telegramBinding?: LocalMateTelegramBindingInfo | null;
};

export type CreateLocalMateGuideInput = {
  guideCode?: string;
  fullName: string;
  phone: string;
  email?: string;
  avatarUrl: string;
  status?: LocalMateStatus;
  position?: string;
  userId?: string;
  tenantId?: string;
  languages: string[];
  operatingRegions: string[];
  specialties?: string[];
  bio?: string;
  serviceLatitude?: number | null;
  serviceLongitude?: number | null;
  dailyRateVnd?: number;
};

export type CreatedLocalMateGuide = LocalMateGuide & {
  temporaryPassword?: string;
};

export type UpdateLocalMateGuideInput = Partial<CreateLocalMateGuideInput>;

export type LocalMateTourScope = "LOCAL" | "REGIONAL_DAYTRIP" | "INTERPROVINCIAL";

export type LocalMateTourKnowledge = {
  id: string;
  tourCode: string;
  title: string;
  provinceCode?: string;
  province?: string;
  tourScope?: LocalMateTourScope;
  duration: string;
  highlights: string[];
  content: string;
  sourceFileName: string | null;
  latitude: number | null;
  longitude: number | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateLocalMateTourInput = {
  tourCode?: string;
  title: string;
  provinceCode?: string;
  province?: string;
  tourScope?: LocalMateTourScope;
  duration: string;
  highlights?: string[];
  content: string;
  latitude?: number | null;
  longitude?: number | null;
};

export type UpdateLocalMateTourInput = Partial<CreateLocalMateTourInput>;

export type MatchLocalMateAiInput = {
  destination?: string;
  language?: string;
  preferences?: string[];
  durationDays?: number;
  limit?: number;
};

export type MatchedLocalMateItem = {
  guideCode: string;
  fullName: string;
  avatarUrl: string;
  languages: string[];
  operatingRegions: string[];
  specialties: string[];
  dailyRateVnd: number;
  rating: number;
  totalReviews: number;
  matchScore: number;
  matchReason: string;
};

export type MatchedAiTourItem = {
  tourCode: string;
  title: string;
  duration: string;
  highlights: string[];
};

export type MatchAiResponse = {
  matchedCount: number;
  topLocalMates: MatchedLocalMateItem[];
  suggestedTours: MatchedAiTourItem[];
};

export type LocalMatePricingConfig = {
  localMatePlatformFeeRate: number | string;
};

export type UpdateLocalMatePricingConfigInput = {
  localMatePlatformFeeRate: number;
};

export type LocalMateAdminData = {
  guides: LocalMateGuide[];
  tours: LocalMateTourKnowledge[];
  totalGuides: number;
  pricingConfig?: LocalMatePricingConfig;
};

export type LocalMateOrder = {
  id: string;
  orderNumber: string;
  serviceNameSnapshot: string;
  status: string;
  requestedStartAt: string | null;
  partySize: number | null;
  totalAmount: number | string;
  currency: string;
  guestNote: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  tripSnapshot?: {
    itineraryMilestones?: string[];
    duration?: string;
    highlights?: string[];
    [key: string]: unknown;
  } | null;
  payment?: {
    id: string;
    status: string;
    currency: string;
    tourTotalAmount: number | string;
    platformFeeAmount?: number | string;
    guideRemainingAmount: number | string;
    paidAt: string | null;
  } | null;
  stay?: {
    guestDisplayName: string;
    guestPhone: string | null;
    room?: {
      roomNumber: string;
    } | null;
  } | null;
  publicSession?: {
    guestDisplayName: string | null;
    guestPhone: string | null;
    location: string;
  } | null;
  hotel?: {
    name: string;
  } | null;
};

