# VietSage Mobile App — Bộ API & Hướng Dẫn Tích Hợp Quét Giấy Tờ Check-in

> **Kiến trúc:** App Mobile giao tiếp bằng **HTTP thuần (stateless webhook push)** — **không mở Socket trên App**, **0 byte băng thông khi nhàn rỗi**, **không lưu PII trên server**.  
> Lễ tân đăng nhập **1 lần duy nhất** trên App (phiên tách biệt hoàn toàn với trình duyệt Chrome). Khi mở Box Check-in (phòng lẻ hoặc check-in đoàn) trên máy tính, App quét xong gọi 1 request `POST` → Web tự điền `<50ms` và tự viền đỏ các ô bắt buộc BCA còn thiếu.

---

## 1. Base URL & Headers Chung

| Môi trường | Base URL |
|---|---|
| **Production** | `https://vietsage.com` |
| **Local dev** | `https://vietsage.localhost` (hoặc `http://localhost:3000`) |

**Headers chuẩn cho mọi request sau khi đăng nhập:**
```http
Content-Type: application/json
Authorization: Bearer <accessToken>
```

> Các endpoint dưới đây đi qua lớp BFF của `vietsage.com` nên **không yêu cầu cookie hay Origin trình duyệt**, gọi trực tiếp từ React Native / Flutter / Android / iOS / Postman đều hoạt động.

---

## 2. Luồng Tích Hợp Tổng Thể

```mermaid
sequenceDiagram
    autonumber
    participant App as App Lễ Tân (Mobile)
    participant API as VietSage API (/api/*)
    participant Web as Web PC (Box Check-in)

    Note over App,API: Đăng nhập 1 lần duy nhất (tách biệt Chrome)
    App->>API: POST /api/auth/scanner/account/login
    API-->>App: accessToken + refreshToken + hotels[]

    Note over Web,API: Lễ tân mở Box Check-in trên PC (không cần chọn mode)
    Web->>API: Socket sub-room mobile_intake.enter (Phòng 301)

    Note over App,Web: Lễ tân quét CCCD / Hộ chiếu trên App
    App->>API: POST /api/mobile-intake/hotels/:hotelId/push
    alt Đang mở Box Check-in trên PC
        API->>Web: Push realtime mobile_intake.received (~1KB)
        Web-->>Web: Tự điền + viền đỏ ô bắt buộc BCA còn thiếu
        API-->>App: 200 OK { delivered: true, targetLabel: "Phòng 301" }
    else Không mở Box Check-in trên PC
        API-->>App: 200 OK { delivered: false, reason: "NO_ACTIVE_CHECKIN_BOX" }
    end
```

---

## 3. Danh Sách API Chi Tiết

### 3.1. Đăng nhập tài khoản lễ tân (1 lần duy nhất)
- **Method & Path:** `POST /api/auth/scanner/account/login`
- **Auth:** Không cần (public, có rate limit)
- **Vai trò được phép:** `TENANT_OWNER`, `HOTEL_MANAGER`, `HOTEL_FRONTDESK` (tài khoản có quyền `hotel.stays.manage` hoặc `hotel.stays.check-in`)

**Request Body:**
```json
{
  "email": "letan@hotel.vn",
  "password": "********"
}
```

**Response `200 OK`:**
```json
{
  "accessToken": "eyJhbGciOi...",
  "refreshToken": "vsr_xxxxxxxxxxxxxxxxxxxxxxxx",
  "accessTokenExpiresAt": 1765200900000,
  "email": "letan@hotel.vn",
  "userId": "usr_123",
  "sessionId": "ses_456",
  "fullName": "Nguyễn Thị Lan",
  "roleCode": "HOTEL_FRONTDESK",
  "roleName": "Lễ tân",
  "trustedWebHandoff": false,
  "hotels": [
    {
      "id": "cmq2k2lm0003f2oui3ifqp808",
      "code": "SGSTAR",
      "name": "Saigon Star Hotel",
      "enabledFeatures": ["frontdesk.hn2n_cccd_scanner"],
      "canUseScanner": true,
      "canUseCamera": false,
      "bound": false,
      "online": false
    }
  ]
}
```

