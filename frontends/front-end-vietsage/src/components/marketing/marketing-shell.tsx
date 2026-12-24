"use client";

import Image from "next/image";
import { usePathname } from "next/navigation";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";

import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { VietSageBrand } from "@/components/brand/vietsage-brand";
import { normalizeLocale, type SupportedLocale } from "@/core/i18n/locales";

import { MarketingHeader } from "./marketing-header";

import { REQUEST_DEMO_URL } from "./marketing-links";
import { MarketingMotionRoot } from "./marketing-motion-root";
import { PublicLocalMateChat } from "@/features/localmate-public/components/public-localmate-chat";

const sceneParticles = Array.from({ length: 18 }, (_, index) => ({
  left: `${7 + ((index * 29) % 88)}%`,
  top: `${8 + ((index * 37) % 84)}%`,
  size: `${2 + (index % 4)}px`,
  drift: `${18 + (index % 5) * 5}s`,
  delay: `${-2 - index * 1.35}s`,
  distance: `${28 + (index % 6) * 9}px`,
}));

export const stats = [
  ["24/7", "trợ lý số tại phòng"],
  ["QR", "không cần cài ứng dụng"],
  ["Tức thì", "tự động phân luồng"],
  ["Đa ngữ", "hỗ trợ khách quốc tế"],
];

export type CardItem = { title: string; text: string };
export type MarketingLocale = SupportedLocale;

type ShellCopy = {
  navAria: string;
  railArrival: string;
  railConcierge: string;
  railOperations: string;
  railVisibility: string;
  demoBtn: string;
  guestBtn: string;
  scrollCue: string;
  assistantTitle: string;
  assistantSubtitle: string;
  assistantStatus: string;
  deviceHeading: string;
  deviceSub?: string;
  promptPlaceholder: string;
  services: Array<{ icon: string; title: string; text: string; href: string }>;
  experienceTitle: string;
  experienceDesc: string;
  responseLabel: string;
  responseTime: string;
  ctaEyebrow: string;
  ctaTitle: string;
  ctaText: string;
  ctaBtn: string;
  footerTagline: string;
  footerCopyright: string;
  contactHeading: string;
  companyName: string;
  addressLabel: string;
  companyAddress: string;
  emailLabel: string;
  phoneLabel: string;
  footerCols: Array<{ heading: string; links: Array<{ label: string; href: string }> }>;
};

