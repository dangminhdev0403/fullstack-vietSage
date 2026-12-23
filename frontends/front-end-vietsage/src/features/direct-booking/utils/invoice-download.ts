import type { PublicBookingRoomItem, PublicBookingView } from "../types/direct-booking-contract";
import { paymentCopy as copy } from "../i18n/payment";
import { canIssueVoucher, formatDateVi, formatVnd, getBookingStatusLabel } from "./formatters";

export function resolveBookingRoomItems(booking: PublicBookingView): PublicBookingRoomItem[] {
  if (booking.roomItems && booking.roomItems.length > 0) {
    return booking.roomItems;
  }
  return [
    {
      roomTypeId: booking.roomType.id,
      roomTypeName: booking.roomType.name,
      roomsCount: booking.roomsCount,
      perRoomTotal: Math.round(booking.totalAmount / Math.max(1, booking.roomsCount)),
      subtotalAmount: booking.totalAmount,
      nightlyBreakdown: booking.nightlyBreakdown,
    },
  ];
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function wrapCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill?: string,
  stroke?: string,
  lineWidth = 2,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

function buildPdfFromJpeg(
  jpegBytes: Uint8Array,
  imageWidth: number,
  imageHeight: number,
): Blob {
  const encoder = new TextEncoder();
  const pageWidthPt = 595;
  const pageHeightPt = Math.max(842, Math.round((pageWidthPt * imageHeight) / imageWidth));

  const contentStream = `q\n${pageWidthPt} 0 0 ${pageHeightPt} 0 0 cm\n/Im0 Do\nQ\n`;
  const contentBytes = encoder.encode(contentStream);

  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let offset = 0;

  const pushText = (text: string) => {
    const bytes = encoder.encode(text);
    chunks.push(bytes);
    offset += bytes.length;
  };
  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    offset += bytes.length;
  };

  pushText("%PDF-1.4\n");

  // 1: Catalog
  offsets.push(offset);
  pushText("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  // 2: Pages
  offsets.push(offset);
  pushText("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");

  // 3: Page
  offsets.push(offset);
  pushText(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidthPt} ${pageHeightPt}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
  );

  // 4: Image XObject
  offsets.push(offset);
  pushText(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imageWidth} /Height ${imageHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`,
  );
  pushBytes(jpegBytes);
  pushText("\nendstream\nendobj\n");

  // 5: Content stream
  offsets.push(offset);
  pushText(`5 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`);
  pushBytes(contentBytes);
  pushText("endstream\nendobj\n");

  // xref
  const xrefOffset = offset;
  pushText(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`);
  for (const objOffset of offsets) {
    pushText(`${String(objOffset).padStart(10, "0")} 00000 n \n`);
  }
  pushText(
    `trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  return new Blob(chunks as unknown as BlobPart[], { type: "application/pdf" });
}

function buildFallbackHtmlInvoice(booking: PublicBookingView): Blob {
  const roomItems = resolveBookingRoomItems(booking);
  const tpl = booking.confirmationTemplate;
  const rowsHtml = roomItems
    .map((item) => {
      const assignedForType = booking.assignedRooms
        .filter((r) => (r.roomTypeId ? r.roomTypeId === item.roomTypeId : true))
        .map((r) => (r.roomNumber ? `P.${r.roomNumber}` : "Chờ xếp"))
        .join(", ");
      return `<tr>
        <td style="padding:10px;border-bottom:1px solid #e0d8cc;">
          <strong>${escapeHtml(item.roomTypeName)}</strong><br/>
          <span style="font-size:12px;color:#524d45;">Phòng: ${escapeHtml(assignedForType || "Sẽ xếp khi nhận phòng")}</span>
        </td>
        <td style="padding:10px;border-bottom:1px solid #e0d8cc;text-align:center;">${item.roomsCount}</td>
        <td style="padding:10px;border-bottom:1px solid #e0d8cc;text-align:right;">${escapeHtml(formatVnd(item.perRoomTotal))}</td>
        <td style="padding:10px;border-bottom:1px solid #e0d8cc;text-align:right;font-weight:700;">${escapeHtml(formatVnd(item.subtotalAmount))}</td>
      </tr>`;
    })
    .join("");

  const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>Hóa đơn đặt phòng ${escapeHtml(booking.bookingCode)}</title>
</head>
<body style="font-family:system-ui,-apple-system,sans-serif;background:#faf8f5;color:#1e1b18;padding:32px;max-width:820px;margin:0 auto;">
  <div style="background:#ffffff;border:1px solid #e0d8cc;border-radius:16px;padding:28px;">
    <p style="margin:0;color:#7d603a;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;">${escapeHtml(tpl.title || "PHIẾU XÁC NHẬN & HÓA ĐƠN ĐẶT PHÒNG")}</p>
    <h1 style="margin:6px 0 4px;font-size:24px;">${escapeHtml(booking.hotel.name)}</h1>
    <p style="margin:0 0 18px;color:#524d45;font-size:14px;">${escapeHtml([booking.hotel.address, booking.hotel.city].filter(Boolean).join(", "))}</p>
    <div style="background:#f5ebe0;border-radius:12px;padding:14px 18px;margin-bottom:20px;">
      <div style="font-size:12px;color:#524d45;">Mã đặt phòng</div>
      <div style="font-size:22px;font-weight:800;color:#473318;">${escapeHtml(booking.bookingCode)}</div>
      <div style="font-size:13px;color:#1e4d3a;margin-top:4px;">${escapeHtml(getBookingStatusLabel(booking.status))} • ${escapeHtml(tpl.paymentTerms ? "Theo hướng dẫn thanh toán" : booking.paymentStatusLabel)}</div>
    </div>
    <p><strong>Khách nhận phòng:</strong> ${escapeHtml(booking.guestName)} — <strong>SĐT:</strong> ${escapeHtml(booking.guestPhone)}</p>
    <p><strong>Lưu trú:</strong> ${escapeHtml(formatDateVi(booking.checkInDate))} → ${escapeHtml(formatDateVi(booking.checkOutDate))} (${booking.nights} đêm • ${booking.roomsCount} phòng)</p>
    <table style="width:100%;border-collapse:collapse;margin:18px 0;">
      <thead>
        <tr style="background:#f8f6f2;">
          <th style="padding:10px;text-align:left;border-bottom:1px solid #e0d8cc;">Hạng phòng</th>
          <th style="padding:10px;text-align:center;border-bottom:1px solid #e0d8cc;">Số lượng</th>
          <th style="padding:10px;text-align:right;border-bottom:1px solid #e0d8cc;">Đơn giá</th>
          <th style="padding:10px;text-align:right;border-bottom:1px solid #e0d8cc;">Thành tiền</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <div style="display:flex;justify-content:space-between;align-items:center;background:#e6f4ed;padding:14px 18px;border-radius:12px;">
      <strong>Tổng tiền đặt phòng</strong>
      <strong style="font-size:20px;color:#1e4d3a;">${escapeHtml(formatVnd(booking.totalAmount))}</strong>
    </div>
    ${booking.paymentMode === "BANK_DEPOSIT" ? `<p>${copy.paid} ${formatVnd(booking.paidAmount)} · ${copy.due} ${formatVnd(booking.totalAmount - booking.paidAmount)}</p>` : ""}
    ${tpl.paymentTerms ? `<p style="white-space:pre-line">${escapeHtml(tpl.paymentTerms)}</p>` : ""}
  </div>
</body>
</html>`;

  return new Blob([html], { type: "text/html;charset=utf-8" });
}

function triggerFileDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function downloadBookingInvoice(booking: PublicBookingView): Promise<boolean> {
  if (!canIssueVoucher(booking) || typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }

  const safeCode = booking.bookingCode.replace(/[^a-zA-Z0-9_-]/g, "");

  try {
    const canvas = document.createElement("canvas");
    const width = 1240;
    const roomItems = resolveBookingRoomItems(booking);

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas 2D context unavailable");
    }

    const fontStack = '"Be Vietnam Pro", "Segoe UI", system-ui, -apple-system, sans-serif';
    const margin = 72;
    const innerWidth = width - margin * 2;
    ctx.font = `400 19px ${fontStack}`;
    const paymentTerms = booking.confirmationTemplate.paymentTerms;
    const paymentLines = paymentTerms
      ? `• Thanh toán: ${paymentTerms}`.split(/\r?\n/).flatMap((line) => wrapCanvasLines(ctx, line, innerWidth))
      : [];
    if (booking.paymentMode === "BANK_DEPOSIT") {
      paymentLines.unshift(`${copy.paid} ${formatVnd(booking.paidAmount)} · ${copy.due} ${formatVnd(booking.totalAmount - booking.paidAmount)}`);
    }
    const baseHeight = Math.max(1520, 1180 + roomItems.length * 115 + booking.nightlyBreakdown.length * 36);
    const estimatedHeight = baseHeight + paymentLines.length * 36;
    canvas.width = width;
    canvas.height = estimatedHeight;

    // Background
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, estimatedHeight);

    // Clean, simple invoice header
    drawRoundedRect(ctx, margin, 48, innerWidth, 148, 16, "#f8f6f2", "#e0d8cc", 2);
    ctx.fillStyle = "#7d603a";
    ctx.font = `700 18px ${fontStack}`;
    ctx.fillText(
      (booking.confirmationTemplate.title || "HÓA ĐƠN XÁC NHẬN ĐẶT PHÒNG").toUpperCase(),
      margin + 28,
      88,
    );

    ctx.fillStyle = "#1e1b18";
    ctx.font = `800 32px ${fontStack}`;
    ctx.fillText(booking.hotel.name, margin + 28, 132);

    ctx.fillStyle = "#524d45";
    ctx.font = `400 19px ${fontStack}`;
    const addressLine = [booking.hotel.address, booking.hotel.city].filter(Boolean).join(", ");
    const contactLine = booking.hotel.hotlinePhone
      ? `${addressLine || "VietSage Booking"} • Hotline: ${booking.hotel.hotlinePhone}`
      : addressLine || "Hệ thống khách sạn VietSage Booking";
    ctx.fillText(contactLine, margin + 28, 168);

    // Booking Code Banner
    let y = 224;
    drawRoundedRect(ctx, margin, y, innerWidth, 112, 16, "#f5ebe0", "#e4c497", 2);
    ctx.fillStyle = "#524d45";
    ctx.font = `600 18px ${fontStack}`;
    ctx.fillText("MÃ ĐẶT PHÒNG", margin + 28, y + 38);

    ctx.fillStyle = "#473318";
    ctx.font = `800 34px ${fontStack}`;
    ctx.fillText(booking.bookingCode, margin + 28, y + 82);

    ctx.textAlign = "right";
    ctx.fillStyle = "#1e4d3a";
    ctx.font = `700 20px ${fontStack}`;
    ctx.fillText(getBookingStatusLabel(booking.status), width - margin - 28, y + 46);
    ctx.fillStyle = "#524d45";
    ctx.font = `500 18px ${fontStack}`;
    ctx.fillText(
      booking.confirmationTemplate.paymentTerms
        ? "Theo hướng dẫn thanh toán"
        : booking.paymentStatusLabel || "Thanh toán tại quầy khi nhận phòng",
      width - margin - 28,
      y + 80,
    );
    ctx.textAlign = "left";

    // Two Info Boxes (Guest + Stay)
    y += 140;
    const boxGap = 24;
    const colWidth = (innerWidth - boxGap) / 2;
    const infoBoxHeight = booking.guestEmail ? 236 : 204;

    drawRoundedRect(ctx, margin, y, colWidth, infoBoxHeight, 18, "#f8f6f2", "#e0d8cc", 2);
    drawRoundedRect(
      ctx,
      margin + colWidth + boxGap,
      y,
      colWidth,
      infoBoxHeight,
      18,
      "#f8f6f2",
      "#e0d8cc",
      2,
    );

    // Guest box
    ctx.fillStyle = "#7d603a";
    ctx.font = `700 20px ${fontStack}`;
    ctx.fillText("THÔNG TIN KHÁCH HÀNG", margin + 28, y + 44);
    ctx.fillStyle = "#1e1b18";
    ctx.font = `700 24px ${fontStack}`;
    ctx.fillText(booking.guestName, margin + 28, y + 88);
    ctx.fillStyle = "#524d45";
    ctx.font = `500 21px ${fontStack}`;
    ctx.fillText(`Số điện thoại: ${booking.guestPhone}`, margin + 28, y + 126);
    ctx.fillText(`Số khách lưu trú: ${booking.guestCount} khách`, margin + 28, y + 162);
    if (booking.guestEmail) {
      ctx.fillText(`Email: ${booking.guestEmail}`, margin + 28, y + 198);
    }

    // Stay box
    const rightX = margin + colWidth + boxGap + 28;
    ctx.fillStyle = "#7d603a";
    ctx.font = `700 20px ${fontStack}`;
    ctx.fillText("CHI TIẾT LƯU TRÚ", rightX, y + 44);
    ctx.fillStyle = "#1e1b18";
    ctx.font = `600 22px ${fontStack}`;
    ctx.fillText(`Nhận phòng: ${formatDateVi(booking.checkInDate)}`, rightX, y + 88);
    ctx.fillText(`Trả phòng: ${formatDateVi(booking.checkOutDate)}`, rightX, y + 126);
    ctx.fillStyle = "#524d45";
    ctx.font = `500 21px ${fontStack}`;
    ctx.fillText(
      `Thời gian: ${booking.nights} đêm • ${booking.roomsCount} phòng`,
      rightX,
      y + 162,
    );

    // Room Items Table
    y += infoBoxHeight + 36;
    ctx.fillStyle = "#1e1b18";
    ctx.font = `700 24px ${fontStack}`;
    ctx.fillText("CHI TIẾT HẠNG PHÒNG & GIÁ PHÒNG", margin, y);
    y += 18;

    drawRoundedRect(ctx, margin, y, innerWidth, 54, 12, "#f2eee7");
    ctx.fillStyle = "#473318";
    ctx.font = `700 19px ${fontStack}`;
    ctx.fillText("Hạng phòng & Số phòng", margin + 20, y + 34);
    ctx.textAlign = "center";
    ctx.fillText("Số lượng", margin + innerWidth * 0.56, y + 34);
    ctx.textAlign = "right";
    ctx.fillText("Đơn giá / phòng", margin + innerWidth * 0.78, y + 34);
    ctx.fillText("Thành tiền", width - margin - 20, y + 34);
    ctx.textAlign = "left";

    y += 58;

    for (const item of roomItems) {
      const assignedLabels = booking.assignedRooms
        .filter((r) => !r.roomTypeId || r.roomTypeId === item.roomTypeId)
        .map((r) => (r.roomNumber ? `P.${r.roomNumber}` : "Chờ lễ tân xếp"))
        .join(", ");

      const rowHeight = 96;
      drawRoundedRect(ctx, margin, y, innerWidth, rowHeight, 0, "#ffffff");
      ctx.strokeStyle = "#e0d8cc";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(margin, y + rowHeight);
      ctx.lineTo(width - margin, y + rowHeight);
      ctx.stroke();

      ctx.fillStyle = "#1e1b18";
      ctx.font = `700 22px ${fontStack}`;
      ctx.fillText(item.roomTypeName, margin + 20, y + 36);

      ctx.fillStyle = "#524d45";
      ctx.font = `400 18px ${fontStack}`;
      ctx.fillText(
        `Phòng: ${assignedLabels || "Sắp xếp tại quầy khi nhận phòng"}`,
        margin + 20,
        y + 70,
      );

      ctx.fillStyle = "#1e1b18";
      ctx.font = `600 20px ${fontStack}`;
      ctx.textAlign = "center";
      ctx.fillText(`${item.roomsCount} phòng × ${booking.nights} đêm`, margin + innerWidth * 0.56, y + 48);

      ctx.textAlign = "right";
      ctx.fillText(formatVnd(item.perRoomTotal), margin + innerWidth * 0.78, y + 48);
      ctx.fillStyle = "#7d603a";
      ctx.font = `700 21px ${fontStack}`;
      ctx.fillText(formatVnd(item.subtotalAmount), width - margin - 20, y + 48);
      ctx.textAlign = "left";

      y += rowHeight;
    }

    // Total Box
    y += 28;
    drawRoundedRect(ctx, margin, y, innerWidth, 114, 18, "#e6f4ed", "#b5dec9", 2);
    ctx.fillStyle = "#0b2e21";
    ctx.font = `700 24px ${fontStack}`;
    ctx.fillText("TỔNG TIỀN ĐẶT PHÒNG", margin + 28, y + 48);
    ctx.fillStyle = "#1e4d3a";
    ctx.font = `500 19px ${fontStack}`;
    ctx.fillText("Đơn vị tiền tệ VND", margin + 28, y + 84);

    ctx.textAlign = "right";
    ctx.font = `800 38px ${fontStack}`;
    ctx.fillText(formatVnd(booking.totalAmount), width - margin - 28, y + 70);
    ctx.textAlign = "left";

    // Policies
    y += 150;
    ctx.fillStyle = "#1e1b18";
    ctx.font = `700 22px ${fontStack}`;
    ctx.fillText("CHÍNH SÁCH & LƯU Ý NHẬN PHÒNG", margin, y);
    y += 34;

    ctx.fillStyle = "#524d45";
    ctx.font = `400 19px ${fontStack}`;
    const policyLines: string[] = [];
    if (booking.confirmationTemplate.checkInPolicy) {
      policyLines.push(`• Nhận phòng: ${booking.confirmationTemplate.checkInPolicy}`);
    }
    if (booking.confirmationTemplate.checkOutPolicy) {
      policyLines.push(`• Trả phòng: ${booking.confirmationTemplate.checkOutPolicy}`);
    }
    policyLines.push(...paymentLines);
    policyLines.push(
      `• Tra cứu nhanh: Quý khách có thể dùng SĐT ${booking.guestPhone} hoặc mã ${booking.bookingCode} tại mục Tra cứu đặt phòng trên VietSage Booking.`,
    );

    for (const rawLine of policyLines) {
      for (const wrapped of wrapCanvasLines(ctx, rawLine, innerWidth)) {
        if (y < estimatedHeight - 70) {
          ctx.fillText(wrapped, margin, y);
          y += 30;
        }
      }
      y += 6;
    }

    // Footer timestamp
    ctx.fillStyle = "#8c8479";
    ctx.font = `400 17px ${fontStack}`;
    const createdLabel = new Date(booking.createdAt).toLocaleString("vi-VN");
    ctx.fillText(
      `Phiếu xác nhận được tạo lúc ${createdLabel} • VietSage Booking`,
      margin,
      estimatedHeight - 36,
    );

    const jpegBlob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.94);
    });
    if (!jpegBlob) {
      throw new Error("Canvas JPEG export failed");
    }
    const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
    const pdfBlob = buildPdfFromJpeg(jpegBytes, canvas.width, canvas.height);
    triggerFileDownload(pdfBlob, `Hoa-don-dat-phong-${safeCode}.pdf`);
    return true;
  } catch {
    try {
      const htmlBlob = buildFallbackHtmlInvoice(booking);
      triggerFileDownload(htmlBlob, `Hoa-don-dat-phong-${safeCode}.html`);
      return true;
    } catch {
      return false;
    }
  }
}