**Lưu ý cho App:**
- Lưu `accessToken`, `refreshToken`, `accessTokenExpiresAt`, `userId` trong Secure Storage (`Keychain` / `EncryptedSharedPreferences` / `flutter_secure_storage`).
- Nếu `hotels.length === 1` → tự chọn luôn `hotelId = hotels[0].id`. Nếu `> 1` → cho lễ tân chọn khách sạn đang trực và lưu nhớ.

---

### 3.2. Tự động làm mới Token (Silent Refresh)
- **Method & Path:** `POST /api/auth/scanner/account/refresh`
- **Header khuyến nghị:** `Idempotency-Key: <uuid-cho-lan-refresh-nay>` (bắt buộc giữ nguyên cùng 1 UUID nếu retry do rớt mạng để không bị lỗi vòng xoay token)

**Request Body:**
```json
{
  "refreshToken": "vsr_xxxxxxxxxxxxxxxxxxxxxxxx",
  "idempotencyKey": "550e8400-e29b-41d4-a716-446655440000"
}
```

**Response `200 OK`:**
```json
{
  "accessToken": "eyJhbGciOi...NEW",
  "refreshToken": "vsr_NEW_ROTATED_TOKEN",
  "accessTokenExpiresAt": 1765201800000,
  "email": "letan@hotel.vn"
}
```

> **Quan trọng:** Refresh token xoay vòng sau mỗi lần refresh. Bắt buộc ghi đè ngay cả `accessToken` lẫn `refreshToken` mới khi nhận `200 OK`.

---

### 3.3. Lấy lại danh sách khách sạn & quyền mới nhất
- **Method & Path:** `GET /api/auth/scanner/account/context`
- **Auth:** `Authorization: Bearer <accessToken>`
- **Response `200 OK`:** `{ userId, sessionId, email, fullName, roleCode, roleName, trustedWebHandoff, hotels[] }`. Dùng khi mở lại App hoặc lễ tân muốn đồng bộ lại danh sách khách sạn.

---

### 3.4. Đăng xuất khỏi App
- **Method & Path:** `DELETE /api/auth/scanner/account`
- **Auth:** `Authorization: Bearer <accessToken>`
- **Response `200 OK`:** `{ "success": true }` (chỉ thu hồi phiên App, **không** làm đăng xuất trình duyệt Chrome trên máy tính).

---

### 3.5. Webhook Push — Đẩy dữ liệu quét lên Box Check-in
- **Method & Path:** `POST /api/mobile-intake/hotels/{hotelId}/push`
- **Auth:** `Authorization: Bearer <accessToken>`
- **Giới hạn body:** tối đa `64 KB` (`application/json`)

#### Quy tắc nhận dữ liệu (Permissive — Không chặn thiếu field)
- **Tất cả các trường trong `guest` đều KHÔNG bắt buộc.** App quét/OCR được bao nhiêu cứ gửi thẳng lên bấy nhiêu (kể cả thiếu ngày sinh, thiếu địa chỉ, thiếu giới tính, hoặc số CCCD chưa đủ 12 số).
- Web Box Check-in sẽ tự điền toàn bộ dữ liệu nhận được và **bật viền đỏ** ở các ô bắt buộc BCA còn thiếu/sai định dạng (`Họ và tên`, `Số giấy tờ`, `Ngày sinh`) để lễ tân bổ sung nhanh trước khi bấm Nhận phòng.
- Hỗ trợ 3 kiểu gửi linh hoạt:
  1. **Gửi chuỗi QR thô (`rawQr`)**: Backend tự giải mã mềm QR CCCD Việt Nam (đủ hoặc thiếu đoạn) và MRZ Hộ chiếu (TD3/TD1).
  2. **Gửi JSON đã parse (`guest`)**: App tự giải mã rồi gửi JSON (nếu gửi kèm cả `rawQr` + `guest`, field trong `guest` sẽ ưu tiên ghi đè lên `rawQr`).
  3. **Gửi nhiều khách cùng lúc (`items[]`, tối đa 20 khách)**: Dùng cho check-in đoàn / phòng nhiều khách.

