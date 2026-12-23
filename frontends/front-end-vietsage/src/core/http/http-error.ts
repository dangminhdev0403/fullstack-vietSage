// @ts-expect-error Node's strip-types runner requires the explicit TypeScript extension.
import { readRequestIdFromHeaders } from "./request-id.ts";

export class HttpError extends Error {
  readonly status: number;
  readonly requestUrl: string;
  readonly data: unknown;
  readonly headers?: Headers;
  readonly requestId?: string;

  constructor(params: {
    message: string;
    status: number;
    requestUrl: string;
    data: unknown;
    headers?: Headers;
    requestId?: string;
  }) {
    super(params.message);
    this.name = "HttpError";
    this.status = params.status;
    this.requestUrl = params.requestUrl;
    this.data = params.data;
    this.headers = params.headers;
    this.requestId =
      params.requestId ?? readRequestIdFromHeaders(params.headers) ?? undefined;
  }
}
