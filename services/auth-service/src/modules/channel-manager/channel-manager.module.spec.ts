import { ConflictException } from "@nestjs/common";
import { ChannexAriSyncTrigger } from "../../shared/events";
import { ChannelManagerModule } from "./channel-manager.module";
import { ChannexAriSyncService } from "./services/channex-ari-sync.service";
import { ChannexMappingReadinessService } from "./services/channex-mapping-readiness.service";

const flushImmediate = async () => {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
};

describe("ChannelManagerModule ChannexAriSyncTrigger handler", () => {
  it("skips availability sync without firing failureHook when hotel has no Channex property mapping", async () => {
    const pushAri = jest.fn();
    const resolveReadiness = jest.fn().mockResolvedValue({
      hotelId: "cms2nmcot1tcy01qm8237ogd1",
      propertyReady: false,
      propertyBlockers: ["PROPERTY_MAPPING_MISSING"],
      roomTypes: [],
      allReady: false,
    });
    const trigger = new ChannexAriSyncTrigger();
    const failureHook = jest.fn();
    trigger.registerFailureHook(failureHook);

    const mod = new ChannelManagerModule(
      { pushAri } as unknown as ChannexAriSyncService,
      { resolveReadiness } as unknown as ChannexMappingReadinessService,
      trigger,
    );
    mod.onModuleInit();

    trigger.triggerAvailabilitySync("cms2nmcot1tcy01qm8237ogd1", "2026-12-16", "2026-12-17");
    await flushImmediate();

    expect(resolveReadiness).toHaveBeenCalledWith("cms2nmcot1tcy01qm8237ogd1");
    expect(pushAri).not.toHaveBeenCalled();
    expect(failureHook).not.toHaveBeenCalled();
  });

  it("pushes only mapped room types when hotel is partially mapped to Channex", async () => {
    const pushAri = jest.fn().mockResolvedValue({ success: true });
    const resolveReadiness = jest.fn().mockResolvedValue({
      hotelId: "hotel-partial",
      propertyChannexId: "prop-1",
      propertyReady: true,
      propertyBlockers: [],
      roomTypes: [
        { roomType: "Deluxe", blockers: [], isReady: true },
        { roomType: "Dorm", blockers: ["ROOM_TYPE_MAPPING_MISSING"], isReady: false },
      ],
      allReady: false,
    });
    const trigger = new ChannexAriSyncTrigger();
    const failureHook = jest.fn();
    trigger.registerFailureHook(failureHook);

    const mod = new ChannelManagerModule(
      { pushAri } as unknown as ChannexAriSyncService,
      { resolveReadiness } as unknown as ChannexMappingReadinessService,
      trigger,
    );
    mod.onModuleInit();

    trigger.triggerAvailabilitySync("hotel-partial", "2026-12-16", "2026-12-17");
    await flushImmediate();

    expect(pushAri).toHaveBeenCalledTimes(1);
    expect(pushAri).toHaveBeenCalledWith("hotel-partial", {
      availabilityOnly: true,
      startDate: "2026-12-16",
      endDate: "2026-12-17",
      roomType: "Deluxe",
    });
    expect(failureHook).not.toHaveBeenCalled();
  });

  it("suppresses CHANNEX_MAPPING_REQUIRED ConflictException on race while still reporting real errors", async () => {
    const pushAri = jest
      .fn()
      .mockRejectedValueOnce(
        new ConflictException({
          code: "CHANNEX_MAPPING_REQUIRED",
          message: "Chưa có mapping",
        }),
      )
      .mockRejectedValueOnce(new Error("CHANNEX_503"));
    const resolveReadiness = jest.fn().mockResolvedValue({
      hotelId: "hotel-mapped",
      propertyChannexId: "prop-1",
      propertyReady: true,
      propertyBlockers: [],
      roomTypes: [{ roomType: "Deluxe", blockers: [], isReady: true }],
      allReady: true,
    });
    const trigger = new ChannexAriSyncTrigger();
    const failureHook = jest.fn();
    trigger.registerFailureHook(failureHook);

    const mod = new ChannelManagerModule(
      { pushAri } as unknown as ChannexAriSyncService,
      { resolveReadiness } as unknown as ChannexMappingReadinessService,
      trigger,
    );
    mod.onModuleInit();

    trigger.triggerAvailabilitySync("hotel-mapped", "2026-12-16", "2026-12-17");
    await flushImmediate();
    expect(failureHook).not.toHaveBeenCalled();

    trigger.triggerAvailabilitySync("hotel-mapped", "2026-12-16", "2026-12-17");
    await flushImmediate();
    expect(failureHook).toHaveBeenCalledTimes(1);
    expect(failureHook).toHaveBeenCalledWith(
      expect.objectContaining({
        hotelId: "hotel-mapped",
        errorCode: "CHANNEX_ARI_SYNC_FAILED",
      }),
    );
  });

  it("propagates specific failureCode from pushAri result into failureHook", async () => {
    const pushAri = jest.fn().mockResolvedValue({
      success: false,
      failureCode: "CHANNEX_ARI_READBACK_MISMATCH",
    });
    const resolveReadiness = jest.fn().mockResolvedValue({
      hotelId: "hotel-mapped",
      propertyChannexId: "prop-1",
      propertyReady: true,
      propertyBlockers: [],
      roomTypes: [{ roomType: "Deluxe", blockers: [], isReady: true }],
      allReady: true,
    });
    const trigger = new ChannexAriSyncTrigger();
    const failureHook = jest.fn();
    trigger.registerFailureHook(failureHook);

    const mod = new ChannelManagerModule(
      { pushAri } as unknown as ChannexAriSyncService,
      { resolveReadiness } as unknown as ChannexMappingReadinessService,
      trigger,
    );
    mod.onModuleInit();

    trigger.triggerAvailabilitySync("hotel-mapped", "2026-12-16", "2026-12-17");
    await flushImmediate();

    expect(failureHook).toHaveBeenCalledTimes(1);
    expect(failureHook).toHaveBeenCalledWith(
      expect.objectContaining({
        hotelId: "hotel-mapped",
        errorCode: "CHANNEX_ARI_READBACK_MISMATCH",
      }),
    );
  });
});
