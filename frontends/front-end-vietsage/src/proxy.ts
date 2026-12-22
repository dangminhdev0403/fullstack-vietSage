import { type NextRequest, NextResponse } from "next/server";

import { auth } from "./auth";
import { createRequestRedirectUrl } from "./features/auth/utils/redirect-isolation-core";
import { isAllowedApiMutationRequest } from "./features/security/api-mutation-origin";
import {
  LEGACY_LOGIN_PATH,
  LOGIN_PATH,
  isScannerApprovalPath,
} from "./features/auth/utils/login-route";
import {
  canAccessPathByRoles,
  getDefaultPathForRoles,
  resolveCrossWorkspaceEquivalent,
  sanitizeInternalCallbackUrl,
} from "./libs/rbac";
import { runtimeConsole } from "./core/logging/runtime-console";

const protectedPrefixes = [
  "/admin",
  "/finance",
  "/sales",
  "/localmate",
  "/owner",
  "/staff",
  "/hotels",
  "/service",
] as const;
const authRoutes = new Set<string>([LOGIN_PATH, LEGACY_LOGIN_PATH]);
const nextAuthCookiePrefixes = [
  "next-auth.",
  "__Secure-next-auth.",
  "__Host-next-auth.",
  "authjs.",
  "__Secure-authjs.",
  "__Host-authjs.",
] as const;
const REFRESH_SESSION_EARLY_MS = 2_000;
const BOOKING_INTERNAL_PREFIX = "/booking-site";
const DEFAULT_BOOKING_HOSTS = new Set<string>([
  "booking.vietsage.com",
  "booking.vietsage.localhost",
  "booking.localhost",
]);

function getBookingStorefrontHosts(): Set<string> {
  const extra = process.env.BOOKING_STOREFRONT_HOSTS;
  if (!extra) return DEFAULT_BOOKING_HOSTS;
  const merged = new Set(DEFAULT_BOOKING_HOSTS);
  for (const raw of extra.split(",")) {
    const normalized = raw.trim().toLowerCase().replace(/:\d+$/, "");
    if (normalized) merged.add(normalized);
  }
  return merged;
}

function extractRequestHostname(request: NextRequest): string {
  const rawHost =
    request.headers.get("x-forwarded-host")?.split(",", 1)[0]?.trim() ||
    request.headers.get("host")?.split(",", 1)[0]?.trim() ||
    request.nextUrl.hostname;
  return rawHost.toLowerCase().replace(/:\d+$/, "");
}

function isBookingStorefrontHost(hostname: string): boolean {
  return getBookingStorefrontHosts().has(hostname);
}

function isBookingStorefrontPublicPath(pathname: string): boolean {
  return (
    pathname === "/" ||
    matchesPrefix(pathname, "/hotels") ||
    matchesPrefix(pathname, "/properties") ||
    pathname === "/booking/lookup" ||
    pathname === "/booking/payment" ||
    pathname === "/booking/confirmation"
  );
}

function handleBookingStorefrontRequest(
  request: NextRequest,
  rawPathname: string,
): NextResponse {
  let decodedPath = rawPathname;
  try {
    decodedPath = decodeURIComponent(rawPathname);
  } catch {
    decodedPath = rawPathname;
  }

  const trimmedPath = decodedPath.trim();
  if (decodedPath !== trimmedPath) {
    const cleanUrl = request.nextUrl.clone();
    cleanUrl.pathname = trimmedPath || "/";
    return NextResponse.redirect(cleanUrl);
  }

  const pathname = trimmedPath || "/";

  // Normalize direct hits on internal prefix back to clean subdomain URLs.
  if (matchesPrefix(pathname, BOOKING_INTERNAL_PREFIX)) {
    const stripped = pathname.slice(BOOKING_INTERNAL_PREFIX.length) || "/";
    const cleanUrl = request.nextUrl.clone();
    cleanUrl.pathname = stripped;
    return NextResponse.redirect(cleanUrl, 308);
  }

  if (isBookingStorefrontPublicPath(pathname)) {
    const rewriteUrl = request.nextUrl.clone();
    rewriteUrl.pathname =
      pathname === "/"
        ? BOOKING_INTERNAL_PREFIX
        : `${BOOKING_INTERNAL_PREFIX}${pathname}`;
    return NextResponse.rewrite(rewriteUrl);
  }

  // Block PMS/internal/auth routes from being served on the public booking subdomain.
  return new NextResponse("Not Found", { status: 404 });
}

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function isPublicLocalMateRoute(pathname: string): boolean {
  return pathname === "/localmate/payment-return";
}