#### Schema Request Body
| Trường | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `transferId` | `string` (max 128) | Không | UUID do App tạo để chống trùng sự kiện (nếu bỏ trống server tự sinh). |
| `scope` | `"SELF" \| "HOTEL_DESK"` | Không | Mặc định `"SELF"` (chỉ đổ vào Box Check-in của đúng tài khoản đang đăng nhập). Dùng `"HOTEL_DESK"` nếu máy tính quầy đăng nhập tài khoản khác trong cùng khách sạn. |
| `deviceName` | `string` (max 120) | Không | Tên thiết bị hiển thị trên toast máy tính (VD: `"iPhone 15 - Quầy 1"`). |
| `capturedAt` | `string` (ISO 8601) | Không | Thời điểm quét trên điện thoại (mặc định giờ server). |
| `rawQr` | `string` (max 4096) | Không | Chuỗi QR CCCD (`034...\|...\|NGUYEN VAN A\|15051995\|Nam\|...\|...`) hoặc chuỗi MRZ hộ chiếu. |
| `guest` | `object` | Không | Thông tin 1 khách (mọi field bên trong đều optional). |
| `items` | `Array<{ rawQr?, guest? }>` | Không | Danh sách 1–20 khách (nếu `items` không rỗng thì server dùng `items` thay cho `rawQr`/`guest` cấp ngoài). |

**Các field trong object `guest` (đều optional):**
| Field | Kiểu | Ví dụ | Ghi chú |
|---|---|---|---|
| `displayName` | `string` (max 200) | `"NGUYỄN VĂN AN"` | Tự trim & chuẩn hóa chữ hoa trên Web |
| `identityNumber` | `string` (max 128) | `"034095001234"` hoặc `"EG3688804"` | Không chặn sai độ dài ở API; Web tự viền đỏ nếu sai chuẩn BCA |
| `dateOfBirth` | `string` (max 64) | `"1995-05-15"`, `"15/05/1995"`, `"15051995"`, `"1995"` | Backend tự chuẩn hóa mềm sang `YYYY-MM-DD` (hoặc giữ nguyên raw nếu lỗi để Web highlight) |
| `gender` | `string` (max 64) | `"Nam"`, `"Nữ"`, `"M"`, `"F"` | Chuẩn hóa mềm |
| `nationality` | `string` (max 120) | `"Việt Nam"`, `"VNM"`, `"USA"`, `"South Korea"` | Web tự khớp danh mục quốc tịch BCA |
| `residencePlace` | `string` (max 512) | `"128 Lê Lợi, Q.1, TP.HCM"` | Quê quán / nơi thường trú |
| `identityIssueDate` | `string` (max 64) | `"2022-04-18"` hoặc `"18/04/2022"` | Ngày cấp giấy tờ |
| `identityExpiryDate` | `string` (max 64) | `"2035-05-15"` | Ngày hết hạn |
| `race` | `string` (max 120) | `"Kinh"` | Dân tộc (nếu có) |
| `documentKind` | `"cccd" \| "cmnd" \| "passport" \| "visa" \| "other"` | `"passport"` | Tự suy luận alias (`"hộ chiếu"`, `"hc"`, `"căn cước"`, ...) |

#### Ví dụ 1 — App gửi chuỗi QR CCCD thô (gọn nhất)
```json
{
  "transferId": "7f3c9b12-8b9c-4e1a-a20e-334a62f00111",
  "scope": "SELF",
  "deviceName": "iPhone Lễ tân 1",
  "rawQr": "034095001234|123456789|NGUYỄN VĂN AN|15051995|Nam|128 Lê Lợi, Bến Thành, Quận 1, TP.HCM|18042022"
}
```

#### Ví dụ 2 — App gửi JSON thiếu trường (vẫn được nhận `200 OK`)
```json
{
  "scope": "SELF",
  "guest": {
    "displayName": "TRẦN THỊ BÌNH",
    "identityNumber": "079198004567"
  }
}
```

