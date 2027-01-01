import { Injectable } from "@nestjs/common";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import type { RadarRow } from "./bigquery-reader";

const statusResponseSchema = z.object({
  current: z
    .object({
      release: z.string().regex(/^\d{4}-\d{2}-\d{2}\.\d+$/),
      job_id: z.string().min(1),
      pilot: z.boolean().optional(),
    })
    .nullable()
    .optional(),
});

const syncLeadRowSchema = z.object({
  code: z.number().int().positive(),
  radar_id: z.string().min(1),
  overture_id: z.string().trim().min(1),
  market: z.string().trim().min(1),
  hotel_name: z.string().trim().nullable().optional(),
  address: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  website: z.string().nullable().optional(),
  room_count: z.number().int().positive().nullable().optional(),
  room_count_source_url: z.string().nullable().optional(),
  business_status: z.string().nullable().optional(),
  first_seen: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const syncPageSchema = z.object({
  release: z.string().nullable(),
  jobId: z.string().optional(),
  rows: z.array(syncLeadRowSchema),
  nextAfter: z.number().int().positive().nullable(),
});

type RadarConnection = { baseUrl: string; token: string };

function parseDotEnvToken(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx <= 0) continue;
    const key = trimmed.slice(0, idx).trim();
    const val = trimmed
      .slice(idx + 1)
      .trim()
      .replace(/^(['"])(.*)\1$/, "$2");
    out[key] = val;
  }
  return out;
}

@Injectable()
export class VietRadarServiceClient {
  private cachedFallback: RadarConnection | null | undefined;

  private async resolveConnection(): Promise<RadarConnection | null> {
    const envToken = process.env.RADAR_API_TOKEN?.trim();
    const envUrl = process.env.VIETRADAR_SERVICE_URL?.trim();
    if (envToken && envToken.length >= 32) {
      return {
        baseUrl: (envUrl || "http://127.0.0.1:8097").replace(/\/+$/, ""),
        token: envToken,
      };
    }
    if (process.env.NODE_ENV === "production" || process.env.JEST_WORKER_ID) {
      return null;
    }
    if (this.cachedFallback !== undefined) return this.cachedFallback;
    const candidates = [
      resolve(process.cwd(), "secrets/docker/vietradar-server.env"),
      resolve(process.cwd(), "../../secrets/docker/vietradar-server.env"),
    ];
    for (const candidate of candidates) {
      try {
        const parsed = parseDotEnvToken(await readFile(candidate, "utf8"));
        if (parsed.RADAR_API_TOKEN && parsed.RADAR_API_TOKEN.length >= 32) {
          const port = parsed.RADAR_PORT?.trim() || "8097";
          const bind = parsed.RADAR_BIND?.trim() || "127.0.0.1";
          const host = bind === "0.0.0.0" ? "127.0.0.1" : bind;
          this.cachedFallback = {
            baseUrl: (envUrl || `http://${host}:${port}`).replace(/\/+$/, ""),
            token: parsed.RADAR_API_TOKEN,
          };
          return this.cachedFallback;
        }
      } catch {
        // Ignore missing local dev env file
      }
    }
    this.cachedFallback = null;
    return null;
  }

  async fetchLatestScan(
    lastRelease?: string,
  ): Promise<{ release: string; jobId: string; rows: RadarRow[] } | null> {
    const conn = await this.resolveConnection();
    if (!conn) return null;

    const headers = { Authorization: `Bearer ${conn.token}` };
    const statusRes = await fetch(`${conn.baseUrl}/v1/status`, {
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (!statusRes.ok) throw new Error("VIETRADAR_SERVICE_STATUS");
    const status = statusResponseSchema.parse(await statusRes.json());
    const current = status.current;
    if (!current || current.pilot || current.release === lastRelease) return null;

    const rows: RadarRow[] = [];
    let after = 0;
    const seenCursors = new Set<number>();

    for (;;) {
      if (seenCursors.has(after)) throw new Error("VIETRADAR_SERVICE_CURSOR");
      seenCursors.add(after);
      const pageRes = await fetch(
        `${conn.baseUrl}/v1/sync-leads?after=${after}&limit=1500`,
        {
          headers,
          redirect: "error",
          signal: AbortSignal.timeout(20_000),
        },
      );
      if (!pageRes.ok) throw new Error("VIETRADAR_SERVICE_PAGE");
      const page = syncPageSchema.parse(await pageRes.json());
      if (page.release !== current.release) throw new Error("VIETRADAR_SERVICE_RELEASE_DRIFT");

      for (const item of page.rows) {
        rows.push({
          overtureId: item.overture_id,
          market: item.market,
          hotelName: item.hotel_name?.trim() || `Khách sạn ${item.radar_id}`,
          address: item.address?.trim() || null,
          phone: item.phone?.trim() || null,
          website: item.website?.trim() || null,
          firstSeen: item.first_seen,
          roomCount: item.room_count ?? null,
          roomCountSourceUrl: item.room_count_source_url?.trim() || null,
          businessStatus: item.business_status?.trim() || null,
        });
      }
      if (page.nextAfter === null) break;
      after = page.nextAfter;
    }

    return {
      release: current.release,
      jobId: current.job_id,
      rows,
    };
  }
}
