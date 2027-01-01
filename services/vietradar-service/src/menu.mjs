const entries = [
  ['menu', 'Hướng dẫn nhanh', 'menu'],
  ['moi', 'Danh bạ mới nhất', 'moi thang nay'],
  ['dienthoai', 'Lead có điện thoại', 'moi thang nay co sdt'],
  ['thongke', 'Tổng quan 6 thị trường', 'thong ke'],
  ['cuatoi', 'Hồ sơ tôi phụ trách', 'cua toi'],
  ['tim', 'Tìm toàn bộ kho · /tim Hilton', 'tim'],
  ['xem', 'Thông tin liên hệ · /xem VR001', 'xem'],
  ['nhan', 'Nhận phụ trách · /nhan VR001', 'nhan'],
  ['dagoi', 'Ghi nhận cuộc gọi · /dagoi VR001', 'da goi'],
  ['phong', 'Có số phòng · /phong 20-50', 'co so phong'],
  ['website', 'Có website trong kho', 'co website'],
  ['thieuwebsite', 'Thiếu website trong kho', 'khong co website'],
  ['hanoi', 'Lead · Hà Nội', 'moi thang nay ha noi'],
  ['hochiminh', 'Lead · TP.HCM', 'moi thang nay hcm'],
  ['danang', 'Lead · Đà Nẵng', 'moi thang nay da nang'],
  ['hoian', 'Lead · Hội An', 'moi thang nay hoi an'],
  ['sapa', 'Lead · Sa Pa', 'moi thang nay sa pa'],
  ['phuquoc', 'Lead · Phú Quốc', 'moi thang nay phu quoc'],
];

export const commands = [
  {command:'menu',description:'Hướng dẫn xuất Excel'},
  {command:'all',description:'Excel cả 6 vùng · /all t11'},
  ...entries.slice(12).map(([command, label]) => ({
    command, description:label.replace('Mới · ', 'Excel · ') + ' · /' + command + ' t11',
  })),
  {command:'thongke',description:'Tổng quan 6 thị trường'},
  {command:'moi',description:'Xem nhanh danh bạ mới nhất'},
];

// Telegram can render these as real buttons. Zalo Bot Platform has no keyboard
// API, so it receives the same compact text menu and can use its slash picker.
export const menuMarker = '__VIETRADAR_MENU__\n';
export const menuKeyboard = {
  inline_keyboard: [
    [{ text: '📊 Tất cả thị trường', callback_data: '/all' }, { text: '🆕 Mới nhất', callback_data: '/moi' }],
    [{ text: 'Hà Nội', callback_data: '/hanoi' }, { text: 'TP.HCM', callback_data: '/hochiminh' }],
    [{ text: 'Đà Nẵng', callback_data: '/danang' }, { text: 'Hội An', callback_data: '/hoian' }],
    [{ text: 'Sa Pa', callback_data: '/sapa' }, { text: 'Phú Quốc', callback_data: '/phuquoc' }],
    [{ text: '📈 Thống kê', callback_data: '/thongke' }, { text: '📖 Hướng dẫn', callback_data: '/menu' }],
  ],
};
export function help(prefix) {
  return [
    'VietRadar · Danh bạ khách sạn để liên hệ',
    prefix ? 'Gắn thẻ @Bot Vietsage trước lệnh.' : 'Gõ / để chọn lệnh.',
    prefix + '/hoian · Bản của Hội An',
    prefix + '/hanoi · Bản của Hà Nội',
    prefix + '/hochiminh · Bản của TP.HCM',
    prefix + '/danang · Bản của Đà Nẵng',
    prefix + '/sapa · Bản của Sa Pa',
    prefix + '/phuquoc · Bản của Phú Quốc',
    prefix + '/hoian t11 · Từ tháng 11 đến bản mới nhất',
    prefix + '/hoian t11-t11 · Chỉ tháng 11',
    prefix + '/all t12 · Cả 6 vùng từ tháng 12',
    prefix + '/all current · Tháng hiện tại (giờ Việt Nam)',
    prefix + '/all t11/2026-t1/2027 · Khoảng tháng, khác năm',
    prefix + '/hanoi t11 50p · Từ 50 phòng có số liệu',
    'Tra nhanh · /thongke · /moi · /tim Hilton · /xem VR001',
    'Sang trang 2 · ' + prefix + '/hoian 2',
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
