import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { randomBytes } from "node:crypto";
import {
  classifyBcaSubmissionOutcome,
  computeExponentialBackoffMs,
} from "../domain/bca-backoff.util";
import {
  computeCccdHmac,
  extractCandidateVietnameseCccd,
  maskCccd,
  normalizeCccd,
  resolveCccdHmacKey,
  verifyCccdHmac,
} from "../domain/bca-cccd-exception.util";
import {
  createBcaCccdExceptionSchema,
  patchBcaSubmissionConfigSchema,
  reconcileBcaSubmissionBodySchema,
} from "../domain/schemas/bca-submission-config.schema";
import { BcaSubmissionConfigService } from "../application/bca-submission-config.service";
import { BcaSubmissionWorkerService } from "../application/bca-submission-worker.service";
import { KbttService } from "../application/kbtt.service";
import {
  composeKbttDraft,
  inferKbttCitizenshipKind,
  resolveKbttNationalityCode,
} from "../domain/kbtt-draft-profile";
import {
  kbttForeignReadySchema,
  kbttVietnameseReadySchema,
  normalizeKbttOutboundPayloadDates,
  validateKbttSubmissionDates,
} from "../domain/schemas/kbtt.schema";
import {
  buildInitialQueueIdempotencyKey,
  toEffectiveBcaConfig,
} from "../infrastructure/bca-submission.repository";
import { KbttController } from "../api/kbtt.controller";
import { REQUIRED_PERMISSION_KEY } from "../../../shared/decorators/require-permission.decorator";

const TEST_HMAC_KEY = randomBytes(32).toString("base64");
const TEST_MASTER_KEY = randomBytes(32).toString("base64");
const VALID_CCCD = "034205005951";