const SHELL_COPY: Record<SupportedLocale, ShellCopy> = {
  vi: {
    navAria: "Danh mục điều hướng trang chủ",
    railArrival: "Đón tiếp",
    railConcierge: "E-Concierge",
    railOperations: "Vận hành",
    railVisibility: "Minh bạch",
    demoBtn: "Đặt lịch demo",
    guestBtn: "Xem trải nghiệm khách",
    scrollCue: "Khám phá giải pháp",
    assistantTitle: "Trợ lý số VietSage",
    assistantSubtitle: "Chọn nhu cầu của bạn, chúng tôi sẽ hỗ trợ ngay",
    assistantStatus: "Sẵn sàng phục vụ",
    deviceHeading: "Bạn cần gì để kỳ lưu trú thoải mái hơn?",

    promptPlaceholder: "Ví dụ: Đặt bàn ăn, yêu cầu dọn phòng, hỏi thông tin địa phương...",
    services: [
      {
        icon: "/images/concierge/icon-amenities.png",
        title: "Khăn và tiện ích",
        text: "Khăn tắm, đồ dùng cá nhân, ...",
        href: "/g/home?quick=amenities",
      },
      {
        icon: "/images/concierge/icon-dining.png",
        title: "Ẩm thực tại phòng",
        text: "Room service, minibar, ...",
        href: "/g/home?quick=dining",
      },
      {
        icon: "/images/concierge/icon-cleaning.png",
        title: "Dọn phòng",
        text: "Dọn phòng, bổ sung vật dụng, ...",
        href: "/g/home?quick=cleaning",
      },
      {
        icon: "/images/concierge/icon-local.png",
        title: "Hỗ trợ địa phương",
        text: "Đặt xe, tour, thông tin khu vực, ...",
        href: "/g/home?quick=local",
      },
    ],
    experienceTitle: "Trải nghiệm nghỉ dưỡng trọn vẹn",
    experienceDesc: "Mọi nhu cầu của bạn, chúng tôi luôn sẵn sàng.",
    responseLabel: "Phản hồi trong",
    responseTime: "3 phút",
    ctaEyebrow: "Sẵn sàng chuyển đổi số vận hành khách sạn?",
    ctaTitle: "Khởi động lộ trình triển khai cùng VietSage.",
    ctaText:
      "Trao đổi cùng chuyên gia VietSage về tối ưu vận hành, trải nghiệm số cho khách lưu trú, hỗ trợ đa ngôn ngữ và giải pháp tích hợp PMS an toàn, hiệu quả.",
    ctaBtn: "Yêu cầu demo",
    footerTagline: "Nền tảng công nghệ tiên phong cho vận hành khách sạn và thương mại dịch vụ số.",
    footerCopyright: "© 2026 VietSage. Bảo lưu mọi quyền.",
    contactHeading: "Thông tin liên hệ",
    companyName: "Công ty TNHH Lingopia",
    addressLabel: "Địa chỉ",
    companyAddress: "Tầng 11, Tòa nhà đa năng số 169 Nguyễn Ngọc Vũ, Phường Yên Hòa, Hà Nội",
    emailLabel: "Email",
    phoneLabel: "Điện thoại",
    footerCols: [
      {
        heading: "Giải pháp",
        links: [
          { label: "Tổng quan giải pháp", href: "/giai-phap" },
          { label: "Bảng giá dịch vụ", href: "/gia" },
          { label: "Hệ sinh thái tích hợp", href: "/tich-hop" },
          { label: "VietSage Commerce", href: "/commerce" },
        ],
      },
      {
        heading: "Tài nguyên",
        links: [
          { label: "Chính sách bảo mật", href: "/about" },
          { label: "Điều khoản sử dụng", href: "/contact" },
        ],
      },
    ],
  },
  en: {
    navAria: "Homepage navigation",
    railArrival: "Arrival",
    railConcierge: "E-Concierge",
    railOperations: "Operations",
    railVisibility: "Visibility",
    demoBtn: "Book a Demo",
    guestBtn: "Guest Experience",
    scrollCue: "Explore Solutions",
    assistantTitle: "VietSage Digital Assistant",
    assistantSubtitle: "Select your request, we are ready to assist immediately",
    assistantStatus: "Ready to serve",
    deviceHeading: "What would make your stay more comfortable?",

    promptPlaceholder: "E.g. Book dining, housekeeping request, local info...",
    services: [
      {
        icon: "/images/concierge/icon-amenities.png",
        title: "Towels & Amenities",
        text: "Bath towels, toiletries, ...",
        href: "/g/home?quick=amenities",
      },
      {
        icon: "/images/concierge/icon-dining.png",
        title: "In-room Dining",
        text: "Room service, minibar, ...",
        href: "/g/home?quick=dining",
      },
      {
        icon: "/images/concierge/icon-cleaning.png",
        title: "Housekeeping",
        text: "Room cleaning, replenishments, ...",
        href: "/g/home?quick=cleaning",
      },
      {
        icon: "/images/concierge/icon-local.png",
        title: "Local Assistance",
        text: "Transport, tours, local guide, ...",
        href: "/g/home?quick=local",
      },
    ],
    experienceTitle: "Complete Stay Experience",
    experienceDesc: "Whatever you need, our team is always ready.",
    responseLabel: "Response in",
    responseTime: "3 mins",
    ctaEyebrow: "Ready to digitize hotel operations?",
    ctaTitle: "Launch your deployment journey with VietSage.",
    ctaText:
      "Consult with VietSage experts on optimizing operations, digital guest experience, multilingual support, and secure PMS integration.",
    ctaBtn: "Request Demo",
    footerTagline: "Pioneering technology platform for hotel operations and digital commerce.",
    footerCopyright: "© 2026 VietSage. All rights reserved.",
    contactHeading: "Contact",
    companyName: "Lingopia Co., Ltd.",
    addressLabel: "Address",
    companyAddress: "11th Floor, Multi-purpose Building, 169 Nguyen Ngoc Vu Street, Yen Hoa Ward, Hanoi, Vietnam",
    emailLabel: "Email",
    phoneLabel: "Phone",
    footerCols: [
      {
        heading: "Solutions",
        links: [
          { label: "Solutions Overview", href: "/giai-phap" },
          { label: "Pricing & Plans", href: "/gia" },
          { label: "Integrations", href: "/tich-hop" },
          { label: "VietSage Commerce", href: "/commerce" },
        ],
      },
      {
        heading: "Resources",
        links: [
          { label: "Privacy Policy", href: "/about" },
          { label: "Terms of Use", href: "/contact" },
        ],
      },
    ],
  },
  zh: {
    navAria: "主页导航",
    railArrival: "迎宾",
    railConcierge: "E-Concierge",
    railOperations: "运营",
    railVisibility: "透明",
    demoBtn: "预约演示",
    guestBtn: "查看住客体验",
    scrollCue: "探索解决方案",
    assistantTitle: "VietSage 数字助理",
    assistantSubtitle: "选择您的需求，我们将即刻为您服务",
    assistantStatus: "在线服务",
    deviceHeading: "需要什么让您的住宿更舒适？",

    promptPlaceholder: "例如：预订餐饮、客房清洁、咨询周边信息...",
    services: [
      {
        icon: "/images/concierge/icon-amenities.png",
        title: "毛巾与洗漱用品",
        text: "浴巾、个人洗护用品等",
        href: "/g/home?quick=amenities",
      },
      {
        icon: "/images/concierge/icon-dining.png",
        title: "客房送餐",
        text: "送餐服务、迷你吧等",
        href: "/g/home?quick=dining",
      },
      {
        icon: "/images/concierge/icon-cleaning.png",
        title: "客房清洁",
        text: "房间打扫、物品补齐等",
        href: "/g/home?quick=cleaning",
      },
      {
        icon: "/images/concierge/icon-local.png",
        title: "当地礼宾",
        text: "用车预约、游玩路线、周边资讯等",
        href: "/g/home?quick=local",
      },
    ],
    experienceTitle: "惬意无忧的度假体验",
    experienceDesc: "满足您的所需，时刻用心守候。",
    responseLabel: "响应时间",
    responseTime: "3分钟",
    ctaEyebrow: "准备好开启酒店数智化运营了吗？",
    ctaTitle: "与 VietSage 携手开启高效部署之旅。",
    ctaText:
      "与 VietSage 专家深入探讨：优化日常运营、提升住客数字化体验、多语言即时沟通以及安全高效的 PMS 系统对接方案。",
    ctaBtn: "预约演示",
    footerTagline: "引领酒店数智化运营与数字化商业的科技平台。",
    footerCopyright: "© 2026 VietSage. 保留所有权利。",
    contactHeading: "联系我们",
    companyName: "Lingopia 有限公司",
    addressLabel: "地址",
    companyAddress: "越南河内市安和坊阮玉武街169号多功能大楼11层",
    emailLabel: "邮箱",
    phoneLabel: "电话",
    footerCols: [
      {
        heading: "解决方案",
        links: [
          { label: "VietSage Hotel", href: "/" },
          { label: "VietSage Commerce", href: "/commerce" },
        ],
      },
      {
        heading: "资源与条款",
        links: [
          { label: "隐私政策", href: "/about" },
          { label: "使用条款", href: "/contact" },
        ],
      },
    ],
  },
  ko: {
    navAria: "홈페이지 내비게이션",
    railArrival: "환영",
    railConcierge: "E-Concierge",
    railOperations: "운영",
    railVisibility: "투명성",
    demoBtn: "데모 예약",
    guestBtn: "투숙객 경험 둘러보기",
    scrollCue: "솔루션 둘러보기",
    assistantTitle: "VietSage 디지털 비서",
    assistantSubtitle: "필요한 서비스를 선택하시면 즉시 지원합니다",
    assistantStatus: "서비스 준비 완료",
    deviceHeading: "더 편안한 투숙을 위해 무엇이 필요하신가요?",

    promptPlaceholder: "예: 룸서비스 주문, 객실 청소 요청, 현지 정보 문의...",
    services: [
      {
        icon: "/images/concierge/icon-amenities.png",
        title: "타월 및 어메니티",
        text: "타월, 세면도구 등",
        href: "/g/home?quick=amenities",
      },
      {
        icon: "/images/concierge/icon-dining.png",
        title: "인룸 다이닝",
        text: "룸서비스, 미니바 등",
        href: "/g/home?quick=dining",
      },
      {
        icon: "/images/concierge/icon-cleaning.png",
        title: "객실 정비",
        text: "객실 청소, 비품 추가 등",
        href: "/g/home?quick=cleaning",
      },
      {
        icon: "/images/concierge/icon-local.png",
        title: "현지 가이드 및 지원",
        text: "차량 예약, 투어, 주변 정보 등",
        href: "/g/home?quick=local",
      },
    ],
    experienceTitle: "완벽한 휴양 경험",
    experienceDesc: "고객님의 모든 요청에 즉시 응답합니다.",
    responseLabel: "응답 시간",
    responseTime: "3분",
    ctaEyebrow: "호텔 운영의 디지털 전환을 시작할 준비가 되셨나요?",
    ctaTitle: "VietSage와 함께 스마트 운영 여정을 시작하세요.",
    ctaText:
      "운영 최적화, 투숙객 디지털 경험, 다국어 지원 및 안전한 PMS 연동에 대해 VietSage 전문가와 상담해 보세요.",
    ctaBtn: "데모 신청",
    footerTagline: "호텔 운영 및 디지털 상거래를 선도하는 기술 플랫폼.",
    footerCopyright: "© 2026 VietSage. All rights reserved.",
    contactHeading: "연락처",
    companyName: "Lingopia Co., Ltd.",
    addressLabel: "주소",
    companyAddress: "베트남 하노이시 옌호아구 응우옌 응옥 부 거리 169 다목적 빌딩 11층",
    emailLabel: "이메일",
    phoneLabel: "전화",
    footerCols: [
      {
        heading: "솔루션",
        links: [
          { label: "VietSage Hotel", href: "/" },
          { label: "VietSage Commerce", href: "/commerce" },
        ],
      },
      {
        heading: "리소스",
        links: [
          { label: "개인정보처리방침", href: "/about" },
          { label: "이용약관", href: "/contact" },
        ],
      },
    ],
  },
  ru: {
    navAria: "Навигация по сайту",
    railArrival: "Прибытие",
    railConcierge: "E-Concierge",
    railOperations: "Операции",
    railVisibility: "Прозрачность",
    demoBtn: "Забронировать демо",
    guestBtn: "Опыт гостя",
    scrollCue: "Узнать о решениях",
    assistantTitle: "Цифровой ассистент VietSage",
    assistantSubtitle: "Выберите услугу, и мы сразу поможем",
    assistantStatus: "Готов к обслуживанию",
    deviceHeading: "Что сделает ваше пребывание комфортнее?",

    promptPlaceholder: "Например: заказ еды, уборка номера, местные советы...",
    services: [
      {
        icon: "/images/concierge/icon-amenities.png",
        title: "Полотенца и принадлежности",
        text: "Полотенца, туалетные принадлежности...",
        href: "/g/home?quick=amenities",
      },
      {
        icon: "/images/concierge/icon-dining.png",
        title: "Обслуживание в номере",
        text: "Заказ блюд, мини-бар...",
        href: "/g/home?quick=dining",
      },
      {
        icon: "/images/concierge/icon-cleaning.png",
        title: "Уборка номера",
        text: "Уборка, пополнение запасов...",
        href: "/g/home?quick=cleaning",
      },
      {
        icon: "/images/concierge/icon-local.png",
        title: "Местная помощь",
        text: "Транспорт, экскурсии, гид...",
        href: "/g/home?quick=local",
      },
    ],
    experienceTitle: "Идеальный отдых",
    experienceDesc: "Мы позаботимся обо всем необходимом.",
    responseLabel: "Отклик за",
    responseTime: "3 мин",
    ctaEyebrow: "Готовы цифровизировать операции вашего отеля?",
    ctaTitle: "Начните внедрение цифровых сервисов вместе с VietSage.",
    ctaText:
      "Обсудите с экспертами VietSage оптимизацию операций, цифровой опыт гостей, многоязычную поддержку и безопасную интеграцию с PMS.",
    ctaBtn: "Запросить демо",
    footerTagline: "Передовая технологическая платформа для гостиничного бизнеса и цифровой коммерции.",
    footerCopyright: "© 2026 VietSage. Все права защищены.",
    contactHeading: "Контакты",
    companyName: "Lingopia Co., Ltd.",
    addressLabel: "Адрес",
    companyAddress: "11-й этаж, многофункциональное здание, 169 Nguyen Ngoc Vu, район Йенхоа, Ханой, Вьетнам",
    emailLabel: "Email",
    phoneLabel: "Телефон",
    footerCols: [
      {
        heading: "Решения",
        links: [
          { label: "VietSage Hotel", href: "/" },
          { label: "VietSage Commerce", href: "/commerce" },
        ],
      },
      {
        heading: "Ресурсы",
        links: [
          { label: "Политика конфиденциальности", href: "/about" },
          { label: "Условия использования", href: "/contact" },
        ],
      },
    ],
  },
  hi: {
    navAria: "मुखपृष्ठ नेविगेशन",
    railArrival: "आगमन",
    railConcierge: "E-Concierge",
    railOperations: "संचालन",
    railVisibility: "पारदर्शिता",
    demoBtn: "डेमो बुक करें",
    guestBtn: "अतिथि अनुभव देखें",
    scrollCue: "समाधान देखें",
    assistantTitle: "VietSage डिजिटल सहायक",
    assistantSubtitle: "अपनी आवश्यकता चुनें, हम तुरंत सहायता करेंगे",
    assistantStatus: "सेवा के लिए तैयार",
    deviceHeading: "आपके प्रवास को क्या अधिक आरामदायक बना सकता है?",

    promptPlaceholder: "उदा.: भोजन ऑर्डर करें, कमरे की सफाई, स्थानीय जानकारी...",
    services: [
      {
        icon: "/images/concierge/icon-amenities.png",
        title: "तौलिए और सुविधाएं",
        text: "तौलिए, प्रसाधन सामग्री...",
        href: "/g/home?quick=amenities",
      },
      {
        icon: "/images/concierge/icon-dining.png",
        title: "कमरे में भोजन",
        text: "कमरे की सेवा, मिनीबार...",
        href: "/g/home?quick=dining",
      },
      {
        icon: "/images/concierge/icon-cleaning.png",
        title: "कमरे की सफाई",
        text: "सफाई, पुनःपूर्ति...",
        href: "/g/home?quick=cleaning",
      },
      {
        icon: "/images/concierge/icon-local.png",
        title: "स्थानीय सहायता",
        text: "परिवहन, टूर, स्थानीय जानकारी...",
        href: "/g/home?quick=local",
      },
    ],
    experienceTitle: "उत्कृष्ट प्रवास का अनुभव",
    experienceDesc: "आपकी हर जरूरत के लिए हम हमेशा तैयार हैं।",
    responseLabel: "प्रतिक्रिया समय",
    responseTime: "3 मिनट",
    ctaEyebrow: "क्या आप अपने होटल संचालन को डिजिटल बनाने के लिए तैयार हैं?",
    ctaTitle: "VietSage के साथ अपनी कार्यान्वयन यात्रा शुरू करें।",
    ctaText:
      "संचालन अनुकूलन, डिजिटल अतिथि अनुभव, बहुभाषी सहायता और सुरक्षित PMS एकीकरण पर VietSage विशेषज्ञों से परामर्श करें।",
    ctaBtn: "डेमो का अनुरोध करें",
    footerTagline: "होटल संचालन और डिजिटल वाणिज्य के लिए अग्रणी प्रौद्योगिकी मंच।",
    footerCopyright: "© 2026 VietSage. सर्वाधिकार सुरक्षित।",
    contactHeading: "संपर्क जानकारी",
    companyName: "Lingopia Co., Ltd.",
    addressLabel: "पता",
    companyAddress: "11वीं मंजिल, बहुउद्देश्यीय भवन, 169 Nguyen Ngoc Vu, Yen Hoa वार्ड, हनोई, वियतनाम",
    emailLabel: "ईमेल",
    phoneLabel: "फ़ोन",
    footerCols: [
      {
        heading: "समाधान",
        links: [
          { label: "VietSage Hotel", href: "/" },
          { label: "VietSage Commerce", href: "/commerce" },
        ],
      },
      {
        heading: "संसाधन",
        links: [
          { label: "गोपनीयता नीति", href: "/about" },
          { label: "उपयोग की शर्तें", href: "/contact" },
        ],
      },
    ],
  },
};

