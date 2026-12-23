import { randomUUID } from "crypto";
import { Injectable, NestMiddleware } from "@nestjs/common";
import { NextFunction, Request, Response } from "express";
import { REQUEST_ID_HEADER } from "../constants/request.constants";
import { RequestContext } from "../logging/request-context";

interface RequestWithId extends Request {
  requestId?: string;
}

const VALID_REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(req: RequestWithId, res: Response, next: NextFunction): void {
    const requestIdHeader = req.header(REQUEST_ID_HEADER)?.trim();
    const requestId =
      requestIdHeader && VALID_REQUEST_ID_PATTERN.test(requestIdHeader)
        ? requestIdHeader
        : randomUUID();

    const rawUrl = req.originalUrl ?? req.url;
    const pathWithoutQuery = stripQuery(rawUrl);

    req.requestId = requestId;
    res.setHeader(REQUEST_ID_HEADER, requestId);

    RequestContext.run(
      {
        requestId,
        method: req.method,
        url: pathWithoutQuery,
        hotelId: extractHotelIdFromPath(pathWithoutQuery),
        tenantId: normalizeHeaderId(req.header("x-tenant-id")),
        releaseSha: resolveReleaseSha(),
        ip: resolveIp(req),
        userAgent: req.header("user-agent"),
      },
      next,
    );
  }
}

function stripQuery(rawUrl: string): string {
  const queryIndex = rawUrl.indexOf("?");
  return queryIndex >= 0 ? rawUrl.slice(0, queryIndex) : rawUrl;
}

function extractHotelIdFromPath(pathname: string): string | undefined {
  const match = pathname.match(/\/hotels\/([A-Za-z0-9_-]{4,64})(?:\/|$)/);
  const id = match?.[1];
  if (!id) return undefined;
  return /^(?:c[a-z0-9]{24}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(id)
    ? id
    : undefined;
}

function normalizeHeaderId(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  return /^[A-Za-z0-9_-]{4,64}$/.test(trimmed) ? trimmed : undefined;
}

function resolveReleaseSha(): string {
  const candidate =
    process.env.RELEASE_SHA?.trim() ||
    process.env.GIT_SHA?.trim() ||
    process.env.APP_RELEASE_SHA?.trim();
  if (!candidate) return "local-dev";
  return candidate.slice(0, 64);
}

function resolveIp(req: Request): string | undefined {
  const forwardedFor = req.header("x-forwarded-for");
  if (forwardedFor?.trim()) {
    return forwardedFor.split(",")[0]?.trim();
  }

  return req.ip;
}
