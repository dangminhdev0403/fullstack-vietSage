import { z } from "zod";

// Observed GET response data only. Preserve provider extensions; never coerce identifiers.
const vietnameseHistoryRowSchema = z
  .object({
    id: z.string(),
    hoTen: z.string(),
    quocTich: z.string().nullable().optional(),
    gioiTinh: z.string().nullable().optional(),
    ngayThangNamSinh: z.string().nullable().optional(),
    ngayDenCslt: z.string().nullable().optional(),
    ngayDiDuKien: z.string().nullable().optional(),
    ngayDiCslt: z.string().nullable().optional(),
    csltId: z.number().nullable().optional(),
    regDate: z.string().nullable().optional(),
    soPhong: z.string().nullable().optional(),
    cslt: z
      .object({
        id: z.number(),
        tenCSLT: z.string().nullable().optional(),
        loaiCSLT: z.number().nullable().optional(),
        maTT: z.string().nullable().optional(),
        maPX: z.string().nullable().optional(),
        diaChi: z.string().nullable().optional(),
        idCoQuan: z.number().nullable().optional(),
        toaDo: z.string().nullable().optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
    nguoiTao: z.string().nullable().optional(),
    maTT: z.string().nullable().optional(),
    maPX: z.string().nullable().optional(),
    diaChi: z.string().nullable().optional(),
    coQuanId: z.number().nullable().optional(),
    anhCCTruoc: z.string().nullable().optional(),
    anhCCTruocFull: z.string().nullable().optional(),
    anhCCSau: z.string().nullable().optional(),
    anhCCSauFull: z.string().nullable().optional(),
    lastUpdate: z.string().nullable().optional(),
    khuVuc: z.number().nullable().optional(),
    loaiGiayTo: z.number().nullable().optional(),
    soGiayTo: z.string().nullable().optional(),
    soDienThoai: z.string().nullable().optional(),
    ghiChu: z.string().nullable().optional(),
    noiCuTru: z.number().nullable().optional(),
    lyDoCuTru: z.number().nullable().optional(),
    lyDoChiTiet: z.string().nullable().optional(),
    nguoiSua: z.string().nullable().optional(),
    tenGiayToKhac: z.string().nullable().optional(),
    hoTenSearch: z.string().nullable().optional(),
    tenNguoiNhap: z.string().nullable().optional(),
  })
  .passthrough();
const foreignHistoryRowSchema = z
  .object({
    id: z.string(),
    hoTen: z.string(),
    quocTich: z.string().nullable().optional(),
    soHoChieu: z.string().nullable().optional(),
    gioiTinh: z.string().nullable().optional(),
    ngayThangNamSinh: z.string().nullable().optional(),
    loaiNgayThangNamSinh: z.string().nullable().optional(),
    ngayDenCslt: z.string().nullable().optional(),
    ngayDiDuKien: z.string().nullable().optional(),
    ngayDiCslt: z.string().nullable().optional(),
    csltId: z.number().nullable().optional(),
    trangThai: z.string().nullable().optional(),
    lyDoTuChoi: z.string().nullable().optional(),
    regDate: z.string().nullable().optional(),
    soPhong: z.string().nullable().optional(),
    ngayXacThuc: z.string().nullable().optional(),
    ngayXml: z.unknown().optional(),
    noiDungXml: z.string().nullable().optional(),
    cslt: z
      .object({
        id: z.number(),
        tenCSLT: z.string().nullable().optional(),
        loaiCSLT: z.number().nullable().optional(),
        maTT: z.string().nullable().optional(),
        maPX: z.string().nullable().optional(),
        diaChi: z.string().nullable().optional(),
        idCoQuan: z.number().nullable().optional(),
        toaDo: z.string().nullable().optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
    nguoiTao: z.string().nullable().optional(),
    nguoiXuLy: z.string().nullable().optional(),
    maTT: z.string().nullable().optional(),
    maPX: z.string().nullable().optional(),
    diaChi: z.string().nullable().optional(),
    coQuanId: z.number().nullable().optional(),
    image: z.string().nullable().optional(),
    imageFull: z.string().nullable().optional(),
    lastUpdate: z.string().nullable().optional(),
    khuVuc: z.number().nullable().optional(),
    quaHanXn: z.number().nullable().optional(),
    imageMRZ: z.string().nullable().optional(),
    thoiHanTamTru: z.string().nullable().optional(),
    tenNguoiNhap: z.string().nullable().optional(),
    tenNguoiCheckout: z.string().nullable().optional(),
  })
  .passthrough();
export const kbttVietnameseDetailSchema = z
  .object({
    id: z.string(),
    hoTen: z.string(),
    quocTich: z.string().optional(),
    gioiTinh: z.string().optional(),
    ngayThangNamSinh: z.string().optional(),
    ngayDenCslt: z.string().optional(),
    ngayDiDuKien: z.string().optional(),
    ngayDiCslt: z.string().optional(),
    csltId: z.number().optional(),
    regDate: z.string().optional(),
    soPhong: z.string().optional(),
    cslt: z
      .object({
        id: z.number(),
        tenCSLT: z.string().optional(),
        loaiCSLT: z.number().optional(),
        maTT: z.string().optional(),
        maPX: z.string().optional(),
        diaChi: z.string().optional(),
        idCoQuan: z.number().optional(),
        toaDo: z.string().optional(),
      })
      .passthrough()
      .optional(),
    nguoiTao: z.string().optional(),
    maTT: z.string().optional(),
    maPX: z.string().optional(),
    diaChi: z.string().optional(),
    coQuanId: z.number().optional(),
    anhCCTruoc: z.string().optional(),
    anhCCTruocFull: z.string().optional(),
    anhCCSau: z.string().optional(),
    anhCCSauFull: z.string().optional(),
    lastUpdate: z.string().optional(),
    khuVuc: z.number().optional(),
    loaiGiayTo: z.number().optional(),
    soGiayTo: z.string().optional(),
    soDienThoai: z.string().optional(),
    ghiChu: z.string().optional(),
    noiCuTru: z.number().optional(),
    lyDoCuTru: z.number().optional(),
    lyDoChiTiet: z.string().optional(),
    nguoiSua: z.string().optional(),
    tenGiayToKhac: z.string().optional(),
    hoTenSearch: z.string().optional(),
    tenNguoiNhap: z.string().optional(),
    loaiTaiKhoan: z.string().optional(),
    tenKhuVuc: z.string().optional(),
  })
  .passthrough();
export const kbttForeignDetailSchema = z
  .object({
    id: z.string(),
    hoTen: z.string(),
    quocTich: z.string().optional(),
    soHoChieu: z.string().optional(),
    gioiTinh: z.string().optional(),
    ngayThangNamSinh: z.string().optional(),
    loaiNgayThangNamSinh: z.string().optional(),
    ngayDenCslt: z.string().optional(),
    ngayDiDuKien: z.string().optional(),
    ngayDiCslt: z.string().optional(),
    csltId: z.number().optional(),
    trangThai: z.string().optional(),
    lyDoTuChoi: z.string().optional(),
    regDate: z.string().optional(),
    soPhong: z.string().optional(),
    ngayXacThuc: z.string().optional(),
    ngayXml: z.unknown().optional(),
    noiDungXml: z.string().optional(),
    cslt: z
      .object({
        id: z.number(),
        tenCSLT: z.string().optional(),
        loaiCSLT: z.number().optional(),
        maTT: z.string().optional(),
        maPX: z.string().optional(),
        diaChi: z.string().optional(),
        idCoQuan: z.number().optional(),
        toaDo: z.string().optional(),
      })
      .passthrough()
      .optional(),
    nguoiTao: z.string().optional(),
    nguoiXuLy: z.string().optional(),
    maTT: z.string().optional(),
    maPX: z.string().optional(),
    diaChi: z.string().optional(),
    khaiBaoNhieuNoi: z.boolean().optional(),
    coQuanId: z.number().optional(),
    image: z.string().optional(),
    imageFull: z.string().optional(),
    lastUpdate: z.string().optional(),
    khuVuc: z.number().optional(),
    quaHanXn: z.number().optional(),
    quaHanTamTru: z.boolean().optional(),
    thieuTtXnc: z.boolean().optional(),
    nghiTrung: z.boolean().optional(),
    quaHan: z.boolean().optional(),
    imageMRZ: z.string().optional(),
    thoiHanTamTru: z.string().optional(),
    tenNguoiNhap: z.string().optional(),
    loaiTaiKhoan: z.string().optional(),
    tenNguoiXuLy: z.string().optional(),
    tenKhuVuc: z.string().optional(),
    sdtNguoiXuLy: z.string().optional(),
    tenNguoiCheckout: z.string().optional(),
    treEm: z.array(z.unknown()).optional(),
  })
  .passthrough();
export const kbttVietnameseLookupObjectSchema = z
  .object({
    hoTen: z.string(),
    gioiTinh: z.string().optional(),
    ngayThangNamSinh: z.string().optional(),
    loaiGiayTo: z.number().optional(),
    tenGiayToKhac: z.string().optional(),
    soDienThoai: z.string().optional(),
    noiCuTru: z.number().optional(),
    maTT: z.string().optional(),
    maPX: z.string().optional(),
    diaChi: z.string().optional(),
  })
  .passthrough();
export const kbttVietnameseLookupSchema = kbttVietnameseLookupObjectSchema.nullable();
export const kbttAccommodationSchema = z
  .object({
    id: z.number(),
    tenCSLT: z.string(),
    loaiCSLT: z.number().optional(),
    maSoThue: z.string().optional(),
    email: z.string().optional(),
    maTT: z.string().optional(),
    maPX: z.string().optional(),
    diaChi: z.string().optional(),
    idCoQuan: z.number().optional(),
    xacThuc: z.number().optional(),
    thoiGianXacThuc: z.string().optional(),
    toaDo: z.string().optional(),
    anhCCTruoc: z.string().optional(),
    anhCCTruocFull: z.string().optional(),
    anhCCSau: z.string().optional(),
    anhCCSauFull: z.string().optional(),
    loaiGiayTo: z.number().optional(),
    quocTich: z.string().optional(),
    nguoiDD: z.string().optional(),
    ngaySinh: z.unknown().optional(),
    gioiTinh: z.string().optional(),
    sdt: z.string().optional(),
    canCuoc: z.string().optional(),
    hanCc: z.unknown().optional(),
    queQuan: z.string().optional(),
    diaChiNdd: z.string().optional(),
    tenTt: z.string().optional(),
    tenPx: z.string().optional(),
    tenKv: z.string().optional(),
    tenDvql: z.string().optional(),
    diaChiDvql: z.string().optional(),
    sdtDvql: z.string().optional(),
    emailDvql: z.string().optional(),
    username: z.string().optional(),
    yeuCauNhapSoPhong: z.number().optional(),
    choPhepSuaTatCa: z.boolean().optional(),
    soGCN: z.string().optional(),
    ngayCapGCN: z.unknown().optional(),
    donViCapGCN: z.string().optional(),
    hoTenNguoiChiuTrachNhiem: z.string().optional(),
    soGiayToNguoiChiuTrachNhiem: z.string().optional(),
    maSoDoanhNghiep: z.string().optional(),
    popupAntt: z.boolean().optional(),
    canBoSungTTANTT: z.boolean().optional(),
    choSuaTtAntt: z.boolean().optional(),
  })
  .passthrough();
export const kbttCurrentUserSchema = z
  .object({
    id: z.string(),
    username: z.string(),
    password: z.string().optional(),
    fullName: z.string().optional(),
    status: z.number().optional(),
    email: z.string().optional(),
    phone: z.string().optional(),
    gender: z.unknown().optional(),
    description: z.string().optional(),
    avatar: z.string().optional(),
    AvatarDB: z.string().optional(),
    address: z.string().optional(),
    birthday: z.unknown().optional(),
    createdTime: z.string().optional(),
    modifiedTime: z.unknown().optional(),
    isAdmin: z.number().optional(),
    loaiTk: z.string().optional(),
    coQuanId: z.unknown().optional(),
    chucVu: z.unknown().optional(),
    userKvs: z.unknown().optional(),
    dvCb: z
      .object({
        id: z.number(),
        tenCoQuan: z.string().optional(),
        cqCap: z.string().optional(),
        cqCapTren: z.number().optional(),
        maTt: z.string().optional(),
        maPx: z.string().optional(),
      })
      .passthrough()
      .optional(),
    identityCard: z.string().optional(),
    csltUserType: z.string().optional(),
    menus: z.array(z.unknown()).optional(),
    permissions: z.array(z.unknown()).optional(),
    loaiQuyen: z.string().optional(),
    mustChangePass: z.boolean().optional(),
    tenCslt: z.string().optional(),
    maPxCslt: z.string().optional(),
    maTtCslt: z.string().optional(),
    isBranch: z.boolean().optional(),
    batApiTichHop: z.number().optional(),
    chatWootWebsiteToken: z.string().optional(),
    chatWootIdentityUserKey: z.string().optional(),
    imeiUser: z.unknown().optional(),
  })
  .passthrough();

const page = <T extends z.ZodTypeAny>(row: T) =>
  z
    .object({
      content: z.array(row),
      totalElements: z.number().int().nonnegative(),
    })
    .passthrough();

// Both active lists were empty: their item shape is not established by history.
export const kbttResidentPageSchema = page(z.unknown());
export const kbttVietnameseHistoryPageSchema = page(vietnameseHistoryRowSchema);
export const kbttForeignHistoryPageSchema = page(foreignHistoryRowSchema);
// Only null was captured for foreign lookup. Do not invent a successful object shape.
export type KbttForeignLookup = unknown;
export type KbttVietnameseHistoryPage = z.infer<typeof kbttVietnameseHistoryPageSchema>;
export type KbttForeignHistoryPage = z.infer<typeof kbttForeignHistoryPageSchema>;
export type KbttVietnameseDetail = z.infer<typeof kbttVietnameseDetailSchema>;
export type KbttForeignDetail = z.infer<typeof kbttForeignDetailSchema>;
export type KbttVietnameseLookup = z.infer<typeof kbttVietnameseLookupSchema>;
export type KbttResidentPage = z.infer<typeof kbttResidentPageSchema>;
export type KbttAccommodation = z.infer<typeof kbttAccommodationSchema>;
export type KbttCurrentUser = z.infer<typeof kbttCurrentUserSchema>;
