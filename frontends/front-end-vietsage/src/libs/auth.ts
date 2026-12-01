import type { NextAuthConfig } from "next-auth";
import type { JWT } from "next-auth/jwt";

import { getToken } from "@auth/core/jwt";
import CredentialsProvider from "next-auth/providers/credentials";
import { z } from "zod";

import { AuthServiceError } from "@/features/auth/service/auth-service";
import { authService } from "@/features/auth/service/auth-service-instance";
import { resolveSessionCookiePolicy } from "@/libs/auth-cookie-policy";
import { resolveAuthSecret } from "@/libs/auth-secret";

export type UserRole = "admin" | "tenant_owner" | "staff" | "guest";

type AuthorizedUser = {
  id: string;
  roles: string[];
  activeRoleCode: string;
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: number;
};

type SessionTokenUpdate = {
  accessToken?: unknown;
  refreshToken?: unknown;
  accessTokenExpiresAt?: unknown;
  authError?: unknown;
};

const standardCredentialsSchema = z.object({
  email: z
    .string()
    .transform((val) => val.replace(/\s+/g, ""))
    .pipe(z.string().email()),
  password: z.string().min(8),
});

const scannerRestoreCredentialsSchema = z.object({
  scannerRestoreTicket: z.string().trim().min(16).max(255),
});

const credentialsSchema = z.union([
  standardCredentialsSchema,
  scannerRestoreCredentialsSchema,
]);

function toMinimalJwtToken(token: JWT): JWT {
  const minimalToken: JWT = {};

  if (typeof token.sub === "string") {
    minimalToken.sub = token.sub;
  }

  if (typeof token.userId === "string") {
    minimalToken.userId = token.userId;
  }

  if (Array.isArray(token.roles)) {
    minimalToken.roles = token.roles;
  }

  if (typeof token.activeRoleCode === "string") {
    minimalToken.activeRoleCode = token.activeRoleCode;
  }

  if (typeof token.accessToken === "string") {
    minimalToken.accessToken = token.accessToken;
  }

  if (typeof token.refreshToken === "string") {
    minimalToken.refreshToken = token.refreshToken;
  }

  if (typeof token.accessTokenExpiresAt === "number") {
    minimalToken.accessTokenExpiresAt = token.accessTokenExpiresAt;
  }

  if (typeof token.authError === "string" && token.authError.length > 0) {
    minimalToken.authError = token.authError;
  }

  return minimalToken;
}

function returnJwtToken(token: JWT): JWT {
  return toMinimalJwtToken(token);
}

function applySessionTokenUpdate(token: JWT, update: SessionTokenUpdate): void {
  if (typeof update.accessToken === "string") {
    token.accessToken = update.accessToken;
  }

  if (typeof update.refreshToken === "string") {
    token.refreshToken = update.refreshToken;
  }

  if (typeof update.accessTokenExpiresAt === "number") {
    token.accessTokenExpiresAt = update.accessTokenExpiresAt;
  }

  if (typeof update.authError === "string" && update.authError.length > 0) {
    token.authError = update.authError;
  } else if (update.authError === null || update.authError === undefined) {
    token.authError = undefined;
  }
}

