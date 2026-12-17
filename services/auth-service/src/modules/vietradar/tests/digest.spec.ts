import { digest, MARKETS, nextDigestTime, salesOrigin } from "../domain/digest";

describe("VietRadar release summary", () => {
  const batch = { id: "batch-1", release: "2026-12-16.0", newCount: 2 };
  const row = { market: MARKETS[0], phone: "0123456789", roomCount: 80 };
  const rows = [row, { market: MARKETS[1], phone: null, roomCount: null }];
  const origin = "https://example.test";

  it("includes a protected link and only aggregate contact information", () => {
    const message = digest(batch, rows, origin)!;
    for (const fragment of [
      "Sa Pa · 1",
      "Hà Nội · 1",
      "1 có số điện thoại",
      "1 có thông tin số phòng",
      origin + "/sales/radar?batchId=batch-1",
    ])
      expect(message).toContain(fragment);
    expect(message).not.toContain(row.phone);
    expect(message).not.toContain("80");
    expect(message.length).toBeLessThan(2000);
  });
  it("keeps empty, partial and unexpected-market batches silent", () => {
    expect(digest({ ...batch, newCount: 0 }, [], origin)).toBeNull();
    expect(digest(batch, [row], origin)).toBeNull();
    expect(digest(batch, [row, { ...row, market: "other" }], origin)).toBeNull();
  });
  it("selects 08:30 Vietnam time across calendar boundaries", () => {
    expect(nextDigestTime(new Date("2026-12-31T01:29Z")).toISOString()).toBe(
      "2026-12-31T01:30:00.000Z",
    );
    expect(nextDigestTime(new Date("2026-12-31T01:31Z")).toISOString()).toBe(
      "2027-01-01T01:30:00.000Z",
    );
  });
  it("rejects invalid dashboard origins", () => {
    const env = process.env;
    try {
      for (const value of ["http://example.test", "https://a:b@example.test", "invalid"]) {
        process.env = { ...env, VIETRADAR_SALES_ORIGIN: value };
        expect(salesOrigin()).toBeNull();
      }
    } finally {
      process.env = env;
    }
  });
});
