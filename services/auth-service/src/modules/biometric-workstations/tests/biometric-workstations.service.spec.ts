import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { hashOpaqueToken } from "../../../common/security/token-hash.util";
import { BiometricWorkstationsService } from "../application/biometric-workstations.service";
import type { BiometricWorkstationsRepository } from "../infrastructure/biometric-workstations.repository";
import type { HotelFeatureEntitlementsService } from "../../property/application/hotel-feature-entitlements.service";
import { computeS256Challenge, verifyVerifierChallenge } from "../domain/pkce.util";

describe("BiometricWorkstationsService", () => {
  let now: Date;
  let pairings: Map<
    string,
    {
      hotelId: string;
      operatorId: string;
      expiresAt: Date;
      consumedAt: Date | null;
      verifierChallenge?: string | null;
    }
  >;
  let workstations: Map<
    string,
    { hotelId: string; expiresAt: Date | null; revokedAt: Date | null; lastSeenAt: Date }
  >;
  let repository: jest.Mocked<BiometricWorkstationsRepository>;
  let entitlementsService: jest.Mocked<HotelFeatureEntitlementsService>;

  beforeEach(() => {
    now = new Date("2026-08-02T00:00:00.000Z");
    pairings = new Map();
    workstations = new Map();
    entitlementsService = {
      getEnabledFeaturesForHotel: jest.fn(async (hotelId: string) => {
        if (hotelId === "disabled-hotel") return [];
        if (hotelId === "camera-only-hotel") return ["frontdesk.camera_integration"];
        return ["frontdesk.hn2n_cccd_scanner"];
      }),
    } as unknown as jest.Mocked<HotelFeatureEntitlementsService>;

    repository = {
      hasBoundWorkstation: jest.fn(async (hotelId: string, at: Date) =>
        [...workstations.values()].some(
          (item) =>
            item.hotelId === hotelId &&
            !item.revokedAt &&
            (item.expiresAt === null || item.expiresAt > at),
        ),
      ),
      createPairing: jest.fn(
        async (input: {
          codeHash: string;
          hotelId: string;
          operatorId: string;
          expiresAt: Date;
          verifierChallenge: string;
        }) => {
          pairings.set(input.codeHash, { ...input, consumedAt: null });
        },
      ),
      consumeEnrollment: jest.fn(
        async (input: {
          codeHash: string;
          consumedAt: Date;
          workstationTokenHash: string;
          verifier: string;
        }) => {
          const pairing = pairings.get(input.codeHash);
          if (!pairing || pairing.consumedAt || input.consumedAt >= pairing.expiresAt) return null;
          // Rule: Legacy codes (no challenge) cannot use new exchange
          if (!pairing.verifierChallenge) return null;
          // Rule: S256 PKCE verifier check
          if (!verifyVerifierChallenge(input.verifier, pairing.verifierChallenge)) return null;
          if (await repository.hasBoundWorkstation(pairing.hotelId, input.consumedAt)) {
            return { conflict: true } as const;
          }

          pairing.consumedAt = input.consumedAt;

          // Durable workstation has expiresAt: null
          workstations.set(input.workstationTokenHash, {
            hotelId: pairing.hotelId,
            expiresAt: null,
            revokedAt: null,
            lastSeenAt: input.consumedAt,
          });
          return {
            hotelId: pairing.hotelId,
            workstationId: "ws-" + input.workstationTokenHash.slice(0, 8),
          };
        },
      ),
      bindForAccount: jest.fn(
        async (input: {
          hotelId: string;
          userId: string;
          sessionId: string | null;
          workstationTokenHash: string;
          consumedAt: Date;
          replaceExisting?: boolean;
        }) => {
          const existing = [...workstations.entries()].find(
            ([, item]) =>
              item.hotelId === input.hotelId &&
              !item.revokedAt &&
              (item.expiresAt === null || item.expiresAt > input.consumedAt),
          );
          if (existing) {
            if (!input.replaceExisting) {
              return {
                conflict: true as const,
                boundByEmail: "owner@vietsage.vn",
                boundByRoleName: "Chủ khách sạn",
              };
            }
            existing[1].revokedAt = input.consumedAt;
          }
          workstations.set(input.workstationTokenHash, {
            hotelId: input.hotelId,
            expiresAt: null,
            revokedAt: null,
            lastSeenAt: input.consumedAt,
          });
          const features = await entitlementsService.getEnabledFeaturesForHotel(input.hotelId);
          return {
            hotelId: input.hotelId,
            hotelName: `Hotel ${input.hotelId}`,
            workstationId: "ws-" + input.workstationTokenHash.slice(0, 8),
            enabledFeatures: features,
          };
        },
      ),
      authenticate: jest.fn(async (tokenHash: string, seenAt: Date, renewUntil: Date) => {
        const workstation = workstations.get(tokenHash);
        if (!workstation || workstation.revokedAt) return null;
        // Durable workstation has expiresAt: null and never expires; legacy checks seenAt >= expiresAt
        if (workstation.expiresAt !== null && seenAt >= workstation.expiresAt) return null;

        workstation.lastSeenAt = seenAt;
        if (workstation.expiresAt !== null && renewUntil) {
          workstation.expiresAt = renewUntil;
        }
        const features = await entitlementsService.getEnabledFeaturesForHotel(workstation.hotelId);
        return { id: tokenHash, hotelId: workstation.hotelId, enabledFeatures: features };
      }),
      revokeWorkstation: jest.fn(async (tokenHash: string, revokedAt: Date) => {
        const workstation = workstations.get(tokenHash);
        if (!workstation || workstation.revokedAt) return null;
        if (workstation.expiresAt !== null && workstation.expiresAt <= revokedAt) return null;

        workstation.revokedAt = revokedAt;
        return { id: tokenHash, hotelId: workstation.hotelId };
      }),
      getWorkstationStatus: jest.fn(async (hotelId: string, cutoff: Date, at: Date) => {
        const valid = [...workstations.values()].filter(
          (item) =>
            item.hotelId === hotelId &&
            !item.revokedAt &&
            (item.expiresAt === null || item.expiresAt > at),
        );
        return { bound: valid.length > 0, online: valid.some((item) => item.lastSeenAt >= cutoff) };
      }),
      revokeHotel: jest.fn(async (hotelId: string, revokedAt: Date) => {
        let count = 0;
        for (const item of workstations.values()) {
          if (item.hotelId === hotelId && !item.revokedAt) {
            item.revokedAt = revokedAt;
            count++;
          }
        }
        return count;
      }),
    } as unknown as jest.Mocked<BiometricWorkstationsRepository>;
  });

  describe("PKCE S256 enrollment and durable workstations", () => {
    it("successfully enrolls a durable workstation with matching S256 verifier and stores only hashes", async () => {
      const verifier = "abcdef1234567890abcdef1234567890abcdef1234567890";
      const challenge = computeS256Challenge(verifier);

      const secrets = ["enroll-code", "enroll-token"];
      const service = new BiometricWorkstationsService(
        repository,
        entitlementsService,
        () => now,
        () => secrets.shift()!,
      );

      const pairing = await service.issuePairing("hotel-1", "operator-1", { challenge });
      const workstation = await service.enroll(pairing.code, verifier);

      expect(workstation).toEqual({
        token: "enroll-token",
        hotelId: "hotel-1",
        workstationId: expect.any(String),
      });
      expect(repository.createPairing.mock.calls[0]?.[0].codeHash).toMatch(/^[a-f0-9]{64}$/);
      expect(repository.createPairing.mock.calls[0]?.[0].codeHash).not.toContain(pairing.code);
      const consumedInput = repository.consumeEnrollment.mock.calls[0]?.[0];
      expect(consumedInput?.workstationTokenHash).toMatch(/^[a-f0-9]{64}$/);
      expect(consumedInput?.workstationTokenHash).not.toContain(workstation.token);

      // Verify workstation is durable across service restarts and long offline periods
      now = new Date("2027-08-02T00:00:00.000Z");
      const restarted = new BiometricWorkstationsService(
        repository,
        entitlementsService,
        () => now,
        () => "unused",
      );
      await expect(restarted.authenticate(workstation.token)).resolves.toMatchObject({
        hotelId: "hotel-1",
      });
    });

    it("rejects enrollment when verifier does not match challenge", async () => {
      const verifier = "abcdef1234567890abcdef1234567890abcdef1234567890";
      const wrongVerifier = "wrong1234567890wrong1234567890wrong1234567890wrong";
      const challenge = computeS256Challenge(verifier);

      const secrets = ["enroll-code", "enroll-token"];
      const service = new BiometricWorkstationsService(
        repository,
        entitlementsService,
        () => now,
        () => secrets.shift()!,
      );

      const pairing = await service.issuePairing("hotel-1", "operator-1", { challenge });
      await expect(service.enroll(pairing.code, wrongVerifier)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it("rejects pairing issuance when PKCE challenge is missing or invalid", async () => {
      const service = new BiometricWorkstationsService(
        repository,
        entitlementsService,
        () => now,
        () => "unused-code",
      );

      for (const invalidOptions of [
        undefined,
        {},
        { challenge: "" },
        { challenge: "   " },
        { challenge: "!".repeat(43) },
      ]) {
        await expect(
          service.issuePairing("hotel-1", "operator-1", invalidOptions as { challenge: string }),
        ).rejects.toBeInstanceOf(BadRequestException);
      }

      expect(repository.createPairing).not.toHaveBeenCalled();
    });

    it("rejects pre-existing challenge-less pairing rows during enroll", async () => {
      const service = new BiometricWorkstationsService(
        repository,
        entitlementsService,
        () => now,
        () => "unused",
      );

      pairings.set(hashOpaqueToken("legacy-pairing-code"), {
        hotelId: "hotel-1",
        operatorId: "operator-1",
        expiresAt: new Date(now.getTime() + 300_000),
        consumedAt: null,
        verifierChallenge: null,
      });

      const verifier = "abcdef1234567890abcdef1234567890abcdef1234567890";
      await expect(service.enroll("legacy-pairing-code", verifier)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it("prevents replaying the same enrollment code more than once", async () => {
      const verifier = "abcdef1234567890abcdef1234567890abcdef1234567890";
      const challenge = computeS256Challenge(verifier);

      const secrets = ["enroll-code", "token-1", "token-2"];
      const service = new BiometricWorkstationsService(
        repository,
        entitlementsService,
        () => now,
        () => secrets.shift()!,
      );

      const pairing = await service.issuePairing("hotel-1", "operator-1", { challenge });
      await expect(service.enroll(pairing.code, verifier)).resolves.toMatchObject({
        token: "token-1",
      });

      // Second use must fail
      await expect(service.enroll(pairing.code, verifier)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it("keeps the existing station until an operator explicitly disconnects it", async () => {
      const verifier1 = "abcdef1234567890abcdef1234567890abcdef1234567890";
      const verifier2 = "1234567890abcdef1234567890abcdef1234567890abcdef";
      const challenge1 = computeS256Challenge(verifier1);
      const challenge2 = computeS256Challenge(verifier2);

      const secrets = [
        "enroll-code-1",
        "enroll-code-2",
        "token-station-1",
        "conflict-token",
        "token-station-2",
      ];
      const service = new BiometricWorkstationsService(
        repository,
        entitlementsService,
        () => now,
        () => secrets.shift()!,
      );

      const pairing1 = await service.issuePairing("hotel-1", "operator-1", {
        challenge: challenge1,
      });
      const pairing2 = await service.issuePairing("hotel-1", "operator-1", {
        challenge: challenge2,
      });
      const station1 = await service.enroll(pairing1.code, verifier1);

      await expect(service.getWorkstationStatus("hotel-1")).resolves.toEqual({
        bound: true,
        online: true,
      });
      await expect(service.enroll(pairing2.code, verifier2)).rejects.toBeInstanceOf(
        ConflictException,
      );
      await expect(
        service.issuePairing("hotel-1", "operator-1", { challenge: challenge2 }),
      ).rejects.toBeInstanceOf(ConflictException);
      await expect(service.authenticate(station1.token)).resolves.toMatchObject({
        hotelId: "hotel-1",
      });
      now = new Date(now.getTime() + 30_000);
      await expect(service.getWorkstationStatus("hotel-1")).resolves.toEqual({
        bound: true,
        online: false,
      });

      await service.revokeCurrentWorkstation(station1.token);
      await expect(service.getWorkstationStatus("hotel-1")).resolves.toEqual({
        bound: false,
        online: false,
      });
      const station2 = await service.enroll(pairing2.code, verifier2);
      await expect(service.authenticate(station1.token)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      await expect(service.authenticate(station2.token)).resolves.toMatchObject({
        hotelId: "hotel-1",
      });
    });
  });

  describe("Revocation and no-reactivation", () => {
    it("revokes an active workstation and rejects subsequent calls with 401", async () => {
      const verifier = "abcdef1234567890abcdef1234567890abcdef1234567890";
      const challenge = computeS256Challenge(verifier);

      const secrets = ["enroll-code", "ws-token"];
      const service = new BiometricWorkstationsService(
        repository,
        entitlementsService,
        () => now,
        () => secrets.shift()!,
      );

      const pairing = await service.issuePairing("hotel-1", "operator-1", { challenge });
      const workstation = await service.enroll(pairing.code, verifier);

      // Authenticate succeeds
      await expect(service.authenticate(workstation.token)).resolves.toMatchObject({
        hotelId: "hotel-1",
      });

      // Explicit revocation
      const revoked = await service.revokeCurrentWorkstation(workstation.token);
      expect(revoked).toEqual({
        revoked: true,
        workstationId: expect.any(String),
        hotelId: "hotel-1",
      });

      // Subsequent authenticate fails with 401 Unauthorized
      await expect(service.authenticate(workstation.token)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );

      // Subsequent revocation returns 401 Unauthorized because already invalid
      await expect(service.revokeCurrentWorkstation(workstation.token)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it("rejects revocation for unknown token with 401 Unauthorized", async () => {
      const service = new BiometricWorkstationsService(
        repository,
        entitlementsService,
        () => now,
        () => "unused",
      );
      await expect(service.revokeCurrentWorkstation("non-existent-token")).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it("handles pre-existing non-null expiresAt credentials safely during authenticate and revoke", async () => {
      const service = new BiometricWorkstationsService(
        repository,
        entitlementsService,
        () => now,
        () => "unused",
      );

      const activeToken = "legacy-active-token";
      workstations.set(hashOpaqueToken(activeToken), {
        hotelId: "hotel-1",
        expiresAt: new Date(now.getTime() + 60_000),
        revokedAt: null,
        lastSeenAt: now,
      });

      await expect(service.authenticate(activeToken)).resolves.toMatchObject({
        hotelId: "hotel-1",
      });
      await expect(service.revokeCurrentWorkstation(activeToken)).resolves.toMatchObject({
        revoked: true,
        hotelId: "hotel-1",
      });

      const expiredToken = "legacy-expired-token";
      workstations.set(hashOpaqueToken(expiredToken), {
        hotelId: "hotel-1",
        expiresAt: new Date(now.getTime() - 1_000),
        revokedAt: null,
        lastSeenAt: now,
      });

      await expect(service.authenticate(expiredToken)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      await expect(service.revokeCurrentWorkstation(expiredToken)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });
  });

  describe("Entitlements & Permissions", () => {
    it("blocks pairing code generation when scanner feature is disabled", async () => {
      const challenge = computeS256Challenge("abcdef1234567890abcdef1234567890abcdef1234567890");
      const service = new BiometricWorkstationsService(
        repository,
        entitlementsService,
        () => now,
        () => "code-secret",
      );

      await expect(
        service.issuePairing("disabled-hotel", "operator-1", { challenge }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(repository.createPairing).not.toHaveBeenCalled();
    });

    it("blocks status when scanner feature is disabled", async () => {
      const service = new BiometricWorkstationsService(
        repository,
        entitlementsService,
        () => now,
        () => "unused",
      );

      await expect(service.getWorkstationStatus("disabled-hotel")).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it("allows account-first bind for camera-only hotel and supports explicit replacement by frontdesk", async () => {
      const secrets = ["ws-token-1", "unused-conflict-token", "ws-token-2"];
      const service = new BiometricWorkstationsService(
        repository,
        entitlementsService,
        () => now,
        () => secrets.shift()!,
      );

      await expect(
        service.bindForAccount({
          hotelId: "disabled-hotel",
          userId: "staff-1",
          sessionId: "sess-1",
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);

      const first = await service.bindForAccount({
        hotelId: "camera-only-hotel",
        userId: "owner-1",
        sessionId: "sess-owner",
      });
      expect(first.token).toBe("ws-token-1");
      expect(first.enabledFeatures).toEqual(["frontdesk.camera_integration"]);

      await expect(
        service.bindForAccount({
          hotelId: "camera-only-hotel",
          userId: "frontdesk-1",
          sessionId: "sess-frontdesk",
        }),
      ).rejects.toBeInstanceOf(ConflictException);

      const replaced = await service.bindForAccount({
        hotelId: "camera-only-hotel",
        userId: "frontdesk-1",
        sessionId: "sess-frontdesk",
        replaceExisting: true,
      });
      expect(replaced.token).toBe("ws-token-2");
      await expect(service.authenticate(first.token)).rejects.toBeInstanceOf(UnauthorizedException);
      await expect(service.authenticateWithContext(replaced.token)).resolves.toMatchObject({
        hotelId: "camera-only-hotel",
        enabledFeatures: ["frontdesk.camera_integration"],
      });
    });
  });
});
