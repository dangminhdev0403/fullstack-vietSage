import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { CameraLiveSessionStore } from "../application/camera-live-session.store";

describe("CameraLiveSessionStore", () => {
  let store: CameraLiveSessionStore;
  const HOTEL_ID = "hotel-1";
  const WORKSTATION_ID = "station-1";
  const CAMERA_ID = "cam-1";
  const CAMERA_CODE = "cam_phone";
  const OFFER_SDP = "v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n";
  const ANSWER_SDP = "v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=sendonly\r\n";

  beforeEach(() => {
    store = new CameraLiveSessionStore();
  });

  it("creates a session with OFFERED status and default 45s TTL", () => {
    const now = new Date("2026-11-30T10:00:00.000Z");
    const session = store.createSession(
      {
        hotelId: HOTEL_ID,
        workstationId: WORKSTATION_ID,
        cameraId: CAMERA_ID,
        cameraCode: CAMERA_CODE,
        offerSdp: OFFER_SDP,
      },
      now,
    );

    expect(session.sessionId).toBeDefined();
    expect(session.status).toBe("OFFERED");
    expect(session.expiresAt.getTime()).toBe(now.getTime() + 45_000);

    const retrieved = store.getSession(session.sessionId, now);
    expect(retrieved).not.toBeNull();
    expect(retrieved?.sessionId).toBe(session.sessionId);
  });

  it("supersedes previous session on the same camera", () => {
    const now = new Date("2026-11-30T10:00:00.000Z");
    const session1 = store.createSession(
      {
        hotelId: HOTEL_ID,
        workstationId: WORKSTATION_ID,
        cameraId: CAMERA_ID,
        cameraCode: CAMERA_CODE,
        offerSdp: OFFER_SDP,
      },
      now,
    );

    const session2 = store.createSession(
      {
        hotelId: HOTEL_ID,
        workstationId: WORKSTATION_ID,
        cameraId: CAMERA_ID,
        cameraCode: CAMERA_CODE,
        offerSdp: OFFER_SDP,
      },
      now,
    );

    expect(store.getSession(session1.sessionId, now)?.status).toBe("CLOSED");
    expect(store.getSession(session2.sessionId, now)?.status).toBe("OFFERED");
  });

  it("filters live sessions by station and excludes expired or closed sessions", () => {
    const now = new Date("2026-11-30T10:00:00.000Z");
    const session = store.createSession(
      {
        hotelId: HOTEL_ID,
        workstationId: WORKSTATION_ID,
        cameraId: CAMERA_ID,
        cameraCode: CAMERA_CODE,
        offerSdp: OFFER_SDP,
      },
      now,
    );

    // Matching station sees it
    const active = store.getSessionsForWorkstation(WORKSTATION_ID, HOTEL_ID, now);
    expect(active).toHaveLength(1);
    expect(active[0].sessionId).toBe(session.sessionId);

    // Other station does not see it
    expect(store.getSessionsForWorkstation("station-2", HOTEL_ID, now)).toHaveLength(0);

    // Past expiry does not see it
    const later = new Date(now.getTime() + 50_000);
    expect(store.getSessionsForWorkstation(WORKSTATION_ID, HOTEL_ID, later)).toHaveLength(0);
  });

  it("accepts answer SDP and handles duplicate answers idempotently", () => {
    const now = new Date("2026-11-30T10:00:00.000Z");
    const session = store.createSession(
      {
        hotelId: HOTEL_ID,
        workstationId: WORKSTATION_ID,
        cameraId: CAMERA_ID,
        cameraCode: CAMERA_CODE,
        offerSdp: OFFER_SDP,
      },
      now,
    );

    const result = store.submitAnswer(
      session.sessionId,
      WORKSTATION_ID,
      HOTEL_ID,
      { answerSdp: ANSWER_SDP },
      now,
    );
    expect(result.success).toBe(true);

    const updated = store.getSession(session.sessionId, now);
    expect(updated?.status).toBe("ANSWERED");
    expect(updated?.answerSdp).toBe(ANSWER_SDP);

    // Duplicate submission
    const dup = store.submitAnswer(
      session.sessionId,
      WORKSTATION_ID,
      HOTEL_ID,
      { answerSdp: ANSWER_SDP },
      now,
    );
    expect(dup.success).toBe(true);
    expect(dup.duplicate).toBe(true);

    expect(() =>
      store.submitAnswer(
        session.sessionId,
        WORKSTATION_ID,
        HOTEL_ID,
        { errorCode: "NEGOTIATION_FAILED" },
        now,
      ),
    ).toThrow(BadRequestException);
    expect(store.getSession(session.sessionId, now)?.answerSdp).toBe(ANSWER_SDP);
  });

  it("prunes an expired offer even when nobody reads it", () => {
    const now = new Date("2026-11-30T10:00:00.000Z");
    const session = store.createSession(
      {
        hotelId: HOTEL_ID,
        workstationId: WORKSTATION_ID,
        cameraId: CAMERA_ID,
        cameraCode: CAMERA_CODE,
        offerSdp: OFFER_SDP,
      },
      now,
    );

    const later = new Date(now.getTime() + 6 * 60_000);
    expect(store.cleanupExpired(later)).toBe(1);
    expect(store.getSession(session.sessionId, later)).toBeNull();
  });

  it("rejects answer from invalid workstation or expired session", () => {
    const now = new Date("2026-11-30T10:00:00.000Z");
    const session = store.createSession(
      {
        hotelId: HOTEL_ID,
        workstationId: WORKSTATION_ID,
        cameraId: CAMERA_ID,
        cameraCode: CAMERA_CODE,
        offerSdp: OFFER_SDP,
      },
      now,
    );

    // Wrong workstation
    expect(() =>
      store.submitAnswer(
        session.sessionId,
        "wrong-station",
        HOTEL_ID,
        { answerSdp: ANSWER_SDP },
        now,
      ),
    ).toThrow(ForbiddenException);

    // Non-existent session
    expect(() =>
      store.submitAnswer("non-existent", WORKSTATION_ID, HOTEL_ID, { answerSdp: ANSWER_SDP }, now),
    ).toThrow(NotFoundException);

    // Expired session
    const later = new Date(now.getTime() + 60_000);
    expect(() =>
      store.submitAnswer(
        session.sessionId,
        WORKSTATION_ID,
        HOTEL_ID,
        { answerSdp: ANSWER_SDP },
        later,
      ),
    ).toThrow(BadRequestException);
  });

  it("renews lease up to maximum lifetime cap", () => {
    const now = new Date("2026-11-30T10:00:00.000Z");
    const session = store.createSession(
      {
        hotelId: HOTEL_ID,
        workstationId: WORKSTATION_ID,
        cameraId: CAMERA_ID,
        cameraCode: CAMERA_CODE,
        offerSdp: OFFER_SDP,
      },
      now,
    );

    const renewTime = new Date(now.getTime() + 20_000);
    const renewed = store.renewSession(session.sessionId, HOTEL_ID, 45_000, renewTime);
    expect(renewed.expiresAt.getTime()).toBe(renewTime.getTime() + 45_000);

    // Continuous renewals near 15 minutes max lifetime cap
    session.expiresAt = new Date(now.getTime() + 14 * 60_000 + 55_000);
    const nearMax = new Date(now.getTime() + 14 * 60_000 + 50_000);
    const capped = store.renewSession(session.sessionId, HOTEL_ID, 45_000, nearMax);
    expect(capped.expiresAt.getTime()).toBe(now.getTime() + 15 * 60_000);
  });

  it("closes session properly", () => {
    const now = new Date("2026-11-30T10:00:00.000Z");
    const session = store.createSession(
      {
        hotelId: HOTEL_ID,
        workstationId: WORKSTATION_ID,
        cameraId: CAMERA_ID,
        cameraCode: CAMERA_CODE,
        offerSdp: OFFER_SDP,
      },
      now,
    );

    expect(store.closeSession(session.sessionId, HOTEL_ID)).toBe(true);
    expect(store.getSession(session.sessionId, now)?.status).toBe("CLOSED");
  });
});
