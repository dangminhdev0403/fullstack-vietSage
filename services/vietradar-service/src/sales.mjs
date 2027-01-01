import { help, expand, acceptsPageNumber, menuMarker } from './menu.mjs';
import { businessStatusLabel } from './excel.mjs';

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
  q = expand(q);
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

const noData = 'Danh bạ VietRadar đang chờ đồng bộ BigQuery.';
const firstSeen = 'Lịch sử GERS là dữ liệu bổ sung; chưa đủ dữ liệu để xác định hồ sơ mới theo kỳ.';

export function displayDate(value) {
  return String(value ?? '').replace(/^(\d{4})-(\d{2})-(\d{2})(?:\.\d+)?/, '$3/$2/$1');
}
const mention = provider => provider === 'zalo' ? '@Bot Vietsage ' : '';

export function renderDigest({ release, stats = [] }, provider) {
  if (!release) return noData;
  const sum = (key) => stats.reduce((n, row) => n + (row[key] ?? 0), 0);
  const verified = sum('verified');
  return cleanLines([
    'VietRadar · ' + displayDate(release),
    sum('total') + ' cơ sở · ' + stats.length + ' thị trường',
    sum('phones') + ' có SĐT · ' + sum('websites') + ' có website · ' + sum('rooms') + ' có số phòng',
    ...stats.map(
      (s) =>
        clean(s.market) + ' · ' + s.total +
        (s.verified ? ' · ' + s.fresh + ' mới · ' + (s.qualified ?? 0) + ' đạt' : ''),
    ),
    verified
      ? 'Có dữ liệu lịch sử · ' + sum('fresh') + ' hồ sơ có ngày ghi nhận'
      : 'Danh bạ liên hệ đã sẵn sàng; lịch sử GERS chưa được nạp.',
    ...(verified ? ['Qua sàng lọc cho Sales · ' + sum('qualified'), firstSeen] : []),
    'Xem hồ sơ mới · ' + mention(provider) + '/moi',
    'Hướng dẫn · ' + mention(provider) + '/menu',
  ]);
}

export function renderReleaseNotice({ release, stats = [] }, provider) {
  if (!release) return noData;
  const sum = (key) => stats.reduce((n, row) => n + (row[key] ?? 0), 0);
  const totalLeads = sum('contactable') || sum('total');
  const period = /^(\d{4})-(\d{2})/.exec(release);
  const periodLabel = period ? `Kỳ T${Number(period[2])}/${period[1]} · ` : '';
  const actionHint =
    provider === 'zalo'
      ? 'Gọi lại bot để lấy Excel · @Bot Vietsage hoặc @Bot Vietsage /all'
      : 'Bấm chọn khu vực bên dưới hoặc gọi /all để tải Excel mới nhất.';
  return (
    menuMarker +
    cleanLines([
      'VietRadar · Đã cập nhật dữ liệu mới (' + periodLabel + displayDate(release) + ')',
      totalLeads + ' khách sạn có thông tin liên hệ · ' + stats.length + ' thị trường',
      ...stats.map((s) => clean(s.market) + ' · ' + (s.contactable ?? s.total)),
      sum('phones') + ' có SĐT · ' + sum('websites') + ' có website · ' + sum('rooms') + ' có số phòng',
      actionHint,
    ])
  );
}

function cleanLines(lines) {
  return lines
    .join('\n')
    .slice(0, 1900)
    .replace(/[\uD800-\uDBFF]$/, '');
}

function detail(row) {
  return [
    clean(row.radar_id, 20) + ' · ' + clean(row.hotel_name),
    'Thị trường · ' + clean(row.market, 40),
    'Trạng thái · ' + businessStatusLabel(row.business_status),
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
    'GERS ghi nhận lần đầu · ' + displayDate(clean(row.first_seen, 10)),
  ];
}

function pageCommand(input, command, page) {
  const raw = (input || '').trim().replace(/^@?(?:bot\s*vietsage|vietsage|viet\s*radar)\b[,: ]*/i, '')
    .replace(/\s+/g, ' ').replace(/[.!?]+$/, '').trim();
  const key = raw.match(/^\/(\w+)(?: (?:(?:trang )?\d+))?$/i)?.[1]?.toLowerCase();
  if (acceptsPageNumber(key)) return '/' + key + ' ' + page;
  const base = raw.replace(/ trang \d+$/i, '').trim();
  if (base.startsWith('/')) return base + ' trang ' + page;
  const action = { new: '/moi', mine: '/cuatoi', list: '/tim' }[command.type];
  const parts = [action, command.market, command.search];
  for (const [field, label] of [['hasPhone','SĐT'], ['hasWebsite','website'], ['hasRooms','số phòng']]) {
    if (field in command) parts.push((command[field] ? 'có ' : 'không có ') + label);
  }
  const { minRooms: lo, maxRooms: hi } = command;
  if (lo != null && hi != null) parts.push(lo + '-' + hi + ' phòng');
  else if (lo != null) parts.push('từ ' + lo + ' phòng');
  else if (hi != null) parts.push('tối đa ' + hi + ' phòng');
  return parts.filter(Boolean).join(' ') + ' trang ' + page;
}

export function renderReply(command, result = {}, { provider, input, actor } = {}) {
  const prefix = mention(provider);
  const hint = (label, action) => label + ' · ' + prefix + action;
  const go = page => pageCommand(input, command, page);
  if (command.type === 'help') return menuMarker + help(prefix);
  if (result.error) return cleanLines([result.error, command.type === 'called' && result.error.includes('cần nhận')
    ? hint('Nhận phụ trách', '/nhan ' + command.id) : hint('Hướng dẫn', '/menu')]);
  if (command.type === 'stats') return renderDigest(result, provider);
  const { release, rows = [], total = 0, page = command.page ?? 1 } = result;
  if (!release) return noData;
  const lines = ['VietRadar · ' + displayDate(release)];
  if (command.id) {
    if (!rows.length) return 'Không tìm thấy mã ' + command.id + '.\n' + hint('Xem hồ sơ mới', '/moi');
    if (command.type === 'claim') lines.push('Bạn đã nhận phụ trách ' + command.id + '.');
    if (command.type === 'called') lines.push('Đã ghi nhận cuộc gọi cho ' + command.id + '.');
    const row = rows[0];
    lines.push(...detail(row));
    lines.push(hint('Hướng dẫn', '/menu'));
    return cleanLines(lines);
  }
  if (command.type === 'new') lines.push('Hồ sơ đã qua sàng lọc cho Sales', firstSeen);
  if (command.type === 'mine') lines.push('Hồ sơ của tôi');
  if (!total) return cleanLines([...lines, 'Không có hồ sơ khớp.', hint('Hướng dẫn', '/menu')]);
  const pages = Math.ceil(total / PAGE_SIZE);
  if (page > pages || page < 1) return 'Hãy chọn trang từ 1 đến ' + pages + '.\n' + hint('Về trang 1', go(1));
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
  if (rows[0]?.radar_id) lines.push(hint('Xem chi tiết', '/xem ' + rows[0].radar_id));
  if (page < pages) lines.push(hint('Sang trang ' + (page + 1), go(page + 1)));
  if (page > 1) lines.push(hint('Về trang ' + (page - 1), go(page - 1)));
  return cleanLines(lines);
}
