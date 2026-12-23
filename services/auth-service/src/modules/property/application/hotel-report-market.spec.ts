import { aggregateMarket } from "./hotel-report-market";

describe("aggregateMarket VIETSAGE_BOOKING attribution", () => {
  it("separates VIETSAGE_BOOKING from counter DIRECT and Channex OTA channels", () => {
    const result = aggregateMarket(
      [
        {
          booking: {
            reservationCode: "VSB-261210-ABCD",
            bookingChannel: "VIETSAGE_BOOKING",
            sourceCategory: "DIRECT",
          },
          actual: 2_000_000,
          actualRoom: 2_000_000,
          sold: 2,
          bookings: 1,
          guests: 2,
        },
        {
          booking: {
            reservationCode: "RES-001",
            bookingChannel: null,
            sourceCategory: "DIRECT",
          },
          actual: 1_000_000,
          actualRoom: 1_000_000,
          sold: 1,
          bookings: 1,
          guests: 1,
        },
        {
          booking: {
            reservationCode: "OTA-AGODA-123",
            groupCode: "CHANNEX:999",
          },
          actual: 3_000_000,
          actualRoom: 3_000_000,
          sold: 2,
          bookings: 1,
          guests: 2,
        },
        {
          booking: {
            reservationCode: "RES-EXCEL",
            bookingChannel: "Agoda",
            sourceCategory: "OTA",
          },
          actual: 500_000,
          actualRoom: 500_000,
          sold: 1,
          bookings: 1,
          guests: 1,
        },
      ],
      new Map(),
    );

    const vsb = result.revenueBySource.find((s) => s.sourceKey === "VIETSAGE_BOOKING");
    const direct = result.revenueBySource.find((s) => s.sourceKey === "DIRECT");
    const agoda = result.revenueBySource.find((s) => s.sourceKey === "OTA_AGODA");

    expect(vsb).toMatchObject({
      sourceKey: "VIETSAGE_BOOKING",
      sourceName: "VietSage Booking",
      sourceType: "DIRECT",
      actualRevenue: 2_000_000,
    });
    expect(direct).toMatchObject({
      sourceKey: "DIRECT",
      sourceType: "DIRECT",
      actualRevenue: 1_000_000,
    });
    expect(agoda).toMatchObject({
      sourceKey: "OTA_AGODA",
      sourceName: "Agoda",
      sourceType: "OTA",
      actualRevenue: 3_500_000,
    });
  });
});
