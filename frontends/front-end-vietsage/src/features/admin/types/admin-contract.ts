import type { operations } from "@/generated/openapi/v1";

export type AdminPage<TItem> = {
  page: number;
  limit: number;
  total: number;
  items: TItem[];
};

export type TenantOwnerListQuery = NonNullable<
  operations["TenantOwnersController_listTenantOwners"]["parameters"]["query"]
>;
export type TenantOwnerPage = operations["TenantOwnersController_listTenantOwners"]["responses"][200]["content"]["application/json"]["data"];
export type TenantOwner = TenantOwnerPage["items"][number];
export type TenantOwnerCreateInput = operations["TenantOwnersController_createTenantOwner"]["requestBody"]["content"]["application/json"];
export type TenantOwnerUpdateInput = operations["TenantOwnersController_updateTenantOwner"]["requestBody"]["content"]["application/json"];

export type TenantSummary = TenantOwner["tenant"];
export type TenantOption = { id: string; code: string; name: string };

export type HotelListQuery = {
  q?: string;
  limit?: number;
  page?: number;
  tenantId?: string;
};

export type Hotel = {
  id: string;
  tenantId: string;
  code?: string | null;
  name: string;
  timezone?: string | null;
  status?: string | null;
  province?: string | null;
  area?: string | null;
  hotlinePhone?: string | null;
  brandSettings?: Record<string, unknown> | null;
  googleSheetId?: string | null;
  googleMapsUrl?: string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
  locationAccuracyMeters?: number | null;
  locationSource?: "DEVICE_GEOLOCATION" | "GOOGLE_MAPS_URL" | "MANUAL" | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  tenant?: TenantSummary | null;
};

export type CreateHotelInput = {
  tenantId?: string;
  name: string;
  timezone?: string;
  brandSettings?: Record<string, unknown>;
  googleSheetUrl?: string;
};

export type UpdateHotelInput = {
  name?: string;
  timezone?: string;
  brandSettings?: Record<string, unknown> | null;
  status?: "ACTIVE" | "DISABLED";
  province?: string | null;
  area?: string | null;
  hotlinePhone?: string | null;
  googleSheetUrl?: string | null;
  googleMapsUrl?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  locationAccuracyMeters?: number | null;
  locationSource?: "DEVICE_GEOLOCATION" | "GOOGLE_MAPS_URL" | "MANUAL" | null;
};

export type HotelsPage = AdminPage<Hotel>;

export const MANAGE_HOTEL_FEATURES_PERMISSION =
  "platform.hotel-features.manage";

type HotelFeaturesOperation = operations["HotelsController_getHotelFeatures"];
type SetHotelFeatureOperation =
  operations["HotelsController_setHotelFeatureStatus"];

export type HotelFeatureItem =
  HotelFeaturesOperation["responses"][200]["content"]["application/json"]["data"][number];
export type HotelFeatureStatus = HotelFeatureItem["status"];
export type UpdateHotelFeatureStatusPayload =
  SetHotelFeatureOperation["requestBody"]["content"]["application/json"];

export function canManageHotelFeatures(
  permissions: readonly string[] | undefined | null,
): boolean {
  if (!Array.isArray(permissions)) return false;
  return permissions.includes(MANAGE_HOTEL_FEATURES_PERMISSION);
}

export type HotelResetBackup = {
  canRestore: boolean;
  id: string;
  createdAt: string;
  expiresAt: string;
  restoredAt: string | null;
  rowCount: number;
};

export type HotelResetAction =
  | { action: "reset" }
  | { action: "restore" | "delete"; backupId: string };
