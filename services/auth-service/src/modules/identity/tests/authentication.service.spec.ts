import { UnauthorizedException } from "@nestjs/common";
import { AuthSessionStatus, UserStatus, UserType } from "@prisma/client";
import { JwtService } from "@nestjs/jwt";
import { createHash } from "node:crypto";
import * as argon2 from "argon2";
import { AuthService } from "../application/authentication.service";
import { AuthRepository } from "../infrastructure/repositories/auth.repository";

describe("AuthService", () => {
  let service: AuthService;
  let repository: Record<string, jest.Mock>;
  let jwtService: { signAsync: jest.Mock; verifyAsync: jest.Mock };

  beforeEach(() => {
    repository = {
      findUserByEmail: jest.fn(),
      findUserById: jest.fn(),
      findPrimaryActiveRoleIdByUserId: jest.fn(),
      countActiveRoleByUserId: jest.fn().mockResolvedValue(1),
      updateUserPasswordHash: jest.fn(),
      updateUserLastLogin: jest.fn(),
      createAuthSession: jest.fn(),
      findAuthSessionByCurrentRefreshHash: jest.fn(),
      findAuthSessionByHistoricalRefreshHash: jest.fn(),
      findRefreshIdempotency: jest.fn(),
      rotateAuthSession: jest.fn(),
      migrateLegacyRefreshToken: jest.fn(),
      findRefreshTokenWithUserByHash: jest.fn(),
      findAuthSessionById: jest.fn(),
      revokeAuthSession: jest.fn(),
      revokeAuthSessionFamily: jest.fn(),
      revokeAuthSessionsByUserId: jest.fn(),
      changePasswordAndRevokeSessions: jest.fn(),
      revokeUserSessionsAndRefreshTokens: jest.fn(),
      revokeAuthSessionsByRoleId: jest.fn(),
      revokeAuthSessionsByUserRole: jest.fn(),
      findUserProfileWithRelations: jest.fn(),
    };
    jwtService = {
      signAsync: jest.fn().mockResolvedValue("access-token"),
      verifyAsync: jest.fn(),
    };
    service = new AuthService(
      repository as unknown as AuthRepository,
      jwtService as unknown as JwtService,
    );
  });

  it("returns only the active session role capabilities in the auth/me contract", async () => {
    repository.findUserProfileWithRelations.mockResolvedValue({
      id: "u1",
      email: "frontdesk@vietsage.local",
      fullName: "Front Desk",
      status: UserStatus.ACTIVE,
      userRoles: [
        {
          role: {
            id: "role-frontdesk",
            code: "HOTEL_FRONTDESK",
            name: "Front Desk",
            rolePermissions: [
              { permission: { path: "hotel.stays.view" } },
              { permission: { path: "hotel.stays.manage" } },
            ],
          },
        },
        {
          role: {
            id: "role-backup",
            code: "HOTEL_FRONTDESK_BACKUP",
            name: "Front Desk Backup",
            rolePermissions: [{ permission: { path: "hotel.billing.view" } }],
          },
        },
      ],
      tenantUsers: [
        { tenantId: "tenant-1", tenant: { id: "tenant-1", code: "T1", name: "Tenant 1" } },
      ],
      hotelAssignments: [
        {
          hotel: {
            id: "hotel-2",
            tenantId: "tenant-1",
            code: "H2",
            name: "Hotel 2",
            status: "ACTIVE",
          },
        },
        {
          hotel: {
            id: "hotel-outside-tenant",
            tenantId: "tenant-2",
            code: "HX",
            name: "Hotel outside tenant",
            status: "ACTIVE",
          },
        },
        {
          hotel: {
            id: "hotel-1",
            tenantId: "tenant-1",
            code: "H1",
            name: "Hotel 1",
            status: "ACTIVE",
          },
        },
      ],
    });

    await expect(service.getMe("u1", "role-frontdesk")).resolves.toMatchObject({
      roles: ["HOTEL_FRONTDESK", "HOTEL_FRONTDESK_BACKUP"],
      activeRole: {
        id: "role-frontdesk",
        code: "HOTEL_FRONTDESK",
        name: "Front Desk",
        baseRoleCode: null,
      },
      permissions: ["hotel.stays.manage", "hotel.stays.view"],
      accessibleHotels: [
        { id: "hotel-1", code: "H1", name: "Hotel 1", tenantId: "tenant-1", enabledFeatures: [] },
        { id: "hotel-2", code: "H2", name: "Hotel 2", tenantId: "tenant-1", enabledFeatures: [] },
      ],
    });
  });

  it("exposes only the active role base code for custom housekeeping", async () => {
    repository.findUserProfileWithRelations.mockResolvedValue({
      id: "u-housekeeping",
      email: "housekeeping@vietsage.local",
      fullName: "Housekeeping",
      status: UserStatus.ACTIVE,
      userRoles: [
        {
          role: {
            id: "role-custom",
            code: "CUSTOM_HOUSEKEEPING",
            name: "East Wing",
            baseRole: { code: "HOTEL_HOUSEKEEPING" },
            rolePermissions: [],
          },
        },
        {
          role: {
            id: "role-other",
            code: "CUSTOM_MANAGER",
            name: "Manager",
            baseRole: { code: "HOTEL_MANAGER" },
            rolePermissions: [],
          },
        },
      ],
      tenantUsers: [],
      hotelAssignments: [],
    });

    const profile = await service.getMe("u-housekeeping", "role-custom");
    expect(profile.activeRole).toEqual({
      id: "role-custom",
      code: "CUSTOM_HOUSEKEEPING",
      name: "East Wing",
      baseRoleCode: "HOTEL_HOUSEKEEPING",
    });
  });

  it("fails closed when the session role is absent from active user roles", async () => {
    repository.findUserProfileWithRelations.mockResolvedValue({
      id: "u1",
      email: "frontdesk@vietsage.local",
      fullName: "Front Desk",
      status: UserStatus.ACTIVE,
      userRoles: [],
      tenantUsers: [],
      hotelAssignments: [],
    });

    await expect(service.getMe("u1", "revoked-role")).rejects.toThrow(UnauthorizedException);
  });

  it("returns the tenant hotel to TENANT_OWNER without a staff assignment", async () => {
    repository.findUserProfileWithRelations.mockResolvedValue({
      id: "owner-1",
      email: "owner@vietsage.local",
      fullName: "Owner",
      status: UserStatus.ACTIVE,
      userRoles: [
        {
          role: {
            id: "role-owner",
            code: "TENANT_OWNER",
            name: "Tenant Owner",
            baseRole: null,
            rolePermissions: [{ permission: { path: "hotel.dashboard.view" } }],
          },
        },
      ],
      tenantUsers: [
        {
          tenantId: "tenant-1",
          tenant: {
            id: "tenant-1",
            code: "T1",
            name: "Tenant 1",
            hotel: { id: "hotel-1", tenantId: "tenant-1", code: "H1", name: "Hotel 1" },
          },
        },
      ],
      hotelAssignments: [],
    });

    await expect(service.getMe("owner-1", "role-owner")).resolves.toMatchObject({
      accessibleHotels: [
        { id: "hotel-1", tenantId: "tenant-1", code: "H1", name: "Hotel 1", enabledFeatures: [] },
      ],
    });
  });

  it("projects canonical enabledFeatures in stable registry order on accessibleHotels", async () => {
    repository.findUserProfileWithRelations.mockResolvedValue({
      id: "u1",
      email: "frontdesk@vietsage.local",
      fullName: "Front Desk",
      status: UserStatus.ACTIVE,
      userRoles: [
        {
          role: {
            id: "role-frontdesk",
            code: "HOTEL_FRONTDESK",
            name: "Front Desk",
            baseRole: null,
            rolePermissions: [],
          },
        },
      ],
      tenantUsers: [
        {
          tenantId: "tenant-1",
          tenant: { id: "tenant-1", code: "T1", name: "T1", hotel: null },
        },
      ],
      hotelAssignments: [
        {
          hotel: {
            id: "hotel-1",
            tenantId: "tenant-1",
            code: "H1",
            name: "Hotel 1",
            status: "ACTIVE",
            featureEntitlements: [
              { featureKey: "frontdesk.hn2n_cccd_scanner" },
              { featureKey: "unknown.future_feature" },
              { featureKey: "guest.ai_floating_chat" },
            ],
          },
        },
      ],
    });

    const res = await service.getMe("u1", "role-frontdesk");
    expect(res.accessibleHotels[0].enabledFeatures).toEqual([
      "guest.ai_floating_chat",
      "frontdesk.hn2n_cccd_scanner",
    ]);
  });

  it("performs an Argon2 verification even when the account does not exist", async () => {
    repository.findUserByEmail.mockResolvedValue(null);
    const verifyPassword = jest.spyOn(
      service as unknown as {
        verifyPassword: (
          plainPassword: string,
          storedPasswordHash: string,
        ) => Promise<{ valid: boolean }>;
      },
      "verifyPassword",
    );

    await expect(
      service.validateUser("missing@vietsage.local", "WrongPassword123!"),
    ).rejects.toThrow(UnauthorizedException);

    expect(verifyPassword).toHaveBeenCalledWith(
      "WrongPassword123!",
      expect.stringMatching(/^\$argon2/),
    );
  });

  it("validates an active user and upgrades a legacy password hash", async () => {
    repository.findUserByEmail.mockResolvedValue({
      id: "u1",
      email: "admin@vietsage.local",
      status: UserStatus.ACTIVE,
      passwordHash: createHash("sha256").update("Password123!").digest("hex"),
    });
    repository.findPrimaryActiveRoleIdByUserId.mockResolvedValue({ roleId: "r1" });

    await expect(service.validateUser("admin@vietsage.local", "Password123!")).resolves.toEqual({
      userId: "u1",
      email: "admin@vietsage.local",
      roleId: "r1",
    });
    expect(repository.updateUserPasswordHash.mock.calls[0][1]).toEqual(
      expect.stringContaining("$argon2"),
    );
  });

  it("validates an argon2 password without rewriting it", async () => {
    repository.findUserByEmail.mockResolvedValue({
      id: "u1",
      email: "admin@vietsage.local",
      status: UserStatus.ACTIVE,
      passwordHash: await argon2.hash("Password123!"),
    });
    repository.findPrimaryActiveRoleIdByUserId.mockResolvedValue({ roleId: "r1" });

    await service.validateUser("admin@vietsage.local", "Password123!");
    expect(repository.updateUserPasswordHash).not.toHaveBeenCalled();
  });

  it("creates independent opaque sessions for repeated same-user login", async () => {
    const user = { userId: "u1", email: "admin@vietsage.local", roleId: "r1" };
    const [first, second] = await Promise.all([service.login(user), service.login(user)]);

    expect(first.refreshToken).toMatch(/^vsr_[A-Za-z0-9_-]+$/);
    expect(second.refreshToken).not.toBe(first.refreshToken);
    expect(second.sessionId).not.toBe(first.sessionId);
    expect(repository.createAuthSession).toHaveBeenCalledTimes(2);
    expect(repository).not.toHaveProperty("deleteRefreshTokensByUserId");
    expect(jwtService.signAsync).toHaveBeenCalledWith(
      expect.objectContaining({ sid: expect.any(String), roleId: "r1", type: "access" }),
      expect.objectContaining({ issuer: expect.any(String), audience: expect.any(String) }),
    );
  });

  it("returns one rotation result to 20 concurrent retries with the same key", async () => {
    const session = activeSession();
    let stored: { encryptedResult: string; requestFingerprint: string; idempotencyExpiresAt: Date };
    repository.findAuthSessionByCurrentRefreshHash.mockResolvedValue(session);
    repository.rotateAuthSession.mockImplementation(async (input) => {
      if (!stored) {
        stored = input;
        return true;
      }
      return false;
    });
    repository.findRefreshIdempotency.mockImplementation(async () => ({
      encryptedResult: stored.encryptedResult,
      requestFingerprint: stored.requestFingerprint,
      expiresAt: stored.idempotencyExpiresAt,
    }));

    const results = await Promise.all(
      Array.from({ length: 20 }, () => service.refresh(`vsr_${"a".repeat(64)}`, "retry-key")),
    );

    expect(repository.rotateAuthSession).toHaveBeenCalledTimes(20);
    expect(new Set(results.map((result) => result.refreshToken)).size).toBe(1);
    expect(new Set(results.map((result) => result.accessToken)).size).toBe(1);
  });

  it("revokes the refresh family when an old token is replayed with another key", async () => {
    repository.findAuthSessionByCurrentRefreshHash.mockResolvedValue(null);
    repository.findAuthSessionByHistoricalRefreshHash.mockResolvedValue({
      session: { id: "s1", refreshFamilyId: "family-1" },
    });
    repository.findRefreshIdempotency.mockResolvedValue(null);

    await expect(service.refresh(`vsr_${"b".repeat(64)}`, "different-key")).rejects.toThrow(
      UnauthorizedException,
    );
    expect(repository.revokeAuthSessionFamily).toHaveBeenCalledWith(
      "family-1",
      "REFRESH_TOKEN_REPLAYED",
    );
  });

  it("keeps desktop renewals and access tokens scoped to the Scanner client", async () => {
    const scannerSession = { ...activeSession(), scannerClient: true };
    repository.findAuthSessionById.mockResolvedValue(scannerSession);
    repository.findAuthSessionByCurrentRefreshHash.mockResolvedValue(scannerSession);
    repository.countActiveRoleByUserId.mockResolvedValue(1);
    repository.rotateAuthSession.mockResolvedValue(true);
    const refreshToken = `vsr_${"a".repeat(64)}`;

    await expect(service.refresh(refreshToken, "browser-key")).rejects.toMatchObject({
      status: 403,
    });
    expect(repository.rotateAuthSession).not.toHaveBeenCalled();
    await expect(service.refreshScannerSession(refreshToken, "scanner-key")).resolves.toMatchObject(
      { email: scannerSession.user.email },
    );
    await expect(service.validateJwtPayload(accessPayload())).rejects.toMatchObject({
      status: 403,
    });
    await expect(service.validateJwtPayload(accessPayload(), true)).resolves.toMatchObject({
      sessionId: "s1",
    });
    await expect(service.validateJwtPayload(accessPayload(), "any")).resolves.toMatchObject({
      sessionId: "s1",
    });

    repository.findAuthSessionById.mockResolvedValue(activeSession());
    await expect(service.validateJwtPayload(accessPayload(), true)).rejects.toMatchObject({
      status: 403,
    });
    await expect(service.validateJwtPayload(accessPayload(), "any")).resolves.toMatchObject({
      sessionId: "s1",
    });
  });

  it("migrates a valid legacy refresh JWT once", async () => {
    repository.findAuthSessionByCurrentRefreshHash.mockResolvedValue(null);
    repository.findAuthSessionByHistoricalRefreshHash.mockResolvedValue(null);
    jwtService.verifyAsync.mockResolvedValue({ sub: "u1", roleId: "r1", type: "refresh" });
    repository.findRefreshTokenWithUserByHash.mockResolvedValue({
      id: "legacy-1",
      userId: "u1",
      expiresAt: new Date(Date.now() + 60_000),
      user: { id: "u1", email: "admin@vietsage.local", status: UserStatus.ACTIVE },
    });
    repository.migrateLegacyRefreshToken.mockResolvedValue(true);

    const result = await service.refresh("legacy.jwt.token", "legacy-key");

    expect(result.refreshToken).toMatch(/^vsr_/);
    expect(repository.migrateLegacyRefreshToken).toHaveBeenCalledWith(
      expect.objectContaining({ legacyTokenId: "legacy-1", legacyTokenHash: expect.any(String) }),
    );
  });

  it("uses the session account for the authenticated actor's name and account type", async () => {
    const session = activeSession();
    repository.findAuthSessionById.mockResolvedValue({
      ...session,
      user: { ...session.user, fullName: "Minh Anh", userType: UserType.VIETSAGE_ADMIN },
    });

    await expect(service.validateJwtPayload(accessPayload())).resolves.toMatchObject({
      userId: session.user.id,
      fullName: "Minh Anh",
      userType: UserType.VIETSAGE_ADMIN,
    });
  });

  it("rejects an access JWT after its session is revoked", async () => {
    repository.findAuthSessionById.mockResolvedValue({
      ...activeSession(),
      status: AuthSessionStatus.REVOKED,
    });

    await expect(
      service.validateJwtPayload({
        jti: "j1",
        sid: "s1",
        sub: "u1",
        email: "admin@vietsage.local",
        roleId: "r1",
        type: "access",
      }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it("expires a stale session during access validation", async () => {
    repository.findAuthSessionById.mockResolvedValue({
      ...activeSession(),
      idleExpiresAt: new Date(Date.now() - 1),
    });

    await expect(service.validateJwtPayload(accessPayload())).rejects.toThrow(
      UnauthorizedException,
    );
    expect(repository.revokeAuthSession).toHaveBeenCalledWith("s1", "EXPIRED", "EXPIRED");
  });

  it("revokes all sessions when the account is disabled", async () => {
    repository.findAuthSessionById.mockResolvedValue({
      ...activeSession(),
      user: { ...activeSession().user, status: UserStatus.DISABLED },
    });

    await expect(service.validateJwtPayload(accessPayload())).rejects.toThrow(
      UnauthorizedException,
    );
    expect(repository.revokeUserSessionsAndRefreshTokens).toHaveBeenCalledWith(
      "u1",
      "USER_DISABLED",
    );
  });

  it("revokes the session when its role assignment is removed", async () => {
    repository.findAuthSessionById.mockResolvedValue(activeSession());
    repository.countActiveRoleByUserId.mockResolvedValue(0);

    await expect(service.validateJwtPayload(accessPayload())).rejects.toThrow(
      UnauthorizedException,
    );
    expect(repository.revokeAuthSession).toHaveBeenCalledWith("s1", "ROLE_CHANGED");
  });

  it("treats logout of an already revoked session as idempotent", async () => {
    repository.revokeAuthSession.mockResolvedValue({ count: 0 });
    await expect(service.logout("s1")).resolves.toBeUndefined();
  });

  describe("changePassword", () => {
    it("successfully changes password when current password matches and new password meets policy", async () => {
      const currentPassword = "CurrentPass1!";
      const newPassword = "NewPassword2@";
      const currentHash = await argon2.hash(currentPassword);

      repository.findUserById.mockResolvedValue({
        id: "u1",
        email: "user@vietsage.local",
        passwordHash: currentHash,
        status: UserStatus.ACTIVE,
      });
      repository.changePasswordAndRevokeSessions.mockResolvedValue(undefined);

      const res = await service.changePassword("u1", {
        currentPassword,
        newPassword,
      });

      expect(res).toEqual({ changed: true });
      expect(repository.changePasswordAndRevokeSessions).toHaveBeenCalledWith(
        "u1",
        expect.stringContaining("$argon2"),
      );
    });

    it("rejects when current password is wrong", async () => {
      const currentHash = await argon2.hash("CorrectPass1!");

      repository.findUserById.mockResolvedValue({
        id: "u1",
        email: "user@vietsage.local",
        passwordHash: currentHash,
        status: UserStatus.ACTIVE,
      });

      await expect(
        service.changePassword("u1", {
          currentPassword: "WrongPass1!",
          newPassword: "NewPassword2@",
        }),
      ).rejects.toThrow();
    });

    it("rejects when new password matches current password", async () => {
      const currentPassword = "SamePass1!";
      const currentHash = await argon2.hash(currentPassword);

      repository.findUserById.mockResolvedValue({
        id: "u1",
        email: "user@vietsage.local",
        passwordHash: currentHash,
        status: UserStatus.ACTIVE,
      });

      await expect(
        service.changePassword("u1", {
          currentPassword,
          newPassword: currentPassword,
        }),
      ).rejects.toThrow();
    });
  });
});

function activeSession() {
  return {
    id: "s1",
    userId: "u1",
    roleId: "r1",
    status: AuthSessionStatus.ACTIVE,
    version: 1,
    refreshFamilyId: "family-1",
    currentRefreshHash: "hash",
    idleExpiresAt: new Date(Date.now() + 60_000),
    absoluteExpiresAt: new Date(Date.now() + 120_000),
    user: { id: "u1", email: "admin@vietsage.local", status: UserStatus.ACTIVE },
  };
}

function accessPayload() {
  return {
    jti: "j1",
    sid: "s1",
    sub: "u1",
    email: "admin@vietsage.local",
    roleId: "r1",
    type: "access" as const,
  };
}
