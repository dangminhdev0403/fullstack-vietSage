import type { paths } from "@/generated/openapi/v1";

type JsonRequestBody<TOperation> = TOperation extends {
  requestBody: { content: { "application/json": infer TBody } };
}
  ? TBody
  : never;

type JsonResponseBody<TResponses, TStatus extends PropertyKey> = TStatus extends keyof TResponses
  ? TResponses[TStatus] extends { content: { "application/json": infer TBody } }
    ? TBody
    : never
  : never;

type ResponseByStatus<TOperation, TStatus extends number> = TOperation extends { responses: infer TResponses }
  ? JsonResponseBody<TResponses, TStatus | `${TStatus}`>
  : never;

type LoginOperation = paths["/auth/login"]["post"];
type RefreshOperation = paths["/auth/refresh"]["post"];
type LogoutOperation = paths["/auth/logout"]["post"];
type MeOperation = paths["/auth/me"]["get"];

export type AuthLoginRequest = JsonRequestBody<LoginOperation>;
export type AuthRefreshRequest = JsonRequestBody<RefreshOperation>;

export type AuthLoginResponseEnvelope = ResponseByStatus<LoginOperation, 200>;
export type AuthRefreshResponseEnvelope = ResponseByStatus<RefreshOperation, 201>;
export type AuthLogoutResponseEnvelope = ResponseByStatus<LogoutOperation, 200>;
export type AuthMeResponseEnvelope = ResponseByStatus<MeOperation, 200>;

export type AuthTokensData = AuthLoginResponseEnvelope["data"];
export type AuthProfileData = AuthMeResponseEnvelope["data"];
export type AuthActiveRole = AuthProfileData["activeRole"];
export type AuthTenant = AuthProfileData["tenants"][number];
export type AuthAccessibleHotel = AuthProfileData["accessibleHotels"][number];

type ScannerExchangeOperation = paths["/auth/scanner/account/exchange"]["post"];
type ScannerRefreshOperation = paths["/auth/scanner/account/refresh"]["post"];
type ScannerWebTicketOperation = paths["/auth/scanner/account/web-ticket"]["post"];
type ScannerRestoreOperation = paths["/auth/scanner/account/restore"]["post"];

export type ScannerExchangeRequest = JsonRequestBody<ScannerExchangeOperation>;
export type ScannerRefreshRequest = JsonRequestBody<ScannerRefreshOperation>;
export type ScannerTokenData = ResponseByStatus<ScannerExchangeOperation, 200>["data"];
export type ScannerWebTicketData = ResponseByStatus<ScannerWebTicketOperation, 200>["data"];
export type ScannerRestoreRequest = JsonRequestBody<ScannerRestoreOperation>;
export type ScannerRestoreData = ResponseByStatus<ScannerRestoreOperation, 200>["data"];
