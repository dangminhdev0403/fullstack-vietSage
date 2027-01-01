import { generateKeyPairSync } from "node:crypto";
import { readFile } from "node:fs/promises";
import { VietRadarBigQueryReader } from "../infrastructure/bigquery-reader";

jest.mock("node:fs/promises", () => ({ readFile: jest.fn() }));

const dataset = "radar_test";
const release = "2026-11-18.0";
const jobId = "job_0-1";
const table = `vietradar_rows_${jobId}`;
const resultFields = [
  "market",
  "overture_id",
  "hotel_name",
  "phone",
  "address",
  "website",
  "first_seen",
  "room_count",
  "room_count_source_url",
];
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const reader = new VietRadarBigQueryReader();
const http = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>();
const originalFetch = global.fetch;

function reply(data: unknown) {
  http.mockResolvedValueOnce(Response.json(data));
}

function metadata(tableId: string, fields: string[], location = "US") {
  reply({
    type: "TABLE",
    location,
    tableReference: { projectId: "zippy-haiku-500812-m0", datasetId: dataset, tableId },
    schema: { fields: fields.map((name) => ({ name })) },
  });
}

function cells(...values: (string | null)[]) {
  return { f: values.map((v) => ({ v })) };
}

function manifest(count: number, ready = "true", job = jobId) {
  reply({ access_token: "mock-token" });
  metadata("vietradar_manifest", ["ready", "release", "job_id", "row_count"]);
  reply({ totalRows: "1", rows: [cells(ready, release, job, String(count))] });
}

const hotel = cells("Sa Pa", "a", "Mây", null, null, null, "2026-11-01", null, null);

function otherHotel(date: string, rooms: string | null = null, market = "Hà Nội") {
  return cells(market, "b", "M", null, null, null, date, rooms, null);
}

describe("VietRadarBigQueryReader", () => {
  beforeEach(() => {
    jest.replaceProperty(process, "env", {
      ...process.env,
      VIETRADAR_BQ_DATASET: dataset,
      VIETRADAR_BQ_CREDENTIALS_FILE: "mock.json",
    });
    jest.mocked(readFile).mockResolvedValue(
      JSON.stringify({
        type: "service_account",
        client_email: "reader@example.iam.gserviceaccount.com",
        private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      }),
    );
    global.fetch = http.mockReset().mockRejectedValue(new Error("Unexpected request"));
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it("reads projected columns in physical order across pages and preserves Registry dates and nullable enrichment", async () => {
    manifest(2);
    metadata(table, ["internal", ...resultFields]);
    reply({ totalRows: "2", rows: [hotel], pageToken: "x/y+" });
    reply({
      totalRows: "2",
      rows: [
        cells(
          "TP.HCM",
          "b",
          "Nắng",
          "0123",
          "Q1",
          "https://example.org",
          "2026-11-18",
          "35",
          "https://example.org/rooms",
        ),
      ],
    });
    await expect(reader.readLatest("2026-10-21.0")).resolves.toEqual({
      release,
      jobId,
      rows: [
        {
          overtureId: "a",
          market: "Sa Pa",
          hotelName: "Mây",
          address: null,
          phone: null,
          website: null,
          firstSeen: "2026-11-01",
          roomCount: null,
          roomCountSourceUrl: null,
          businessStatus: null,
        },
        {
          overtureId: "b",
          market: "TP.HCM",
          hotelName: "Nắng",
          address: "Q1",
          phone: "0123",
          website: "https://example.org",
          firstSeen: "2026-11-18",
          roomCount: 35,
          roomCountSourceUrl: "https://example.org/rooms",
          businessStatus: null,
        },
      ],
    });
    expect(http).toHaveBeenCalledTimes(6);
    const [target, init] = http.mock.calls[5];
    if (typeof target !== "string") throw new Error("Expected a URL string");
    const url = new URL(target);
    expect(url.origin + url.pathname).toBe(
      `https://bigquery.googleapis.com/bigquery/v2/projects/zippy-haiku-500812-m0/datasets/${dataset}/tables/${table}/data`,
    );
    expect(url.searchParams.get("selectedFields")).toBe(resultFields.join(","));
    expect(url.searchParams.get("pageToken")).toBe("x/y+");
    expect(init).toMatchObject({
      redirect: "error",
      headers: { Authorization: "Bearer mock-token" },
    });
  });

  it("accepts zero only when confirmed by the result table", async () => {
    manifest(0);
    metadata(table, resultFields);
    reply({ totalRows: "0" });
    await expect(reader.readLatest()).resolves.toEqual({ release, jobId, rows: [] });
  });

  it.each([
    ["false", undefined],
    ["true", release],
  ])("skips pending or already processed releases", async (ready, last) => {
    manifest(1, ready);
    await expect(reader.readLatest(last)).resolves.toBeNull();
    expect(http).toHaveBeenCalledTimes(3);
  });

  it("does not issue requests when disabled", async () => {
    delete process.env.VIETRADAR_INGEST_ENABLED;
    delete process.env.VIETRADAR_BQ_DATASET;
    delete process.env.VIETRADAR_BQ_CREDENTIALS_FILE;
    await expect(reader.readLatest()).resolves.toBeNull();
    expect(http).not.toHaveBeenCalled();
  });

  it("reports missing configuration when ingestion is explicitly enabled", async () => {
    process.env.VIETRADAR_INGEST_ENABLED = "true";
    delete process.env.VIETRADAR_BQ_DATASET;
    delete process.env.VIETRADAR_BQ_CREDENTIALS_FILE;
    await expect(reader.readLatest()).rejects.toThrow("VIETRADAR_BIGQUERY_CONFIG");
    expect(http).not.toHaveBeenCalled();
  });

  it("rejects job identifiers that could change the URL", async () => {
    manifest(0, "true", "../other");
    await expect(reader.readLatest()).rejects.toThrow("VIETRADAR_BIGQUERY_MANIFEST");
    expect(http).toHaveBeenCalledTimes(3);
  });

  it("rejects tables outside US before reading any rows", async () => {
    manifest(1);
    metadata(table, resultFields, "EU");
    await expect(reader.readLatest()).rejects.toThrow("VIETRADAR_BIGQUERY_RESULT");
    expect(http).toHaveBeenCalledTimes(4);
  });

  it.each([
    ["missing page", [hotel]],
    ["duplicate", [hotel, hotel]],
    ["unknown market", [hotel, otherHotel("2026-11-01", null, "Huế")]],
    ["invalid date", [hotel, otherHotel("2026-11-00")]],
    ["previous month", [hotel, otherHotel("2026-10-31")]],
    ["after release", [hotel, otherHotel("2026-11-19")]],
    ["fractional count", [hotel, otherHotel("2026-11-03", "4.5")]],
    ["count overflow", [hotel, otherHotel("2026-11-03", "2147483648")]],
  ])("rejects the entire release on %s", async (_, rows) => {
    manifest(2);
    metadata(table, resultFields);
    reply({ totalRows: "2", rows });
    await expect(reader.readLatest()).rejects.toThrow("VIETRADAR_BIGQUERY_RESULT");
  });

  it("hides provider errors and credential paths", async () => {
    http.mockRejectedValueOnce(new Error("sensitive mock.json"));
    await expect(reader.readLatest()).rejects.toThrow(/^VIETRADAR_BIGQUERY_AUTH$/);
  });
});
