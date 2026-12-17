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

export const commands = entries.map(([command, description]) => ({ command, description }));
export function help(prefix) {
  return [
  'VietRadar · Tra cứu cho Sales',
  prefix ? 'Gắn thẻ @Bot Vietsage trước mỗi lệnh.' : 'Gõ / để chọn lệnh.',
  ...entries.slice(1,12).map(([key, label]) => '/' + key + ' · ' + label),
  'Hồ sơ mới theo vùng',
  '/hanoi Hà Nội · /hochiminh TP.HCM · /danang Đà Nẵng',
  '/hoian Hội An · /sapa Sa Pa · /phuquoc Phú Quốc',
  'Sang trang 2 · ' + prefix + '/hoian 2',
  'Giữ bộ lọc · ' + prefix + '/dienthoai Hà Nội trang 2',
  'Gõ tiếng Việt cũng được, như “tìm Hội An trên 50 phòng”.',
  'Mới tính theo lần đầu GERS ghi nhận trong tháng dữ liệu. Ngày khai trương chưa được xác minh.',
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