export function MarketingShell({
  children,
  locale = "vi",
  onLocaleChange,
  accountAction = { label: "Đăng nhập", href: "/dangnhap" },
  showSceneRail = true,
  showSceneBackdrop = true,
}: {
  children: ReactNode;
  locale?: MarketingLocale;
  onLocaleChange?: (locale: SupportedLocale) => void;
  accountAction?: { label: string; href: string };
  showSceneRail?: boolean;
  showSceneBackdrop?: boolean;
}) {
  const pathname = usePathname();
  const activeLocale = normalizeLocale(locale);
  const t = SHELL_COPY[activeLocale] ?? SHELL_COPY.vi;

  return (
    <MarketingMotionRoot className="vs-mkt-shell min-h-screen text-[#132119]">
      {showSceneBackdrop && (
        <>
          <div className="vs-scene-backdrop" aria-hidden="true">
            <span className="vs-scene-backdrop-layer" data-scene-backdrop="arrival" />
            <span className="vs-scene-backdrop-layer" data-scene-backdrop="concierge" />
            <span className="vs-scene-backdrop-layer" data-scene-backdrop="operations" />
            <span className="vs-scene-backdrop-layer" data-scene-backdrop="visibility" />
          </div>
          <div className="vs-scene-particles" aria-hidden="true">
            {sceneParticles.map((particle, index) => (
              <span
                key={index}
                style={
                  {
                    "--particle-left": particle.left,
                    "--particle-top": particle.top,
                    "--particle-size": particle.size,
                    "--particle-drift": particle.drift,
                    "--particle-delay": particle.delay,
                    "--particle-distance": particle.distance,
                  } as CSSProperties
                }
              />
            ))}
          </div>
          <div className="vs-scroll-progress" aria-hidden="true" />
        </>
      )}
      <MarketingHeader accountAction={accountAction} locale={activeLocale} onLocaleChange={onLocaleChange} />
      {pathname === "/" && showSceneRail && (
        <nav className="vs-scene-rail" aria-label={activeLocale === "vi" ? "Danh mục điều hướng trang chủ" : t.navAria}>
          <a href="#arrival" data-scene-link="arrival"><span>01</span><em>{t.railArrival}</em></a>
          <a href="#concierge" data-scene-link="concierge"><span>02</span><em>{t.railConcierge}</em></a>
          <a href="#operations" data-scene-link="operations"><span>03</span><em>{t.railOperations}</em></a>
          <a href="#visibility" data-scene-link="visibility"><span>04</span><em>{t.railVisibility}</em></a>
        </nav>
      )}
      {children}
      <MarketingFooter locale={activeLocale} />
      <PublicLocalMateChat locale={activeLocale} onLocaleChange={onLocaleChange} />
    </MarketingMotionRoot>
  );
}

