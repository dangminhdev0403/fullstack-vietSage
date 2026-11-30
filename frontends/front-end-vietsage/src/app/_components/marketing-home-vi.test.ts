import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const home = readFileSync(new URL("./marketing-home.tsx", import.meta.url), "utf8");
const shell = readFileSync(new URL("../../components/marketing/marketing-shell.tsx", import.meta.url), "utf8");
const header = readFileSync(new URL("../../components/marketing/marketing-header.tsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("../globals.css", import.meta.url), "utf8");

test("trangchu renders complete Vietnamese marketing copy without changing shared English defaults", () => {
  assert.match(home, /title: "VietSage \| Nền tảng trợ lý số tại phòng"/);
  assert.match(home, /initialLocale = "vi"/);
  assert.match(home, /<MarketingShell[\s\S]*locale=\{currentLocale\}/);
  assert.match(home, /<Hero[\s\S]*locale=\{currentLocale\}/);
  assert.match(home, /<Cta locale=\{currentLocale\}/);
  assert.match(shell, /<PublicLocalMateChat locale=\{activeLocale\}/);
  assert.match(shell, /md:text-4xl|lg:text-4xl/);
  assert.match(shell, /Bạn cần gì để kỳ lưu trú thoải mái hơn\?/);
  assert.match(home, /grid grid-cols-2 gap-2\.5 sm:grid-cols-4/);
  assert.match(home, /text-xs leading-4 uppercase/);
  assert.match(shell, /Trợ lý số VietSage/);
  assert.match(shell, /Chọn nhu cầu của bạn, chúng tôi sẽ hỗ trợ ngay/);
  assert.match(shell, /Sẵn sàng phục vụ/);
  assert.match(shell, /grid-cols-1[^\"]*sm:grid-cols-2/);
  assert.match(shell, /Khăn và tiện ích/);
  assert.match(shell, /Ẩm thực tại phòng/);
  assert.match(shell, /Dọn phòng/);
  assert.match(shell, /Hỗ trợ địa phương/);
  assert.match(shell, /icon-amenities\.png/);
  assert.match(shell, /icon-dining\.png/);
  assert.match(shell, /Trải nghiệm nghỉ dưỡng trọn vẹn/);
  assert.match(shell, /Phản hồi trong/);
  assert.match(shell, /3 phút/);
  assert.match(shell, /vs-device-card[^\"]*bg-(?:white|\[#FCFBF7\])/);
  assert.doesNotMatch(styles, /\.vs-concierge-stack|\.vs-service-tile:nth-child/);
  assert.match(styles, /@media \(max-width: 1599px\)[\s\S]*?\.vs-scene-rail[\s\S]*?display: none/);
  assert.doesNotMatch(styles, /scroll-snap-type: y proximity/);
  assert.match(home, /Trợ lý E-Concierge số tại từng phòng nghỉ/);
  assert.match(home, /Trợ lý số tại phòng qua mã QR/);
  assert.match(home, /Câu hỏi thường gặp/);
  assert.doesNotMatch(home, /Room concierge by QR|Guest comfort, not guest database management|Clear positioning before a demo/);

  assert.match(shell, /locale = "vi"/);
  assert.match(shell, /"Danh mục điều hướng trang chủ"/);
  assert.match(shell, /Đặt lịch demo/);
  assert.match(shell, /Xem trải nghiệm khách/);
  assert.match(shell, /Công ty/);
  assert.match(shell, /Bảo lưu mọi quyền/);

  assert.match(header, /locale = "vi"/);
  assert.match(header, /Trang chủ/);
  assert.match(header, /Giải pháp/);
  assert.match(header, /Yêu cầu demo/);
  assert.match(header, /Mở menu điều hướng/);
  assert.match(header, /Đăng nhập/);
});

test("marketing chrome and floating chat synchronize across all six supported locales", () => {
  // Verifies that LOCALE_OPTIONS from canonical config is used in header
  assert.match(header, /LOCALE_OPTIONS/);
  assert.match(header, /onLocaleChange/);

  // Verifies that all 6 locales are supported in dictionaries
  for (const loc of ["vi", "en", "zh", "ko", "ru", "hi"]) {
    assert.match(home, new RegExp(`${loc}:\\s*\\{`));
    assert.match(shell, new RegExp(`${loc}:\\s*\\{`));
    assert.match(header, new RegExp(`${loc}:\\s*\\{`));
  }

  // Verifies that PublicLocalMateChat receives activeLocale
  assert.match(shell, /<PublicLocalMateChat locale=\{activeLocale\}/);
  assert.match(home, /handleLocaleChange/);
});
