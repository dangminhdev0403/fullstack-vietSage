import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
} from "@nestjs/common";
import { AuthSessionRevokeReason, AuthSessionStatus } from "@prisma/client";
import { JwtService } from "@nestjs/jwt";
import { createHash } from "node:crypto";
import { ScannerAuthService } from "../application/scanner-auth.service";
import { AuthService } from "../application/authentication.service";
import { ScannerAuthRepository } from "../infrastructure/repositories/scanner-auth.repository";

describe("ScannerAuthService", () => {
  let service: ScannerAuthService;
  let repository: Record<string, any>;
  let authService: Record<string, jest.Mock>;
  let jwtService: { signAsync: jest.Mock; verifyAsync: jest.Mock };
  beforeEach(() => {
    repository = {
      createScannerAuthTicket: jest.fn().mockImplementation(async (data) => ({
        ...data,
        consumedAt: null,
        createdAt: new Date(),
      })),
      createScannerAuthSession: jest.fn().mockResolvedValue(undefined),
      findWorkstationBindingsByHotelIds: jest.fn().mockResolvedValue([]),
      findScannerAuthTicketByHash: jest.fn(),
      redeemScannerAuthTicket: jest.fn(),
      findAuthSessionById: jest.fn(),
    };

    authService = {
      validateUser: jest.fn(),
      getMe: jest.fn(),
      refreshScannerSession: jest.fn(),
      logout: jest.fn(),
    };

    jwtService = {
      signAsync: jest.fn().mockResolvedValue("test-access-token"),
      verifyAsync: jest.fn(),
    };

    service = new ScannerAuthService(
      repository as unknown as ScannerAuthRepository,
      authService as unknown as AuthService,
      jwtService as unknown as JwtService,
    );
  });

  describe("Proof and Replay Denial", () => {
    const rawVerifier = "test_code_verifier_long_enough_for_pkce_standards_43_chars";
    const validChallenge = createHash("sha256").update(rawVerifier).digest("base64url");
    const rawCode = "valid_authorization_code_for_desktop_scanner";
    const codeHash = createHash("sha256").update(rawCode).digest("hex");

    it("verifies PKCE S256 proof: valid verifier succeeds, invalid verifier fails", async () => {
      repository.findScannerAuthTicketByHash.mockResolvedValue({
        id: "ticket-1",
        ticketHash: codeHash,
        purpose: "DESKTOP_EXCHANGE",
        challenge: validChallenge,
        sourceSessionId: "web-sid-1:trust:1",
        userId: "user-1",
        roleId: "role-1",
        expiresAt: new Date(Date.now() + 60000),
        consumedAt: null,
        createdAt: new Date(),
        user: { email: "staff@vietsage.vn", status: "ACTIVE" },
      });
      repository.redeemScannerAuthTicket.mockResolvedValue(true);

      // 1. Invalid verifier -> BadRequestException (AUTH_PKCE_VERIFICATION_FAILED)
      await expect(
        service.exchange({
          code: rawCode,
          verifier: "wrong_verifier_string_that_does_not_match_challenge_hash",
        }),
      ).rejects.toThrow(BadRequestException);

      // 2. Valid verifier -> succeeds and returns tokens
      const result = await service.exchange({
        code: rawCode,
        verifier: rawVerifier,
      });

      expect(result).toBeDefined();
      expect(result.accessToken).toBe("test-access-token");
      expect(result.email).toBe("staff@vietsage.vn");
      expect(typeof result.accessTokenExpiresAt).toBe("number");
      expect(repository.redeemScannerAuthTicket).toHaveBeenCalledWith(
        "ticket-1",
        expect.objectContaining({ sourceScannerSessionId: "web-sid-1" }),
      );
    });

    it("denies code replay: already consumed code throws AUTH_TICKET_ALREADY_USED", async () => {
      repository.findScannerAuthTicketByHash.mockResolvedValue({
        id: "ticket-1",
        ticketHash: codeHash,
        purpose: "DESKTOP_EXCHANGE",
        challenge: validChallenge,
        sourceSessionId: "web-sid-1:trust:1",
        userId: "user-1",
        roleId: "role-1",
        expiresAt: new Date(Date.now() + 60000),
        consumedAt: new Date(Date.now() - 5000),
        createdAt: new Date(),
        user: { email: "staff@vietsage.vn", status: "ACTIVE" },
      });

      await expect(
        service.exchange({
          code: rawCode,
          verifier: rawVerifier,
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it("does not issue an access token when concurrent logout wins redemption", async () => {
      repository.findScannerAuthTicketByHash.mockResolvedValue({
        id: "ticket-1",
        challenge: validChallenge,
        sourceSessionId: "web-sid-1:trust:1",
        userId: "user-1",
        roleId: "role-1",
        expiresAt: new Date(Date.now() + 60_000),
        consumedAt: null,
        user: { email: "staff@vietsage.vn", status: "ACTIVE" },
      });
      repository.redeemScannerAuthTicket.mockResolvedValue(false);

      await expect(service.exchange({ code: rawCode, verifier: rawVerifier })).rejects.toThrow(
        UnauthorizedException,
      );
      expect(jwtService.signAsync).not.toHaveBeenCalled();
    });

    it("denies web ticket replay: already consumed web ticket throws AUTH_TICKET_ALREADY_USED", async () => {
      const rawTicket = "raw_single_use_web_restore_ticket_string";
      const ticketHash = createHash("sha256").update(rawTicket).digest("hex");

      repository.findScannerAuthTicketByHash.mockResolvedValue({
        id: "web-ticket-1",
        ticketHash,
        purpose: "WEB_RESTORE",
        challenge: null,
        sourceSessionId: "desktop-sid-1",
        userId: "user-1",
        roleId: "role-1",
        expiresAt: new Date(Date.now() + 60000),
        consumedAt: new Date(Date.now() - 1000),
        createdAt: new Date(),
        user: { email: "staff@vietsage.vn", status: "ACTIVE" },
      });

      await expect(service.restoreWebSession(rawTicket, null, null)).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });

  describe("Existing Other Account Preservation & Consent Browser Binding", () => {
    const rawTicket = "valid_web_restore_ticket_for_user_1";
    const ticketHash = createHash("sha256").update(rawTicket).digest("hex");

    beforeEach(() => {
      repository.findScannerAuthTicketByHash.mockResolvedValue({
        id: "web-ticket-1",
        ticketHash,
        purpose: "WEB_RESTORE",
        challenge: null,
        sourceSessionId: "desktop-sid-1",
        userId: "user-1",
        roleId: "role-1",
        expiresAt: new Date(Date.now() + 60000),
        consumedAt: null,
        createdAt: new Date(),
        user: { email: "user1@vietsage.vn", status: "ACTIVE" },
      });
      repository.findAuthSessionById.mockResolvedValue({
        id: "desktop-sid-1",
        userId: "user-1",
        roleId: "role-1",
        status: AuthSessionStatus.ACTIVE,
        scannerClient: true,
        scannerTrustedAt: new Date(),
        sourceScannerSessionId: "consent-web-session-1",
      });
      repository.redeemScannerAuthTicket.mockResolvedValue(true);
    });

    it("denies replacing different logged in account and throws ConflictException", async () => {
      const currentBrowserUserId = "user-2";
      const validProof = service.createConsentProof("consent-web-session-1", "user-1");

      await expect(
        service.restoreWebSession(rawTicket, currentBrowserUserId, validProof),
      ).rejects.toThrow(ConflictException);

      expect(repository.redeemScannerAuthTicket).not.toHaveBeenCalled();
    });

    it("validates browser consent proof: binds to source web session and prevents login CSRF", async () => {
      const validProof = service.createConsentProof("consent-web-session-1", "user-1");

      const result = await service.restoreWebSession(rawTicket, null, validProof);
      expect(result).toBeDefined();
      expect(result.userId).toBe("user-1");
      expect(repository.redeemScannerAuthTicket).toHaveBeenCalled();
    });

    it("rejects restore if consent proof is missing/undefined and throws ForbiddenException", async () => {
      await expect(service.restoreWebSession(rawTicket, null, undefined)).rejects.toThrow(
        ForbiddenException,
      );

      expect(repository.redeemScannerAuthTicket).not.toHaveBeenCalled();
    });

    it("rejects restore if desktop session has no source association and throws ForbiddenException", async () => {
      repository.findAuthSessionById.mockResolvedValueOnce({
        id: "desktop-sid-1",
        userId: "user-1",
        roleId: "role-1",
        status: AuthSessionStatus.ACTIVE,
        scannerClient: true,
        scannerTrustedAt: new Date(),
        sourceScannerSessionId: null,
      });
      const validProof = service.createConsentProof("consent-web-session-1", "user-1");

      await expect(service.restoreWebSession(rawTicket, null, validProof)).rejects.toThrow(
        ForbiddenException,
      );

      expect(repository.redeemScannerAuthTicket).not.toHaveBeenCalled();
    });

    it("rejects restore if consent proof is from a mismatched or forged browser session", async () => {
      const mismatchedProof = service.createConsentProof("foreign-web-session-999", "user-1");

      await expect(service.restoreWebSession(rawTicket, null, mismatchedProof)).rejects.toThrow(
        ForbiddenException,
      );

      expect(repository.redeemScannerAuthTicket).not.toHaveBeenCalled();
    });
  });

  describe("Explicit Logout vs Natural Expiry & Restore Invalidation", () => {
    it("allows web ticket restoration when originating web session merely expired naturally", async () => {
      const desktopSessionId = "desktop-session-1";
      const originatingWebSessionId = "web-session-1";

      repository.findAuthSessionById.mockImplementation(async (id: string) => {
        if (id === desktopSessionId) {
          return {
            id: desktopSessionId,
            userId: "user-1",
            roleId: "role-1",
            status: AuthSessionStatus.ACTIVE,
            scannerClient: true,
            scannerTrustedAt: new Date(Date.now() - 3600000),
            sourceScannerSessionId: originatingWebSessionId,
          };
        }
        if (id === originatingWebSessionId) {
          return {
            id: originatingWebSessionId,
            userId: "user-1",
            roleId: "role-1",
            status: AuthSessionStatus.EXPIRED,
            revokeReason: AuthSessionRevokeReason.EXPIRED,
          };
        }
        return null;
      });

      const res = await service.createWebTicket(desktopSessionId);
      expect(res).toBeDefined();
      expect(res.url).toContain("/scanner/account/restore#ticket=");
      expect(repository.createScannerAuthTicket).toHaveBeenCalledWith(
        expect.objectContaining({
          purpose: "WEB_RESTORE",
          userId: "user-1",
          sourceSessionId: desktopSessionId,
        }),
      );
    });

    it("denies already-issued restore ticket after desktop app logs out", async () => {
      const rawTicket = "issued_ticket_before_logout";
      const ticketHash = createHash("sha256").update(rawTicket).digest("hex");

      repository.findScannerAuthTicketByHash.mockResolvedValue({
        id: "web-ticket-issued",
        ticketHash,
        purpose: "WEB_RESTORE",
        challenge: null,
        sourceSessionId: "desktop-session-logged-out",
        userId: "user-1",
        roleId: "role-1",
        expiresAt: new Date(Date.now() + 60000),
        consumedAt: null,
        createdAt: new Date(),
      });

      // Desktop session was revoked after ticket was issued!
      repository.findAuthSessionById.mockResolvedValue({
        id: "desktop-session-logged-out",
        userId: "user-1",
        status: AuthSessionStatus.REVOKED, // Revoked!
        scannerClient: true,
        scannerTrustedAt: null,
      });

      const validProof = service.createConsentProof("desktop-session-logged-out", "user-1");
      await expect(service.restoreWebSession(rawTicket, null, validProof)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it("denies already-issued restore ticket after trust was disabled", async () => {
      const rawTicket = "issued_ticket_before_trust_disable";
      const ticketHash = createHash("sha256").update(rawTicket).digest("hex");

      repository.findScannerAuthTicketByHash.mockResolvedValue({
        id: "web-ticket-issued",
        ticketHash,
        purpose: "WEB_RESTORE",
        challenge: null,
        sourceSessionId: "desktop-session-untrusted",
        userId: "user-1",
        roleId: "role-1",
        expiresAt: new Date(Date.now() + 60000),
        consumedAt: null,
        createdAt: new Date(),
      });

      // Trust was disabled!
      repository.findAuthSessionById.mockResolvedValue({
        id: "desktop-session-untrusted",
        userId: "user-1",
        status: AuthSessionStatus.ACTIVE,
        scannerClient: true,
        scannerTrustedAt: null, // Trust disabled!
      });

      const validProof = service.createConsentProof("desktop-session-untrusted", "user-1");
      await expect(service.restoreWebSession(rawTicket, null, validProof)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it("explicit desktop logout revokes desktop session and linked web sessions", async () => {
      const desktopSessionId = "desktop-session-1";
      repository.findAuthSessionById.mockResolvedValue({
        id: desktopSessionId,
        userId: "user-1",
        status: AuthSessionStatus.ACTIVE,
        scannerClient: true,
        sourceScannerSessionId: "web-session-orig",
      });

      const res = await service.logout(desktopSessionId);
      expect(res.success).toBe(true);

      expect(authService.logout).toHaveBeenCalledWith(desktopSessionId);
    });
  });

  describe("Desktop Validity After Ordinary Refresh & Core Rotation Route", () => {
    it("routes refresh through authService.refreshScannerSession for full rotation and idempotency", async () => {
      authService.refreshScannerSession.mockResolvedValue({
        accessToken: "refreshed-access-token",
        refreshToken: "vsr_new_rotated_opaque_refresh_token_64_chars_sample_mock",
        accessTokenExpiresAt: Date.now() + 900000,
        email: "staff@vietsage.vn",
      });

      const refreshRes = await service.refresh(
        { refreshToken: "vsr_current_refresh_token" },
        "idempotency-key-123",
      );

      expect(refreshRes).toBeDefined();
      expect(refreshRes.accessToken).toBe("refreshed-access-token");
      expect(refreshRes.refreshToken).toBe(
        "vsr_new_rotated_opaque_refresh_token_64_chars_sample_mock",
      );
      expect(authService.refreshScannerSession).toHaveBeenCalledWith(
        "vsr_current_refresh_token",
        "idempotency-key-123",
      );
    });

    it("denies trusted web handoff when consent was NOT signed (default off/shared)", async () => {
      const desktopSessionId = "desktop-untrusted";

      repository.findAuthSessionById.mockResolvedValue({
        id: desktopSessionId,
        userId: "user-1",
        roleId: "role-1",
        status: AuthSessionStatus.ACTIVE,
        scannerClient: true,
        scannerTrustedAt: null, // Consent was NOT signed!
        sourceScannerSessionId: null,
      });

      await expect(service.createWebTicket(desktopSessionId)).rejects.toThrow(ForbiddenException);
    });
  });

  describe("Direct App Login & Super Admin Entitlement Context", () => {
    it("allows frontdesk and tenant equally to sign in directly decoupled from browser and filters hotel features", async () => {
      authService.validateUser.mockResolvedValue({
        userId: "fd-1",
        email: "letan@vietsage.vn",
        roleId: "role-fd",
      });
      authService.getMe.mockResolvedValue({
        id: "fd-1",
        email: "letan@vietsage.vn",
        fullName: "Lễ tân Ca Sáng",
        activeRole: { id: "role-fd", code: "HOTEL_FRONTDESK", name: "Lễ tân khách sạn" },
        permissions: ["hotel.stays.manage", "hotel.stays.check-in"],
        accessibleHotels: [
          {
            id: "hotel-1",
            tenantId: "t1",
            code: "VS01",
            name: "Khách sạn Hoa Sen",
            enabledFeatures: ["frontdesk.hn2n_cccd_scanner"],
          },
        ],
      });
      repository.findWorkstationBindingsByHotelIds.mockResolvedValue([]);

      const res = await service.loginWithPassword({
        email: "letan@vietsage.vn",
        password: "Password123!",
      });

      expect(res.roleCode).toBe("HOTEL_FRONTDESK");
      expect(res.trustedWebHandoff).toBe(false);
      expect(res.hotels).toEqual([
        expect.objectContaining({
          id: "hotel-1",
          canUseScanner: true,
          canUseCamera: false,
          bound: false,
        }),
      ]);
      expect(repository.createScannerAuthSession).toHaveBeenCalledWith(
        expect.objectContaining({
          scannerClient: true,
          scannerTrustedAt: null,
          sourceScannerSessionId: null,
        }),
      );
    });

    it("rejects accounts without stays permission from signing into the station app", async () => {
      authService.validateUser.mockResolvedValue({
        userId: "fin-1",
        email: "finance@vietsage.vn",
        roleId: "role-fin",
      });
      authService.getMe.mockResolvedValue({
        id: "fin-1",
        email: "finance@vietsage.vn",
        fullName: "Kế toán",
        activeRole: { id: "role-fin", code: "HOTEL_FINANCE", name: "Kế toán" },
        permissions: ["hotel.billing.view"],
        accessibleHotels: [],
      });

      await expect(
        service.loginWithPassword({ email: "finance@vietsage.vn", password: "Password123!" }),
      ).rejects.toThrow(ForbiddenException);
      expect(repository.createScannerAuthSession).not.toHaveBeenCalled();
    });

    it("supports trusted direct app login -> web-ticket -> direct restore consent -> web restore", async () => {
      authService.validateUser.mockResolvedValue({
        userId: "fd-1",
        email: "letan@vietsage.vn",
        roleId: "role-fd",
      });
      authService.getMe.mockResolvedValue({
        id: "fd-1",
        email: "letan@vietsage.vn",
        fullName: "Lễ tân Ca Sáng",
        activeRole: { id: "role-fd", code: "HOTEL_FRONTDESK", name: "Lễ tân khách sạn" },
        permissions: ["hotel.stays.manage"],
        accessibleHotels: [],
      });
      repository.findWorkstationBindingsByHotelIds.mockResolvedValue([]);

      const loginRes = await service.loginWithPassword({
        email: "letan@vietsage.vn",
        password: "Password123!",
        trustedConsent: true,
      });

      expect(loginRes.trustedWebHandoff).toBe(true);
      expect(repository.createScannerAuthSession).toHaveBeenCalledWith(
        expect.objectContaining({
          id: loginRes.sessionId,
          scannerClient: true,
          sourceScannerSessionId: null,
          scannerTrustedAt: expect.any(Date),
        }),
      );

      // Step 2: Desktop requests web ticket
      repository.findAuthSessionById.mockResolvedValue({
        id: loginRes.sessionId,
        userId: "fd-1",
        roleId: "role-fd",
        status: AuthSessionStatus.ACTIVE,
        scannerClient: true,
        scannerTrustedAt: new Date(),
        sourceScannerSessionId: null,
      });

      const ticketRes = await service.createWebTicket(loginRes.sessionId);
      const rawTicket = ticketRes.url.split("#ticket=")[1];
      expect(rawTicket).toMatch(/^[0-9a-f]{64}$/);

      // Step 3: Browser previews ticket without prior consent cookie
      repository.findScannerAuthTicketByHash.mockResolvedValue({
        id: "web-ticket-direct",
        ticketHash: createHash("sha256").update(rawTicket).digest("hex"),
        purpose: "WEB_RESTORE",
        challenge: null,
        sourceSessionId: loginRes.sessionId,
        userId: "fd-1",
        roleId: "role-fd",
        expiresAt: new Date(Date.now() + 60_000),
        consumedAt: null,
        createdAt: new Date(),
        user: { id: "fd-1", email: "letan@vietsage.vn", status: "ACTIVE" },
      });

      const previewBefore = await service.previewWebRestore(rawTicket, null, null);
      expect(previewBefore).toEqual({
        email: "letan@vietsage.vn",
        hasValidConsentProof: false,
        sameAccount: false,
        differentAccount: false,
        directAppLogin: true,
      });

      // Step 4: Browser grants consent -> receives proof bound to desktop session
      const consent = await service.grantDirectRestoreConsent(rawTicket, null);
      expect(consent.email).toBe("letan@vietsage.vn");
      expect(consent.consentProof).toBeTruthy();

      // Different logged-in account on browser is rejected
      await expect(service.grantDirectRestoreConsent(rawTicket, "other-user")).rejects.toThrow(
        ConflictException,
      );

      // Step 5: Preview with valid proof recognizes same browser on subsequent opens
      const previewWithCookie = await service.previewWebRestore(
        rawTicket,
        null,
        consent.consentProof,
      );
      expect(previewWithCookie.hasValidConsentProof).toBe(true);

      // Step 6: Restore consumes ticket and issues web tokens
      repository.redeemScannerAuthTicket.mockResolvedValue(true);
      const restored = await service.restoreWebSession(rawTicket, null, consent.consentProof);
      expect(restored.userId).toBe("fd-1");
      expect(restored.accessToken).toBe("test-access-token");
    });

    it("denies grantDirectRestoreConsent for PKCE sessions that already have sourceScannerSessionId", async () => {
      const rawTicket = "pkce_originated_web_restore_ticket_123456";
      repository.findScannerAuthTicketByHash.mockResolvedValue({
        id: "web-ticket-pkce",
        ticketHash: createHash("sha256").update(rawTicket).digest("hex"),
        purpose: "WEB_RESTORE",
        challenge: null,
        sourceSessionId: "desktop-pkce-1",
        userId: "user-1",
        roleId: "role-1",
        expiresAt: new Date(Date.now() + 60_000),
        consumedAt: null,
        createdAt: new Date(),
        user: { id: "user-1", email: "staff@vietsage.vn", status: "ACTIVE" },
      });
      repository.findAuthSessionById.mockResolvedValue({
        id: "desktop-pkce-1",
        userId: "user-1",
        roleId: "role-1",
        status: AuthSessionStatus.ACTIVE,
        scannerClient: true,
        scannerTrustedAt: new Date(),
        sourceScannerSessionId: "orig-web-session-1",
      });

      await expect(service.grantDirectRestoreConsent(rawTicket, null)).rejects.toThrow(
        ForbiddenException,
      );
    });
  });
});
