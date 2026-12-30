import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";

// prettier-ignore
// @ts-expect-error Node's strip-types runner requires the explicit TypeScript extension.
import { MANAGE_HOTEL_FEATURES_PERMISSION, canManageHotelFeatures } from "../types/admin-contract.ts";
// prettier-ignore
// @ts-expect-error Node's strip-types runner requires the explicit TypeScript extension.
import { CANONICAL_HOTEL_FEATURE_KEYS, FRONTDESK_CAMERA_INTEGRATION, FRONTDESK_HN2N_CCCD_SCANNER, GUEST_AI_FLOATING_CHAT, HOTEL_BREAKFAST_ORDERING, HOTEL_CHANNEL_MANAGER, isCanonicalHotelFeatureKey } from "../../hotel-features/hotel-features.ts";

test("hotel feature controls require the dedicated active-role capability", () => {
  assert.equal(
    MANAGE_HOTEL_FEATURES_PERMISSION,
    "platform.hotel-features.manage",
  );
  assert.equal(
    canManageHotelFeatures([MANAGE_HOTEL_FEATURES_PERMISSION]),
    true,
  );
  assert.equal(canManageHotelFeatures(["platform.hotels.manage"]), false);
  assert.equal(canManageHotelFeatures([]), false);
  assert.equal(canManageHotelFeatures(null), false);
});

test("canonical hotel feature keys include all 5 platform features including breakfast ordering", () => {
  assert.deepEqual(CANONICAL_HOTEL_FEATURE_KEYS, [
    GUEST_AI_FLOATING_CHAT,
    FRONTDESK_HN2N_CCCD_SCANNER,
    FRONTDESK_CAMERA_INTEGRATION,
    HOTEL_CHANNEL_MANAGER,
    HOTEL_BREAKFAST_ORDERING,
  ]);

  const featureKeySchema = z.enum(CANONICAL_HOTEL_FEATURE_KEYS);
  for (const key of CANONICAL_HOTEL_FEATURE_KEYS) {
    assert.equal(isCanonicalHotelFeatureKey(key), true);
    assert.equal(featureKeySchema.safeParse(key).success, true);
  }

  assert.equal(isCanonicalHotelFeatureKey("unknown.feature"), false);
  assert.equal(featureKeySchema.safeParse("unknown.feature").success, false);
});
