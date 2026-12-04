import {
  FRONTDESK_CAMERA_INTEGRATION,
  FRONTDESK_HN2N_CCCD_SCANNER,
  hasHotelFeature,
} from "@/features/hotel-features/hotel-features";

export function hasWorkstationFeature(
  enabledFeatures: readonly string[] | null | undefined,
): boolean {
  return (
    hasHotelFeature(enabledFeatures, FRONTDESK_HN2N_CCCD_SCANNER) ||
    hasHotelFeature(enabledFeatures, FRONTDESK_CAMERA_INTEGRATION)
  );
}