describe("BCA Submission Configuration domain utilities", () => {
  describe("CCCD normalization and keyed HMAC", () => {
    it("normalizes whitespace, hyphens, dots and masks all but last 4 digits", () => {
      expect(normalizeCccd(" 034-205 005.951 ")).toBe(VALID_CCCD);
      expect(maskCccd(VALID_CCCD)).toBe("********5951");
      expect(maskCccd("123")).toBe("****");
    });

    it("produces deterministic tenant-isolated HMAC digests using dedicated key", () => {
      const env = { KBTT_CCCD_HMAC_KEY: TEST_HMAC_KEY, KBTT_CCCD_HMAC_KEY_VERSION: "2" };
      const a1 = computeCccdHmac("034 205-005951", "tenant-a", env);
      const a2 = computeCccdHmac(VALID_CCCD, "tenant-a", env);
      const b1 = computeCccdHmac(VALID_CCCD, "tenant-b", env);

      expect(a1.hmac).toBe(a2.hmac);
      expect(a1.hmac).toMatch(/^[0-9a-f]{64}$/);
      expect(a1.keyVersion).toBe(2);
      expect(a1.maskedCccd).toBe("********5951");
      // Cross-tenant domain separation: identical CCCD hashes differently per tenant
      expect(a1.hmac).not.toBe(b1.hmac);
      // Never leaks plaintext CCCD in hmac or maskedCccd
      expect(a1.hmac).not.toContain(VALID_CCCD);
      expect(a1.maskedCccd).not.toContain("034205");
      expect(verifyCccdHmac(VALID_CCCD, "tenant-a", a1.hmac, env)).toBe(true);
      expect(verifyCccdHmac(VALID_CCCD, "tenant-b", a1.hmac, env)).toBe(false);
    });

    it("derives HKDF subkey from KBTT_CREDENTIAL_ENCRYPTION_KEY when dedicated key is omitted", () => {
      const derived = resolveCccdHmacKey({ KBTT_CREDENTIAL_ENCRYPTION_KEY: TEST_MASTER_KEY });
      expect(derived.key.length).toBe(32);
      expect(derived.key.toString("base64")).not.toBe(TEST_MASTER_KEY);
      expect(derived.keyVersion).toBe(1);
    });

    it("fails closed when neither HMAC key nor master encryption key is configured", () => {
      expect(() => resolveCccdHmacKey({})).toThrow();
    });

    it("extracts Vietnamese CCCD only for domestic CCCD/Căn cước records", () => {
      expect(
        extractCandidateVietnameseCccd({
          declarationKind: "FOREIGN",
          occupantIdentityNumber: VALID_CCCD,
        }),
      ).toBeNull();
      expect(
        extractCandidateVietnameseCccd({
          declarationKind: "VIETNAMESE",
          draft: { loaiGiayTo: 4, soGiayTo: "C1234567" },
        }),
      ).toBeNull();
      expect(
        extractCandidateVietnameseCccd({
          declarationKind: "VIETNAMESE",
          draft: { loaiGiayTo: 1, soGiayTo: "034-205-005951" },
        }),
      ).toBe(VALID_CCCD);
      expect(
        extractCandidateVietnameseCccd({
          declarationKind: "VIETNAMESE",
          occupantIdentityNumber: VALID_CCCD,
        }),
      ).toBe(VALID_CCCD);
    });
  });

  describe("Exponential backoff with jitter and outcome classification", () => {
    it("computes equal-jitter exponential backoff and honors Retry-After floor", () => {
      const low = computeExponentialBackoffMs({
        attemptCount: 1,
        baseDelaySeconds: 60,
        maxDelaySeconds: 3600,
        random: () => 0,
      });
      const high = computeExponentialBackoffMs({
        attemptCount: 1,
        baseDelaySeconds: 60,
        maxDelaySeconds: 3600,
        random: () => 1,
      });
      expect(low).toBe(30_000);
      expect(high).toBe(60_000);

      const attempt3 = computeExponentialBackoffMs({
        attemptCount: 3,
        baseDelaySeconds: 60,
        maxDelaySeconds: 3600,
        random: () => 1,
      });
      expect(attempt3).toBe(240_000);

      const capped = computeExponentialBackoffMs({
        attemptCount: 12,
        baseDelaySeconds: 60,
        maxDelaySeconds: 300,
        random: () => 1,
      });
      expect(capped).toBe(300_000);

      const withRetryAfter = computeExponentialBackoffMs({
        attemptCount: 1,
        baseDelaySeconds: 10,
        maxDelaySeconds: 300,
        retryAfterMs: 45_000,
        random: () => 0,
      });
      expect(withRetryAfter).toBe(45_000);
    });

    it("never marks AMBIGUOUS outcomes as auto-retriable", () => {
      const res = classifyBcaSubmissionOutcome(
        { outcome: "AMBIGUOUS", code: "NETWORK_ERROR", message: "Timeout" },
        1,
        5,
      );
      expect(res.nextStatus).toBe("MANUAL_REVIEW");
      expect(res.auditEvent).toBe("AMBIGUOUS_HELD");
    });

    it("routes 429 transient rejection to RETRY_WAIT until maxAttempts, then MANUAL_REVIEW", () => {
      const retryable = classifyBcaSubmissionOutcome(
        {
          outcome: "BUSINESS_REJECTION",
          code: "HTTP_429",
          message: "Rate limit",
          retryAfterMs: 15_000,
        },
        2,
        5,
      );
      expect(retryable.nextStatus).toBe("RETRY_WAIT");
      if (retryable.nextStatus === "RETRY_WAIT") {
        expect(retryable.retryAfterMs).toBe(15_000);
      }

      const exhausted = classifyBcaSubmissionOutcome(
        { outcome: "BUSINESS_REJECTION", code: "HTTP_429", message: "Rate limit" },
        5,
        5,
      );
      expect(exhausted.nextStatus).toBe("MANUAL_REVIEW");
    });

    it("routes OUT_OF_DATE_WINDOW to MANUAL_REVIEW and 4xx validation errors to FAILED", () => {
      const expired = classifyBcaSubmissionOutcome(
        { outcome: "BUSINESS_REJECTION", code: "OUT_OF_DATE_WINDOW", message: "Quá hạn ngày" },
        1,
        5,
      );
      expect(expired.nextStatus).toBe("MANUAL_REVIEW");
      expect(expired.auditEvent).toBe("EXPIRED_WINDOW");

      const rejected = classifyBcaSubmissionOutcome(
        { outcome: "BUSINESS_REJECTION", code: "400", message: "Sai mã tỉnh" },
        1,
        5,
      );
      expect(rejected.nextStatus).toBe("FAILED");
    });
  });

  describe("Zod schemas and idempotency defaults", () => {
    it("preserves unlimited default when no config row exists", () => {
      const cfg = toEffectiveBcaConfig("tenant-1", "hotel-1", null);
      expect(cfg.dailySubmissionLimit).toBeNull();
      expect(cfg.backlogProcessingEnabled).toBe(true);
      expect(cfg.dateNormalizationPolicy).toBe("STRICT_WINDOW");
      expect(cfg.timezone).toBe("Asia/Ho_Chi_Minh");
    });

    it("rejects non-positive dailySubmissionLimit and inverted retry bounds", () => {
      expect(patchBcaSubmissionConfigSchema.safeParse({ dailySubmissionLimit: 0 }).success).toBe(
        false,
      );
      expect(patchBcaSubmissionConfigSchema.safeParse({ dailySubmissionLimit: -5 }).success).toBe(
        false,
      );
      expect(patchBcaSubmissionConfigSchema.safeParse({ dailySubmissionLimit: null }).success).toBe(
        true,
      );
      expect(patchBcaSubmissionConfigSchema.safeParse({ dailySubmissionLimit: 25 }).success).toBe(
        true,
      );
      expect(
        patchBcaSubmissionConfigSchema.safeParse({
          retryBaseDelaySeconds: 300,
          retryMaxDelaySeconds: 60,
        }).success,
      ).toBe(false);
    });

    it("validates CCCD exception input and normalizes CCCD", () => {
      const ok = createBcaCccdExceptionSchema.safeParse({
        cccd: "034 205-005951",
        exemptionCategory: "PERMANENT_RESIDENT",
        reason: "Thường trú tại địa chỉ cơ sở theo sổ hộ khẩu.",
      });
      expect(ok.success).toBe(true);
      if (ok.success) {
        expect(ok.data.cccd).toBe(VALID_CCCD);
        expect(ok.data.autoApprove).toBe(false);
      }

      const invalid = createBcaCccdExceptionSchema.safeParse({
        cccd: "12345",
        exemptionCategory: "LEGAL_EXEMPTION",
        reason: "short",
      });
      expect(invalid.success).toBe(false);
    });

    it("requires meaningful reconciliation notes", () => {
      expect(
        reconcileBcaSubmissionBodySchema.safeParse({ action: "MARK_SUBMITTED", note: "ok" })
          .success,
      ).toBe(false);
      expect(
        reconcileBcaSubmissionBodySchema.safeParse({
          action: "MARK_SUBMITTED",
          note: "Đã xác nhận có trên cổng BCA ngày 06/12.",
        }).success,
      ).toBe(true);
    });

    it("builds unique deterministic idempotency keys per tenant, stay, occupant, revision", () => {
      expect(buildInitialQueueIdempotencyKey("t1", "s1", "o1", 1)).toBe("t1:s1:o1:INITIAL:v1");
      expect(buildInitialQueueIdempotencyKey("t1", "s1", "o2", 1)).not.toBe(
        buildInitialQueueIdempotencyKey("t1", "s1", "o1", 1),
      );
    });
  });
});

