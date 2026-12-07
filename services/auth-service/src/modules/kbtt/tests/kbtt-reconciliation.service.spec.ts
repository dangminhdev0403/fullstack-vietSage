import { ForbiddenException } from "@nestjs/common";
import { KbttReconciliationService } from "../application/kbtt-reconciliation.service";
import { KbttProviderReadError } from "../infrastructure/kbtt-provider-read.client";
import { kbttReconciliationResponseSchema } from "../domain/schemas/kbtt-reconciliation.schema";
import { KbttController } from "../api/kbtt.controller";
import { REQUIRED_PERMISSION_KEY } from "../../../shared/decorators/require-permission.decorator";

jest.mock("../../../common/config/env.config", () => ({ envConfig: {} }));

function fixture() {
  const connection = {
    hotelId: "hotel-1",
    status: "CONNECTED",
    csltId: "123",
    ciphertext: "encrypted",
  };
  const session = {
    AccessToken: "fixture-access-secret",
    RefreshToken: "fixture-refresh-secret",
    CsltId: "123",
    Exp: 9999999999,
    Authorities: [],
  };
  const local = {
    id: "occupant-1",
    occupantId: "occupant-1",
    hotelId: "hotel-1",
    stayId: "stay-1",
    roomId: "room-1",
    roomNumber: "101",
    groupCode: "GROUP-1",
    fullName: "Khách mẫu",
    identityNumber: "000000000001",
    nationality: "VNM",
    citizenshipKind: "VIETNAMESE",
    checkedInAt: new Date("2026-11-15T17:30:00Z"),
    plannedCheckInAt: new Date("2026-11-15T17:30:00Z"),
    plannedCheckOutAt: new Date("2026-11-18T05:00:00Z"),
  };
  const record = {
    id: "bca-1",
    hoTen: "Khách mẫu",
    csltId: 123,
    soGiayTo: "000000000001",
    loaiGiayTo: 1,
    quocTich: "VNM",
    ngayDenCslt: "2026-11-16T00:30:00+07:00",
    ngayDiCslt: "",
    ngayDiDuKien: "2026-11-18T12:00:00+07:00",
    soPhong: "101",
  };
  const access = {
    assertHotelAccess: jest.fn().mockResolvedValue({}),
    resolveRoomScope: jest.fn().mockResolvedValue({ mode: "HOTEL_WIDE", allowedRoomId: null }),
  };
  const repository = {
    find: jest.fn().mockResolvedValue(connection),
    findDeclarationsByHotel: jest.fn().mockResolvedValue([]),
    save: jest.fn(),
    update: jest.fn(),
    createDeclaration: jest.fn(),
  };
  const occupants = { getActiveStayOccupants: jest.fn().mockResolvedValue([local]) };
  const sessions = {
    getCachedReadSession: jest.fn().mockReturnValue(session),
    expireRejectedReadSession: jest.fn(),
    connect: jest.fn(),
    check: jest.fn(),
    onSessionEnded: jest.fn(() => () => {}),
    recoverReadSession: jest.fn().mockResolvedValue(undefined),
    disconnectFailedSession: jest.fn().mockResolvedValue(undefined),
  };
  const provider = {
    readAllResidents: jest.fn(async (_kind: string, _token: string): Promise<unknown[]> => []),
    readAllHistory: jest.fn(
      async (kind: string, _token: string, _range: unknown): Promise<unknown[]> =>
        kind === "VIETNAMESE" ? [record] : [],
    ),
  };
  const service = new KbttReconciliationService(
    access as never,
    repository as never,
    occupants as never,
    sessions as never,
    provider as never,
  );
  return {
    access,
    repository,
    occupants,
    sessions,
    provider,
    service,
    connection,
    session,
    local,
    record,
  };
}
const savedEnv = { ...process.env };
beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date("2026-11-16T06:00:00Z"));
});
afterEach(() => {
  jest.useRealTimers();
  process.env = { ...savedEnv };
});