function isForcedReauth(request: NextRequest): boolean {
  return request.nextUrl.searchParams.get("reauth") === "1";
}

function isNextAuthCookie(cookieName: string): boolean {
  return nextAuthCookiePrefixes.some((prefix) => cookieName.startsWith(prefix));
}

function clearNextAuthCookies(
  request: NextRequest,
  response: NextResponse,
): NextResponse {
  const nextAuthCookieNames = request.cookies
    .getAll()
    .concat(response.cookies.getAll())
    .map((cookie) => cookie.name)
    .filter((cookieName) => isNextAuthCookie(cookieName));

  for (const cookieName of new Set(nextAuthCookieNames)) {
    const requiresSecureFlag =
      cookieName.startsWith("__Secure-") || cookieName.startsWith("__Host-");

    response.cookies.set({
      name: cookieName,
      value: "",
      path: "/",
      maxAge: 0,
      expires: new Date(0),
      secure: requiresSecureFlag,
    });
  }

  return response;
}

function buildLoginRedirect(request: NextRequest): NextResponse {
  const loginUrl = createRequestRedirectUrl(LOGIN_PATH, request);
  const callbackSource = request.nextUrl.clone();

  // Prevent callbackUrl nesting growth when a protected URL already carries callbackUrl
  callbackSource.searchParams.delete("callbackUrl");
  callbackSource.searchParams.delete("__refreshed");

  const callbackUrl = sanitizeInternalCallbackUrl(
    `${callbackSource.pathname}${callbackSource.search}`,
  );

  loginUrl.searchParams.set("callbackUrl", callbackUrl);
  loginUrl.searchParams.set("reauth", "1");

  return NextResponse.redirect(loginUrl);
}

function getStringTokenField(token: unknown, field: string): string | null {
  if (!token || typeof token !== "object" || Array.isArray(token)) {
    return null;
  }

  const value = (token as Record<string, unknown>)[field];

  return typeof value === "string" && value.length > 0 ? value : null;
}

function getNumberTokenField(token: unknown, field: string): number | null {
  if (!token || typeof token !== "object" || Array.isArray(token)) {
    return null;
  }

  const value = (token as Record<string, unknown>)[field];

  return typeof value === "number" ? value : null;
}

function buildRefreshSessionRedirect(request: NextRequest): NextResponse {
  const refreshUrl = createRequestRedirectUrl(
    "/api/auth/refresh-session",
    request,
  );
  const callbackSource = request.nextUrl.clone();

  callbackSource.searchParams.delete("callbackUrl");
  callbackSource.searchParams.delete("__refreshed");
  refreshUrl.searchParams.set(
    "callbackUrl",
    sanitizeInternalCallbackUrl(
      `${callbackSource.pathname}${callbackSource.search}`,
    ),
  );

  return NextResponse.redirect(refreshUrl);
}

