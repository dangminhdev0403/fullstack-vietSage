import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error Node strip-types requires explicit extensions.
import { analyzeHourlyCheckout, buildHourlyAdjustmentNote, formatDurationVi, parseVietnamDateTimeLocalValue, resolveHourlyEffectiveCheckOutAt, roundHourlyDurationMinutes, suggestHourlyUnitRate, toVietnamDateTimeLocalValue } from "./hourly-checkout.ts";

test("roundHourlyDurationMinutes rounds down below 15 minutes and up at 15+ minutes", () => {
  assert.equal(roundHourlyDurationMinutes(0), 1);
  assert.equal(roundHourlyDurationMinutes(45), 1);
  assert.equal(roundHourlyDurationMinutes(60), 1);
  assert.equal(roundHourlyDurationMinutes(74), 1); // 1h 14p -> làm tròn xuống 1h
  assert.equal(roundHourlyDurationMinutes(75), 2); // 1h 15p -> làm tròn lên 2h
  assert.equal(roundHourlyDurationMinutes(134), 2); // 2h 14p -> làm tròn xuống 2h
  assert.equal(roundHourlyDurationMinutes(135), 3); // 2h 15p -> làm tròn lên 3h
  assert.equal(roundHourlyDurationMinutes(190), 3); // 3h 10p -> làm tròn xuống 3h
});

test("analyzeHourlyCheckout detects grace round-down, early checkout, and overtime accurately", () => {
  const checkIn = new Date("2026-12-06T14:00:00+07:00");
  const planned2h = new Date("2026-12-06T16:00:00+07:00");

  // Quá 12 phút (< 15 phút) -> làm tròn xuống đúng giờ (delta = 0)
  const grace = analyzeHourlyCheckout({
    checkedInAt: checkIn,
    plannedCheckOutAt: planned2h,
    referenceCheckOutAt: new Date("2026-12-06T16:12:00+07:00"),
    plannedHours: 2,
  });
  assert.equal(grace.roundedActualHours, 2);
  assert.equal(grace.suggestedHourDelta, 0);
  assert.equal(grace.timingStatus, "GRACE_ROUNDED_DOWN");

  // Quá 1 giờ 10 phút -> tổng 3h 10p -> làm tròn xuống 3 giờ (+1 giờ)
  const late = analyzeHourlyCheckout({
    checkedInAt: checkIn,
    plannedCheckOutAt: planned2h,
    referenceCheckOutAt: new Date("2026-12-06T17:10:00+07:00"),
    plannedHours: 2,
  });
  assert.equal(late.roundedActualHours, 3);
  assert.equal(late.suggestedHourDelta, 1);
  assert.equal(late.timingStatus, "LATE");

  // Đặt 3 giờ, trả sớm lúc 1h 50p -> làm tròn lên 2 giờ (-1 giờ so với 3h)
  const early = analyzeHourlyCheckout({
    checkedInAt: checkIn,
    plannedCheckOutAt: new Date("2026-12-06T17:00:00+07:00"),
    referenceCheckOutAt: new Date("2026-12-06T15:50:00+07:00"),
    plannedHours: 3,
  });
  assert.equal(early.roundedActualHours, 2);
  assert.equal(early.suggestedHourDelta, -1);
  assert.equal(early.timingStatus, "EARLY");
});

test("resolveHourlyEffectiveCheckOutAt defaults to plannedCheckOutAt when ON_TIME and overdue (forgotten checkout)", () => {
  const checkIn = new Date("2026-12-06T14:00:00+07:00");
  const planned = new Date("2026-12-06T16:00:00+07:00");
  const lateNow = new Date("2026-12-06T19:30:00+07:00");

  // Lễ tân thanh toán ngay không bấm nút dù đã quá 3.5 tiếng -> chốt đúng giờ dự kiến 16:00
  const overdueOnTime = resolveHourlyEffectiveCheckOutAt({
    mode: "ON_TIME",
    checkedInAt: checkIn,
    plannedCheckOutAt: planned,
    now: lateNow,
  });
  assert.equal(overdueOnTime?.toISOString(), planned.toISOString());

  // Khách về sớm trước giờ dự kiến, lễ tân thanh toán ngay -> không ghi giờ tương lai (trả undefined để backend dùng now)
  const earlyOnTime = resolveHourlyEffectiveCheckOutAt({
    mode: "ON_TIME",
    checkedInAt: checkIn,
    plannedCheckOutAt: new Date("2026-12-06T17:00:00+07:00"),
    now: new Date("2026-12-06T15:30:00+07:00"),
  });
  assert.equal(earlyOnTime, undefined);

  // Chế độ ADJUSTED dùng mốc giờ lễ tân tùy chỉnh
  const customTime = new Date("2026-12-06T17:10:00+07:00");
  const adjusted = resolveHourlyEffectiveCheckOutAt({
    mode: "ADJUSTED",
    checkedInAt: checkIn,
    plannedCheckOutAt: planned,
    customCheckOutAt: customTime,
    now: lateNow,
  });
  assert.equal(adjusted?.toISOString(), customTime.toISOString());
});

test("Vietnam datetime local formatting/parsing and notes round-trip cleanly", () => {
  const dt = new Date("2026-12-06T16:45:00+07:00");
  const formatted = toVietnamDateTimeLocalValue(dt);
  assert.equal(formatted, "2026-12-06T16:45");
  const reparsed = parseVietnamDateTimeLocalValue(formatted);
  assert.equal(reparsed?.toISOString(), dt.toISOString());

  assert.equal(suggestHourlyUnitRate(250000, 2), 125000);
  assert.equal(formatDurationVi(130), "2 giờ 10 phút");
  assert.equal(
    buildHourlyAdjustmentNote({ deltaHours: 1, plannedHours: 2 }),
    "Phát sinh thêm 1 giờ (tổng 3 giờ)",
  );
  assert.equal(
    buildHourlyAdjustmentNote({ deltaHours: -1, plannedHours: 3 }),
    "Trả phòng sớm 1 giờ (thực tế 2 giờ / đặt 3 giờ)",
  );
});