export function SectionHeader({
  eyebrow,
  title,
  text,
  reveal = "fade",
  className = "",
}: {
  eyebrow: ReactNode;
  title: ReactNode;
  text: ReactNode;
  reveal?: "fade" | "from-left" | "from-right";
  className?: string;
}) {
  return (
    <div className={`vs-section-header mx-auto max-w-4xl text-center px-4 ${className}`} data-reveal={reveal}>
      <p className="inline-flex max-w-full items-center gap-2 rounded-full border border-[#C7A45B]/40 bg-[#E8D5A7]/50 px-3.5 py-1 text-xs font-bold uppercase tracking-[0.18em] text-[#193B30] sm:whitespace-nowrap">
        <span className="size-1.5 shrink-0 rounded-full bg-[#2E7D5B]" aria-hidden="true" />
        <span>{eyebrow}</span>
      </p>
      <h2 className="vs-display mt-3.5 text-2xl font-bold leading-tight tracking-[-0.025em] text-[#193B30] sm:text-3xl md:text-4xl lg:text-5xl text-balance">{title}</h2>
      <p className="mt-4 text-sm sm:text-base md:text-lg leading-relaxed text-[#65736A] text-pretty max-w-2xl mx-auto">{text}</p>
    </div>
  );
}

export function Hero({
  eyebrow,
  title,
  text,
  children,
  image,
  locale = "vi",
}: {
  eyebrow: ReactNode;
  title: ReactNode;
  text: ReactNode;
  image?: string;
  children?: ReactNode;
  locale?: MarketingLocale;
}) {
  const activeLocale = normalizeLocale(locale);
  const t = SHELL_COPY[activeLocale] ?? SHELL_COPY.vi;
  const services = t.services;

  return (
    <section id="arrival" data-scene="arrival" className="vs-cinematic-scene vs-hero-scene relative overflow-hidden">
      <div className="vs-scene-watermark" aria-hidden="true">SAGE</div>
      {image && (
        <div className="pointer-events-none absolute inset-0 -z-10">
          <Image src={image} alt="" fill sizes="100vw" className="object-cover object-center opacity-55" priority />
          <div
            className="absolute inset-0"
            style={{
              background:
                "linear-gradient(135deg, rgba(248, 245, 236, 0.86) 0%, rgba(248, 245, 236, 0.72) 52%, rgba(248, 245, 236, 0.82) 100%)",
            }}
          />
        </div>
      )}
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-6 sm:py-8 lg:py-10">
        <div className="grid gap-6 sm:gap-8 lg:grid-cols-[1.08fr_0.92fr] lg:items-center">
          <div data-reveal="from-left">
            <p className="inline-flex max-w-full items-center gap-2 rounded-full border border-[#C7A45B]/45 bg-[#E8D5A7]/60 px-3.5 py-1.5 text-xs font-semibold text-[#193B30] sm:whitespace-nowrap">
              <span className="size-2 shrink-0 rounded-full bg-[#2E7D5B]" aria-hidden="true" />
              <span>{eyebrow}</span>
            </p>
            <h1 className="vs-display mt-4 text-2xl sm:text-3xl lg:text-4xl xl:text-[2.65rem] font-bold leading-[1.14] tracking-[-0.025em] text-[#193B30] text-balance">
              {title}
            </h1>
            <p className="mt-3 sm:mt-3.5 max-w-xl text-sm sm:text-base leading-relaxed text-[#65736A] text-pretty">{text}</p>
            <div className="mt-5 sm:mt-6 flex flex-col sm:flex-row gap-3">
              <a
                className="vs-mkt-primary-btn inline-flex min-h-12 w-full sm:w-auto items-center justify-center whitespace-nowrap rounded-full bg-gradient-to-b from-[#C7A45B] via-[#B88945] to-[#9C7135] px-6 sm:px-7 py-3 sm:py-3.5 text-center text-sm font-bold uppercase tracking-[0.12em] text-white shadow-md shadow-[#B88945]/30 ring-1 ring-[#E8D5A7]/60 transition-all hover:bg-[#9C7135] hover:shadow-lg hover:shadow-[#9C7135]/35"
                href={REQUEST_DEMO_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t.demoBtn}
              </a>
              <Link
                className="vs-mkt-secondary-btn inline-flex min-h-12 w-full sm:w-auto items-center justify-center whitespace-nowrap rounded-full border-[1.5px] border-[#C7A45B] bg-[#F8F5EC]/92 px-6 sm:px-7 py-3 sm:py-3.5 text-center text-sm font-bold uppercase tracking-[0.12em] text-[#193B30] shadow-xs backdrop-blur-sm transition-all hover:border-[#9C7135] hover:bg-[#E8D5A7]/35 hover:text-[#0D4835]"
                href="/g/home"
              >
                {t.guestBtn}
              </Link>
            </div>
            {children}
          </div>
          <div className="vs-hero-device relative min-w-0" data-parallax>
            <div className="vs-device-float">
              <div className="vs-device-card overflow-hidden rounded-[1.75rem] border border-[#C7A45B]/50 bg-[#FCFBF7] shadow-[0_24px_64px_rgba(13,72,53,0.14),0_0_20px_rgba(232,213,167,0.3)]">
                {/* Header: Emerald Green to Dark Green Luxury Gradient */}
                <div className="relative overflow-hidden bg-gradient-to-r from-[#0D4835] via-[#145C43] to-[#2E7D5B] px-4 py-3 sm:px-5 sm:py-3.5">
                  <div className="pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full bg-[#E8D5A7]/15 blur-xl" aria-hidden="true" />
                  <div className="relative flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white p-1.5 shadow-sm ring-1 ring-[#E8D5A7]/50">
                        <VietSageBrand variant="mark" className="h-6 w-6" markClassName="h-6 w-6" />
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-sm sm:text-base font-bold leading-tight text-white text-balance">{t.assistantTitle}</h2>
                        <p className="mt-0.5 text-xs text-[#F8F5EC]/85 text-pretty">{t.assistantSubtitle}</p>
                      </div>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#E8D5A7]/40 bg-[#0D4835]/55 px-2.5 py-1 text-xs font-semibold text-[#E8D5A7] backdrop-blur-sm">
                      <span className="h-2 w-2 rounded-full bg-[#A8B9A5]" aria-hidden="true" />
                      {t.assistantStatus}
                    </span>
                  </div>
                </div>

                {/* Cream Ivory body panel */}
                <div className="bg-[#FCFBF7] p-3.5 sm:p-4.5">
                  <div>
                    <h3 className="text-base sm:text-lg font-bold tracking-tight text-[#193B30] text-balance">
                      {t.deviceHeading}
                    </h3>
                    <p className="mt-0.5 text-xs text-[#65736A]">
                      {t.deviceSub ?? null}
                    </p>
                  </div>

                  {/* Prompt bar */}
                  <Link
                    href="/g/home"
                    className="group mt-2.5 flex min-h-11 items-center gap-2 rounded-xl border border-[#C7A45B]/35 bg-[#F8F5EC] px-3 py-2 text-xs text-[#65736A] transition-all hover:border-[#C7A45B] hover:bg-[#E8D5A7]/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C7A45B] sm:text-sm"
                  >
                    <Image src="/images/concierge/icon-ai.png" alt="" width={18} height={18} className="h-4.5 w-4.5 shrink-0 rounded object-contain" />
                    <span className="min-w-0 flex-1 truncate text-[#65736A]">
                      {t.promptPlaceholder}
                    </span>
                    <VsIcon name="chevron_right" className="shrink-0 text-sm text-[#B88945] transition-transform group-hover:translate-x-0.5" />
                  </Link>

                  {/* 2x2 Services Grid */}
                  <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {services.map((service) => (
                      <Link
                        key={service.title}
                        href={service.href}
                        className="group flex min-w-0 items-center justify-between gap-2 rounded-xl border border-[#C7A45B]/25 bg-white p-2 sm:p-2.5 transition-all hover:border-[#C7A45B]/75 hover:bg-[#F8F5EC] hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C7A45B]"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Image src={service.icon} alt="" width={38} height={38} className="h-9 w-9 shrink-0 rounded-lg object-contain" />
                          <div className="min-w-0">
                            <h4 className="whitespace-nowrap text-xs sm:text-sm font-bold text-[#193B30] transition-colors group-hover:text-[#2E7D5B]">{service.title}</h4>
                            <p className="mt-0.5 truncate text-xs text-[#65736A]">{service.text}</p>
                          </div>
                        </div>
                        <VsIcon name="arrow_forward" className="shrink-0 text-sm text-[#C7A45B]/70 transition-all group-hover:translate-x-0.5 group-hover:text-[#B88945]" />
                      </Link>
                    ))}
                  </div>

                  {/* Bottom Experience Card: Lighter Warm Luxury Gold Gradient */}
                  <div className="relative mt-2.5 overflow-hidden rounded-xl border border-[#C7A45B]/35 bg-gradient-to-r from-[#0D4835] via-[#145C43] to-[#193B30] p-3 text-white shadow-md shadow-[#0D4835]/20">
                    <div className="pointer-events-none absolute -right-6 -bottom-6 h-20 w-20 rounded-full bg-white/10 blur-xl" aria-hidden="true" />
                    <div className="relative flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white p-1 ring-1 ring-[#E8D5A7]/50">
                          <VietSageBrand variant="mark" className="h-5 w-5" markClassName="h-5 w-5" />
                        </span>
                        <div className="min-w-0">
                          <h4 className="truncate text-xs sm:text-sm font-bold text-white">
                            {t.experienceTitle}
                          </h4>
                          <p className="mt-0.5 truncate text-xs text-white/85">
                            {t.experienceDesc}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2 rounded-xl border border-[#E8D5A7]/30 bg-white/10 px-2.5 py-1.5 backdrop-blur-md">
                        <span className="grid h-6 w-6 place-items-center rounded-full bg-[#B88945] text-white">
                          <VsIcon name="concierge" className="text-xs" />
                        </span>
                        <div className="text-left">
                          <p className="text-xs font-semibold uppercase tracking-wider text-[#E8D5A7] leading-none whitespace-nowrap">
                            {t.responseLabel}
                          </p>
                          <p className="mt-0.5 text-xs sm:text-sm font-bold text-white leading-none">
                            {t.responseTime}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <a className="vs-scroll-cue" href="#concierge" aria-label={t.scrollCue}>
        <span>{t.scrollCue}</span><i aria-hidden="true" />
      </a>
    </section>
  );
}

export function CardGrid({ items, reveal = "scale" }: { items: CardItem[]; reveal?: "scale" | "from-left" | "from-right" }) {
  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
      {items.map((item, index) => (
        <article key={item.title} data-reveal={reveal} data-reveal-order={index % 3} className="vs-mkt-card rounded-[1.7rem] border border-[#C7A45B]/30 bg-white/88 p-6 shadow-xl shadow-[#145C43]/6">
          <div className="mb-5 h-1.5 w-16 rounded-full bg-gradient-to-r from-[#C7A45B] to-[#E8D5A7]" />
          <h3 className="text-xl sm:text-2xl font-bold text-[#193B30] text-balance">{item.title}</h3>
          <p className="mt-3 text-sm sm:text-base leading-6 sm:leading-7 text-[#65736A] text-pretty">{item.text}</p>
        </article>
      ))}
    </div>
  );
}