const authenticatedProxy = auth((request) => {
  const rawPathname = request.nextUrl.pathname;
  let decodedPath = rawPathname;
  try {
    decodedPath = decodeURIComponent(rawPathname);
  } catch {
    decodedPath = rawPathname;
  }

  // 1. Sanitize trailing whitespace / encoded spaces (e.g. /localmate/guides%20)
  const trimmedPath = decodedPath.trim();
  if (decodedPath !== trimmedPath) {
    const cleanUrl = request.nextUrl.clone();
    cleanUrl.pathname = trimmedPath;
    return NextResponse.redirect(cleanUrl);
  }

  // 2. Redirect legacy /admin/localmate/* to dedicated /localmate/* workspace
  if (
    trimmedPath === "/admin/localmate" ||
    trimmedPath.startsWith("/admin/localmate/")
  ) {
    const localMatePath = trimmedPath.replace(
      /^\/admin\/localmate/,
      "/localmate",
    );
    const targetUrl = request.nextUrl.clone();
    targetUrl.pathname = localMatePath;
    return NextResponse.redirect(targetUrl);
  }

  const pathname = trimmedPath;

  if (pathname.startsWith("/api/")) {
    return isAllowedApiMutationRequest(request)
      ? NextResponse.next()
      : NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }

  const isProtectedRoute =
    !isPublicLocalMateRoute(pathname) &&
    (isScannerApprovalPath(pathname) ||
      protectedPrefixes.some((prefix) => matchesPrefix(pathname, prefix)));
  const isAuthRoute = authRoutes.has(pathname);

  if (!isProtectedRoute && !isAuthRoute) {
    return NextResponse.next();
  }

  if (isAuthRoute && isForcedReauth(request)) {
    return NextResponse.next();
  }

  const session = request.auth;

  if (isProtectedRoute && !session) {
    runtimeConsole.info("[AUTH_PROXY_REDIRECT_NO_SESSION]", { pathname });
    return buildLoginRedirect(request);
  }

  const authError = session ? getStringTokenField(session, "authError") : null;
  const activeRoleCode = session
    ? getStringTokenField(session, "activeRoleCode")
    : null;
  const canRefresh = session?.canRefresh === true;
  const accessTokenExpiresAt = session
    ? getNumberTokenField(session, "accessTokenExpiresAt")
    : null;

  if (isProtectedRoute && authError) {
    runtimeConsole.info("[AUTH_PROXY_REDIRECT_AUTH_ERROR]", { pathname, authError });
    return buildLoginRedirect(request);
  }

  if (isProtectedRoute && !canRefresh) {
    runtimeConsole.info("[AUTH_PROXY_REDIRECT_NOT_REFRESHABLE]", { pathname });
    return buildLoginRedirect(request);
  }

  if (isProtectedRoute && !activeRoleCode) {
    runtimeConsole.info("[AUTH_PROXY_REDIRECT_ACTIVE_ROLE_MISSING]", { pathname });
    return buildLoginRedirect(request);
  }

  const lastRefreshAt = Number(request.cookies.get("__vs_refresh_at")?.value);
  const recentlyRefreshed =
    Number.isFinite(lastRefreshAt) && Date.now() - lastRefreshAt < 15_000;
  const hasRefreshed =
    request.nextUrl.searchParams.has("__refreshed") || recentlyRefreshed;

  if (
    isProtectedRoute &&
    !hasRefreshed &&
    typeof accessTokenExpiresAt === "number" &&
    accessTokenExpiresAt <= Date.now() + REFRESH_SESSION_EARLY_MS
  ) {
    runtimeConsole.info("[AUTH_REFRESH_GATE_START]", {
      source: "proxy",
      pathname,
      accessTokenExpiresAt,
      timestamp: Date.now(),
    });

    return buildRefreshSessionRedirect(request);
  }

  if (isProtectedRoute) {
    runtimeConsole.info("[AUTH_PROXY_ALLOW_REFRESHABLE_SESSION]", { pathname });
  }

  if (isAuthRoute && session && !authError && canRefresh && activeRoleCode) {
    const redirectUrl = createRequestRedirectUrl(
      getDefaultPathForRoles([activeRoleCode]),
      request,
    );

    return NextResponse.redirect(redirectUrl);
  }

  // Cross-workspace guard: if the user's role cannot access this protected prefix,
  // redirect to their correct dashboard instead of letting the layout return notFound().
  if (
    isProtectedRoute &&
    activeRoleCode &&
    !canAccessPathByRoles([activeRoleCode], pathname)
  ) {
    const correctPath =
      resolveCrossWorkspaceEquivalent(
        [activeRoleCode],
        `${pathname}${request.nextUrl.search}`,
      ) ?? getDefaultPathForRoles([activeRoleCode]);

    const targetPathname = correctPath.split("?")[0];
    if (targetPathname === pathname) {
      return NextResponse.next();
    }

    runtimeConsole.info("[AUTH_PROXY_CROSS_WORKSPACE_REDIRECT]", {
      pathname,
      activeRoleCode,
      correctPath,
    });
    return NextResponse.redirect(
      createRequestRedirectUrl(correctPath, request),
    );
  }

  return NextResponse.next();
});

export async function proxy(...args: Parameters<typeof authenticatedProxy>) {
  const request = args[0];
  const hostname = extractRequestHostname(request);
  const rawPathname = request.nextUrl.pathname;

  if (isBookingStorefrontHost(hostname)) {
    return handleBookingStorefrontRequest(request, rawPathname);
  }

  if (matchesPrefix(rawPathname, BOOKING_INTERNAL_PREFIX)) {
    return new NextResponse("Not Found", { status: 404 });
  }

  const response = await authenticatedProxy(...args);
  if (!response) return response;

  const location = response.headers.get("location");
  const destination = location ? new URL(location, request.url) : request.nextUrl;
  const resetsSession = authRoutes.has(destination.pathname) &&
    destination.searchParams.get("reauth") === "1";

  // Auth.js appends rolling cookies after its callback; clear the final response.
  return resetsSession
    ? clearNextAuthCookies(request, new NextResponse(response.body, response))
    : response;
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|.*\\..*).*)",
    "/api/biometric-workstations/hotels/:hotelId/pairing",
    "/api/auth/scanner/account/authorize",
    "/api/vietradar/leads/:id",
  ],
};