describe("BcaSubmissionConfigService & RBAC metadata", () => {
  const originalHmac = process.env.KBTT_CCCD_HMAC_KEY;
  beforeEach(() => {
    process.env.KBTT_CCCD_HMAC_KEY = TEST_HMAC_KEY;
  });
  afterAll(() => {
    if (originalHmac === undefined) delete process.env.KBTT_CCCD_HMAC_KEY;
    else process.env.KBTT_CCCD_HMAC_KEY = originalHmac;
  });

  function makeService(overrides?: {
    assertHotelAccess?: jest.Mock;
    bcaRepo?: Record<string, jest.Mock>;
    kbttRepo?: Record<string, jest.Mock>;
  }) {
    const access = {
      assertHotelAccess:
        overrides?.assertHotelAccess ??
        jest.fn().mockResolvedValue({ id: "hotel-1", tenantId: "tenant-1" }),
    };
    const bcaRepo = {
      getEffectiveConfig: jest
        .fn()
        .mockResolvedValue(toEffectiveBcaConfig("tenant-1", "hotel-1", null)),
      getDailyUsage: jest.fn().mockResolvedValue({
        dayYmd: "2026-12-06",
        submittedCount: 0,
        inFlightCount: 0,
        dailyLimit: null,
        remainingCount: null,
      }),
      findSubmissionDetail: jest.fn(),
      requeueForManualRetry: jest.fn(),
      createException: jest.fn(),
      ...(overrides?.bcaRepo ?? {}),
    };
    const kbttRepo = {
      find: jest.fn().mockResolvedValue({ status: "CONNECTED", autoSubmitEnabled: true }),
      ...(overrides?.kbttRepo ?? {}),
    };
    const service = new BcaSubmissionConfigService(access as any, bcaRepo as any, kbttRepo as any);
    return { service, access, bcaRepo, kbttRepo };
  }

  it("denies cross-tenant access via HotelAccessService before touching repository", async () => {
    const { service, bcaRepo } = makeService({
      assertHotelAccess: jest.fn().mockRejectedValue(new ForbiddenException("Denied")),
    });
    await expect(service.getConfig("u1", "r1", "hotel-other")).rejects.toThrow(ForbiddenException);
    expect(bcaRepo.getEffectiveConfig).not.toHaveBeenCalled();
  });

  it("returns 404 when retrying a submission belonging to another tenant", async () => {
    const { service, bcaRepo } = makeService({
      bcaRepo: { findSubmissionDetail: jest.fn().mockResolvedValue(null) },
    });
    await expect(
      service.retrySubmission("u1", "r1", "hotel-1", "sub-other-tenant", {
        bypassDailyLimit: false,
        confirmReconciledNotOnBca: false,
      }),
    ).rejects.toThrow(NotFoundException);
    expect(bcaRepo.findSubmissionDetail).toHaveBeenCalledWith("tenant-1", "sub-other-tenant");
  });

  it("blocks retrying an ambiguous MANUAL_REVIEW record without explicit confirmation", async () => {
    const { service } = makeService({
      bcaRepo: {
        findSubmissionDetail: jest.fn().mockResolvedValue({
          id: "sub-1",
          submissionStatus: "MANUAL_REVIEW",
          eligibilityWarningCode: "RECONCILIATION_REQUIRED",
          originalCheckInAt: new Date(),
          attemptCount: 1,
        }),
      },
    });
    await expect(
      service.retrySubmission("u1", "r1", "hotel-1", "sub-1", {
        bypassDailyLimit: false,
        confirmReconciledNotOnBca: false,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it("blocks retrying an expired submission under STRICT_WINDOW policy without shifting dates", async () => {
    const fiveDaysAgo = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    const { service } = makeService({
      bcaRepo: {
        findSubmissionDetail: jest.fn().mockResolvedValue({
          id: "sub-old",
          submissionStatus: "MANUAL_REVIEW",
          eligibilityWarningCode: "OUT_OF_DATE_WINDOW",
          originalCheckInAt: fiveDaysAgo,
          attemptCount: 1,
        }),
      },
    });
    await expect(
      service.retrySubmission("u1", "r1", "hotel-1", "sub-old", {
        bypassDailyLimit: false,
        confirmReconciledNotOnBca: false,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it("stores only keyed HMAC and masked CCCD when creating an exception", async () => {
    const createException = jest.fn().mockResolvedValue({
      id: "exc-1",
      maskedCccd: "********5951",
      keyVersion: 1,
      exemptionCategory: "LEGAL_EXEMPTION",
      reason: "Đã đăng ký thường trú.",
      approvalStatus: "PENDING_APPROVAL",
      createdBy: { id: "u1", fullName: "Owner" },
      approvedBy: null,
      approvedAt: null,
      revokedBy: null,
      revokedAt: null,
      revokeReason: null,
      expiresAt: null,
      _count: { queueItems: 0 },
      createdAt: new Date("2026-12-06T01:00:00Z"),
      updatedAt: new Date("2026-12-06T01:00:00Z"),
    });
    const { service } = makeService({ bcaRepo: { createException } });

    const created = await service.createCccdException("u1", "r1", "hotel-1", {
      cccd: VALID_CCCD,
      exemptionCategory: "LEGAL_EXEMPTION",
      reason: "Đã đăng ký thường trú.",
      autoApprove: false,
    });

    const passedArg = createException.mock.calls[0][0];
    expect(passedArg).not.toHaveProperty("cccd");
    expect(passedArg.cccdHmac).toMatch(/^[0-9a-f]{64}$/);
    expect(passedArg.maskedCccd).toBe("********5951");
    expect(created.maskedCccd).toBe("********5951");
    expect(JSON.stringify(created)).not.toContain(VALID_CCCD);
  });

  it("attaches strict RBAC permissions to all new controller routes", () => {
    expect(
      Reflect.getMetadata(REQUIRED_PERMISSION_KEY, KbttController.prototype.patchSubmissionConfig),
    ).toBe("hotel.kbtt.manage");
    expect(
      Reflect.getMetadata(REQUIRED_PERMISSION_KEY, KbttController.prototype.createCccdException),
    ).toBe("hotel.kbtt.manage");
    expect(
      Reflect.getMetadata(REQUIRED_PERMISSION_KEY, KbttController.prototype.revokeCccdException),
    ).toBe("hotel.kbtt.manage");
    expect(
      Reflect.getMetadata(REQUIRED_PERMISSION_KEY, KbttController.prototype.retrySubmission),
    ).toEqual(["hotel.kbtt.manage", "hotel.kbtt.declarations.manage"]);
  });
});

describe("BcaSubmissionWorkerService", () => {
  const originalHmac = process.env.KBTT_CCCD_HMAC_KEY;
  beforeEach(() => {
    process.env.KBTT_CCCD_HMAC_KEY = TEST_HMAC_KEY;
  });
  afterAll(() => {
    if (originalHmac === undefined) delete process.env.KBTT_CCCD_HMAC_KEY;
    else process.env.KBTT_CCCD_HMAC_KEY = originalHmac;
  });

  it("never skips reportable stays via CCCD lists and dispatches every eligible guest lawfully", async () => {
    const settleClaimedItem = jest.fn().mockResolvedValue(true);
    const dispatchQueuedInitialDeclaration = jest.fn().mockResolvedValue({
      outcome: { outcome: "SUCCESS", code: "200", message: "OK" },
      declarationId: "decl-1",
      outboundPayload: [{ hoTen: "NGUYEN VAN AN" }],
    });
    const bcaRepo = {
      hasApprovedExceptions: jest.fn().mockResolvedValue(true),
      findActiveApprovedException: jest.fn(),
      settleClaimedItem,
    };
    const kbttRepo = {
      findOccupant: jest.fn().mockResolvedValue({
        id: "occ-1",
        identityNumber: VALID_CCCD,
        stay: { status: "ACTIVE", checkedOutAt: null },
      }),
      findLatestDeclaration: jest.fn().mockResolvedValue(null),
    };
    const worker = new BcaSubmissionWorkerService(
      bcaRepo as any,
      kbttRepo as any,
      { dispatchQueuedInitialDeclaration } as any,
    );

    await worker.processClaimedItem(
      {
        id: "q-1",
        tenantId: "tenant-1",
        hotelId: "hotel-1",
        sourceStayId: "stay-1",
        occupantId: "occ-1",
        declarationId: null,
        declarationKind: "VIETNAMESE",
        attemptCount: 1,
        maxAttempts: 5,
      } as any,
      "claim-tok-1",
      toEffectiveBcaConfig("tenant-1", "hotel-1", null),
    );

    expect(bcaRepo.hasApprovedExceptions).not.toHaveBeenCalled();
    expect(dispatchQueuedInitialDeclaration).toHaveBeenCalledTimes(1);
    expect(settleClaimedItem).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "q-1",
        nextStatus: "SUCCESS",
        auditEvent: "SUBMITTED",
      }),
    );
  });

  it("passes dailyLimit: null (unlimited) when claiming backlog batches for lawful declaration", async () => {
    const claimNextBatchForTenant = jest.fn().mockResolvedValue({
      claimed: [],
      claimToken: "tok",
      quotaReached: false,
      usedToday: 10,
      remainingToday: null,
    });
    const worker = new BcaSubmissionWorkerService(
      { claimNextBatchForTenant } as any,
      {} as any,
      {} as any,
    );
    const cfg = {
      ...toEffectiveBcaConfig("t1", "h1", null),
      dailySubmissionLimit: 5,
    };
    await worker.processTenantBatch("t1", "h1", cfg);
    expect(claimNextBatchForTenant).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "t1",
        hotelId: "h1",
        dailyLimit: null,
      }),
    );
  });

  it("marks expired PENDING rows under STRICT_WINDOW even when autoSubmit is paused", async () => {
    const markExpiredWindowItemsForTenant = jest.fn().mockResolvedValue(3);
    const claimNextBatchForTenant = jest.fn();
    const worker = new BcaSubmissionWorkerService(
      {
        recoverStaleLeases: jest.fn().mockResolvedValue(0),
        materializePendingCheckInEvents: jest.fn().mockResolvedValue(0),
        findActionableTenants: jest
          .fn()
          .mockResolvedValue([{ tenantId: "tenant-1", hotelId: "hotel-1" }]),
        getEffectiveConfig: jest
          .fn()
          .mockResolvedValue(toEffectiveBcaConfig("tenant-1", "hotel-1", null)),
        markExpiredWindowItemsForTenant,
        claimNextBatchForTenant,
      } as any,
      {
        find: jest.fn().mockResolvedValue({ status: "CONNECTED", autoSubmitEnabled: false }),
      } as any,
      {} as any,
    );

    const summary = await worker.tick(new Date("2026-12-06T03:00:00Z"));
    expect(summary.expiredFlagged).toBe(3);
    expect(summary.processed).toBe(0);
    expect(markExpiredWindowItemsForTenant).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "tenant-1",
        todayYmd: "2026-12-06",
        yesterdayYmd: "2026-12-05",
      }),
    );
    expect(claimNextBatchForTenant).not.toHaveBeenCalled();
  });

  it("processes claimed items in strict FIFO order respecting batch returned by repository", async () => {
    const processedOrder: string[] = [];
    const worker = new BcaSubmissionWorkerService(
      {
        claimNextBatchForTenant: jest.fn().mockResolvedValue({
          claimed: [
            {
              id: "oldest",
              tenantId: "t1",
              hotelId: "h1",
              occupantId: "o-old",
              declarationKind: "VIETNAMESE",
              attemptCount: 1,
              maxAttempts: 5,
            },
            {
              id: "newer",
              tenantId: "t1",
              hotelId: "h1",
              occupantId: "o-new",
              declarationKind: "VIETNAMESE",
              attemptCount: 1,
              maxAttempts: 5,
            },
          ],
          claimToken: "tok",
          quotaReached: true,
          usedToday: 2,
          remainingToday: 0,
        }),
        hasApprovedExceptions: jest.fn().mockResolvedValue(false),
        settleClaimedItem: jest.fn().mockResolvedValue(true),
      } as any,
      {
        findOccupant: jest
          .fn()
          .mockImplementation((_h: string, occId: string) =>
            Promise.resolve({ id: occId, identityNumber: VALID_CCCD }),
          ),
        findLatestDeclaration: jest.fn().mockResolvedValue(null),
      } as any,
      {
        dispatchQueuedInitialDeclaration: jest.fn().mockImplementation(async (args: any) => {
          processedOrder.push(args.occupantId);
          return {
            outcome: { outcome: "SUCCESS", code: "200", message: "OK" },
            declarationId: `decl-${args.occupantId}`,
            outboundPayload: [{ hoTen: "Test" }],
          };
        }),
      } as any,
    );

    const cfg = {
      ...toEffectiveBcaConfig("t1", "h1", null),
      dailySubmissionLimit: 2,
      maxConcurrency: 1,
    };
    const count = await worker.processTenantBatch("t1", "h1", cfg);
    expect(count).toBe(2);
    expect(processedOrder).toEqual(["o-old", "o-new"]);
  });
});

describe("Check-in to BCA payload parity & Auto-OFF behavior", () => {
  it("deterministically infers citizenshipKind even when occupant.citizenshipKind is null", () => {
    expect(inferKbttCitizenshipKind({ nationality: "Việt Nam", identityNumber: VALID_CCCD })).toBe(
      "VIETNAMESE",
    );
    expect(inferKbttCitizenshipKind({ nationality: null, identityNumber: VALID_CCCD })).toBe(
      "VIETNAMESE",
    );
    expect(inferKbttCitizenshipKind({ nationality: "Đan Mạch", identityNumber: "AB1234567" })).toBe(
      "FOREIGN",
    );
    expect(inferKbttCitizenshipKind({ nationality: null, identityNumber: "EG3688804" })).toBe(
      "FOREIGN",
    );
  });

  it("resolves foreign nationality codes from cached BCA catalog and extended country names", () => {
    const catalog = [
      { code: "D", nameVi: "Đức", nameEn: "Germany" },
      { code: "DNK", nameVi: "Đan Mạch", nameEn: "Denmark" },
      { code: "CHE", nameVi: "Thụy Sĩ", nameEn: "Switzerland" },
    ];
    expect(resolveKbttNationalityCode("Đức", catalog)).toBe("D");
    expect(resolveKbttNationalityCode("Germany", catalog)).toBe("D");
    expect(resolveKbttNationalityCode("Đan Mạch", catalog)).toBe("DNK");
    expect(resolveKbttNationalityCode("Thụy Sĩ")).toBe("CHE");
    expect(resolveKbttNationalityCode("Mỹ")).toBe("USA");
    expect(resolveKbttNationalityCode("New Zealand")).toBe("NZL");
  });

  it("normalizes recoverable checkout/residence dates without falsifying D-2+ arrival dates", () => {
    const now = new Date("2026-12-06T08:00:00Z"); // 15:00 VN time on 2026-12-06

    // Same-day late check-in (15:00) where plannedCheckOutAt was 12:00 same day -> normalized & passes!
    const vnDraft = composeKbttDraft(
      "VIETNAMESE",
      {},
      {
        fullName: "  Nguyễn   Văn  An. ",
        identityNumber: "034-205 005.951",
        dateOfBirth: "15/05/2005",
        gender: null, // derived from CCCD digit 4 = 2 -> M
        roomNumber: "204",
        checkedInAt: new Date("2026-12-06T08:00:00Z"),
        plannedCheckOutAt: new Date("2026-12-06T05:00:00Z"),
      },
    );
    const vnOutbound = normalizeKbttOutboundPayloadDates("VIETNAMESE", vnDraft, now);
    expect(vnOutbound.ngayDenCsltStr).toBe("2026-12-06 00:00:00");
    expect(vnOutbound.ngayDiDuKienStr).toBe("2026-12-06 23:59:59");
    expect(kbttVietnameseReadySchema.safeParse(vnOutbound).success).toBe(true);
    expect(validateKbttSubmissionDates("VIETNAMESE", vnOutbound, now).valid).toBe(true);

    // Foreign guest checked in yesterday with year-only DOB and yesterday checkout -> thoiHanTamTruStr raised to today & passes!
    const foreignDraft = composeKbttDraft(
      "FOREIGN",
      {},
      {
        fullName: "Mads Mikkelsen",
        identityNumber: "DK-9988 7766",
        dateOfBirth: "1990",
        gender: "Nam",
        nationality: "Đan Mạch",
        roomNumber: "305",
        checkedInAt: new Date("2026-12-05T07:00:00Z"),
        plannedCheckOutAt: new Date("2026-12-05T10:00:00Z"),
      },
    );
    const foreignOutbound = normalizeKbttOutboundPayloadDates("FOREIGN", foreignDraft, now);
    expect(foreignOutbound.quocTich).toBe("DNK");
    expect(foreignOutbound.loaiNgayThangNamSinh).toBe("Y");
    expect(foreignOutbound.ngayThangNamSinhStr).toBe("1990-01-01");
    expect(String(foreignOutbound.thoiHanTamTruStr).slice(0, 10)).toBe("2026-12-06");
    expect(kbttForeignReadySchema.safeParse(foreignOutbound).success).toBe(true);
    expect(validateKbttSubmissionDates("FOREIGN", foreignOutbound, now).valid).toBe(true);

    // D-2+ ("ngày kia": 2026-12-04) arrival date is NOT shifted and cleanly fails with OUT_OF_DATE_WINDOW
    const oldDraft = composeKbttDraft(
      "VIETNAMESE",
      {},
      {
        fullName: "Nguyễn Văn An",
        identityNumber: VALID_CCCD,
        dateOfBirth: "2005-05-15",
        gender: "M",
        roomNumber: "204",
        checkedInAt: new Date("2026-12-04T07:00:00Z"),
        plannedCheckOutAt: new Date("2026-12-07T05:00:00Z"),
      },
    );
    const oldOutbound = normalizeKbttOutboundPayloadDates("VIETNAMESE", oldDraft, now);
    expect(String(oldOutbound.ngayDenCsltStr).slice(0, 10)).toBe("2026-12-04");
    const oldDateCheck = validateKbttSubmissionDates("VIETNAMESE", oldOutbound, now);
    expect(oldDateCheck.valid).toBe(false);
    expect(oldDateCheck.outOfWindow).toBe(true);
  });

  it("triggerCheckInBcaPush persists READY draft locally without calling BCA when autoSubmitEnabled is false", async () => {
    const createDeclaration = jest
      .fn()
      .mockResolvedValue({ id: "decl-ready", status: "READY", version: 1 });
    const providerLogin = jest.fn();
    const providerSubmit = jest.fn();
    const now = new Date();
    const tomorrow = new Date(now.getTime() + 24 * 3600_000);

    const repo = {
      find: jest.fn().mockResolvedValue({
        hotelId: "hotel-1",
        status: "CONNECTED",
        autoSubmitEnabled: false,
        csltId: "cslt-1",
        ciphertext: "cipher",
      }),
      findOccupantsByStay: jest.fn().mockResolvedValue([
        {
          id: "occ-1",
          stayId: "stay-1",
          hotelId: "hotel-1",
          fullName: "Nguyễn Văn An",
          identityNumber: VALID_CCCD,
          dateOfBirth: "2005-05-15",
          gender: "M",
          nationality: "VNM",
          citizenshipKind: "VIETNAMESE",
          stay: {
            id: "stay-1",
            status: "ACTIVE",
            checkedInAt: now,
            plannedCheckInAt: now,
            plannedCheckOutAt: tomorrow,
            checkedOutAt: null,
            room: { roomNumber: "101" },
          },
        },
      ]),
      findDeclarationsByHotel: jest.fn().mockResolvedValue([]),
      listCatalogItems: jest.fn().mockResolvedValue([]),
      createDeclaration,
      updateDeclaration: jest.fn(),
    };

    const service = new KbttService(
      {} as any,
      repo as any,
      {
        login: providerLogin,
        submitVietnamese: providerSubmit,
        submitForeign: providerSubmit,
      } as any,
      {} as any,
      {} as any,
    );

    await service.triggerCheckInBcaPush("hotel-1", "stay-1");

    expect(createDeclaration).toHaveBeenCalledWith(
      expect.objectContaining({
        hotelId: "hotel-1",
        stayId: "stay-1",
        occupantId: "occ-1",
        status: "READY",
        providerCode: null,
        providerMessage: null,
      }),
    );
    expect(providerLogin).not.toHaveBeenCalled();
    expect(providerSubmit).not.toHaveBeenCalled();
  });
});