#### Ví dụ 3 — App gửi hàng loạt khách đoàn (`items[]`)
```json
{
  "scope": "SELF",
  "deviceName": "Samsung S24 - Sảnh",
  "items": [
    {
      "rawQr": "034095001234||NGUYỄN VĂN AN|15051995|Nam|Hà Nội|18042022"
    },
    {
      "guest": {
        "displayName": "JOHN SMITH",
        "identityNumber": "EG3688804",
        "dateOfBirth": "1988-09-20",
        "gender": "Nam",
        "nationality": "USA",
        "documentKind": "passport"
      }
    }
  ]
}
```

#### Response `200 OK` (Khi PC ĐANG mở Box Check-in)
```json
{
  "transferId": "7f3c9b12-8b9c-4e1a-a20e-334a62f00111",
  "delivered": true,
  "deliveredCount": 1,
  "targetLabel": "Phòng 301",
  "targetContext": "room:cmq2room301",
  "reason": null,
  "guestCount": 1,
  "guests": [
    {
      "displayName": "NGUYỄN VĂN AN",
      "identityNumber": "034095001234",
      "dateOfBirth": "1995-05-15",
      "gender": "Nam",
      "residencePlace": "128 Lê Lợi, Bến Thành, Quận 1, TP.HCM",
      "identityIssueDate": "2022-04-18",
      "documentKind": "cccd",
      "missingBcaFields": []
    }
  ]
}
```

#### Response `200 OK` (Khi PC KHÔNG mở Box Check-in — Server drop ngay, 0 byte gửi xuống Web)
```json
{
  "transferId": "7f3c9b12-8b9c-4e1a-a20e-334a62f00111",
  "delivered": false,
  "deliveredCount": 0,
  "targetLabel": null,
  "targetContext": null,
  "reason": "NO_ACTIVE_CHECKIN_BOX",
  "guestCount": 1,
  "guests": [
    {
      "displayName": "TRẦN THỊ BÌNH",
      "identityNumber": "079198004567",
      "missingBcaFields": ["dateOfBirth"]
    }
  ]
}
```

> **Gợi ý UX phía App khi nhận response:**
> - `delivered === true`: Rung nhẹ (haptic) + hiện thông báo xanh **"Đã điền vào `targetLabel`"** (VD: *"Đã điền vào Phòng 301"*). Nếu `guests[i].missingBcaFields.length > 0`, nhắc nhẹ *"Trên PC đã viền đỏ ô cần bổ sung"*.
> - `delivered === false` (`reason === "NO_ACTIVE_CHECKIN_BOX"`): Giữ nguyên preview thẻ vừa quét trên màn hình App + hiện nút **"Gửi lại"** với ghi chú *"Máy tính chưa mở hộp Check-in"*. Lễ tân mở phòng xong bấm Gửi lại 1 chạm là tự điền ngay (tạo `transferId` mới hoặc bỏ trống `transferId`).

---

### 3.6. Kiểm tra nhanh PC có đang mở Box Check-in không (Tùy chọn)
- **Method & Path:** `GET /api/mobile-intake/hotels/{hotelId}/status`
- **Auth:** `Authorization: Bearer <accessToken>`
- **Response `200 OK`:**
```json
{
  "activeCheckInBoxes": 1,
  "selfActiveCheckInBoxes": 1,
  "activeTargets": [
    {
      "targetLabel": "Phòng 301",
      "targetContext": "room:cmq2room301",
      "ownSession": true
    }
  ]
}
```
*(Không bắt buộc gọi trước khi push — chỉ dùng nếu App muốn hiện chấm trạng thái `"PC đang mở: Phòng 301"`.)*

---

## 4. Bảng Mã Lỗi & Cách Xử Lý Trên App