export const authOptions = {
  basePath: "/api/auth",
  trustHost: true,
  secret: resolveAuthSecret(),
  logger: {
    error: (message) => console.error("[NEXT_AUTH_ERROR]", message),
    warn: (message) => console.warn("[NEXT_AUTH_WARN]", message),
    debug: (message) => console.debug("[NEXT_AUTH_DEBUG]", message),
  },

  session: {
    strategy: "jwt",
  },
  pages: {
    signIn: "/dangnhap",
  },
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, request) {
        const parsed = credentialsSchema.safeParse(credentials);
        if (!parsed.success) {
          return null;
        }

        try {
          let result;
          if ("scannerRestoreTicket" in parsed.data) {
            const { cookies } = await import("next/headers");
            const cookieStore = await cookies();
            const persistentConsent = cookieStore.get("vs_scanner_consent_proof")?.value;
            const onceConsent = cookieStore.get("vs_scanner_consent_once")?.value;
            const consentCookie = onceConsent || persistentConsent;
            const secret = resolveAuthSecret();
            if (!consentCookie || !secret) return null;

            const browserSession = await getToken({
              req: { headers: request.headers },
              secret,
              ...resolveSessionCookiePolicy(request.headers),
            });
            if (!browserSession?.authError && (browserSession?.userId || browserSession?.sub)) {
              return null;
            }

            if (onceConsent) {
              try {
                cookieStore.delete("vs_scanner_consent_once");
              } catch {
                // Cookie will expire automatically after 60s if deletion is unavailable here.
              }
            }

            result = await authService.restoreScannerSession(
              parsed.data.scannerRestoreTicket,
              consentCookie,
            );
          } else {
            result = await authService.login({
              email: parsed.data.email.toLowerCase(),
              password: parsed.data.password,
            });
          }

          const user: AuthorizedUser = {
            id: result.identity.id,
            roles: result.identity.roles,
            activeRoleCode: result.identity.activeRole.code,
            accessToken: result.tokens.accessToken,
            refreshToken: result.tokens.refreshToken,
            accessTokenExpiresAt: result.tokens.accessTokenExpiresAt,
          };

          return user;
        } catch (error) {
          if (
            error instanceof AuthServiceError &&
            (error.code === "INVALID_CREDENTIALS" || error.code === "UNAUTHORIZED")
          ) {
            return null;
          }

          if (
            error &&
            typeof error === "object" &&
            "status" in error &&
            (error.status === 400 ||
              error.status === 401 ||
              error.status === 403 ||
              error.status === 409)
          ) {
            return null;
          }

          throw new Error("AUTH_SERVICE_UNAVAILABLE");
        }
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user, trigger, session }) {
      if (user) {
        const authorizedUser = user as AuthorizedUser;

        token.sub = authorizedUser.id;
        token.userId = authorizedUser.id;
        token.roles = authorizedUser.roles;
        token.activeRoleCode = authorizedUser.activeRoleCode;
        token.accessToken = authorizedUser.accessToken;
        token.refreshToken = authorizedUser.refreshToken;
        token.accessTokenExpiresAt = authorizedUser.accessTokenExpiresAt;
        token.authError = undefined;

        return returnJwtToken(token);
      }

      if (trigger === "update" && session && typeof session === "object") {
        applySessionTokenUpdate(token, session as SessionTokenUpdate);

        return returnJwtToken(token);
      }

      return returnJwtToken(token);
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id =
          typeof token.userId === "string" ? token.userId : (token.sub ?? "");
        session.user.roles = Array.isArray(token.roles)
          ? token.roles.filter((role): role is string => typeof role === "string")
          : [];
      }

      session.accessTokenExpiresAt =
        typeof token.accessTokenExpiresAt === "number"
          ? token.accessTokenExpiresAt
          : null;
      session.activeRoleCode =
        typeof token.activeRoleCode === "string" ? token.activeRoleCode : null;
      session.authError =
        typeof token.authError === "string" ? token.authError : null;
      session.canRefresh =
        typeof token.refreshToken === "string" && token.refreshToken.length > 0;

      return session;
    },
  },
  events: {
    async signOut(message) {
      const { cookies } = await import("next/headers");
      const cookieStore = await cookies();
      cookieStore.delete("vs_scanner_consent_proof");
      cookieStore.delete("vs_scanner_consent_once");

      const token = "token" in message ? message.token : null;
      const accessToken =
        typeof token?.accessToken === "string" ? token.accessToken : null;
      if (!accessToken) {
        return;
      }

      if (await authService.logout(accessToken)) return;

      if (typeof token?.refreshToken === "string") {
        try {
          const renewed = await authService.refresh(token.refreshToken, crypto.randomUUID());
          await authService.logout(renewed.accessToken);
        } catch {
          // An expired or already revoked refresh token cannot establish a new session.
        }
      }
    },
  },
} satisfies NextAuthConfig;
