const entries = [
  ['menu', 'Hướng dẫn nhanh', 'menu'],
  ['moi', 'Hồ sơ mới đã lọc cho Sales', 'moi thang nay'],
  ['dienthoai', 'Hồ sơ mới có điện thoại', 'moi thang nay co sdt'],
  ['thongke', 'Tổng quan 6 thị trường', 'thong ke'],
  ['cuatoi', 'Hồ sơ tôi phụ trách', 'cua toi'],
  ['tim', 'Tìm toàn bộ kho · /tim Hilton', 'tim'],
  ['xem', 'Thông tin liên hệ · /xem VR001', 'xem'],
  ['nhan', 'Nhận phụ trách · /nhan VR001', 'nhan'],
  ['dagoi', 'Ghi nhận cuộc gọi · /dagoi VR001', 'da goi'],
  ['phong', 'Có số phòng · /phong 20-50', 'co so phong'],
  ['website', 'Có website trong kho', 'co website'],
  ['thieuwebsite', 'Thiếu website trong kho', 'khong co website'],
  ['hanoi', 'Mới · Hà Nội', 'moi thang nay ha noi'],
  ['hochiminh', 'Mới · TP.HCM', 'moi thang nay hcm'],
  ['danang', 'Mới · Đà Nẵng', 'moi thang nay da nang'],
  ['hoian', 'Mới · Hội An', 'moi thang nay hoi an'],
  ['sapa', 'Mới · Sa Pa', 'moi thang nay sa pa'],
  ['phuquoc', 'Mới · Phú Quốc', 'moi thang nay phu quoc'],
];

export const commands = [
  {command:'menu',description:'Hướng dẫn xuất Excel'},
  {command:'all',description:'Excel cả 6 vùng · /all t11'},
  ...entries.slice(12).map(([command, label]) => ({
    command, description:label.replace('Mới · ', 'Excel · ') + ' · /' + command + ' t11',
  })),
  {command:'thongke',description:'Tổng quan 6 thị trường'},
  {command:'moi',description:'Xem nhanh hồ sơ mới đã lọc'},
];
export function help(prefix) {
  return [
    'VietRadar · Khách sạn mới theo GERS',
    prefix ? 'Gắn thẻ @Bot Vietsage trước lệnh.' : 'Gõ / để chọn lệnh.',
    prefix + '/hoian · Bản gần nhất',
    prefix + '/hoian t11 · Từ tháng 11 đến bản mới nhất',
    prefix + '/hoian t11-t11 · Chỉ tháng 11',
    prefix + '/all t12 · Cả 6 vùng từ tháng 12',
    prefix + '/all current · Tháng hiện tại (giờ Việt Nam)',
    prefix + '/all t11/2026-t1/2027 · Khoảng tháng, khác năm',
    prefix + '/hanoi t11 50p · Từ 50 phòng có số liệu',
    '/hanoi · /hochiminh · /danang · /hoian · /sapa · /phuquoc',
    'Chỉ xuất kỳ đã đồng bộ và đối soát GERS qua BigQuery. Kỳ chưa có dữ liệu được thông báo riêng.',
    'Tra nhanh · /thongke · /moi · /tim Hilton · /xem VR001',
    'Sang trang 2 · ' + prefix + '/hoian 2',
    'Mới tính theo lần đầu GERS ghi nhận. Ngày khai trương chưa được xác minh.',
  ].join('\n');
}

export function acceptsPageNumber(key) {
  return ['hanoi','hochiminh','danang','hoian','sapa','phuquoc','moi','dienthoai','website','thieuwebsite','cuatoi'].includes(key);
}

export function expand(q) {
  const slash = q.startsWith('/');
  const [key, ...rest] = q.replace(/^\//, '').split(' ');
  const args = rest.join(' ');
  if (slash && acceptsPageNumber(key) && /^\d+$/.test(args)) return expand('/'+key+' trang '+args);
  if (key === 'phong') {
    const rooms = args.match(/^(\d+(?:-\d+)?)( trang \d+)?$/);
    if (rooms) return (rooms[1].includes('-') ? rooms[1] : 'tu ' + rooms[1]) + ' phong' + (rooms[2] || '');
  }
  const item = entries.find(([name]) => name === key);
  if (!item) return slash ? (/^(help|stats|start)$/.test(key) ? (key === 'stats' ? 'stats' : 'menu') : 'menu') : q;
  if (['nhan','dagoi','xem','tim'].includes(key) && !args) return 'menu';
  if (!slash && ['hanoi','hochiminh','hoian','danang','phuquoc','sapa','phong','website'].includes(key)) return q;
  if (!slash && key === 'moi' && /^(thang|ghi|xuat|mo)\b/.test(args)) return q;
  if (key === 'dienthoai' && /^vr/.test(args)) return q.replace(/^\//, '');
  return (item[2] + ' ' + args).trim();
}
