export const GUEST_AI_FLOATING_CHAT = "guest.ai_floating_chat" as const;
export const FRONTDESK_HN2N_CCCD_SCANNER =
  "frontdesk.hn2n_cccd_scanner" as const;
export const FRONTDESK_CAMERA_INTEGRATION =
  "frontdesk.camera_integration" as const;
export const HOTEL_CHANNEL_MANAGER = "hotel.channel_manager" as const;
export const HOTEL_BREAKFAST_ORDERING = "hotel.breakfast_ordering" as const;

export const CANONICAL_HOTEL_FEATURE_KEYS = [
  GUEST_AI_FLOATING_CHAT,
  FRONTDESK_HN2N_CCCD_SCANNER,
  FRONTDESK_CAMERA_INTEGRATION,
  HOTEL_CHANNEL_MANAGER,
  HOTEL_BREAKFAST_ORDERING,
] as const;

export type CanonicalHotelFeatureKey =
  (typeof CANONICAL_HOTEL_FEATURE_KEYS)[number];

export function isCanonicalHotelFeatureKey(
  featureKey: string,
): featureKey is CanonicalHotelFeatureKey {
  return (CANONICAL_HOTEL_FEATURE_KEYS as readonly string[]).includes(featureKey);
}

export function hasHotelFeature(
  enabledFeatures: readonly string[] | undefined | null,
  featureKey: CanonicalHotelFeatureKey,
): boolean {
  return Array.isArray(enabledFeatures) && enabledFeatures.includes(featureKey);
}
