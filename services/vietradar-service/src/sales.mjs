const HELP = [
  'VietRadar · Gắn thẻ @Bot Vietsage rồi nhập lệnh',
  '• thống kê / mới tháng này',
  '• tìm Hilton / Hà Nội / Sa Pa trang 2',
  '• TP.HCM trên 100 phòng / từ 20 đến 50 phòng',
  '• có số phòng / có SĐT / không có website',
  '• VR001 để xem chi tiết',
  '• nhận VR001 / đã gọi VR001 / của tôi',
  'Mới tính theo lần đầu GERS ghi nhận trong tháng phát hành. Ngày khai trương chưa được xác minh.',
].join('\n');

const MARKETS = new Map([
  ['ha noi', 'Hà Nội'],
  ['hn', 'Hà Nội'],
  ['da nang', 'Đà Nẵng'],
  ['hoi an', 'Hội An'],
  ['phu quoc', 'Phú Quốc'],
  ['sa pa', 'Sa Pa'],
  ['sapa', 'Sa Pa'],
  ...[
    'tp hcm',
    'tphcm',
    'hcm',
    'ho chi minh',
    'tp ho chi minh',
    'thanh pho ho chi minh',
    'sai gon',
    'saigon',
  ].map((name) => [name, 'TP.HCM']),
]);
const MARKET = new RegExp(
  '\\b(' + [...MARKETS.keys()].sort((a, b) => b.length - a.length).join('|') + ')\\b',
);
const PAGE_SIZE = 5;

export function parseCommand(text) {
  if (typeof text !== 'string' || text.length > 500) return null;
  let q = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replaceAll('đ', 'd')
    .replace(/\s+/g, ' ')
    .trim();
  const prefix = /^@?(?:bot\s*vietsage|vietsage|viet\s*radar)\b[,: ]*/;
  const addressed = prefix.test(q);
  q = q
    .replace(prefix, '')
    .replace(/[.!?]+$/, '')
    .trim();
  const help = { type: 'help' };
  if (/^(help|menu|huong dan|tro giup|lenh)$/.test(q)) return help;
  if (/^(thong ke|tong quan|bao cao|stats|co bao nhieu khach san)$/.test(q)) return { type: 'stats' };

  // Only a complete command with one positive VR identifier may change a lead.
  const code = q.match(/^(?:(nhan|da goi|xem|chi tiet|lien he|sdt|website|so phong) )?vr *(\d{1,15})$/);
  if (code && Number(code[2]) > 0) {
    const type = code[1] === 'nhan' ? 'claim' : code[1] === 'da goi' ? 'called' : 'detail';
    return { type, id: 'VR' + String(Number(code[2])).padStart(3, '0') };
  }
  if (/^(nhan|da goi)\b/.test(q)) return addressed ? help : null;
  if (/\b(moi mo|khai truong|ngay tao)\b/.test(q)) return addressed ? help : null;

  const page = q.match(/\btrang (\d+)$/);
  const result = { type: 'list', page: page ? Number(page[1]) : 1 };
  if (page) q = q.slice(0, page.index).trim();
  if (result.page < 1 || !Number.isSafeInteger(result.page * PAGE_SIZE)) return help;
  const explicit = /^(tim|quet|liet ke|danh sach|ds|xem|khach san|ks)\b/.test(q);
  q = q
    .replace(/^(?:(?:tim|quet|liet ke|danh sach|ds|xem|khach san|ks|tai|o)\b *)+/, '')
    .replace(/\btp\.\s*/g, 'tp ');
  const fresh = /\bmoi (?:(?:ghi nhan |xuat hien )?thang nay|ghi nhan|xuat hien)\b/;
  if (/\bcua toi\b/.test(q)) {
    result.type = 'mine';
    q = q.replace(/\bcua toi\b/, '');
  } else if (fresh.test(q)) {
    result.type = 'new';
    q = q.replace(fresh, '');
  }

  const range = q.match(/\b(?:tu )?(\d+)(?: den | *[-–] *)(\d+) phong\b/);
  const size = q.match(/\b(tren|tu|it nhat|duoi|toi da|hon|bang) (\d+) phong\b/);
  if (range) {
    result.minRooms = Number(range[1]);
    result.maxRooms = Number(range[2]);
    q = q.replace(range[0], '');
  } else if (size) {
    const [, op, value] = size;
    const count = Number(value);
    if (op === 'tren' || op === 'hon') result.minRooms = count + 1;
    if (op === 'duoi') result.maxRooms = count - 1;
    if (['tu', 'it nhat', 'bang'].includes(op)) result.minRooms = count;
    if (['toi da', 'bang'].includes(op)) result.maxRooms = count;
    q = q.replace(size[0], '');
  }
  if ((result.minRooms ?? 0) > (result.maxRooms ?? 2147483647) || result.maxRooms > 2147483647)
    return help;

  q = q.replace(
    /\b(khong co|chua co|khong|co) (so phong|phong|sdt|so dien thoai|web|website)\b/g,
    (_, flag, field) => {
      const key = field.endsWith('phong')
        ? 'hasRooms'
        : field.startsWith('web')
          ? 'hasWebsite'
          : 'hasPhone';
      result[key] = flag === 'co';
      return '';
    },
  );
  const market = q.match(MARKET);
  if (market) {
    result.market = MARKETS.get(market[1]);
    q = q.replace(MARKET, '');
  }
  const search = q
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/ (tai|o)$/, '');
  if (!explicit && result.type === 'list') {
    if (search && !addressed) return null;
    if (
      !market &&
      !size &&
      !range &&
      !('hasRooms' in result || 'hasPhone' in result || 'hasWebsite' in result)
    ) {
      return addressed ? help : null;
    }
  }
  if (search) result.search = search;
  return result;
}

