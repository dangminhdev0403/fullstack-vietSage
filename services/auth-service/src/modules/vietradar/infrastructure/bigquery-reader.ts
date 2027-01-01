import { Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { MARKETS } from "../domain/digest";

const PROJECT = "zippy-haiku-500812-m0";
const OAUTH = "https://oauth2.googleapis.com/token";
const text = z.string().trim().min(1);
const url = z.url({ protocol: /^https?$/ }).nullable();
const count = z.string().regex(/^\d+$/).transform(Number).pipe(z.int().nonnegative());
const manifest = z.object({
  ready: z.enum(["true", "false"]),
  release: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}\.\d+$/)
    .refine((v) => z.iso.date().safeParse(v.slice(0, 10)).success),
  job_id: z.string().regex(/^[a-zA-Z0-9_-]{1,1009}$/),
  row_count: count,
});
const hotel = z.object({
  overture_id: text,
  market: text.refine((value) => MARKETS.some((name) => name === value)),
  hotel_name: text,
  address: text.nullable(),
  phone: text.nullable(),
  website: url,
  first_seen: z.iso.date(),
  room_count: count.pipe(z.int32().positive()).nullable(),
  room_count_source_url: url,
});

function toRadarRow(row: z.infer<typeof hotel>) {
  return {
    overtureId: row.overture_id,
    market: row.market,
    hotelName: row.hotel_name,
    address: row.address,
    phone: row.phone,
    website: row.website,
    firstSeen: row.first_seen,
    roomCount: row.room_count,
    roomCountSourceUrl: row.room_count_source_url,
    businessStatus: null,
  };
}

export type RadarRow = Omit<ReturnType<typeof toRadarRow>, "businessStatus"> & {
  businessStatus?: string | null;
};

async function request(url: string, init: RequestInit): Promise<unknown> {
  const response = await fetch(url, { ...init, redirect: "error" });
  if (!response.ok) throw new Error("Google request failed");
  return response.json();
}

async function accessToken(file: string, signal: AbortSignal) {
  const account = z
    .object({
      type: z.literal("service_account"),
      client_email: z.email(),
      private_key: text,
    })
    .parse(JSON.parse(await readFile(file, "utf8")));
  const assertion = new JwtService().sign(
    { scope: "https://www.googleapis.com/auth/bigquery.readonly" },
    {
      privateKey: account.private_key,
      algorithm: "RS256",
      issuer: account.client_email,
      audience: OAUTH,
      expiresIn: 3600,
    },
  );
  const response = await request(OAUTH, {
    method: "POST",
    signal,
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  return z.object({ access_token: text }).parse(response).access_token;
}

const pageSchema = z.object({
  totalRows: count,
  pageToken: text.optional(),
  rows: z.array(z.object({ f: z.array(z.object({ v: z.string().nullable() })) })).default([]),
});

async function readTable<T extends z.ZodObject>(
  dataset: string,
  table: string,
  schema: T,
  expected: number | undefined,
  init: RequestInit,
) {
  const base = `https://bigquery.googleapis.com/bigquery/v2/projects/${PROJECT}/datasets/${dataset}/tables/${table}`;
  const metadata = z
    .object({
      location: z.literal("US"),
      type: z.literal("TABLE"),
      tableReference: z.object({
        projectId: z.literal(PROJECT),
        datasetId: z.literal(dataset),
        tableId: z.literal(table),
      }),
      schema: z.object({ fields: z.array(z.object({ name: text })) }),
    })
    .parse(await request(base, init));

  // tabledata.list returns positional cells. Project in physical schema order.
  const names = metadata.schema.fields
    .map(({ name }) => name)
    .filter((key) => Object.hasOwn(schema.shape, key));
  if (new Set(names).size !== Object.keys(schema.shape).length) throw new Error("Missing columns");
  const params = new URLSearchParams({ selectedFields: names.join(","), maxResults: "1000" });
  const rows: z.output<T>[] = [];
  const seen = new Set<string>();
  for (;;) {
    const page = pageSchema.parse(await request(`${base}/data?${params}`, init));
    if (expected === undefined && page.totalRows > 1) throw new Error("Ambiguous manifest");
    expected ??= page.totalRows;
    if (page.totalRows !== expected) throw new Error("Unexpected row count");
    for (const { f } of page.rows) {
      if (f.length !== names.length) throw new Error("Missing cells");
      rows.push(schema.parse(Object.fromEntries(names.map((name, i) => [name, f[i].v]))));
    }
    if (!page.pageToken) break;
    if (!page.rows.length || rows.length >= expected || seen.has(page.pageToken)) {
      throw new Error("Invalid pagination");
    }
    seen.add(page.pageToken);
    params.set("pageToken", page.pageToken);
  }
  if (rows.length !== expected) throw new Error("Incomplete result");
  return rows;
}

@Injectable()
export class VietRadarBigQueryReader {
  async readLatest(
    lastRelease?: string,
  ): Promise<{ release: string; jobId: string; rows: RadarRow[] } | null> {
    const dataset = process.env.VIETRADAR_BQ_DATASET?.trim();
    const file = process.env.VIETRADAR_BQ_CREDENTIALS_FILE?.trim();
    if (!dataset && !file && process.env.VIETRADAR_INGEST_ENABLED !== "true") return null;
    if (!dataset || !/^[A-Za-z0-9_]{1,1024}$/.test(dataset) || !file) {
      throw new Error("VIETRADAR_BIGQUERY_CONFIG");
    }

    let stage = "AUTH";
    try {
      const signal = AbortSignal.timeout(60_000);
      const token = await accessToken(file, signal);
      const init = { signal, headers: { Authorization: `Bearer ${token}` } };
      stage = "MANIFEST";
      const [latest] = await readTable(dataset, "vietradar_manifest", manifest, undefined, init);
      if (!latest || latest.ready !== "true" || latest.release === lastRelease) return null;

      stage = "RESULT";
      const { release, job_id: jobId, row_count: total } = latest;
      const rows = (await readTable(dataset, `vietradar_rows_${jobId}`, hotel, total, init)).map(
        toRadarRow,
      );
      const date = release.slice(0, 10);
      if (
        rows.some(({ firstSeen }) => firstSeen > date || !firstSeen.startsWith(date.slice(0, 7)))
      ) {
        throw new Error("Registry date outside release period");
      }
      if (new Set(rows.map((row) => row.overtureId)).size !== total)
        throw new Error("Duplicate ID");
      return { release, jobId, rows };
    } catch {
      // Never propagate credential paths, Google error bodies, or raw contact details.
      throw new Error(`VIETRADAR_BIGQUERY_${stage}`);
    }
  }
}