| HTTP Status | `error` code | Nguyên nhân | Cách App xử lý |
|---|---|---|---|
| `400` | `MOBILE_INTAKE_EMPTY_PAYLOAD` | Body trống hoàn toàn (không có `rawQr`, `guest`, hay `items`) | Thông báo lễ tân quét lại hoặc nhập ít nhất 1 thông tin |
| `401` | `UNAUTHORIZED` | `accessToken` hết hạn hoặc bị thu hồi | Tự động gọi `POST /api/auth/scanner/account/refresh` → retry request `push` 1 lần; nếu refresh cũng `401` thì chuyển về màn Login |
| `403` | `FORBIDDEN` | Tài khoản không có quyền check-in hoặc không thuộc `hotelId` này | Gọi lại `GET /api/auth/scanner/account/context` để cập nhật danh sách khách sạn |
| `413` | `BODY_LIMIT` | Payload vượt quá `64 KB` | Không nhúng ảnh base64 trong endpoint này; chỉ gửi JSON / `rawQr` |
| `422` | `MOBILE_INTAKE_VNEID_DYNAMIC_QR` | Quét nhầm mã QR động trên app VNeID (không chứa dữ liệu CCCD) | Hiện cảnh báo rõ: *"Hãy quét mã QR góc phải trên thẻ CCCD gắn chip"* |
| `429` | `RATE_LIMITED` | Gửi quá nhanh | Tạm chờ theo header `Retry-After` rồi cho phép bấm gửi lại |
| `503` | `MOBILE_INTAKE_UNAVAILABLE` | Server đang khởi động lại / mất mạng | Giữ dữ liệu trên App và hiện nút **"Thử gửi lại"** |

---

## 5. Lệnh cURL Test Nhanh

```bash
# Bước 1: Đăng nhập lấy accessToken và hotelId
curl -X POST https://vietsage.com/api/auth/scanner/account/login \
  -H "Content-Type: application/json" \
  -d '{"email":"letan@hotel.vn","password":"YOUR_PASSWORD"}'

# Bước 2: Mở Box Check-in trên trình duyệt PC, sau đó bắn thử Webhook Push
curl -X POST https://vietsage.com/api/mobile-intake/hotels/<HOTEL_ID>/push \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -d '{
    "scope": "SELF",
    "deviceName": "Test Mobile",
    "rawQr": "034095001234|123456789|NGUYỄN VĂN AN|15051995|Nam|128 Lê Lợi, Q.1, TP.HCM|18042022"
  }'

# Bước 3 (Test thiếu dữ liệu BCA -> Web tự điền + viền đỏ ô Ngày sinh)
curl -X POST https://vietsage.com/api/mobile-intake/hotels/<HOTEL_ID>/push \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -d '{
    "scope": "SELF",
    "guest": {
      "displayName": "TRẦN THỊ BÌNH",
      "identityNumber": "079198004567"
    }
  }'
```

---

## 6. Snippet Tích Hợp Sẵn Dùng

### 6.1. TypeScript / React Native
```ts
export type MobilePushScope = "SELF" | "HOTEL_DESK";

export interface MobileGuestInput {
  displayName?: string;
  identityNumber?: string;
  dateOfBirth?: string;
  gender?: string;
  nationality?: string;
  residencePlace?: string;
  identityIssueDate?: string;
  identityExpiryDate?: string;
  race?: string;
  documentKind?: "cccd" | "cmnd" | "passport" | "visa" | "other";
}

export async function loginMobileScanner(baseUrl: string, email: string, password: string) {
  const res = await fetch(`${baseUrl}/api/auth/scanner/account/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) throw { status: res.status, ...data };
  return data as {
    accessToken: string;
    refreshToken: string;
    accessTokenExpiresAt: number;
    userId: string;
    fullName: string;
    hotels: Array<{ id: string; code: string; name: string }>;
  };
}

export async function refreshMobileScanner(
  baseUrl: string,
  refreshToken: string,
  idempotencyKey: string,
) {
  const res = await fetch(`${baseUrl}/api/auth/scanner/account/refresh`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify({ refreshToken, idempotencyKey }),
  });
  const data = await res.json();
  if (!res.ok) throw { status: res.status, ...data };
  return data as {
    accessToken: string;
    refreshToken: string;
    accessTokenExpiresAt: number;
    email: string;
  };
}