describe("both-country read-only in-house reconciliation", () => {
  it("uses the renewed access for both-country reads after an authentication rejection", async () => {
    const f = fixture();
    const renewed = { ...f.session, AccessToken: "fixture-new-access" };
    f.provider.readAllHistory.mockRejectedValueOnce(
      new KbttProviderReadError("HTTP", "expired", { httpStatus: 401 }),
    );
    f.sessions.recoverReadSession.mockImplementation(async (_hotel, _session, callback) => {
      const before = f.provider.readAllResidents.mock.calls.length;
      await expect(callback(new AbortController().signal, renewed)).resolves.toBe(true);
      const retried = f.provider.readAllResidents.mock.calls.slice(before);
      expect(retried).toHaveLength(2);
      expect(retried.every((args) => args[1] === renewed.AccessToken)).toBe(true);
    });
    await f.service.get("owner", "role", "hotel-1", true);
    expect(f.sessions.recoverReadSession).toHaveBeenCalledWith(
      "hotel-1",
      f.session,
      expect.any(Function),
      true,
    );
    expect(f.sessions.disconnectFailedSession).not.toHaveBeenCalled();
  });
  it("keeps a delayed recovery read alive while the UI requests disconnected local guests", async () => {
    const f = fixture();
    let retry!: (signal: AbortSignal) => Promise<boolean>;
    f.sessions.recoverReadSession.mockImplementation(async (_hotel, _session, callback) => {
      retry = callback;
      f.repository.find.mockResolvedValue({
        ...f.connection,
        status: "DISCONNECTED",
        lastErrorCode: "KBTT_RETRY_PENDING",
      });
    });
    f.provider.readAllHistory.mockRejectedValueOnce(
      new KbttProviderReadError("NETWORK", "offline"),
    );
    await f.service.get("owner", "role", "hotel-1", true);
    let finish!: (rows: unknown[]) => void;
    f.provider.readAllHistory.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const recovering = retry(new AbortController().signal);
    for (let i = 0; i < 8; i++) await Promise.resolve();
    const local = await f.service.get("owner", "role", "hotel-1", false, true);
    expect(local.sources.VIETNAMESE.state).toBe("NOT_CONNECTED");
    finish([f.record]);
    await expect(recovering).resolves.toBe(true);
    f.service.onModuleDestroy();
  });
  it("drops cached BCA rows and conclusions after logout, including local-only requests", async () => {
    for (const localOnly of [false, true]) {
      const f = fixture();
      f.provider.readAllResidents.mockImplementation(async (kind) =>
        kind === "FOREIGN"
          ? [{ ...f.record, id: "foreign-old", soHoChieu: "TEST001", quocTich: "GBR" }]
          : [],
      );
      await f.service.get("owner", "role", "hotel-1", true);
      f.provider.readAllHistory.mockClear();
      f.provider.readAllResidents.mockClear();
      f.repository.find.mockResolvedValue({ ...f.connection, status: "DISCONNECTED" });
      const result = await f.service.get("owner", "role", "hotel-1", true, localOnly);
      expect(result.sources.VIETNAMESE.state).toBe("NOT_CONNECTED");
      expect(result.checkedAt).toBeNull();
      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toMatchObject({ status: null, bcaRecordId: null, canRetry: false });
      expect(f.provider.readAllHistory).not.toHaveBeenCalled();
      expect(f.provider.readAllResidents).not.toHaveBeenCalled();
    }
  });
  it("returns local guests as disconnected if logout happens while provider reads are running", async () => {
    const f = fixture();
    f.provider.readAllResidents.mockImplementation(async () => {
      f.repository.find.mockResolvedValue(null);
      return [];
    });
    const result = await f.service.get("owner", "role", "hotel-1", true);
    expect(result.sources.VIETNAMESE.state).toBe("NOT_CONNECTED");
    expect(result.checkedAt).toBeNull();
    expect(result.items[0]).toMatchObject({ status: null, canRetry: false });
  });
  it("bounds reconciliation and releases pending work even if a provider ignores cancellation", async () => {
    const f = fixture();
    f.provider.readAllHistory.mockImplementation(() => new Promise(() => {}));
    const pending = f.service.get("owner", "role", "hotel-1", true);
    for (let i = 0; i < 12; i++) await Promise.resolve();
    await jest.advanceTimersByTimeAsync(10_001);
    const result = await pending;
    expect(result.sources.VIETNAMESE.state).toBe("NOT_CONNECTED");
    expect(result.items[0]).toMatchObject({ status: null, canRetry: false });
    f.provider.readAllHistory.mockResolvedValue([]);
    const next = await f.service.get("owner", "role", "hotel-1", true);
    expect(next.sources.VIETNAMESE.state).toBe("COMPLETE");
    expect(f.provider.readAllHistory).toHaveBeenCalledTimes(4);
  });
  it("retains gender and date of birth from BCA-only history rows for readonly table cells", async () => {
    const f = fixture();
    f.occupants.getActiveStayOccupants.mockResolvedValue([]);
    f.provider.readAllHistory.mockImplementation(async (kind) =>
      kind === "VIETNAMESE"
        ? [{ ...f.record, gioiTinh: "M", ngayThangNamSinh: "1990-01-02T00:00:00Z" }]
        : [],
    );
    const result = await f.service.get("owner", "role", "hotel-1", true);
    expect(result.items[0]).toMatchObject({
      source: "BCA_ONLY",
      canRetry: false,
      draftPayload: {
        gioiTinh: "M",
        ngayThangNamSinhStr: "1990-01-02",
        soGiayTo: f.record.soGiayTo,
      },
    });
    expect(result.items[0].occupantId).toBeNull();
  });
  it("projects only schema-approved editable draft fields without credentials or provider response metadata", async () => {
    const f = fixture();
    f.repository.findDeclarationsByHotel.mockResolvedValue([
      {
        occupantId: "occupant-1",
        status: "DRAFT",
        declarationKind: "VIETNAMESE",
        draftPayloadJson: {
          loaiGiayTo: 1,
          lyDoCuTru: 1,
          accessToken: "must-not-leak",
          internalMetadata: { private: true },
          ghiChu: { token: "invalid-value" },
        },
      },
    ]);
    const result = await f.service.get("owner", "role", "hotel-1", false, true);
    expect(result.items[0].draftPayload).toMatchObject({
      hoTen: f.local.fullName,
      soGiayTo: f.local.identityNumber,
      loaiGiayTo: 1,
      lyDoCuTru: 1,
    });
    expect(result.items[0].draftPayload).not.toHaveProperty("accessToken");
    expect(result.items[0].draftPayload).not.toHaveProperty("internalMetadata");
    expect(result.items[0].draftPayload).not.toHaveProperty("ghiChu");
    expect(f.provider.readAllHistory).not.toHaveBeenCalled();
  });
  it("always reads both groups and both active/history sources within the bounded 30-day arrival window, even with only VN local guests", async () => {
    const f = fixture();
    const result = await f.service.get("owner", "role", "hotel-1", true);
    expect(f.provider.readAllResidents.mock.calls.map((c) => c[0])).toEqual([
      "VIETNAMESE",
      "FOREIGN",
    ]);
    expect(f.provider.readAllHistory.mock.calls.map((c) => c[0])).toEqual([
      "VIETNAMESE",
      "FOREIGN",
    ]);
    for (const kind of ["VIETNAMESE", "FOREIGN"])
      expect(f.provider.readAllHistory).toHaveBeenCalledWith(
        kind,
        f.session.AccessToken,
        { dateFrom: "2026-11-01", dateTo: "2026-11-30" },
        expect.any(AbortSignal),
      );
    expect(result.sources.VIETNAMESE.state).toBe("COMPLETE");
    expect(result.sources.FOREIGN.state).toBe("COMPLETE");
    expect(result.items[0]).toMatchObject({
      status: "MATCHED",
      groupCode: "GROUP-1",
      bcaRecordId: "bca-1",
    });
    expect(kbttReconciliationResponseSchema.safeParse(result).success).toBe(true);
    expect(f.repository.save).not.toHaveBeenCalled();
    expect(f.repository.update).not.toHaveBeenCalled();
    expect(f.repository.createDeclaration).not.toHaveBeenCalled();
    expect(f.sessions.connect).not.toHaveBeenCalled();
    expect(f.sessions.check).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain(f.session.AccessToken);
  });
  it("keeps all local guests when no BCA session exists and never authenticates from a GET", async () => {
    const f = fixture();
    f.sessions.getCachedReadSession.mockReturnValue(null);
    const result = await f.service.get("owner", "role", "hotel-1", true);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].status).toBeNull();
    expect(result.sources.VIETNAMESE.state).toBe("NEEDS_LOGIN");
    expect(result.sources.FOREIGN.state).toBe("NEEDS_LOGIN");
    expect(f.provider.readAllHistory).not.toHaveBeenCalled();
    expect(f.provider.readAllResidents).not.toHaveBeenCalled();
    expect(f.sessions.check).not.toHaveBeenCalled();
  });
  it("rejects hotel access before reading either database guests or provider", async () => {
    const f = fixture();
    f.access.assertHotelAccess.mockRejectedValue(new ForbiddenException("denied"));
    await expect(f.service.get("other", "role", "hotel-1", true)).rejects.toThrow(
      ForbiddenException,
    );
    expect(f.occupants.getActiveStayOccupants).not.toHaveBeenCalled();
    expect(f.provider.readAllHistory).not.toHaveBeenCalled();
  });
  it("coalesces concurrent forced reads for BOTH groups and refreshes sequential forced entries", async () => {
    const f = fixture();
    await Promise.all([
      f.service.get("owner", "role", "hotel-1", true),
      f.service.get("owner", "role", "hotel-1", true),
    ]);
    expect(f.provider.readAllResidents).toHaveBeenCalledTimes(2);
    expect(f.provider.readAllHistory).toHaveBeenCalledTimes(2);
    await f.service.get("owner", "role", "hotel-1", false);
    expect(f.provider.readAllHistory).toHaveBeenCalledTimes(2);
    await f.service.get("owner", "role", "hotel-1", true);
    expect(f.provider.readAllHistory).toHaveBeenCalledTimes(4);
  });
  it("does not reuse snapshots across BCA session or connection changes", async () => {
    const f = fixture();
    await f.service.get("owner", "role", "hotel-1");
    f.sessions.getCachedReadSession.mockReturnValue({ ...f.session, AccessToken: "new-session" });
    await f.service.get("owner", "role", "hotel-1");
    expect(f.provider.readAllHistory).toHaveBeenCalledTimes(4);
    f.repository.find
      .mockResolvedValueOnce(f.connection)
      .mockResolvedValueOnce({ ...f.connection, ciphertext: "changed" });
    const result = await f.service.get("owner", "role", "hotel-1", true);
    expect(result.checkedAt).toBeNull();
    expect(result.sources.VIETNAMESE.state).toBe("NEEDS_LOGIN");
    expect(result.items[0].status).toBeNull();
  });
  it("keeps one provider failure explicit without marking that group's guests not found", async () => {
    const f = fixture();
    f.occupants.getActiveStayOccupants.mockResolvedValue([
      { ...f.local, citizenshipKind: "FOREIGN", nationality: "GBR", identityNumber: "TESTP001" },
    ]);
    f.provider.readAllHistory.mockImplementation(async (kind) => {
      if (kind === "FOREIGN")
        throw new KbttProviderReadError("HTTP", "expired", {
          httpStatus: 401,
          providerCode: "401",
          providerMessage: "expired",
        });
      return [];
    });
    const result = await f.service.get("owner", "role", "hotel-1", true);
    expect(result.sources.VIETNAMESE.state).toBe("NOT_CONNECTED");
    expect(result.sources.FOREIGN.state).toBe("NOT_CONNECTED");
    expect(result.checkedAt).toBeNull();
    expect(result.items[0].status).toBeNull();
    expect(f.sessions.recoverReadSession).toHaveBeenCalledWith(
      "hotel-1",
      f.session,
      expect.any(Function),
      true,
    );
  });
  it.each([
    { id: "malformed", hoTen: "Mẫu", csltId: 123 },
    {
      id: "wrong-scope",
      hoTen: "Mẫu",
      csltId: 999,
      soGiayTo: "000000000001",
      loaiGiayTo: 1,
      ngayDenCslt: "2026-11-16T00:00:00+07:00",
    },
  ])(
    "treats incomplete or wrong-scope records as incomplete, never a negative conclusion",
    async (record) => {
      const f = fixture();
      f.provider.readAllResidents.mockResolvedValueOnce([record]);
      const result = await f.service.get("owner", "role", "hotel-1", true);
      expect(result.sources.VIETNAMESE.state).toBe("INCOMPLETE");
      expect(result.items[0].status).toBeNull();
      expect(f.sessions.recoverReadSession).not.toHaveBeenCalled();
      expect(result.sources.FOREIGN.state).toBe("COMPLETE");
    },
  );
  it.each(["CONFIGURATION", "VALIDATION", "INVALID_RESPONSE"] as const)(
    "keeps the token connected for a %s read failure",
    async (kind) => {
      const f = fixture();
      f.provider.readAllHistory.mockRejectedValueOnce(
        new KbttProviderReadError(kind, "read failed"),
      );
      const result = await f.service.get("owner", "role", "hotel-1", true);
      expect(result.sources.VIETNAMESE.state).toBe(
        kind === "INVALID_RESPONSE" ? "INCOMPLETE" : "FAILED",
      );
      expect(result.sources.FOREIGN.state).toBe("COMPLETE");
      expect(f.sessions.recoverReadSession).not.toHaveBeenCalled();
      expect(result.items.every((row) => !row.canRetry)).toBe(true);
    },
  );
  it("shows active and historical BCA guests as read-only rows without imports", async () => {
    const f = fixture();
    f.occupants.getActiveStayOccupants.mockResolvedValue([]);
    f.provider.readAllResidents.mockImplementation(async (kind) =>
      kind === "VIETNAMESE" ? [f.record] : [],
    );
    f.provider.readAllHistory.mockImplementation(async (kind) =>
      kind === "VIETNAMESE"
        ? [{ ...f.record, id: "departed", ngayDiCslt: "2026-11-16T02:00:00+07:00" }]
        : [],
    );
    const result = await f.service.get("owner", "role", "hotel-1", true);
    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toMatchObject({
      source: "BCA_ONLY",
      occupantId: null,
      stayId: null,
      canRetry: false,
    });
    expect(f.repository.createDeclaration).not.toHaveBeenCalled();
  });
  it("pushes restricted room scope into DB and never exposes unmatched BCA-only guests", async () => {
    const f = fixture();
    f.access.resolveRoomScope.mockResolvedValue({
      mode: "ROOM_EXCLUSIVE",
      allowedRoomId: "room-1",
    });
    f.provider.readAllResidents.mockImplementation(async (kind) =>
      kind === "VIETNAMESE"
        ? [{ ...f.record, id: "other", soGiayTo: "000000000002", soPhong: "other-room" }]
        : [],
    );
    const result = await f.service.get("staff", "role", "hotel-1", true);
    expect(f.occupants.getActiveStayOccupants).toHaveBeenCalledWith("hotel-1", {
      roomIds: ["room-1"],
    });
    expect(result.items.every((row) => row.source === "VIETSAGE")).toBe(true);
  });
  it("allows retry after complete reconciliation for a definite failed unmatched declaration", async () => {
    const f = fixture();
    f.repository.findDeclarationsByHotel.mockResolvedValue([
      {
        occupantId: "occupant-1",
        status: "FAILED",
        declarationKind: "VIETNAMESE",
        draftPayloadJson: {},
        providerMessage: "Synthetic rejection",
      },
    ]);
    f.provider.readAllHistory.mockResolvedValue([]);
    const result = await f.service.get("owner", "role", "hotel-1", true);
    expect(result.items[0]).toMatchObject({
      status: "NOT_FOUND",
      declarationStatus: "FAILED",
      canRetry: true,
    });
  });
  it("protects reconciliation with declarations permissions", () => {
    expect(
      Reflect.getMetadata(REQUIRED_PERMISSION_KEY, KbttController.prototype.getReconciliation),
    ).toEqual(["hotel.kbtt.declarations.view", "hotel.kbtt.declarations.manage"]);
  });
  it("returns a complete local preview immediately without reading either BCA source", async () => {
    const f = fixture();
    const result = await f.service.get("owner", "role", "hotel-1", false, true);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].status).toBeNull();
    expect(result.sources.VIETNAMESE.state).toBe("PENDING");
    expect(result.sources.FOREIGN.state).toBe("PENDING");
    expect(f.sessions.getCachedReadSession).not.toHaveBeenCalled();
    expect(f.provider.readAllResidents).not.toHaveBeenCalled();
    expect(f.provider.readAllHistory).not.toHaveBeenCalled();
  });

  it("drops confirmed BCA rows on read failure and keeps only local guests while recovering", async () => {
    const f = fixture();
    f.provider.readAllResidents.mockImplementation(async (kind) =>
      kind === "FOREIGN"
        ? [{ ...f.record, id: "foreign-old", soHoChieu: "TEST001", quocTich: "GBR" }]
        : [],
    );
    const first = await f.service.get("owner", "role", "hotel-1", true);
    expect(first.items).toHaveLength(2);
    f.provider.readAllHistory.mockRejectedValue(new KbttProviderReadError("NETWORK", "offline"));
    f.provider.readAllResidents.mockRejectedValue(new KbttProviderReadError("NETWORK", "offline"));
    const failed = await f.service.get("owner", "role", "hotel-1", true);
    expect(failed.sources.VIETNAMESE.state).toBe("NOT_CONNECTED");
    expect(failed.items).toHaveLength(1);
    expect(failed.items[0]).toMatchObject({ source: "VIETSAGE", status: null, canRetry: false });
    expect(failed.checkedAt).toBeNull();
    f.sessions.getCachedReadSession.mockReturnValue(null);
    const preview = await f.service.get("owner", "role", "hotel-1", false, true);
    expect(preview.items).toEqual(failed.items);
    expect(preview.sources.VIETNAMESE.state).toBe("PENDING");
    const expired = await f.service.get("owner", "role", "hotel-1", true);
    expect(expired.sources.FOREIGN.state).toBe("NEEDS_LOGIN");
    expect(expired.items).toEqual(failed.items);
    f.repository.find.mockResolvedValue({ ...f.connection, ciphertext: "different-account" });
    const changed = await f.service.get("owner", "role", "hotel-1", true);
    expect(changed.items).toHaveLength(1);
    expect(changed.items[0].status).toBeNull();
  });
  it("retains evidence only for the same document and arrival, and updates complete groups independently", async () => {
    const f = fixture();
    await f.service.get("owner", "role", "hotel-1", true);
    f.occupants.getActiveStayOccupants.mockResolvedValue([
      { ...f.local, identityNumber: "000000000002" },
    ]);
    f.provider.readAllHistory.mockRejectedValue(new KbttProviderReadError("NETWORK", "offline"));
    const result = await f.service.get("owner", "role", "hotel-1", true);
    expect(result.items[0].status).toBeNull();
    expect(result.items[0].canRetry).toBe(false);
  });

  it("tracks per-guest/day history coverage within the rolling 30-day window so unqueried >30d guests are inconclusive/manual (never NOT_FOUND/canRetry) while preserving positive active-resident matches", async () => {
    const f = fixture();
    // System time is 2026-11-16T06:00:00Z (today = 2026-11-16 VN, yesterday = 2026-11-15 VN, minWindowDay = 2026-10-18 VN)
    const todayGuest = {
      ...f.local,
      id: "occ-today",
      occupantId: "occ-today",
      identityNumber: "000000000001",
      checkedInAt: new Date("2026-11-15T17:30:00Z"), // 2026-11-16 00:30 VN (today, D)
    };
    const yesterdayGuest = {
      ...f.local,
      id: "occ-yesterday",
      occupantId: "occ-yesterday",
      identityNumber: "000000000002",
      checkedInAt: new Date("2026-11-14T18:00:00Z"), // 2026-11-15 01:00 VN (yesterday, D+1)
    };
    const within30dPriorGuest = {
      ...f.local,
      id: "occ-d-minus-10",
      occupantId: "occ-d-minus-10",
      identityNumber: "000000000003",
      checkedInAt: new Date("2026-11-06T03:00:00Z"), // 2026-11-06 10:00 VN (D-10: queried in 30d history, but manual-only)
    };
    const olderUnmatchedGuest = {
      ...f.local,
      id: "occ-older-45d-unmatched",
      occupantId: "occ-older-45d-unmatched",
      identityNumber: "000000000004",
      checkedInAt: new Date("2026-10-01T03:00:00Z"), // 2026-10-01 10:00 VN (>30d: NOT queried in history)
    };
    const olderMatchedInResidentsGuest = {
      ...f.local,
      id: "occ-older-45d-matched",
      occupantId: "occ-older-45d-matched",
      identityNumber: "000000000005",
      checkedInAt: new Date("2026-09-25T03:00:00Z"), // 2026-09-25 10:00 VN (>30d: matched via active readAllResidents)
    };

    f.occupants.getActiveStayOccupants.mockResolvedValue([
      todayGuest,
      yesterdayGuest,
      within30dPriorGuest,
      olderUnmatchedGuest,
      olderMatchedInResidentsGuest,
    ]);
    f.provider.readAllHistory.mockResolvedValue([]);
    f.provider.readAllResidents.mockImplementation(async (kind) =>
      kind === "VIETNAMESE"
        ? [
            {
              ...f.record,
              id: "bca-resident-45d",
              soGiayTo: "000000000005",
              loaiGiayTo: 1,
              ngayDenCslt: "2026-09-25T10:00:00+07:00",
              ngayDiCslt: "",
            },
          ]
        : [],
    );

    const result = await f.service.get("owner", "role", "hotel-1", true);
    const byOccId = new Map(result.items.map((r) => [r.occupantId, r]));

    // History was queried for the full current month (2026-11-01..2026-11-30), covering D, D-1, and D-10 while excluding >30d
    const vnHistoryRanges = f.provider.readAllHistory.mock.calls
      .filter((c) => c[0] === "VIETNAMESE")
      .map((c) => c[2]);
    expect(vnHistoryRanges).toEqual([{ dateFrom: "2026-11-01", dateTo: "2026-11-30" }]);

    // 1. Today (D) & Yesterday (D+1) are covered by history and within [yesterday, today] -> NOT_FOUND + canRetry: true
    expect(byOccId.get("occ-today")).toMatchObject({
      status: "NOT_FOUND",
      reason: null,
      canRetry: true,
    });
    expect(byOccId.get("occ-yesterday")).toMatchObject({
      status: "NOT_FOUND",
      reason: null,
      canRetry: true,
    });

    // 2. D-10 is covered by 30-day history (confirmed NOT_FOUND) but outside [yesterday, today] -> OUT_OF_DATE_WINDOW + canRetry: false
    expect(byOccId.get("occ-d-minus-10")).toMatchObject({
      status: "NOT_FOUND",
      reason: "OUT_OF_DATE_WINDOW",
      canRetry: false,
    });

    // 3. >30d unqueried guest was NOT covered by history -> status: null (inconclusive), reason: OUT_OF_DATE_WINDOW, canRetry: false
    expect(byOccId.get("occ-older-45d-unmatched")).toMatchObject({
      status: null,
      reason: "OUT_OF_DATE_WINDOW",
      canRetry: false,
    });

    // 4. >30d guest positively present in active residents list preserves MATCHED status and bcaRecordId
    expect(byOccId.get("occ-older-45d-matched")).toMatchObject({
      status: "MATCHED",
      bcaRecordId: "bca-resident-45d",
      canRetry: false,
    });
  });

  it("scans from month start to month end when VietSage has zero local guests so prior-day BCA records still load", async () => {
    const f = fixture();
    f.occupants.getActiveStayOccupants.mockResolvedValue([]);
    f.provider.readAllHistory.mockImplementation(async (kind) =>
      kind === "VIETNAMESE"
        ? [
            {
              ...f.record,
              id: "bca-earlier-in-month",
              ngayDenCslt: "2026-11-05T14:00:00+07:00",
              ngayDiCslt: null,
            },
          ]
        : [],
    );

    const result = await f.service.get("owner", "role", "hotel-1", true);

    expect(result.range).toEqual({ dateFrom: "2026-11-01", dateTo: "2026-11-30" });
    for (const kind of ["VIETNAMESE", "FOREIGN"]) {
      expect(f.provider.readAllHistory).toHaveBeenCalledWith(
        kind,
        f.session.AccessToken,
        { dateFrom: "2026-11-01", dateTo: "2026-11-30" },
        expect.any(AbortSignal),
      );
    }
    expect(result.sources.VIETNAMESE.state).toBe("COMPLETE");
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      source: "BCA_ONLY",
      bcaRecordId: "bca-earlier-in-month",
    });
  });

  it("accepts active resident rows from get-all-by-cslt when BCA omits csltId and cslt", async () => {
    const f = fixture();
    const { csltId: _omitted, ...activeResidentWithoutScope } = f.record;
    f.provider.readAllResidents.mockImplementation(async (kind) =>
      kind === "VIETNAMESE" ? [activeResidentWithoutScope] : [],
    );

    const result = await f.service.get("owner", "role", "hotel-1", true);

    expect(result.sources.VIETNAMESE.state).toBe("COMPLETE");
    expect(result.items[0]).toMatchObject({
      source: "VIETSAGE",
      status: "MATCHED",
      bcaRecordId: f.record.id,
    });
  });
});