function clean(value, limit = 150) {
  const text = String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > limit ? text.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, '') + '…' : text;
}

const noData = 'VietRadar chưa có dữ liệu phát hành.';
const firstSeen = '“Mới” tính theo lần đầu GERS ghi nhận trong tháng phát hành. Ngày khai trương chưa được xác minh.';

export function renderDigest({ release, stats = [] }) {
  if (!release) return noData;
  const sum = (key) => stats.reduce((n, row) => n + (row[key] ?? 0), 0);
  const verified = sum('verified');
  return cleanLines([
    'VietRadar · ' + release,
    sum('total') + ' cơ sở · ' + stats.length + ' thị trường',
    sum('phones') + ' có SĐT · ' + sum('websites') + ' có website · ' + sum('rooms') + ' có số phòng',
    ...stats.map(
      (s) => clean(s.market) + ' · ' + s.total + (s.verified ? ' · ' + s.fresh + ' mới' : ''),
    ),
    verified
      ? 'Mới tháng này · ' + sum('fresh') + ' trong ' + verified + ' hồ sơ có ngày ghi nhận'
      : 'Chưa có ngày ghi nhận để xác định số cơ sở mới.',
    ...(verified ? [firstSeen] : []),
    'Gửi “hướng dẫn” để xem các lệnh.',
  ]);
}

function cleanLines(lines) {
  return lines
    .join('\n')
    .slice(0, 1900)
    .replace(/[\uD800-\uDBFF]$/, '');
}

function detail(row) {
  const status = { NEW: 'Chưa nhận', CLAIMED: 'Đã nhận', CALLED: 'Đã gọi' };
  return [
    clean(row.radar_id, 20) + ' · ' + clean(row.hotel_name),
    'Thị trường · ' + clean(row.market, 40),
    'Loại · ' + clean(row.category, 70),
    'Địa chỉ · ' + clean(row.address, 180),
    'SĐT · ' + clean(row.phone, 70),
    'Website · ' + clean(row.website, 300),
    'Số phòng · ' + clean(row.room_count, 12),
    'Nguồn số phòng · ' + clean(row.room_count_source_url, 300),
    'Vĩ độ · ' + clean(row.latitude, 25),
    'Kinh độ · ' + clean(row.longitude, 25),
    'Từ khóa · ' + clean(row.entity_keyword, 100),
    'Mã Overture · ' + clean(row.overture_id, 80),
    'Bản ghi khớp · ' + clean(row.matching_records, 20),
    'GERS ghi nhận lần đầu · ' + clean(row.first_seen, 10),
    'Trạng thái · ' + (status[row.status] ?? ''),
    'Phụ trách · ' + clean(row.assignee, 70),
  ];
}

export function renderReply(command, result = {}) {
  if (command.type === 'help') return HELP;
  if (result.error) return clean(result.error, 1900);
  if (command.type === 'stats') return renderDigest(result);
  const { release, rows = [], total = 0, page = command.page ?? 1 } = result;
  if (!release) return noData;
  const lines = ['VietRadar · ' + release];
  if (command.id) {
    if (!rows.length) return 'Không tìm thấy mã ' + command.id + '.';
    if (command.type === 'claim') lines.push('Bạn đã nhận phụ trách ' + command.id + '.');
    if (command.type === 'called') lines.push('Đã ghi nhận cuộc gọi cho ' + command.id + '.');
    return cleanLines([...lines, ...detail(rows[0])]);
  }
  if (command.type === 'new') lines.push(firstSeen);
  if (command.type === 'mine') lines.push('Hồ sơ của tôi');
  if (!total) return cleanLines([...lines, 'Không có hồ sơ khớp.']);
  const pages = Math.ceil(total / PAGE_SIZE);
  if (page > pages || page < 1) return 'Hãy chọn trang từ 1 đến ' + pages + '.';
  lines.push(total + ' kết quả · trang ' + page + '/' + pages);
  for (const row of rows.slice(0, PAGE_SIZE)) {
    lines.push(
      [
        clean(row.radar_id, 20),
        clean(row.hotel_name),
        clean(row.market, 40),
        row.room_count == null ? '' : row.room_count + ' phòng',
      ]
        .filter(Boolean)
        .join(' · '),
    );
  }
  lines.push('Gửi mã VR để xem chi tiết.');
  if (page < pages) lines.push('Thêm “trang ' + (page + 1) + '” sau lệnh để xem tiếp.');
  return cleanLines(lines);
}
