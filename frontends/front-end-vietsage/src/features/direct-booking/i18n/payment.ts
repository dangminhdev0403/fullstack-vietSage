import { DEFAULT_LOCALE, type SupportedLocale } from "@/core/i18n/locales";

function labels(vi: string, en: string, zh: string, ko: string, ru: string, hi: string) {
  return { vi, en, zh, ko, ru, hi } satisfies Record<SupportedLocale, string>;
}

const copy = {
  pending: labels("Chờ thanh toán", "Awaiting payment", "待支付", "결제 대기 중", "Ожидается оплата", "भुगतान की प्रतीक्षा"),
  expired: labels("Đã hết hạn giữ phòng", "Hold expired", "预留已过期", "객실 보류 만료", "Срок брони истёк", "होल्ड समाप्त"),
  unknown: labels("Chưa xác nhận", "Unconfirmed", "未确认", "미확정", "Не подтверждено", "अभी पुष्टि नहीं हुई"),
  total: labels("Tổng tiền phòng", "Room total", "房费总额", "총 객실 요금", "Всего за номер", "कुल किराया"),
  amount: labels("Thanh toán trước", "Pay now", "预付金额", "선결제", "Предоплата", "अभी भुगतान करें"),
  due: labels("Còn lại tại quầy", "Due at hotel", "到店支付", "호텔 결제 잔액", "При заезде", "होटल में शेष"),
  paid: labels("VietSage đã thu hộ", "Collected by VietSage", "VietSage 已代收", "VietSage 수납 완료", "Получено VietSage", "VietSage द्वारा प्राप्त"),
  continue: labels("Tiếp tục thanh toán", "Continue to payment", "继续支付", "결제 계속", "Перейти к оплате", "भुगतान जारी रखें"),
  check: labels("Kiểm tra thanh toán", "Check payment", "查询付款", "결제 확인", "Проверить оплату", "भुगतान जाँचें"),
  cancel: labels("Hủy giữ phòng", "Cancel hold", "取消预留", "보류 취소", "Отменить бронь", "होल्ड रद्द करें"),
  keep: labels("Giữ lại", "Keep hold", "保留", "유지", "Оставить", "जारी रखें"),
  cancelWarning: labels("Phòng sẽ được mở bán lại. Nếu đã chuyển tiền, hãy chờ xác nhận.", "The room will be released. If you paid, wait for confirmation.", "房间将被释放。若已付款请等待确认。", "객실이 해제됩니다. 송금했다면 확인을 기다리세요.", "Номер освободится. Если вы оплатили, дождитесь подтверждения.", "कमरा खाली कर दिया जाएगा। भुगतान कर चुके हैं तो पुष्टि की प्रतीक्षा करें।"),
  sandbox: labels("Chế độ thử nghiệm · Chỉ mô phỏng trên SePay, không chuyển tiền thật.", "Test mode · Simulate in SePay. Do not transfer real money.", "测试模式 · 仅模拟，请勿实际转账。", "테스트 모드 · 실제로 송금하지 마세요.", "Тестовый режим. Не переводите реальные деньги.", "परीक्षण मोड। असली पैसे न भेजें।"),
  unavailable: labels("Tạm ngưng nhận thanh toán trực tuyến. Vui lòng liên hệ khách sạn.", "Online payments unavailable. Contact the hotel.", "暂停在线支付，请联系酒店。", "온라인 결제가 중단되었습니다. 호텔로 문의하세요.", "Онлайн-оплата недоступна. Свяжитесь с отелем.", "ऑनलाइन भुगतान उपलब्ध नहीं है। होटल से संपर्क करें।"),
  late: labels("Vui lòng không chuyển tiền. Nếu đã chuyển, liên hệ khách sạn và cung cấp mã đặt phòng để đối soát.", "Do not transfer money. If already paid, contact the hotel with your booking code.", "请勿转账。如已付款，请凭预订码联系酒店。", "송금하지 마세요. 이미 결제한 경우 예약 번호로 호텔에 문의하세요.", "Не переводите деньги. Если уже оплатили, сообщите код брони отелю.", "पैसे न भेजें। भुगतान कर चुके हैं तो बुकिंग कोड से होटल से संपर्क करें।"),
  memo: labels("Nội dung chuyển khoản", "Transfer memo", "转账备注", "송금 메모", "Назначение платежа", "भुगतान विवरण"),
  account: labels("Tài khoản nhận", "Receiving account", "收款账号", "입금 계좌", "Счёт получателя", "प्राप्तकर्ता खाता"),
  code: labels("Mã đặt phòng", "Booking code", "预订码", "예약 번호", "Код брони", "बुकिंग कोड"),
  wait: labels("Đang chờ SePay xác nhận. Nếu đã chuyển, vui lòng không chuyển lại.", "Waiting for SePay. If you paid, do not pay again.", "等待 SePay 确认，请勿重复付款。", "SePay 확인 중입니다. 중복 송금하지 마세요.", "Ожидаем SePay. Не платите повторно.", "SePay की पुष्टि की प्रतीक्षा है। दोबारा भुगतान न करें।"),
  copy: labels("Sao chép", "Copy", "复制", "복사", "Копировать", "कॉपी"),
  copied: labels("Đã sao chép", "Copied", "已复制", "복사 완료", "Скопировано", "कॉपी हो गया"),
  copyFailed: labels("Vui lòng chọn và sao chép thủ công.", "Select and copy manually.", "请手动复制。", "직접 복사하세요.", "Скопируйте вручную.", "खुद कॉपी करें।"),
  failed: labels("Chưa thể kiểm tra. Vui lòng thử lại và không chuyển thêm tiền.", "Cannot verify. Retry without sending money again.", "暂时无法查询。请重试，勿重复付款。", "확인 실패. 추가 송금 없이 다시 시도하세요.", "Проверка не удалась. Повторите проверку, не платите снова.", "जाँच नहीं हुई। पुनः प्रयास करें, पैसे फिर न भेजें।"),
  release: labels("Giữ phòng còn", "Time left", "剩余时间", "남은 시간", "Осталось", "शेष समय"),
  refund: labels("Để hủy phòng hoặc yêu cầu hoàn tiền, vui lòng liên hệ khách sạn.", "Contact the hotel for cancellation or a refund.", "取消或退款请联系酒店。", "취소 및 환불은 호텔에 문의하세요.", "Для отмены или возврата обратитесь в отель.", "रद्द करने या धनवापसी के लिए होटल से संपर्क करें।"),
  confirmed: labels("Đã xác nhận đặt phòng", "Booking confirmed", "预订已确认", "예약 확정", "Бронь подтверждена", "बुकिंग पक्की है"),
  qr: labels("Quét mã bằng ứng dụng ngân hàng và giữ nguyên nội dung chuyển khoản.", "Scan with your banking app and keep the memo unchanged.", "使用银行应用扫码，保留转账备注。", "은행 앱으로 스캔하고 메모를 유지하세요.", "Отсканируйте в банковском приложении, не меняя назначение.", "बैंक ऐप से स्कैन करें और विवरण न बदलें।"),
};

export function getPaymentCopy(locale: SupportedLocale) {
  return Object.fromEntries(Object.entries(copy).map(([key, value]) => [key, value[locale]])) as Record<keyof typeof copy, string>;
}

export const paymentCopy = getPaymentCopy(DEFAULT_LOCALE);