export function CTA({ locale = "vi" }: { locale?: MarketingLocale } = {}) {
  const activeLocale = normalizeLocale(locale);
  const t = SHELL_COPY[activeLocale] ?? SHELL_COPY.vi;

  return (
    <section className="px-5 py-16 lg:px-8">
      <div data-reveal="cta" className="vs-cta-panel relative mx-auto max-w-7xl overflow-hidden rounded-[2.5rem] border border-[#C7A45B]/40 bg-gradient-to-br from-[#145C43] via-[#0D4835] to-[#193B30] p-8 text-white shadow-2xl shadow-[#0D4835]/25 md:p-12">
        <div className="grid gap-8 md:grid-cols-[1fr_auto] md:items-center">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.22em] text-[#E8D5A7]">{t.ctaEyebrow}</p>
            <h2 className="vs-display mt-3 text-2xl font-semibold leading-tight sm:text-3xl md:text-4xl lg:text-[2.2rem] xl:text-[2.5rem] tracking-tight text-balance xl:whitespace-nowrap">
              {t.ctaTitle}
            </h2>
            <p className="mt-4 max-w-2xl text-sm sm:text-base text-[#F8F5EC]/80 text-pretty">
              {t.ctaText}
            </p>
          </div>
          <a
            href={REQUEST_DEMO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-12 items-center justify-center whitespace-nowrap rounded-full bg-gradient-to-b from-[#C7A45B] via-[#B88945] to-[#9C7135] px-7 py-3.5 text-center text-sm font-bold uppercase tracking-[0.14em] text-white shadow-lg shadow-[#0D4835]/30 ring-1 ring-[#E8D5A7]/60 transition-all hover:bg-[#9C7135] hover:from-[#B88945] hover:to-[#8C632D]"
          >
            {t.ctaBtn}
          </a>
        </div>
      </div>
    </section>
  );
}

export function MarketingFooter({ locale = "vi" }: { locale?: MarketingLocale }) {
  const activeLocale = normalizeLocale(locale);
  const t = SHELL_COPY[activeLocale] ?? SHELL_COPY.vi;
  const cols = t.footerCols;

  return (
    <footer className="border-t border-[#C7A45B]/25 bg-[#0D4835] px-5 py-12 text-white lg:px-8">
      <div className="mx-auto grid max-w-7xl grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-12 lg:gap-8">
        <div className="sm:col-span-2 lg:col-span-4">
          <VietSageBrand
            variant="wordmark"
            className="rounded-xl px-3 py-2"
            wordmarkClassName="h-7 w-auto"
          />
          <p className="mt-4 max-w-sm text-sm text-[#F8F5EC]/75 text-pretty">
            {t.footerTagline}
          </p>
          <p className="mt-6 text-xs text-[#A8B9A5]">
            {t.footerCopyright}
          </p>
        </div>

          {cols.map((col) => (
            <div key={col.heading} className="lg:col-span-2">
              <h3 className="text-sm font-bold text-[#E8D5A7] text-balance">{col.heading}</h3>
              <div className="mt-4 space-y-2.5">
                {col.links.map((link) => (
                  <Link key={link.label} href={link.href} className="block text-sm text-[#F8F5EC]/75 hover:text-[#E8D5A7] transition-colors">
                    {link.label}
                  </Link>
                ))}
              </div>
            </div>
          ))}
          <div className="sm:col-span-2 lg:col-span-4">
            <h3 className="text-sm font-bold text-[#E8D5A7] text-balance">{t.contactHeading}</h3>
            <div className="mt-4 space-y-2.5 text-[0.9375rem] text-[#F8F5EC]/80">
              <p className="text-base font-semibold text-white">{t.companyName}</p>
              <div className="flex items-start gap-1.5 leading-relaxed">
                <span className="shrink-0 font-semibold text-[#E8D5A7]">{t.addressLabel}:</span>
                <span className="text-pretty">{t.companyAddress}</span>
              </div>
              <p>
                <span className="font-semibold text-[#E8D5A7]">{t.phoneLabel}: </span>
                <a
                  href="tel:0912345363"
                  className="whitespace-nowrap text-white/90 transition-colors hover:text-[#E8D5A7]"
                >
                  0912345.363
                </a>
              </p>
              <p>
                <span className="font-semibold text-[#E8D5A7]">{t.emailLabel}: </span>
                <a
                  href="mailto:congnghesovn247@gmail.com"
                  className="break-words text-white/90 transition-colors hover:text-[#E8D5A7]"
                >
                  congnghesovn247@gmail.com
                </a>
              </p>
            </div>
          </div>
      </div>
    </footer>
  );
}