export async function pushScanToCheckIn(params: {
  baseUrl: string;
  hotelId: string;
  accessToken: string;
  rawQr?: string;
  guest?: MobileGuestInput;
  items?: Array<{ rawQr?: string; guest?: MobileGuestInput }>;
  scope?: MobilePushScope;
  deviceName?: string;
  transferId?: string;
}) {
  const res = await fetch(
    `${params.baseUrl}/api/mobile-intake/hotels/${encodeURIComponent(params.hotelId)}/push`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${params.accessToken}`,
      },
      body: JSON.stringify({
        transferId: params.transferId,
        scope: params.scope ?? "SELF",
        deviceName: params.deviceName,
        rawQr: params.rawQr,
        guest: params.guest,
        items: params.items,
      }),
    },
  );
  const data = await res.json();
  if (!res.ok) throw { status: res.status, ...data };
  return data as {
    transferId: string;
    delivered: boolean;
    deliveredCount: number;
    targetLabel: string | null;
    targetContext: string | null;
    reason: "NO_ACTIVE_CHECKIN_BOX" | null;
    guestCount: number;
    guests: Array<MobileGuestInput & { missingBcaFields: string[] }>;
  };
}
```

### 6.2. Flutter / Dart (`http` hoặc `dio`)
```dart
import 'dart:convert';
import 'package:http/http.dart' as http;

class VietSageMobileApi {
  final String baseUrl; // VD: https://vietsage.com
  VietSageMobileApi(this.baseUrl);

  Future<Map<String, dynamic>> login(String email, String password) async {
    final res = await http.post(
      Uri.parse('$baseUrl/api/auth/scanner/account/login'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'email': email, 'password': password}),
    );
    final body = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode >= 400) throw Exception(body['message'] ?? 'Đăng nhập thất bại');
    return body;
  }

  Future<Map<String, dynamic>> refresh(String refreshToken, String idempotencyKey) async {
    final res = await http.post(
      Uri.parse('$baseUrl/api/auth/scanner/account/refresh'),
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: jsonEncode({
        'refreshToken': refreshToken,
        'idempotencyKey': idempotencyKey,
      }),
    );
    final body = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode >= 400) throw Exception(body['message'] ?? 'Làm mới phiên thất bại');
    return body;
  }

  Future<Map<String, dynamic>> pushScan({
    required String hotelId,
    required String accessToken,
    String? rawQr,
    Map<String, dynamic>? guest,
    List<Map<String, dynamic>>? items,
    String scope = 'SELF',
    String? deviceName,
  }) async {
    final payload = <String, dynamic>{
      'scope': scope,
      if (deviceName != null) 'deviceName': deviceName,
      if (rawQr != null && rawQr.isNotEmpty) 'rawQr': rawQr,
      if (guest != null) 'guest': guest,
      if (items != null && items.isNotEmpty) 'items': items,
    };

    final res = await http.post(
      Uri.parse('$baseUrl/api/mobile-intake/hotels/${Uri.encodeComponent(hotelId)}/push'),
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer $accessToken',
      },
      body: jsonEncode(payload),
    );
    final body = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode >= 400) throw Exception(body['message'] ?? 'Gửi dữ liệu quét thất bại');
    return body;
  }
}
```

---

## 7. Checklist Tích Hợp Cho App Mobile
- [ ] Lưu `accessToken` + `refreshToken` bền vững trong Secure Storage; chủ động gọi `/refresh` khi `now > accessTokenExpiresAt - 60_000` (luôn gắn `Idempotency-Key`).
- [ ] Nếu tài khoản quản lý nhiều khách sạn, cho lễ tân chọn `hotelId` từ `hotels[]` và lưu nhớ.
- [ ] Mặc định `scope: "SELF"`; thêm 1 công tắc nhỏ **"Gửi cho quầy chung"** (`scope: "HOTEL_DESK"`) cho trường hợp PC quầy đăng nhập tài khoản khác.
- [ ] Không chặn người dùng khi OCR thiếu ngày sinh / địa chỉ / số giấy tờ — cứ gửi thẳng lên `POST /push`, Web sẽ tự viền đỏ các ô BCA còn thiếu.
- [ ] Khi `delivered: false`, giữ nguyên preview thẻ vừa quét cùng nút **"Gửi lại"** để lễ tân mở Box Check-in trên PC xong bấm 1 chạm là tự điền ngay.
